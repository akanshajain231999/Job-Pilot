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
import type { MasterProfile, DesignSpec, JobArtifact, FormSchema, ValueMap } from '../shared/types';
import type { PreparedJob, ApplyBroadcast } from '../shared/apply-types';

const log = createLogger('apply');

function broadcastProgress(step: 'jd' | 'tailor' | 'cover' | 'read-form' | 'map'): void {
  const msg: ApplyBroadcast = { kind: 'apply-event', event: { kind: 'prepare-progress', step } };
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

export async function prepareApplication(tabId: number, url: string): Promise<PreparedJob> {
  const { masterProfile } = await requireProfile();
  const apiKey = await requireApiKey();

  broadcastProgress('jd');
  const { jobTitle, jdText } = await fetchJdFromActiveTab();

  broadcastProgress('tailor');
  const tailorP = tailorResume(apiKey, masterProfile, jdText);
  broadcastProgress('cover');
  const coverP = writeCoverLetter(apiKey, masterProfile, jdText);

  broadcastProgress('read-form');
  const [readRes] = await chrome.scripting.executeScript({ target: { tabId }, func: readForm });
  const formSchema = readRes?.result as FormSchema;
  if (!formSchema) throw new Error('Could not read the application form on this page.');

  const [tailored, letterText] = await Promise.all([tailorP, coverP]);

  const draft: JobArtifact = {
    jobUrl: url, jobTitle, jdText,
    tailored, letterText,
    resumePdf: '', coverPdf: '',
    createdAt: new Date().toISOString(),
  };

  broadcastProgress('map');
  const valueMap: ValueMap = await mapFields(formSchema, masterProfile, draft, apiKey);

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
