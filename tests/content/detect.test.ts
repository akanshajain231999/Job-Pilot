// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { detectForm } from '../../src/content/detect';

describe('detectForm', () => {
  it('detects the Greenhouse application form', () => {
    document.documentElement.innerHTML = readFileSync(
      join(process.cwd(), 'tests/fixtures/forms/greenhouse-application.html'), 'utf8');
    const r = detectForm();
    expect(r.isApplicationForm).toBe(true);
    expect(r.formCount).toBeGreaterThanOrEqual(1);
  });
  it('returns false on a plain page', () => {
    document.documentElement.innerHTML = '<body><p>just an article</p></body>';
    expect(detectForm().isApplicationForm).toBe(false);
  });
});
