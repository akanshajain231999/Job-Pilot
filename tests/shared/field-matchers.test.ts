import { describe, it, expect } from 'vitest';
import { matchCanonical, isSensitive } from '../../src/shared/field-matchers';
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
  it('flags EEO + salary, not normal fields', () => {
    expect(isSensitive(f('Gender', 'candidate_demographic[gender]', 'select'))).toBe(true);
    expect(isSensitive(f('Desired salary', 'salary'))).toBe(true);
    expect(isSensitive(f('Email', 'email'))).toBe(false);
    expect(isSensitive(f('Are you authorized to work in the US?', 'auth_radio', 'radio'))).toBe(false);
  });
  it('does not false-positive on embrace', () => {
    expect(isSensitive(f('What makes you embrace our mission?', 'embrace_q', 'textarea'))).toBe(false);
  });
  it('does not false-positive on "expected completion" / "expected compliance"', () => {
    expect(isSensitive(f('Expected completion date', 'expected_completion'))).toBe(false);
    expect(isSensitive(f('Expected compliance review', 'expected_compliance'))).toBe(false);
    expect(isSensitive(f('Expected compensation', 'expected_comp'))).toBe(true);
  });
});
