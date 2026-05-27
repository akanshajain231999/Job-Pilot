// Self-contained: injected via executeScript({ func: readForm }). No imports.
// Walks the application form's controls into a FormSchema. Radio/checkbox groups
// collapse to one entry per name. File inputs are split out for the attach step.
// The return type mirrors src/shared/form-types.ts (kept in sync by hand).

export function readForm(): {
  url: string;
  fields: { selector: string; label: string; name: string; type: string; options?: { value: string; label: string }[]; required: boolean }[];
  fileInputs: { selector: string; label: string; accept: string }[];
} {
  // Polyfill CSS.escape for environments (e.g. jsdom) that don't implement it.
  // In real browsers CSS.escape is always present; this guard is test-env only.
  const cssEscape: (s: string) => string =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? (s) => cssEscape(s)
      : (s) => s.replace(/([^\w-])/g, '\\$1');

  const sel = (el: Element): string => {
    if (el.id) return `#${cssEscape(el.id)}`;
    const name = el.getAttribute('name');
    if (name) {
      const same = Array.from(document.querySelectorAll(`[name="${cssEscape(name)}"]`));
      if (same.length === 1) return `[name="${cssEscape(name)}"]`;
      const idx = same.indexOf(el);
      return `[name="${cssEscape(name)}"]:nth-of-type(${idx + 1})`;
    }
    const tag = el.tagName.toLowerCase();
    const peers = Array.from(document.querySelectorAll(tag));
    return `${tag}:nth-of-type(${peers.indexOf(el) + 1})`;
  };

  const labelFor = (el: Element): string => {
    const id = el.id;
    if (id) {
      const lab = document.querySelector(`label[for="${cssEscape(id)}"]`);
      if (lab?.textContent) return lab.textContent.trim().replace(/\s*\*\s*$/, '');
    }
    const aria = el.getAttribute('aria-label');
    if (aria) return aria.trim();
    const wrapLab = el.closest('label');
    if (wrapLab?.textContent) return wrapLab.textContent.trim();
    const fs = el.closest('fieldset');
    const legend = fs?.querySelector('legend');
    if (legend?.textContent) return legend.textContent.trim();
    const ph = el.getAttribute('placeholder');
    return ph ? ph.trim() : (el.getAttribute('name') || '');
  };

  const typeOf = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    if (tag === 'textarea') return 'textarea';
    if (tag === 'select') return 'select';
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    const known = ['text', 'email', 'tel', 'url', 'radio', 'checkbox', 'date', 'number', 'file'];
    return known.includes(t) ? t : 'unknown';
  };

  const form = document.querySelector('form#application_form, form[action*="apply"], form') as HTMLFormElement | null;
  const root: ParentNode = form ?? document;
  const controls = Array.from(root.querySelectorAll('input, select, textarea')) as HTMLElement[];

  const fields: ReturnType<typeof readForm>['fields'] = [];
  const fileInputs: ReturnType<typeof readForm>['fileInputs'] = [];
  const seenRadioName = new Set<string>();

  for (const el of controls) {
    const type = typeOf(el);
    if (type === 'file') {
      fileInputs.push({ selector: sel(el), label: labelFor(el), accept: el.getAttribute('accept') || '' });
      continue;
    }
    const name = el.getAttribute('name') || el.id || '';
    if ((type === 'radio' || type === 'checkbox') && name) {
      if (seenRadioName.has(name)) continue;
      seenRadioName.add(name);
      const group = Array.from(root.querySelectorAll(`[name="${cssEscape(name)}"]`)) as HTMLInputElement[];
      const options = group.map((g) => ({ value: g.value, label: (g.closest('label')?.textContent || g.value).trim() }));
      fields.push({ selector: `[name="${cssEscape(name)}"]`, label: labelFor(el), name, type, options, required: group.some((g) => g.required) });
      continue;
    }
    const f: typeof fields[number] = {
      selector: sel(el), label: labelFor(el), name: name || el.id, type,
      required: (el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true',
    };
    if (type === 'select') {
      f.options = Array.from((el as HTMLSelectElement).options).map((o) => ({ value: o.value, label: o.text.trim() }));
    }
    fields.push(f);
  }

  return { url: location.href, fields, fileInputs };
}
