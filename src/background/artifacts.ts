// Per-job artifact storage: the tailored content + rendered resume/cover PDFs
// (base64) produced by the PDF pipeline. Stored as one `artifacts` list in
// chrome.storage.local, keyed by jobUrl (upsert replaces a prior run for the
// same job).
//
// As of SP4, the stored shape is PreparedJob (JobArtifact + SP3 mapping context
// + dirty bits). Old SP2-only records load as JobArtifact (the SP4 fields will
// be undefined); callers should re-prepare on read when valueMap is missing.

import type { JobArtifact } from '../shared/types';
import type { PreparedJob } from '../shared/apply-types';
import { createLogger } from '../shared/logger';

const log = createLogger('artifacts');
const KEY = 'artifacts';

type StoredArtifact = JobArtifact | PreparedJob;

async function readAll(): Promise<StoredArtifact[]> {
  const r = await chrome.storage.local.get(KEY);
  return (r[KEY] as StoredArtifact[] | undefined) ?? [];
}

async function writeAll(list: StoredArtifact[]): Promise<void> {
  await chrome.storage.local.set({ [KEY]: list });
}

/** Most-recent-first list of stored artifacts. */
export async function listArtifacts(): Promise<StoredArtifact[]> {
  const list = await readAll();
  return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getArtifact(jobUrl: string): Promise<StoredArtifact | null> {
  const list = await readAll();
  return list.find((a) => a.jobUrl === jobUrl) ?? null;
}

/** Insert or replace the artifact for its jobUrl. Returns the saved record. */
export async function saveArtifact<T extends StoredArtifact>(artifact: T): Promise<T> {
  const list = await readAll();
  const next = list.filter((a) => a.jobUrl !== artifact.jobUrl);
  next.push(artifact);
  await writeAll(next);
  log.debug('saved artifact', { jobUrl: artifact.jobUrl, total: next.length });
  return artifact;
}

export async function deleteArtifact(jobUrl: string): Promise<void> {
  const list = await readAll();
  await writeAll(list.filter((a) => a.jobUrl !== jobUrl));
  log.debug('deleted artifact', { jobUrl });
}
