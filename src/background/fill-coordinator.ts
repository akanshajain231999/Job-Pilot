// Orchestrates the SP3 pipeline in the active tab: request per-site permission,
// inject detect -> read -> (map in background) -> fill -> attach, assemble a
// FillReport. Never clicks submit.

import { createLogger } from '../shared/logger';
import { mapFields } from './form-mapper';
import { detectForm } from '../content/detect';
import { readForm } from '../content/read-form';
import { fillFields, clearFields } from '../content/fill';
import { attachFile } from '../content/attach';
import type { MasterProfile, JobArtifact, FormSchema, ValueMap, FieldResult, AttachResult, FillReport } from '../shared/types';

const log = createLogger('fill');

// chrome.scripting.executeScript awaits Promises returned from `func` since
// Chrome 91+, so the injected function can be sync or async.
async function inject<T>(tabId: number, func: (...a: any[]) => T | Promise<T>, args: any[] = []): Promise<T> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: func as any, args });
  return res?.result as T;
}

// Permission checks here use `contains`, not `request`. By the time we hit
// these, the user has already granted per-site permission via the panel's
// "Check this page" flow (or via the SP4 ats-state path). `request` requires
// an active user gesture, which is consumed by the awaits between the panel
// click and reaching this code (PDF render, etc.) — so it throws "must be
// called during a user gesture". `contains` has no such requirement. If the
// permission isn't held, error out and direct the user to the Detect screen.
async function requireOriginPermission(origin: string, action: 'read' | 'fill'): Promise<void> {
  const held = await chrome.permissions.contains({ origins: [origin] }).catch(() => false);
  if (held) return;
  throw new Error(
    `Permission to ${action} this site isn't granted yet. Go Home -> Apply on this page and click "Check this page" first.`,
  );
}

export async function detectInTab(tabId: number, origin: string): Promise<{ isApplicationForm: boolean; formCount: number }> {
  await requireOriginPermission(origin, 'read');
  return inject(tabId, detectForm);
}

// Wipe everything we previously filled (text/textarea, radios, checkboxes,
// selects, files). Called when the user clicks "Re-open review" from the
// Report screen so the form starts from a clean slate before the next Fill.
export async function clearApplicationPage(tabId: number, origin: string, schema: FormSchema): Promise<void> {
  await requireOriginPermission(origin, 'fill');
  await inject(tabId, clearFields, [{
    fieldSelectors: schema.fields.map((f) => f.selector),
    fileSelectors: schema.fileInputs.map((fi) => fi.selector),
  }]);
}

export async function fillApplicationPage(
  tabId: number,
  origin: string,
  profile: MasterProfile,
  artifact: JobArtifact,
  apiKey: string,
  // SP4 Review screen passes the user-edited valueMap + cached formSchema here
  // so Fill uses the human-approved answers and skips a second Claude call.
  // SP3 / direct entry leaves these undefined → live read + fresh map.
  prebuilt?: { valueMap?: ValueMap; formSchema?: FormSchema },
): Promise<FillReport> {
  await requireOriginPermission(origin, 'fill');

  const schema = prebuilt?.formSchema
    ?? (await inject<Awaited<ReturnType<typeof readForm>>>(tabId, readForm) as FormSchema);
  if (!schema?.fields?.length && !schema?.fileInputs?.length) throw new Error('No application form found on this page.');

  const valueMap: ValueMap = prebuilt?.valueMap ?? await mapFields(schema, profile, artifact, apiKey);
  log.debug('fill source', { mapSource: prebuilt?.valueMap ? 'prebuilt' : 'fresh', fields: Object.keys(valueMap).length });
  // Pass schema field order so the page fills top-to-bottom in the order the
  // user sees the questions, not in valueMap-insertion order. Also pass
  // selector hints (label + name per field) so fillFields can re-find a
  // control when the read-time CSS selector goes stale (React re-render
  // between read and fill shifts an nth-of-type chain).
  const orderedSelectors = schema.fields.map((f) => f.selector);
  const selectorHints: Record<string, { label?: string; name?: string }> = {};
  for (const f of schema.fields) selectorHints[f.selector] = { label: f.label, name: f.name };
  const fieldResults = await inject<FieldResult[]>(tabId, fillFields, [valueMap, orderedSelectors, selectorHints]);

  const attachments: AttachResult[] = [];
  if (artifact.resumePdf) {
    const resumeInput = schema.fileInputs.find((fi) => /resume|cv/i.test(`${fi.label} ${fi.selector}`));
    attachments.push(await inject<AttachResult>(tabId, attachFile, [{ kind: 'resume', fileName: 'resume.pdf', base64: artifact.resumePdf, inputSelector: resumeInput?.selector }]));
  }
  if (artifact.coverPdf) {
    const coverInput = schema.fileInputs.find((fi) => /cover/i.test(`${fi.label} ${fi.selector}`));
    if (coverInput) {
      attachments.push(await inject<AttachResult>(tabId, attachFile, [{ kind: 'cover', fileName: 'cover.pdf', base64: artifact.coverPdf, inputSelector: coverInput.selector }]));
    } else {
      // No cover-labeled input: report manual rather than let attach.ts's generic
      // fallback grab the resume slot and overwrite the resume PDF. Explicit > silent.
      attachments.push({ kind: 'cover', status: 'manual', reason: 'no cover-letter file input found on this page' });
    }
  }

  // Bucket the field results using the valueMap flags.
  const flagOf = (sel: string) => valueMap[sel]?.flagged;
  const report: FillReport = {
    url: schema.url,
    filled: fieldResults.filter((r) => r.status === 'filled'),
    needsReview: fieldResults.filter((r) => flagOf(r.selector) === 'review'),
    sensitive: fieldResults.filter((r) => flagOf(r.selector) === 'sensitive'),
    unfillable: fieldResults.filter((r) => r.status === 'failed'),
    attachments,
  };
  log.debug('fill report', { filled: report.filled.length, review: report.needsReview.length, attach: attachments.length });
  return report;
}
