// Pure classification of a form field into a canonical profile field or a
// "sensitive" bucket (EEO/demographic/salary, which we deliberately leave blank).
// No DOM, no values — value resolution lives in form-mapper.

import type { FormFieldSchema, CanonicalField } from './form-types';

const hay = (f: FormFieldSchema) => `${f.label} ${f.name}`.toLowerCase();

// Order matters: more specific patterns first (firstName before generic "name").
const CANONICAL_RULES: { canonical: CanonicalField; test: (s: string) => boolean }[] = [
  { canonical: 'firstName', test: (s) => /first[\s_-]?name|given[\s_-]?name|fname/.test(s) },
  { canonical: 'lastName',  test: (s) => /last[\s_-]?name|surname|family[\s_-]?name|lname/.test(s) },
  { canonical: 'email',     test: (s) => /e-?mail/.test(s) },
  { canonical: 'phone',     test: (s) => /phone|mobile|tel\b/.test(s) },
  { canonical: 'linkedin',  test: (s) => /linkedin/.test(s) },
  { canonical: 'github',    test: (s) => /github/.test(s) },
  { canonical: 'website',   test: (s) => /portfolio|personal site|website|\bweb\b/.test(s) },
  { canonical: 'coverLetter', test: (s) => /cover[\s_-]?letter/.test(s) },
  { canonical: 'city',      test: (s) => /\bcity\b/.test(s) },
  { canonical: 'state',     test: (s) => /\bstate\b|province|region/.test(s) },
  { canonical: 'country',   test: (s) => /\bcountry\b/.test(s) },
  { canonical: 'location',  test: (s) => /location|address|where.*based/.test(s) },
  { canonical: 'fullName',  test: (s) => /\b(full[\s_-]?name|your name|name)\b/.test(s) },
];

const SENSITIVE = /gender|\bsex\b|race|ethnic|hispanic|latino|veteran|disab|sexual orientation|salary|compensation expectation|expected (pay|salary|comp)|desired salary/;

export function matchCanonical(field: FormFieldSchema): CanonicalField | null {
  const s = hay(field);
  for (const r of CANONICAL_RULES) if (r.test(s)) return r.canonical;
  return null;
}

export function isSensitive(field: FormFieldSchema): boolean {
  return SENSITIVE.test(hay(field));
}
