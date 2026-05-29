// Self-contained: injected via executeScript({ func: readForm }). No imports.
// Walks the application form's controls into a FormSchema. Radio/checkbox groups
// collapse to one entry per name. File inputs are split out for the attach step.
// Hidden/submit/button/reset/image inputs are skipped entirely so CSRF tokens
// and UI controls never appear in the fillable schema.
// The return type mirrors src/shared/form-types.ts (kept in sync by hand).

export async function readForm(): Promise<{
  url: string;
  fields: { selector: string; label: string; name: string; type: string; options?: { value: string; label: string }[]; required: boolean }[];
  fileInputs: { selector: string; label: string; accept: string }[];
}> {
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
  // Standard form controls PLUS anything ARIA-tagged as a combobox / listbox-
  // popup — covers button-driven dropdowns (e.g., Race), Downshift's
  // <div role="combobox">, etc., which we'd otherwise miss entirely. Pure
  // dedupe via Set so the same element isn't pushed twice when it's both
  // <input> AND role="combobox".
  const seenEls = new Set<Element>();
  const controls: HTMLElement[] = [];
  for (const el of root.querySelectorAll('input, select, textarea, [role="combobox"], [aria-haspopup="listbox"]')) {
    if (!seenEls.has(el)) { seenEls.add(el); controls.push(el as HTMLElement); }
  }

  const fields: Awaited<ReturnType<typeof readForm>>['fields'] = [];
  const fileInputs: Awaited<ReturnType<typeof readForm>>['fileInputs'] = [];
  const seenRadioName = new Set<string>();
  const SKIP_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

  // Many modern apply pages render dropdowns as a styled <input> backed by
  // a React-rendered popup of options (react-select, Downshift, MUI Autocomplete).
  // The <input> has combobox ARIA but isn't a <select>, so without this hint
  // we'd capture it as type 'text' with no options — Claude then gives a free
  // text answer that the form rejects ("No options" hint on Greenhouse).
  function isCombobox(el: HTMLElement): boolean {
    const role = el.getAttribute('role');
    const haspopup = el.getAttribute('aria-haspopup');
    const auto = el.getAttribute('aria-autocomplete');
    return role === 'combobox' || haspopup === 'listbox' || auto === 'list' || auto === 'both';
  }

  // Try to find the options for a combobox input. Tries: aria-controls ->
  // listbox id; nearby [role="listbox"] descendant of an ancestor; an associated
  // hidden <select> in the same container. Returns null if nothing usable found
  // (e.g., react-select that only renders options into a portal on open).
  function findComboboxOptions(input: HTMLElement): { value: string; label: string }[] | null {
    function fromListbox(lb: HTMLElement): { value: string; label: string }[] {
      const items = Array.from(lb.querySelectorAll<HTMLElement>('[role="option"]'));
      const nodes = items.length ? items
        : Array.from(lb.querySelectorAll<HTMLElement>(':scope > li, :scope > button'));
      return nodes
        .map((o) => ({
          value: o.getAttribute('data-value') || o.getAttribute('value') || (o.textContent || '').trim(),
          label: (o.textContent || '').trim(),
        }))
        .filter((o) => o.label.length > 0);
    }
    // 1. aria-controls -> listbox id
    const controls = input.getAttribute('aria-controls');
    if (controls) {
      const lb = document.getElementById(controls);
      if (lb) {
        const opts = fromListbox(lb);
        if (opts.length) return opts;
      }
    }
    // 2. nearby listbox descendant
    let parent: HTMLElement | null = input.parentElement;
    for (let d = 0; parent && d < 5; d++, parent = parent.parentElement) {
      const lb = parent.querySelector<HTMLElement>('[role="listbox"]');
      if (lb) {
        const opts = fromListbox(lb);
        if (opts.length) return opts;
      }
    }
    // 3. associated hidden <select> in the same component wrapper
    parent = input.parentElement;
    for (let d = 0; parent && d < 5; d++, parent = parent.parentElement) {
      const sel = parent.querySelector<HTMLSelectElement>('select');
      if (sel && sel !== input) {
        return Array.from(sel.options)
          .map((o) => ({ value: o.value, label: o.text.trim() }))
          .filter((o) => o.label.length > 0);
      }
    }
    return null;
  }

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
    // Re-tag combobox-style <input>s as 'select' so the mapper constrains the
    // answer to actual options. If we can find options at read time, great;
    // if not (react-select portal pattern), the field carries options: [] so
    // coerceOption rejects any AI guess and the field stays blank for manual.
    let finalType: typeof fields[number]['type'] = type;
    let finalOptions: { value: string; label: string }[] | undefined;
    if (type === 'select') {
      finalOptions = Array.from((el as HTMLSelectElement).options).map((o) => ({ value: o.value, label: o.text.trim() }));
    } else if (isCombobox(el as HTMLElement)) {
      // Any element ARIA-tagged as a combobox (including a <button> or <div>)
      // is treated as a dropdown — covers button-driven race/country selectors
      // and Downshift's div-based combobox. Static option discovery first;
      // interactive scrape happens in the second pass below.
      finalType = 'select';
      finalOptions = findComboboxOptions(el as HTMLElement) ?? [];
    }
    const f: typeof fields[number] = {
      selector: sel(el), label, name: semanticName, type: finalType,
      required: (el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true',
    };
    if (finalOptions !== undefined) f.options = finalOptions;
    fields.push(f);
  }

  // Second pass: for combobox fields where static option discovery returned
  // nothing (react-select with portal-rendered popup), open the dropdown by
  // dispatching mousedown on the wrapper, poll for a NEW [role="listbox"] to
  // appear (so we don't pick up a leftover listbox from the prior iteration),
  // scrape options, then close. Each pass also waits until the listbox is
  // confirmed closed before moving to the next field.
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  async function waitForNewListbox(seen: Set<Element>, timeoutMs: number): Promise<HTMLElement | null> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      for (const lb of Array.from(document.querySelectorAll<HTMLElement>('[role="listbox"]'))) {
        if (seen.has(lb)) continue;
        if (lb.getClientRects().length > 0 && lb.querySelector('[role="option"]')) return lb;
      }
      await sleep(30);
    }
    return null;
  }
  async function waitForListboxClosed(lb: HTMLElement | null, timeoutMs: number): Promise<void> {
    if (!lb) return;
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (!lb.isConnected || lb.getClientRects().length === 0) return;
      await sleep(20);
    }
  }
  function closeAnyOpenListbox(input: HTMLElement): void {
    // Multi-strategy: Escape at document level (react-select listens there for
    // portal-rendered popups), Escape on the input, mousedown on body, blur.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    (input as HTMLInputElement).blur?.();
  }
  // Multi-strategy open — same logic as the fill-side openComboboxAndGetListbox.
  async function openAndScrape(input: HTMLElement): Promise<HTMLElement | null> {
    const seen = new Set<Element>(document.querySelectorAll('[role="listbox"]'));
    const findNew = (): HTMLElement | null => {
      for (const lb of Array.from(document.querySelectorAll<HTMLElement>('[role="listbox"]'))) {
        if (seen.has(lb)) continue;
        if (lb.getClientRects().length > 0 && lb.querySelector('[role="option"]')) return lb;
      }
      return null;
    };
    const wait = async (ms: number): Promise<HTMLElement | null> => {
      const start = Date.now();
      while (Date.now() - start < ms) {
        const lb = findNew();
        if (lb) return lb;
        await sleep(30);
      }
      return null;
    };
    (input as HTMLInputElement).focus();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));
    let lb = await wait(220);
    if (lb) return lb;
    input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    input.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    (input as HTMLInputElement).click?.();
    lb = await wait(220);
    if (lb) return lb;
    let p: HTMLElement | null = input.parentElement;
    for (let depth = 0; p && depth < 4; depth++, p = p.parentElement) {
      p.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
      lb = await wait(180);
      if (lb) return lb;
    }
    return null;
  }

  for (const f of fields) {
    if (f.type !== 'select' || (f.options?.length ?? 0) > 0) continue;
    const input = document.querySelector<HTMLElement>(f.selector);
    if (!input) continue;
    let lb: HTMLElement | null = null;
    try {
      lb = await openAndScrape(input);
      if (lb) {
        const items = Array.from(lb.querySelectorAll<HTMLElement>('[role="option"]'));
        const opts = items
          .map((o) => ({
            value: o.getAttribute('data-value') || o.getAttribute('value') || (o.textContent || '').trim(),
            label: (o.textContent || '').trim(),
          }))
          .filter((o) => o.label.length > 0);
        if (opts.length) f.options = opts;
      }
    } finally {
      closeAnyOpenListbox(input);
      await waitForListboxClosed(lb, 300);
    }
  }

  return { url: location.href, fields, fileInputs };
}
