import { describe, it, expect } from 'vitest';
import { atsHostKind, isKnownAts } from '../../src/shared/ats-hosts';

describe('atsHostKind', () => {
  it('matches Greenhouse hostnames', () => {
    expect(atsHostKind('https://boards.greenhouse.io/snorkelai/jobs/123')).toBe('greenhouse');
    expect(atsHostKind('https://job-boards.greenhouse.io/snorkelai/jobs/123')).toBe('greenhouse');
  });
  it('matches Lever hostnames', () => {
    expect(atsHostKind('https://jobs.lever.co/example/abc')).toBe('lever');
  });
  it('returns null for unknown / malformed / missing URLs', () => {
    expect(atsHostKind('https://example.com/jobs/1')).toBeNull();
    expect(atsHostKind('not a url')).toBeNull();
    expect(atsHostKind(undefined)).toBeNull();
    expect(isKnownAts('https://example.com')).toBe(false);
  });
});
