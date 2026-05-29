// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fillFields, clearFields } from '../../src/content/fill';

beforeEach(() => {
  document.documentElement.innerHTML = readFileSync(
    join(process.cwd(), 'tests/fixtures/forms/greenhouse-application.html'), 'utf8');
});

describe('fillFields', () => {
  it('fills text/textarea, selects radios, skips blanks', async () => {
    const results = await fillFields({
      '#first_name': { value: 'Akansha' },
      '#custom_42': { value: 'Because mission.' },
      '[name="auth_radio"]': { value: 'yes' },
      '#gender': { value: '', flagged: 'sensitive' },
      '#missing': { value: 'x' },
    });
    expect((document.querySelector('#first_name') as HTMLInputElement).value).toBe('Akansha');
    expect((document.querySelector('#custom_42') as HTMLTextAreaElement).value).toContain('mission');
    expect((document.querySelector('input[name="auth_radio"][value="yes"]') as HTMLInputElement).checked).toBe(true);
    const status = (s: string) => results.find((r) => r.selector === s)?.status;
    expect(status('#first_name')).toBe('filled');
    expect(status('#gender')).toBe('skipped');
    expect(status('#missing')).toBe('failed');
  });
});

describe('clearFields', () => {
  it('empties text/textarea, unchecks radios + checkboxes', () => {
    (document.querySelector('#first_name') as HTMLInputElement).value = 'Akansha';
    (document.querySelector('#custom_42') as HTMLTextAreaElement).value = 'Because mission.';
    const yesRadio = document.querySelector('input[name="auth_radio"][value="yes"]') as HTMLInputElement;
    yesRadio.checked = true;
    document.querySelector('form#application_form')!
      .insertAdjacentHTML('beforeend', `<input type="checkbox" id="agree" />`);
    (document.querySelector('#agree') as HTMLInputElement).checked = true;

    const results = clearFields({
      fieldSelectors: ['#first_name', '#custom_42', '[name="auth_radio"]', '#agree', '#missing'],
      fileSelectors: [],
    });

    expect((document.querySelector('#first_name') as HTMLInputElement).value).toBe('');
    expect((document.querySelector('#custom_42') as HTMLTextAreaElement).value).toBe('');
    expect(yesRadio.checked).toBe(false);
    expect((document.querySelector('#agree') as HTMLInputElement).checked).toBe(false);

    const status = (s: string) => results.find((r) => r.selector === s)?.status;
    expect(status('#first_name')).toBe('cleared');
    expect(status('[name="auth_radio"]')).toBe('cleared');
    expect(status('#agree')).toBe('cleared');
    expect(status('#missing')).toBe('failed');
  });

  it('returns failed for missing file-input selectors (file clear itself uses DataTransfer which jsdom lacks)', () => {
    const results = clearFields({ fieldSelectors: [], fileSelectors: ['#nope', '#also_missing'] });
    expect(results).toEqual([
      { selector: '#nope', status: 'failed' },
      { selector: '#also_missing', status: 'failed' },
    ]);
  });

  it('clicks a React-rendered "✕" remove button near each file input (Greenhouse-style chip)', () => {
    document.querySelector('form#application_form')!.insertAdjacentHTML('beforeend', `
      <div class="attached">
        <input type="file" id="resume_input" />
        <span class="filename">resume.pdf</span>
        <button type="button" id="resume_remove" aria-label="Remove file">×</button>
      </div>`);
    let clicked = false;
    document.querySelector<HTMLButtonElement>('#resume_remove')!.onclick = () => { clicked = true; };
    clearFields({ fieldSelectors: [], fileSelectors: ['#resume_input'] });
    expect(clicked).toBe(true);
  });

  it('also picks up buttons labeled "Remove" / class containing "remove"', () => {
    document.querySelector('form#application_form')!.insertAdjacentHTML('beforeend', `
      <div>
        <input type="file" id="cover_input" />
        <button type="button" id="cover_remove" class="attachment-remove">Remove</button>
      </div>`);
    let clicked = false;
    document.querySelector<HTMLButtonElement>('#cover_remove')!.onclick = () => { clicked = true; };
    clearFields({ fieldSelectors: [], fileSelectors: ['#cover_input'] });
    expect(clicked).toBe(true);
  });

  it('dispatches input + change events so framework listeners pick up the clear', () => {
    const input = document.querySelector('#first_name') as HTMLInputElement;
    input.value = 'X';
    let inputFires = 0, changeFires = 0;
    input.addEventListener('input', () => inputFires++);
    input.addEventListener('change', () => changeFires++);
    clearFields({ fieldSelectors: ['#first_name'], fileSelectors: [] });
    expect(inputFires).toBeGreaterThan(0);
    expect(changeFires).toBeGreaterThan(0);
  });
});
