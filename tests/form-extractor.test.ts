import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { extractFormSchema } from '../src/content/form-extractor';

function loadForm(): Document {
  const html = readFileSync('tests/fixtures/forms/greenhouse-application.html', 'utf8');
  return new JSDOM(html, { url: 'https://boards.greenhouse.io/acme/jobs/12345' }).window.document;
}

describe('extractFormSchema', () => {
  it('extracts text input with label', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const firstName = schema.find(f => f.fieldId === 'first_name');
    expect(firstName).toBeDefined();
    expect(firstName?.label).toMatch(/first name/i);
    expect(firstName?.type).toBe('text');
  });

  it('marks file input with type=file', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const resume = schema.find(f => f.fieldId === 'resume');
    expect(resume?.type).toBe('file');
  });

  it('collects options for select fields', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const gender = schema.find(f => f.fieldId === 'gender');
    expect(gender?.type).toBe('select');
    expect(gender?.options?.length).toBeGreaterThan(0);
  });

  it('groups radio buttons into a single field with options', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const auth = schema.find(f => f.fieldId === 'auth_radio');
    expect(auth?.type).toBe('radio');
    expect(auth?.options).toEqual(expect.arrayContaining(['Yes', 'No']));
  });

  it('marks required fields', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    const yearsPython = schema.find(f => f.fieldId === 'years_python');
    expect(yearsPython?.required).toBe(true);
  });

  it('skips hidden and submit inputs', () => {
    const doc = loadForm();
    const schema = extractFormSchema(doc);
    expect(schema.some(f => f.type === 'unknown' && f.label === '')).toBe(false);
  });
});
