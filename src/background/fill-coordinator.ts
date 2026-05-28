// Orchestrates the SP3 pipeline in the active tab: request per-site permission,
// inject detect -> read -> (map in background) -> fill -> attach, assemble a
// FillReport. Never clicks submit.

import { createLogger } from '../shared/logger';
import { mapFields } from './form-mapper';
import { detectForm } from '../content/detect';
import { readForm } from '../content/read-form';
import { fillFields } from '../content/fill';
import { attachFile } from '../content/attach';
import type { MasterProfile, JobArtifact, FormSchema, ValueMap, FieldResult, AttachResult, FillReport } from '../shared/types';

const log = createLogger('fill');

async function inject<T>(tabId: number, func: (...a: any[]) => T, args: any[] = []): Promise<T> {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: func as any, args });
  return res?.result as T;
}

export async function detectInTab(tabId: number, origin: string): Promise<{ isApplicationForm: boolean; formCount: number }> {
  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) throw new Error('Permission to read this site was denied.');
  return inject(tabId, detectForm);
}

export async function fillApplicationPage(
  tabId: number,
  origin: string,
  profile: MasterProfile,
  artifact: JobArtifact,
  apiKey: string,
): Promise<FillReport> {
  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) throw new Error('Permission to fill this site was denied.');

  const schema = await inject<ReturnType<typeof readForm>>(tabId, readForm) as FormSchema;
  if (!schema?.fields?.length && !schema?.fileInputs?.length) throw new Error('No application form found on this page.');

  const valueMap: ValueMap = await mapFields(schema, profile, artifact, apiKey);
  const fieldResults = await inject<FieldResult[]>(tabId, fillFields, [valueMap]);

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
