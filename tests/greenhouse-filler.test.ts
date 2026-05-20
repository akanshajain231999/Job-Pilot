import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { fillGreenhouse } from '../src/content/greenhouse-filler';
import type { ValueMap } from '../src/shared/types';

function loadForm(): Document {
  const html = readFileSync('tests/fixtures/forms/greenhouse-application.html', 'utf8');
  return new JSDOM(html, { url: 'https://boards.greenhouse.io/acme/jobs/12345' }).window.document;
}

const map: ValueMap = {
  firstName: 'Samuel',
  lastName: 'Public',
  email: 'sam@example.com',
  phone: '+1-555-0100',
  linkedinUrl: 'https://linkedin.com/in/sam',
  coverLetterText: 'Dear team...',
  eeoGender: 'Decline to self-identify',
};

describe('fillGreenhouse', () => {
  it('fills text inputs and textareas', () => {
    const doc = loadForm();
    const report = fillGreenhouse(map, doc);
    expect((doc.getElementById('first_name') as HTMLInputElement).value).toBe('Samuel');
    expect((doc.getElementById('last_name') as HTMLInputElement).value).toBe('Public');
    expect((doc.getElementById('email') as HTMLInputElement).value).toBe('sam@example.com');
    expect((doc.getElementById('phone') as HTMLInputElement).value).toBe('+1-555-0100');
    expect((doc.getElementById('linkedin') as HTMLInputElement).value).toBe('https://linkedin.com/in/sam');
    expect((doc.getElementById('cover_letter_text') as HTMLTextAreaElement).value).toBe('Dear team...');
    expect(report.filled.map(f => f.field)).toEqual(
      expect.arrayContaining(['firstName', 'lastName', 'email', 'phone', 'linkedinUrl', 'coverLetterText'])
    );
  });

  it('selects matching option in select fields', () => {
    const doc = loadForm();
    fillGreenhouse(map, doc);
    expect((doc.getElementById('gender') as HTMLSelectElement).value).toBe('Decline to self-identify');
  });

  it('dispatches input and change events on filled fields', () => {
    const doc = loadForm();
    const inputSpy = vi.fn();
    const changeSpy = vi.fn();
    doc.getElementById('first_name')!.addEventListener('input', inputSpy);
    doc.getElementById('first_name')!.addEventListener('change', changeSpy);
    fillGreenhouse(map, doc);
    expect(inputSpy).toHaveBeenCalled();
    expect(changeSpy).toHaveBeenCalled();
  });

  it('puts resume file field in skipped with requires_upload', () => {
    const doc = loadForm();
    const report = fillGreenhouse(map, doc);
    expect(report.skipped.find(s => s.reason === 'requires_upload')).toBeTruthy();
  });

  it('reports unknown required fields in needsUserAttention', () => {
    const doc = loadForm();
    const report = fillGreenhouse(map, doc);
    expect(report.needsUserAttention.map(n => n.label)).toEqual(
      expect.arrayContaining([expect.stringMatching(/why do you want/i)])
    );
  });

  it('never clicks Submit', () => {
    const doc = loadForm();
    const submitBtn = doc.createElement('button');
    submitBtn.type = 'submit';
    const clickSpy = vi.fn();
    submitBtn.addEventListener('click', clickSpy);
    doc.forms[0]!.appendChild(submitBtn);
    fillGreenhouse(map, doc);
    expect(clickSpy).not.toHaveBeenCalled();
  });
});
