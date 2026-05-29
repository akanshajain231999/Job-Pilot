// Pure classification of a form field into a canonical profile field, a
// demographic field (filled from the user's stored answer with a 'review'
// flag), or a "sensitive" bucket (currently salary, left blank). No DOM, no
// values — value resolution lives in form-mapper.

import type { FormFieldSchema, CanonicalField } from './form-types';

export type DemographicField =
  | 'gender'
  | 'hispanicLatino'
  | 'race'
  | 'veteranStatus'
  | 'disabilityStatus'
  | 'authorizedToWork'
  | 'requiresSponsorship';

const hay = (f: FormFieldSchema) => `${f.label} ${f.name}`.toLowerCase();

// Qualifier nouns that precede "name" on non-personal fields (e.g. "company name").
const NAME_QUALIFIER = /\b(company|employer|manager|supervisor|school|university|college|reference|file|user|account|business|organization|org|product|project|team|middle|preferred|maiden)[\s_-]?name\b/;

// Order matters: more specific patterns first (firstName before generic "name").
const CANONICAL_RULES: { canonical: CanonicalField; test: (s: string) => boolean }[] = [
  { canonical: 'firstName', test: (s) => /first[\s_-]?name|given[\s_-]?name|fname/.test(s) },
  { canonical: 'lastName',  test: (s) => /last[\s_-]?name|surname|family[\s_-]?name|lname/.test(s) },
  { canonical: 'email',     test: (s) => /e-?mail/.test(s) },
  { canonical: 'phone',     test: (s) => /phone|mobile|\btel\b/.test(s) },
  { canonical: 'linkedin',  test: (s) => /linkedin/.test(s) },
  { canonical: 'github',    test: (s) => /github/.test(s) },
  { canonical: 'website',   test: (s) => /portfolio|personal site|website|\bweb\b/.test(s) },
  { canonical: 'coverLetter', test: (s) => /cover[\s_-]?letter/.test(s) },
  { canonical: 'city',      test: (s) => /\bcity\b/.test(s) },
  { canonical: 'state',     test: (s) => /\bstate\b|province|region/.test(s) },
  { canonical: 'country',   test: (s) => /\bcountry\b/.test(s) },
  { canonical: 'location',  test: (s) => /location|address|where.*based/.test(s) },
  { canonical: 'fullName',  test: (s) =>
      /\b(full[\s_-]?name|your name|legal name|applicant name|candidate name)\b/.test(s) ||
      (/\bname\b/.test(s) && !NAME_QUALIFIER.test(s)) },
];

// Salary-only catch — demographic patterns moved to DEMOGRAPHIC_RULES below so
// they can be filled from the user's stored profile answers.
const SENSITIVE = /salary|compensation expectation|expected (pay|salary|comp(?:ensation)?)\b|desired salary/;

// Order matters: more specific patterns first (sponsorship before generic work
// auth; protected-veteran wording before generic veteran).
const DEMOGRAPHIC_RULES: { kind: DemographicField; test: (s: string) => boolean }[] = [
  { kind: 'requiresSponsorship', test: (s) => /sponsor|visa|work permit|h-?1b/.test(s) },
  { kind: 'authorizedToWork',    test: (s) => /authoriz(e|ed) to work|legally (allowed|authorized)|eligible to work/.test(s) },
  { kind: 'hispanicLatino',      test: (s) => /hispanic|latino|latina|latinx/.test(s) },
  { kind: 'race',                test: (s) => /\brace\b|ethnic/.test(s) },
  { kind: 'gender',              test: (s) => /gender|\bsex\b/.test(s) },
  { kind: 'veteranStatus',       test: (s) => /veteran/.test(s) },
  { kind: 'disabilityStatus',    test: (s) => /disab/.test(s) },
];

export function matchCanonical(field: FormFieldSchema): CanonicalField | null {
  const s = hay(field);
  for (const r of CANONICAL_RULES) if (r.test(s)) return r.canonical;
  return null;
}

export function matchDemographic(field: FormFieldSchema): DemographicField | null {
  const s = hay(field);
  for (const r of DEMOGRAPHIC_RULES) if (r.test(s)) return r.kind;
  return null;
}

export function isSensitive(field: FormFieldSchema): boolean {
  return SENSITIVE.test(hay(field));
}

// Greenhouse (and several other ATSes) render a small select labeled "Country"
// directly next to the Phone field. It's actually the international phone
// dialing-code selector, not the country-of-residence field — its options look
// like "United States (+1)", "United Kingdom (+44)", etc. The label/name alone
// can't disambiguate, but the OPTIONS reliably contain a dialing code.
export function isPhoneCountryWidget(field: FormFieldSchema): boolean {
  if (field.type !== 'select') return false;
  if (!field.options || field.options.length === 0) return false;
  // Only flag if a meaningful number of options carry dialing codes (avoid a
  // real country select that happens to have one or two entries with codes).
  const withCode = field.options.filter((o) => /\+\d{1,4}\b/.test(`${o.value} ${o.label}`));
  return withCode.length >= Math.min(field.options.length, 3);
}

// Pull the leading dialing code from a phone string, e.g. "+1 510 555-1212" -> "+1".
export function extractDialingCode(phone: string): string | null {
  const m = /^\s*\+(\d{1,4})/.exec(phone);
  return m ? `+${m[1]}` : null;
}
