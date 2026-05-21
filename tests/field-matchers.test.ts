import { describe, it, expect } from 'vitest';
import { matchCanonical, MATCHERS } from '../src/shared/field-matchers';

describe('matchCanonical', () => {
  it('returns the canonical field for matching label', () => {
    expect(matchCanonical('First Name')).toBe('firstName');
    expect(matchCanonical('Last name')).toBe('lastName');
    expect(matchCanonical('Email Address')).toBe('email');
    expect(matchCanonical('LinkedIn URL')).toBe('linkedinUrl');
    expect(matchCanonical('Are you authorized to work in the US?')).toBe('workAuthorized');
  });

  it('returns null for unrecognized labels', () => {
    expect(matchCanonical('Favorite ice cream flavor')).toBeNull();
    expect(matchCanonical('')).toBeNull();
  });

  it('exports MATCHERS array with one entry per canonical field', () => {
    expect(MATCHERS.length).toBeGreaterThan(15);
    const fields = new Set(MATCHERS.map(m => m.field));
    expect(fields.has('firstName')).toBe(true);
    expect(fields.has('coverLetterText')).toBe(true);
  });
});
