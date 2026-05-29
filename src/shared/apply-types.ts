// SP4 apply-flow types. PreparedJob extends SP2's JobArtifact with the SP3
// mapping context and per-field dirty bits (used for Regenerate-preserves-edits).
// ApplyBroadcast is the envelope the background uses for runtime.sendMessage
// pushes to the panel; the panel filters by `kind === 'apply-event'`.

import type { JobArtifact, ValueMap, FormSchema, FillReport } from './types';

export type TabState =
  | { kind: 'unknown';      tabId: number; url?: string }
  | { kind: 'unsupported';  tabId: number; url: string; host: string }
  | { kind: 'checking';     tabId: number }
  | { kind: 'known-ats';    tabId: number; url: string; host: string; hasForm: boolean; jobTitle?: string };

export type DirtyPath = string; // e.g. "resume.summary", "resume.experience[0].bullets", "cover.body", "form.#email"

export type PreparedJob = JobArtifact & {
  valueMap: ValueMap;
  formSchema: FormSchema;
  preparedAt: string;                       // ISO
  edits: Record<DirtyPath, true>;
};

// progress events now carry an optional message — when present, the controller
// displays it verbatim (no playlist cycling). The orchestrator emits one
// event right before each real boundary (Claude call, DOM read, etc.) and
// one after with a result summary, so the loader reflects actual work.
export type ApplyEvent =
  | { kind: 'tab-state'; state: TabState }
  | { kind: 'prepare-progress'; step: 'jd' | 'tailor' | 'cover' | 'read-form' | 'map'; message?: string }
  | { kind: 'fill-progress';    step: 'render-pdfs' | 'fill'; message?: string };

export type ApplyBroadcast = { kind: 'apply-event'; event: ApplyEvent };

export type FillNowResult = { artifact: PreparedJob; report: FillReport };
