// Closed list of ATS hosts we auto-detect on. Grown by code change (review-gated)
// — kept small so we never need <all_urls>. Add new entries here as we hit them.

export type AtsKind = 'greenhouse' | 'lever';

export const KNOWN_ATS_HOSTS: { kind: AtsKind; match: RegExp }[] = [
  { kind: 'greenhouse', match: /(^|\.)greenhouse\.io$/ },  // boards.greenhouse.io, job-boards.greenhouse.io
  { kind: 'lever',      match: /(^|\.)lever\.co$/ },       // jobs.lever.co
];

export function atsHostKind(url: string | undefined): AtsKind | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return KNOWN_ATS_HOSTS.find((h) => h.match.test(host))?.kind ?? null;
  } catch { return null; }
}

export function isKnownAts(url: string | undefined): boolean {
  return atsHostKind(url) !== null;
}
