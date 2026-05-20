import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { extractJD } from '../src/content/jd-extractor';

function loadDoc(path: string): Document {
  const html = readFileSync(path, 'utf8');
  return new JSDOM(html).window.document;
}

describe('extractJD', () => {
  it.each([
    'tests/fixtures/jd/greenhouse-sample.html',
    'tests/fixtures/jd/lever-sample.html',
    'tests/fixtures/jd/workday-sample.html',
  ])('extracts >200 chars from %s', (path) => {
    const doc = loadDoc(path);
    const text = extractJD(doc);
    expect(text.length).toBeGreaterThan(200);
  });

  it('strips boilerplate like "Acme careers"', () => {
    const doc = loadDoc('tests/fixtures/jd/greenhouse-sample.html');
    const text = extractJD(doc);
    expect(text).not.toContain('Acme careers');
    expect(text).not.toContain('(c) Acme');
  });

  it('returns empty string when no main/article/body present', () => {
    const doc = new JSDOM('<!DOCTYPE html><html><head><title>x</title></head></html>').window.document;
    expect(extractJD(doc)).toBe('');
  });
});
