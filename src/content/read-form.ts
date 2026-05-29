// Self-contained: injected via executeScript({ func: readForm }). No imports.
// Walks the application form's controls into a FormSchema. Radio/checkbox groups
// collapse to one entry per name. File inputs are split out for the attach step.
// Hidden/submit/button/reset/image inputs are skipped entirely so CSRF tokens
// and UI controls never appear in the fillable schema.
// The return type mirrors src/shared/form-types.ts (kept in sync by hand).

export function readForm(): {
  url: string;
  fields: { selector: string; label: string; name: string; type: string; options?: { value: string; label: string }[]; required: boolean }[];
  fileInputs: { selector: string; label: string; accept: string }[];
} {
  // CSS.escape exists in real browsers; jsdom 24 has no CSS global.
  // Function-declaration form so the fast path is NOT self-referential.
  function cssEscape(s: string): string {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(s);
    let out = s.replace(/([^\w-])/g, '\\$1');
    if (/^\d/.test(s)) out = '\\3' + out[0] + ' ' + out.slice(1);
    return out;
  }

  // Parent-scoped unique CSS path up to the nearest id (or root). Used whenever
  // an element has no id and no unique [name] — the bare ":nth-of-type" trick is
  // parent-scoped, so the index must come from the parent's same-tag children.
  function uniquePath(el: Element): string {
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur && cur.parentElement && cur !== document.documentElement) {
      if (cur.id) { parts.unshift(`#${cssEscape(cur.id)}`); break; }
      const parentEl: Element = cur.parentElement;
      const tag = cur.tagName;
      const sameTag = Array.from(parentEl.children).filter((c) => c.tagName === tag);
      const idx = sameTag.indexOf(cur);
      parts.unshift(`${tag.toLowerCase()}:nth-of-type(${idx + 1})`);
      cur = parentEl;
    }
    return parts.join(' > ');
  }

  const sel = (el: Element): string => {
    if (el.id) return `#${cssEscape(el.id)}`;
    const name = el.getAttribute('name');
    if (name) {
      const same = Array.from(document.querySelectorAll(`[name="${cssEscape(name)}"]`));
      if (same.length === 1) return `[name="${cssEscape(name)}"]`;
    }
    return uniquePath(el);
  };

  // For non-grouped controls. Radio/checkbox groups use groupLabel() so a
  // per-option wrapping <label> doesn't shadow the fieldset legend.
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

  // Group label: prefer the fieldset legend (or its aria-label) so we don't
  // accidentally return the first option's wrapping-label text ("Yes" / "No").
  const groupLabel = (el: Element): string => {
    const fs = el.closest('fieldset');
    const legend = fs?.querySelector('legend');
    if (legend?.textContent) return legend.textContent.trim();
    const fsAria = fs?.getAttribute('aria-label');
    if (fsAria) return fsAria.trim();
    return labelFor(el);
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
  const SKIP_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

  // Skip elements that aren't actually rendered. Greenhouse's intl-tel-input
  // widget keeps a CSS-hidden mirror input next to the visible phone field —
  // both have label "Phone", both pass our orphan check, so without this
  // filter Review shows the field twice. Walks ancestors too so a hidden
  // parent (collapsed accordion, etc.) drops everything inside.
  function isVisible(el: HTMLElement): boolean {
    const win = el.ownerDocument?.defaultView;
    if (!win) return true;
    let cur: HTMLElement | null = el;
    while (cur) {
      const s = win.getComputedStyle(cur);
      if (s.display === 'none' || s.visibility === 'hidden') return false;
      cur = cur.parentElement;
    }
    return true;
  }

  for (const el of controls) {
    if (el.tagName === 'INPUT') {
      const rawType = (el.getAttribute('type') || 'text').toLowerCase();
      if (SKIP_INPUT_TYPES.has(rawType)) continue;
    }
    const type = typeOf(el);
    // File inputs are routinely CSS-hidden behind a styled drop-zone overlay
    // (Greenhouse, Lever, Workday all do this). They still need to be tracked
    // for attach AND for clear-on-Re-open-Review — so skip the visibility
    // filter for them.
    if (type !== 'file' && !isVisible(el as HTMLElement)) continue;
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
      fields.push({ selector: `[name="${cssEscape(name)}"]`, label: groupLabel(el), name, type, options, required: group.some((g) => g.required) });
      continue;
    }
    const label = labelFor(el);
    const semanticName = name || el.id;
    // Skip orphan inputs with NO label AND NO name/id — these come from custom
    // widgets (search comboboxes, hidden helper inputs, intl-tel-input shims)
    // that we can't display in the Review screen, can't ask Claude about
    // meaningfully, and shouldn't fill blindly.
    if (!label && !semanticName) continue;
    const f: typeof fields[number] = {
      selector: sel(el), label, name: semanticName, type,
      required: (el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true',
    };
    if (type === 'select') {
      f.options = Array.from((el as HTMLSelectElement).options).map((o) => ({ value: o.value, label: o.text.trim() }));
    }
    fields.push(f);
  }

  return { url: location.href, fields, fileInputs };
}
