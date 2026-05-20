import type { AtsKind } from '../shared/types';

const GREENHOUSE_HOST = /(^|\.)greenhouse\.io$/i;

export function classify(url: unknown): AtsKind {
  if (typeof url !== 'string' || url.length === 0) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (GREENHOUSE_HOST.test(parsed.hostname)) return 'greenhouse';
  return null;
}
