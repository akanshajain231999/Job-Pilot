// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readForm } from '../../src/content/read-form';

beforeEach(() => {
  document.documentElement.innerHTML = readFileSync(
    join(process.cwd(), 'tests/fixtures/forms/greenhouse-application.html'), 'utf8',
  );
});

describe('readForm (Greenhouse fixture)', () => {
  it('extracts non-file fields with labels + types', () => {
    const { fields } = readForm();
    const by = (name: string) => fields.find((f) => f.name.includes(name) || f.selector.includes(name));
    expect(by('first_name')?.label).toBe('First Name');
    expect(by('email')?.type).toBe('email');
    expect(by('phone')?.type).toBe('tel');
    expect(by('custom_42')?.label).toBe('Why do you want to work here?');
    expect(by('custom_42')?.required).toBe(true);
  });
  it('captures select options and radio groups', () => {
    const { fields } = readForm();
    const gender = fields.find((f) => f.selector.includes('gender'));
    expect(gender?.type).toBe('select');
    expect(gender?.options?.map((o) => o.value)).toContain('Female');
    const auth = fields.find((f) => f.name === 'auth_radio');
    expect(auth?.type).toBe('radio');
    expect(auth?.options?.map((o) => o.value).sort()).toEqual(['no', 'yes']);
  });
  it('splits the resume file input out of fields', () => {
    const { fields, fileInputs } = readForm();
    expect(fields.some((f) => f.type === 'file')).toBe(false);
    expect(fileInputs.some((fi) => fi.selector.includes('resume'))).toBe(true);
  });
});
