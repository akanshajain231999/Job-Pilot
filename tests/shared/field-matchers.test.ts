import { describe, it, expect } from 'vitest';
import { matchCanonical, matchDemographic, isSensitive, isPhoneCountryWidget, extractDialingCode } from '../../src/shared/field-matchers';
import type { FormFieldSchema } from '../../src/shared/form-types';

const f = (label: string, name: string, type: FormFieldSchema['type'] = 'text'): FormFieldSchema =>
  ({ selector: `#${name}`, label, name, type, required: false });

describe('matchCanonical', () => {
  it('maps Greenhouse-style fields', () => {
    expect(matchCanonical(f('First Name *', 'job_application[first_name]'))).toBe('firstName');
    expect(matchCanonical(f('Last Name *', 'job_application[last_name]'))).toBe('lastName');
    expect(matchCanonical(f('Email *', 'job_application[email]', 'email'))).toBe('email');
    expect(matchCanonical(f('Phone', 'job_application[phone]', 'tel'))).toBe('phone');
    expect(matchCanonical(f('LinkedIn URL', 'job_application[urls_attributes][0][value]'))).toBe('linkedin');
    expect(matchCanonical(f('Cover letter', 'job_application[cover_letter_text]', 'textarea'))).toBe('coverLetter');
  });
  it('returns null for custom questions', () => {
    expect(matchCanonical(f('Why do you want to work here? *', 'custom_42', 'textarea'))).toBeNull();
    expect(matchCanonical(f('How many years of Python experience?', 'years_python'))).toBeNull();
  });
  it('does not mis-map qualified name fields to fullName', () => {
    expect(matchCanonical(f('Company Name', 'company_name'))).toBeNull();
    expect(matchCanonical(f('Manager Name', 'manager_name'))).toBeNull();
    expect(matchCanonical(f('Full Name', 'name'))).toBe('fullName');
    expect(matchCanonical(f('Hotel preference', 'hotel_pref'))).not.toBe('phone');
  });
});

describe('isSensitive', () => {
  it('flags salary fields, NOT EEO (EEO moved to matchDemographic)', () => {
    expect(isSensitive(f('Desired salary', 'salary'))).toBe(true);
    expect(isSensitive(f('Expected compensation', 'expected_comp'))).toBe(true);
    expect(isSensitive(f('Email', 'email'))).toBe(false);
    expect(isSensitive(f('Gender', 'candidate_demographic[gender]', 'select'))).toBe(false);
  });
  it('does not false-positive on "expected completion" / "expected compliance"', () => {
    expect(isSensitive(f('Expected completion date', 'expected_completion'))).toBe(false);
    expect(isSensitive(f('Expected compliance review', 'expected_compliance'))).toBe(false);
  });
});

describe('isPhoneCountryWidget', () => {
  const sel = (options: { value: string; label: string }[]): FormFieldSchema => ({
    selector: '#country', label: 'Country', name: 'country', type: 'select', required: false, options,
  });
  it('flags Greenhouse-style phone dialing code selects', () => {
    expect(isPhoneCountryWidget(sel([
      { value: 'us', label: 'United States (+1)' },
      { value: 'gb', label: 'United Kingdom (+44)' },
      { value: 'in', label: 'India (+91)' },
    ]))).toBe(true);
  });
  it('does NOT flag a normal country-of-residence select', () => {
    expect(isPhoneCountryWidget(sel([
      { value: 'us', label: 'United States' },
      { value: 'gb', label: 'United Kingdom' },
      { value: 'in', label: 'India' },
    ]))).toBe(false);
  });
  it('does NOT flag a non-select field', () => {
    const text: FormFieldSchema = { selector: '#country', label: 'Country', name: 'country', type: 'text', required: false };
    expect(isPhoneCountryWidget(text)).toBe(false);
  });
});

describe('extractDialingCode', () => {
  it('pulls the leading dialing code', () => {
    expect(extractDialingCode('+1 510 555-1212')).toBe('+1');
    expect(extractDialingCode('+44 20 7946 0958')).toBe('+44');
    expect(extractDialingCode('  +91 98765 43210')).toBe('+91');
  });
  it('returns null when no code prefix is present', () => {
    expect(extractDialingCode('510-555-1212')).toBeNull();
    expect(extractDialingCode('')).toBeNull();
  });
});

describe('matchDemographic', () => {
  it('classifies the standard EEO + work-auth questions', () => {
    expect(matchDemographic(f('Gender', 'candidate_demographic[gender]', 'select'))).toBe('gender');
    expect(matchDemographic(f('Are you Hispanic or Latino?', 'hispanic_q', 'select'))).toBe('hispanicLatino');
    expect(matchDemographic(f('Race / Ethnicity', 'race', 'select'))).toBe('race');
    expect(matchDemographic(f('Veteran status', 'veteran', 'select'))).toBe('veteranStatus');
    expect(matchDemographic(f('Disability status', 'disability', 'select'))).toBe('disabilityStatus');
    expect(matchDemographic(f('Are you authorized to work in the US?', 'auth', 'radio'))).toBe('authorizedToWork');
    expect(matchDemographic(f('Will you require visa sponsorship?', 'sponsor', 'radio'))).toBe('requiresSponsorship');
  });
  it('does not match unrelated questions', () => {
    expect(matchDemographic(f('Email', 'email'))).toBeNull();
    expect(matchDemographic(f('Why do you want to work here?', 'custom_42', 'textarea'))).toBeNull();
    expect(matchDemographic(f('What makes you embrace our mission?', 'embrace_q', 'textarea'))).toBeNull();
  });
  it('prefers sponsorship over generic work auth when both keywords appear', () => {
    expect(matchDemographic(f('Do you require visa sponsorship to work?', 'sponsor_work', 'radio'))).toBe('requiresSponsorship');
  });
});
