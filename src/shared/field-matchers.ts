import type { CanonicalField } from './types';

export type LabelMatcher = { field: CanonicalField; patterns: RegExp[] };

export const MATCHERS: LabelMatcher[] = [
  { field: 'firstName',          patterns: [/first[\s_-]?name/i] },
  { field: 'lastName',           patterns: [/last[\s_-]?name|surname/i] },
  { field: 'preferredFirstName', patterns: [/preferred[\s_-]?(first[\s_-]?)?name/i] },
  { field: 'email',              patterns: [/e-?mail/i] },
  { field: 'phone',              patterns: [/phone|mobile/i] },
  { field: 'city',               patterns: [/^city$|current city/i] },
  { field: 'state',              patterns: [/^state$|province|region/i] },
  { field: 'country',            patterns: [/country/i] },
  { field: 'linkedinUrl',        patterns: [/linked.?in/i] },
  { field: 'githubUrl',          patterns: [/github/i] },
  { field: 'portfolioUrl',       patterns: [/portfolio|website|personal site/i] },
  { field: 'workAuthorized',     patterns: [/authori[sz]ed to work/i] },
  { field: 'requiresSponsorship',patterns: [/require.*sponsor/i] },
  { field: 'howDidYouHear',      patterns: [/how did you hear/i] },
  { field: 'eeoGender',          patterns: [/^gender/i] },
  { field: 'eeoRace',            patterns: [/race|ethnicity/i] },
  { field: 'eeoVeteran',         patterns: [/veteran/i] },
  { field: 'eeoDisability',      patterns: [/disab/i] },
  { field: 'coverLetterText',    patterns: [/cover letter/i] },
];

export function matchCanonical(text: string): CanonicalField | null {
  if (!text) return null;
  for (const m of MATCHERS) {
    if (m.patterns.some(p => p.test(text))) return m.field;
  }
  return null;
}
