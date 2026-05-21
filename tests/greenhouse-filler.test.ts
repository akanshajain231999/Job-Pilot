import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { fillGreenhouse } from '../src/content/greenhouse-filler';
import type { ValueMap } from '../src/shared/types';

function loadForm(): Document {
  const html = readFileSync('tests/fixtures/forms/greenhouse-application.html', 'utf8');
  return new JSDOM(html, { url: 'https://boards.greenhouse.io/acme/jobs/12345' }).window.document;
}

const canonical: ValueMap = {
  firstName: 'Samuel',
  lastName: 'Public',
  email: 'sam@example.com',
  phone: '+1-555-0100',
  linkedinUrl: 'https://linkedin.com/in/sam',
  coverLetterText: 'Dear team...',
  eeoGender: 'Decline to self-identify',
};

describe('fillGreenhouse', () => {
  it('fills canonical text inputs and tags source=canonical', () => {
    const doc = loadForm();
    const report = fillGreenhouse({ canonical, byFieldId: {}, acknowledgedSkips: [] }, doc);
    expect((doc.getElementById('first_name') as HTMLInputElement).value).toBe('Samuel');
    expect((doc.getElementById('email') as HTMLInputElement).value).toBe('sam@example.com');
    const firstNameRow = report.filled.find(f => f.fieldId === 'first_name');
    expect(firstNameRow?.source).toBe('canonical');
  });

  it('fills byFieldId values and tags source=llm', () => {
    const doc = loadForm();
    const report = fillGreenhouse(
      { canonical, byFieldId: { years_python: '5' }, acknowledgedSkips: [] },
      doc,
    );
    expect((doc.getElementById('years_python') as HTMLInputElement).value).toBe('5');
    const row = report.filled.find(f => f.fieldId === 'years_python');
    expect(row?.source).toBe('llm');
  });

  it('records acknowledged file input as acknowledgedSkipped, not failed', () => {
    const doc = loadForm();
    const report = fillGreenhouse(
      { canonical, byFieldId: {}, acknowledgedSkips: ['resume'] },
      doc,
    );
    expect(report.acknowledgedSkipped.some(r => r.fieldId === 'resume')).toBe(true);
    expect(report.failed.some(r => r.fieldId === 'resume')).toBe(false);
  });

  it('selects matching radio by label', () => {
    const doc = loadForm();
    fillGreenhouse(
      { canonical, byFieldId: { auth_radio: 'Yes' }, acknowledgedSkips: [] },
      doc,
    );
    const yes = doc.querySelector<HTMLInputElement>('input[name="auth_radio"][value="yes"]');
    expect(yes?.checked).toBe(true);
  });

  it('reports failed when select option not found', () => {
    const doc = loadForm();
    const report = fillGreenhouse(
      { canonical, byFieldId: { gender: 'Not an option' }, acknowledgedSkips: [] },
      doc,
    );
    expect(report.failed.some(r => r.fieldId === 'gender' && r.reason === 'option_not_found')).toBe(true);
  });
});
