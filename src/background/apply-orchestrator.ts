// Composes the SP4 pipelines:
// - prepareApplication: fetch JD + tailor + cover + readForm + mapFields → save PreparedJob (no PDFs yet).
// - regeneratePreparation + fillNow: added in Task 5.
// All Claude calls / chrome.scripting calls / artifact writes flow through here.

import { createLogger } from '../shared/logger';
import * as storage from './storage';
import * as artifacts from './artifacts';
import { fetchJdFromActiveTab } from './jd-fetch';
import { tailorResume, writeCoverLetter } from './tailor';
import { mapFields } from './form-mapper';
import { readForm } from '../content/read-form';
import { renderResumePdf, renderCoverPdf } from './pdf-renderer';
import { fillApplicationPage } from './fill-coordinator';
import type { MasterProfile, DesignSpec, JobArtifact, FormSchema, FormFieldSchema, ValueMap, ValueEntry, TailoredResume } from '../shared/types';
import type { PreparedJob, ApplyBroadcast, FillNowResult, ApplyEvent } from '../shared/apply-types';

const log = createLogger('apply');

function broadcastProgress(step: 'jd' | 'tailor' | 'cover' | 'read-form' | 'map', message?: string): void {
  const msg: ApplyBroadcast = { kind: 'apply-event', event: { kind: 'prepare-progress', step, message } };
  chrome.runtime.sendMessage(msg).catch(() => { /* no receivers */ });
}

async function requireApiKey(): Promise<string> {
  const k = await storage.getApiKey();
  if (!k) throw new Error('No API key set.');
  return k;
}
async function requireProfile(): Promise<{ masterProfile: MasterProfile; designSpec: DesignSpec }> {
  const p = await storage.getProfile();
  if (!p) throw new Error('No master profile saved.');
  return p;
}

// Pluralize-aware "N <thing>" helper used in event messages.
const n = (count: number, single: string, plural?: string): string =>
  `${count} ${count === 1 ? single : (plural ?? single + 's')}`;

export async function prepareApplication(tabId: number, url: string): Promise<PreparedJob> {
  const { masterProfile } = await requireProfile();
  const apiKey = await requireApiKey();

  broadcastProgress('jd', 'Fetching the job description from the page…');
  const { jobTitle, jdText } = await fetchJdFromActiveTab();
  broadcastProgress('jd', jobTitle
    ? `Got JD for "${jobTitle}" (${n(jdText.length, 'character')})`
    : `Got JD (${n(jdText.length, 'character')})`);

  broadcastProgress('tailor', 'Sending your resume + JD to Claude for tailoring…');
  const tailorP = tailorResume(apiKey, masterProfile, jdText);
  broadcastProgress('cover', 'Drafting the cover letter with Claude…');
  const coverP = writeCoverLetter(apiKey, masterProfile, jdText);

  broadcastProgress('read-form', 'Reading the application form via an injected script…');
  const [readRes] = await chrome.scripting.executeScript({ target: { tabId }, func: readForm });
  const formSchema = readRes?.result as FormSchema;
  if (!formSchema) throw new Error('Could not read the application form on this page.');
  broadcastProgress('read-form',
    `Read ${n(formSchema.fields.length, 'field')} and ${n(formSchema.fileInputs.length, 'attachment slot')}`);

  const [tailored, letterText] = await Promise.all([tailorP, coverP]);
  broadcastProgress('tailor',
    `Tailored: ${n(tailored.experience.length, 'role')} updated, ${n(tailored.skills.length, 'skill line')}`);
  broadcastProgress('cover',
    `Cover letter ready (${n(letterText.split(/\n\s*\n/).filter(Boolean).length, 'paragraph')})`);

  const draft: JobArtifact = {
    jobUrl: url, jobTitle, jdText,
    tailored, letterText,
    resumePdf: '', coverPdf: '',
    createdAt: new Date().toISOString(),
  };

  broadcastProgress('map', `Asking Claude to answer ${n(formSchema.fields.length, 'form question')}…`);
  const valueMap: ValueMap = await mapFields(formSchema, masterProfile, draft, apiKey);
  const ai = Object.values(valueMap).filter((e) => e.source === 'ai').length;
  const profile = Object.values(valueMap).filter((e) => e.source === 'profile').length;
  broadcastProgress('map',
    `Mapped ${n(formSchema.fields.length, 'field')}: ${profile} from your profile, ${ai} answered by Claude`);

  const prepared: PreparedJob = {
    ...draft,
    valueMap, formSchema,
    preparedAt: draft.createdAt,
    edits: {},
  };
  await artifacts.saveArtifact(prepared);
  log.debug('prepared', { jobUrl: url, formFields: formSchema.fields.length });
  return prepared;
}

function broadcastFillProgress(step: 'render-pdfs' | 'fill', message?: string): void {
  const event: ApplyEvent = { kind: 'fill-progress', step, message };
  chrome.runtime.sendMessage({ kind: 'apply-event', event }).catch(() => {});
}

// Helper: take `oldVal` if the dirty bit is set, otherwise `newVal`.
function keepIfDirty<T>(oldVal: T, newVal: T, dirty: boolean): T {
  return dirty ? oldVal : newVal;
}

/**
 * Re-runs Claude (tailor + cover + map). For any field the user has edited
 * (tracked in prior.edits), the prior value is preserved; everything else
 * takes the fresh Claude output. JD text and form schema are reused from prior
 * — re-fetching JD or re-reading the DOM is out of scope for v1.
 */
export async function regeneratePreparation(prior: PreparedJob): Promise<PreparedJob> {
  const { masterProfile } = await requireProfile();
  const apiKey = await requireApiKey();

  broadcastProgress('tailor');
  const tailorP = tailorResume(apiKey, masterProfile, prior.jdText);
  broadcastProgress('cover');
  const coverP = writeCoverLetter(apiKey, masterProfile, prior.jdText);

  const [freshTailored, freshLetter] = await Promise.all([tailorP, coverP]);

  // Merge tailored, respecting per-section dirty bits.
  const mergedTailored: TailoredResume = {
    summary: keepIfDirty(prior.tailored.summary, freshTailored.summary, !!prior.edits['resume.summary']),
    skills:  keepIfDirty(prior.tailored.skills,  freshTailored.skills,  !!prior.edits['resume.skills']),
    experience: prior.tailored.experience.map((priorRole, i) => {
      const fresh = freshTailored.experience.find((r) => r.company === priorRole.company && r.title === priorRole.title) ?? priorRole;
      return {
        ...priorRole,
        bullets: keepIfDirty(priorRole.bullets, fresh.bullets, !!prior.edits[`resume.experience[${i}].bullets`]),
      };
    }),
  };

  const mergedLetter = keepIfDirty(prior.letterText, freshLetter, !!prior.edits['cover.body']);

  broadcastProgress('map');
  const draft: JobArtifact = { ...prior, tailored: mergedTailored, letterText: mergedLetter };
  const freshValueMap: ValueMap = await mapFields(prior.formSchema, masterProfile, draft, apiKey);
  const mergedValueMap: ValueMap = {};
  for (const sel of Object.keys(freshValueMap)) {
    const dirty = !!prior.edits[`form.${sel}`];
    mergedValueMap[sel] = dirty && prior.valueMap[sel] ? prior.valueMap[sel]! : freshValueMap[sel]!;
  }

  const next: PreparedJob = {
    ...prior,
    tailored: mergedTailored,
    letterText: mergedLetter,
    valueMap: mergedValueMap,
    preparedAt: new Date().toISOString(),
    // edits is preserved — the user's edits remain "dirty" against the new baseline.
  };
  await artifacts.saveArtifact(next);
  return next;
}

/**
 * Render the resume + cover PDFs from the (possibly edited) prepared job, save
 * the artifact with rendered PDFs, then call SP3 fillApplicationPage. Returns
 * { artifact, report }. Never clicks submit.
 */
export async function fillNow(tabId: number, url: string, prior: PreparedJob): Promise<FillNowResult> {
  const { masterProfile, designSpec } = await requireProfile();
  const apiKey = await requireApiKey();
  const origin = new URL(url).origin + '/*';

  broadcastFillProgress('render-pdfs', 'Typesetting your resume + cover letter PDFs…');
  const [resumePdf, coverPdf] = await Promise.all([
    renderResumePdf(masterProfile, prior.tailored, designSpec),
    renderCoverPdf(masterProfile, prior.letterText, designSpec),
  ]);
  broadcastFillProgress('render-pdfs',
    `Rendered resume (${Math.round(resumePdf.length * 0.75 / 1024)}KB) and cover (${Math.round(coverPdf.length * 0.75 / 1024)}KB)`);

  const artifact: PreparedJob = { ...prior, resumePdf, coverPdf };
  await artifacts.saveArtifact(artifact);

  const filled = Object.values(prior.valueMap).filter((e) => e.value && e.flagged !== 'sensitive').length;
  broadcastFillProgress('fill', `Filling ${n(filled, 'field')} and attaching files on the page…`);
  // Pass the user-approved valueMap (with their edits + confirmations from the
  // Review screen) and the cached formSchema so Fill uses what the human saw,
  // not a fresh Claude re-mapping that would discard those edits.
  const report = await fillApplicationPage(tabId, origin, masterProfile, artifact, apiKey, {
    valueMap: prior.valueMap,
    formSchema: prior.formSchema,
  });
  return { artifact, report };
}

/**
 * Re-run Claude on a single AI-generated field so the user can ask for a fresh
 * answer when they don't like the current one. Built by wrapping the field in
 * a one-element FormSchema and letting mapFields route it back through the AI
 * custom-question path. Returns just that field's new ValueEntry.
 */
export async function regenerateAnswer(field: FormFieldSchema, jdText: string, hint?: string): Promise<ValueEntry> {
  const { masterProfile } = await requireProfile();
  const apiKey = await requireApiKey();
  const schema: FormSchema = { url: '', fields: [field], fileInputs: [] };
  const draft: JobArtifact = {
    jobUrl: '', jobTitle: '', jdText,
    tailored: { summary: '', experience: [], skills: [] },
    letterText: '', resumePdf: '', coverPdf: '', createdAt: new Date().toISOString(),
  };
  const valueMap = await mapFields(schema, masterProfile, draft, apiKey, hint);
  return valueMap[field.selector] ?? { value: '', source: 'ai', confidence: 0, flagged: 'review' };
}
