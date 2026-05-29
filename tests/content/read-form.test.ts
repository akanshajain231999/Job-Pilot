// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readForm } from '../../src/content/read-form';

const loadGreenhouse = () => {
  document.documentElement.innerHTML = readFileSync(
    join(process.cwd(), 'tests/fixtures/forms/greenhouse-application.html'), 'utf8',
  );
};

describe('readForm (Greenhouse fixture)', () => {
  beforeEach(loadGreenhouse);

  it('extracts non-file fields with labels + types', async () => {
    const { fields } = await readForm();
    const by = (name: string) => fields.find((f) => f.name.includes(name) || f.selector.includes(name));
    expect(by('first_name')?.label).toBe('First Name');
    expect(by('email')?.type).toBe('email');
    expect(by('phone')?.type).toBe('tel');
    expect(by('custom_42')?.label).toBe('Why do you want to work here?');
    expect(by('custom_42')?.required).toBe(true);
  });
  it('captures select options and radio groups', async () => {
    const { fields } = await readForm();
    const gender = fields.find((f) => f.selector.includes('gender'));
    expect(gender?.type).toBe('select');
    expect(gender?.options?.map((o) => o.value)).toContain('Female');
    const auth = fields.find((f) => f.name === 'auth_radio');
    expect(auth?.type).toBe('radio');
    expect(auth?.options?.map((o) => o.value).sort()).toEqual(['no', 'yes']);
  });
  it('splits the resume file input out of fields', async () => {
    const { fields, fileInputs } = await readForm();
    expect(fields.some((f) => f.type === 'file')).toBe(false);
    expect(fileInputs.some((fi) => fi.selector.includes('resume'))).toBe(true);
  });
  it('uses the fieldset legend (not the per-option label) as the radio group label', async () => {
    const { fields } = await readForm();
    const auth = fields.find((f) => f.name === 'auth_radio');
    expect(auth?.label).toBe('Are you authorized to work in the US?');
  });
});

describe('readForm (defensive cases)', () => {
  afterEach(() => { delete (globalThis as { CSS?: unknown }).CSS; });

  it('skips CSS-hidden inputs (e.g. intl-tel-input mirror)', async () => {
    document.documentElement.innerHTML = `<form id="application_form">
      <input type="tel" id="phone" name="phone" />
      <input type="tel" id="phone_mirror" name="phone_mirror" style="display: none" />
      <input type="text" id="addr" name="addr" />
      <div style="display: none"><input type="text" id="inner" name="inner" /></div>
    </form>`;
    const { fields } = await readForm();
    const names = fields.map((f) => f.name).sort();
    expect(names).toEqual(['addr', 'phone']);
  });

  it('detects combobox <input>s and captures options from a sibling listbox', async () => {
    document.documentElement.innerHTML = `<form id="application_form">
      <label for="role">Role</label>
      <div>
        <input id="role" role="combobox" aria-controls="role_lb" aria-haspopup="listbox" />
        <ul id="role_lb" role="listbox">
          <li role="option" data-value="ic">Individual contributor</li>
          <li role="option" data-value="lead">Tech lead</li>
          <li role="option" data-value="mgr">Manager</li>
        </ul>
      </div>
    </form>`;
    const { fields } = await readForm();
    const role = fields.find((f) => f.name === 'role');
    expect(role?.type).toBe('select');
    expect(role?.options?.map((o) => o.value).sort()).toEqual(['ic', 'lead', 'mgr']);
  });

  it('falls back to options:[] when combobox listbox is portal-rendered (not in DOM)', async () => {
    document.documentElement.innerHTML = `<form id="application_form">
      <label for="years">Years of experience</label>
      <input id="years" role="combobox" aria-haspopup="listbox" />
    </form>`;
    const { fields } = await readForm();
    const years = fields.find((f) => f.name === 'years');
    expect(years?.type).toBe('select');
    expect(years?.options).toEqual([]);
  });

  it('still tracks CSS-hidden file inputs (drop-zone overlays hide them by design)', async () => {
    document.documentElement.innerHTML = `<form id="application_form">
      <label class="dropzone" for="resume">Drop a resume…</label>
      <input type="file" id="resume" name="resume" style="display: none" />
      <input type="text" id="other" name="other" />
    </form>`;
    const { fields, fileInputs } = await readForm();
    expect(fileInputs.map((f) => f.selector)).toContain('#resume');
    expect(fields.find((f) => f.name === 'other')).toBeTruthy();
  });

  it('skips orphan inputs with no label and no name/id', async () => {
    document.documentElement.innerHTML = `<form id="application_form">
      <input type="text" />
      <input type="text" id="visible" name="visible" />
      <input type="text" placeholder="" />
    </form>`;
    const { fields } = await readForm();
    expect(fields).toHaveLength(1);
    expect(fields[0]!.name).toBe('visible');
  });

  it('skips hidden/submit/button/reset inputs (no CSRF leak)', async () => {
    document.documentElement.innerHTML = `<form id="application_form">
      <input type="hidden" name="csrf" value="x" />
      <input type="submit" value="Apply" />
      <input type="reset" value="Reset" />
      <input type="text" id="visible" name="visible" />
    </form>`;
    const { fields } = await readForm();
    expect(fields.find((f) => f.name === 'csrf')).toBeUndefined();
    expect(fields.find((f) => f.type === 'unknown')).toBeUndefined();
    expect(fields.find((f) => f.selector === '#visible')).toBeDefined();
  });

  it('does not recurse infinitely when CSS.escape is defined (Chrome path)', async () => {
    (globalThis as { CSS?: unknown }).CSS = { escape: (s: string) => s };
    document.documentElement.innerHTML = `<form id="application_form"><input id="x" name="x" /></form>`;
    await expect(readForm()).resolves.toBeDefined();
  });

  it('generates round-trippable selectors for duplicate-named inputs in different parents', async () => {
    document.documentElement.innerHTML = `<form id="application_form">
      <div><input type="text" name="dup" value="a" /></div>
      <div><input type="text" name="dup" value="b" /></div>
    </form>`;
    const { fields } = await readForm();
    const dups = fields.filter((f) => f.name === 'dup');
    expect(dups).toHaveLength(2);
    for (const f of dups) {
      const found = document.querySelectorAll(f.selector);
      expect(found.length).toBe(1);
    }
  });
});
