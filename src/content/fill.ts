// Self-contained: injected via executeScript({ func: fillFields, args: [valueMap] }).
// No imports. Writes values into fields and dispatches input/change so framework
// listeners (React/Vue) register the change. Blank entries are skipped (sensitive
// or no-answer). Returns a FieldResult[] (shape mirrors src/shared/form-types.ts).

export async function fillFields(
  valueMap: Record<string, { value: string; flagged?: 'review' | 'sensitive' }>,
  // Optional: selectors in the order the user sees the questions on the page.
  // When provided, fillFields walks the form top-to-bottom instead of using
  // whatever insertion order Object.entries(valueMap) happens to produce
  // (which mixes canonical fills with AI-answered fills from Claude's response
  // order — visually jumping around the form). Backward compatible.
  orderedSelectors?: string[],
  // Optional fallback hints: selector -> { label, name }. Used when the
  // primary CSS selector fails (e.g., React re-rendered between read and fill,
  // shifting an nth-of-type chain). Re-finds the control by `name` attribute
  // first, then by visible label text. Generic; no site-specific hacks.
  selectorHints?: Record<string, { label?: string; name?: string }>,
):
  Promise<{ selector: string; label: string; status: 'filled' | 'skipped' | 'failed'; reason?: string }[]> {

  const results: { selector: string; label: string; status: 'filled' | 'skipped' | 'failed'; reason?: string }[] = [];
  const setNative = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value); else (el as any).value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  // React Select / Downshift / MUI Autocomplete — the visible field is
  // <input role="combobox">. Setting input.value does nothing (React state is
  // the source of truth). The reliable mechanism is the same one a human uses:
  // click the wrapper to open the popup, click the matching option.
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
  // ARIA-based detection — works for <input>, <button>, <div> etc. so we
  // catch button-driven dropdowns (some race/country selectors) and
  // Downshift's div-based combobox, not just <input role="combobox">.
  function isComboboxElement(el: HTMLElement): boolean {
    const role = el.getAttribute('role');
    const haspopup = el.getAttribute('aria-haspopup');
    const auto = el.getAttribute('aria-autocomplete');
    return role === 'combobox' || haspopup === 'listbox' || auto === 'list' || auto === 'both';
  }
  // Multi-strategy open: react-select listens for mousedown on its CONTROL
  // div, not the input. If input.closest('[role="combobox"]') returns the
  // input itself (common), dispatching there opens nothing. Try ArrowDown
  // first (ARIA-standard, works for most React combobox libs), then click
  // the input, then walk up parents dispatching mousedown — return whichever
  // succeeds in opening a new listbox.
  async function openComboboxAndGetListbox(input: HTMLElement): Promise<HTMLElement | null> {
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
    // 1. ArrowDown on focused input — opens almost every WAI-ARIA combobox.
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', bubbles: true }));
    let lb = await wait(220);
    if (lb) return lb;
    // 2. Click + mousedown on the input directly.
    input.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    input.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    (input as HTMLInputElement).click?.();
    lb = await wait(220);
    if (lb) return lb;
    // 3. Walk up parents (react-select's control div is often 2–3 levels up).
    let p: HTMLElement | null = input.parentElement;
    for (let depth = 0; p && depth < 4; depth++, p = p.parentElement) {
      p.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
      lb = await wait(180);
      if (lb) return lb;
    }
    return null;
  }
  // Type-then-pick fallback for autocomplete inputs that only render their
  // listbox AFTER user input (Google Places, async-search comboboxes). Sets
  // the input value via the native setter so React's _valueTracker fires the
  // change correctly, waits for suggestions, clicks the matching one.
  //
  // Scans BOTH WAI-ARIA listboxes ([role="listbox"] > [role="option"]) AND
  // Google Places' .pac-container > .pac-item (which is the dominant location-
  // autocomplete widget on Greenhouse, Lever, Ashby, Workable, etc.). Places
  // does NOT use ARIA roles — its suggestions live in a fixed-position div
  // appended to <body>, so a [role="listbox"]-only scan never finds them.
  type AutoMatch = { option: HTMLElement; isPlaces: boolean };
  function findAutocompleteOption(
    seenAriaBoxes: Set<Element>,
    seenPacBoxes: Set<Element>,
    want: string,
  ): AutoMatch | null {
    const wantLower = want.toLowerCase();
    const pickClosest = (els: HTMLElement[]): HTMLElement => {
      return els.find((o) => (o.textContent ?? '').toLowerCase().includes(wantLower)) ?? els[0]!;
    };
    // 1. WAI-ARIA listboxes (react-select, Downshift, MUI Autocomplete, etc.)
    for (const lb of Array.from(document.querySelectorAll<HTMLElement>('[role="listbox"]'))) {
      if (seenAriaBoxes.has(lb)) continue;
      if (lb.getClientRects().length === 0) continue;
      const opts = Array.from(lb.querySelectorAll<HTMLElement>('[role="option"]'));
      if (opts.length) return { option: pickClosest(opts), isPlaces: false };
    }
    // 2. Google Places — .pac-container is appended to <body>, suggestions are
    //    .pac-item divs. Places listens for MOUSEDOWN on .pac-item with real
    //    clientX/clientY; click() alone won't commit. No ARIA roles at all.
    for (const pac of Array.from(document.querySelectorAll<HTMLElement>('.pac-container'))) {
      if (seenPacBoxes.has(pac)) continue;
      if (pac.getClientRects().length === 0) continue;
      const items = Array.from(pac.querySelectorAll<HTMLElement>('.pac-item'));
      if (items.length) return { option: pickClosest(items), isPlaces: true };
    }
    return null;
  }
  async function fillAutocomplete(input: HTMLElement, want: string): Promise<{ ok: boolean; reason?: string }> {
    if (input.tagName !== 'INPUT' && input.tagName !== 'TEXTAREA') return { ok: false, reason: 'not a typeable input' };
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      ?? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    const seenAriaBoxes = new Set<Element>(document.querySelectorAll('[role="listbox"]'));
    const seenPacBoxes = new Set<Element>(document.querySelectorAll('.pac-container'));
    (input as HTMLInputElement).focus();
    // Some libraries (Places included) require a real key path. Set the value,
    // then dispatch keydown+input+keyup so framework state listeners see input
    // as keystroke-driven, not paste-driven.
    if (setter) setter.call(input, want); else (input as HTMLInputElement).value = want;
    input.dispatchEvent(new KeyboardEvent('keydown', { key: want.slice(-1), bubbles: true }));
    input.dispatchEvent(new InputEvent('input', { bubbles: true, data: want, inputType: 'insertText' }));
    input.dispatchEvent(new KeyboardEvent('keyup', { key: want.slice(-1), bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    // Wait for async results — Places typically 300-900ms, react-select usually
    // synchronous but allow generous headroom.
    const start = Date.now();
    while (Date.now() - start < 2500) {
      const match = findAutocompleteOption(seenAriaBoxes, seenPacBoxes, want);
      if (match) {
        const { option, isPlaces } = match;
        const rect = option.getBoundingClientRect();
        const init = {
          bubbles: true, cancelable: true, view: window, button: 0,
          clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
        };
        // Both react-select and Google Places commit on mousedown (Places
        // intentionally so the input doesn't blur first). Fire the full event
        // sequence with coordinates; for Places the mousedown is what counts.
        try { option.dispatchEvent(new PointerEvent('pointerdown', init)); } catch { /* older browsers */ }
        option.dispatchEvent(new MouseEvent('mousedown', init));
        try { option.dispatchEvent(new PointerEvent('pointerup', init)); } catch { /* older browsers */ }
        option.dispatchEvent(new MouseEvent('mouseup', init));
        try { option.click(); } catch { /* node may already be detached */ }
        if (!isPlaces) {
          // For ARIA combobox libs, Enter on the input commits the highlighted
          // option. Places ignores this (already committed via mousedown).
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
          input.dispatchEvent(new KeyboardEvent('keyup',   { key: 'Enter', code: 'Enter', bubbles: true }));
        }
        await sleep(150);
        return { ok: true };
      }
      await sleep(40);
    }
    return { ok: false, reason: 'no autocomplete suggestions appeared after typing' };
  }

  async function fillCombobox(input: HTMLElement, want: string): Promise<{ ok: boolean; reason?: string }> {
    const lb = await openComboboxAndGetListbox(input);
    if (!lb) {
      // Standard open didn't trigger a listbox — likely an autocomplete that
      // needs the user to type first. Fall through to type-then-pick.
      const typed = await fillAutocomplete(input, want);
      if (typed.ok) return typed;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      (input as HTMLInputElement).blur?.();
      return { ok: false, reason: 'combobox did not open and autocomplete fallback failed' };
    }
    const wantLower = want.toLowerCase().trim();
    const opts = Array.from(lb.querySelectorAll<HTMLElement>('[role="option"]'));
    const exact = opts.find((o) => (o.textContent ?? '').trim() === want || o.getAttribute('data-value') === want);
    const ci = exact ?? opts.find((o) => {
      const txt = (o.textContent ?? '').trim().toLowerCase();
      return txt === wantLower || o.getAttribute('data-value')?.toLowerCase() === wantLower;
    });
    const sub = ci ?? opts.find((o) => {
      const txt = (o.textContent ?? '').trim().toLowerCase();
      return txt.length >= 2 && (txt.includes(wantLower) || wantLower.includes(txt));
    });
    if (!sub) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      (input as HTMLInputElement).blur?.();
      await waitForListboxClosed(lb, 300);
      return { ok: false, reason: 'no matching option in dropdown' };
    }
    sub.click();
    await waitForListboxClosed(lb, 300);
    return { ok: true };
  }

  // Fallback finder: when the read-time selector misses (DOM shifted, React
  // re-render added/removed an intermediate wrapper), re-find the control by
  // its stable identifiers. Tries [name="..."] first (most reliable), then
  // walks every input/select/textarea/combobox in the form and matches by
  // visible label text. Returns [] if no match found.
  const cssEsc = (s: string): string => {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(s);
    return s.replace(/([^\w-])/g, '\\$1');
  };
  function findByLabel(labelText: string): HTMLElement[] {
    const want = labelText.trim().toLowerCase().replace(/\s*\*\s*$/, '');
    if (!want) return [];
    const labels = Array.from(document.querySelectorAll<HTMLLabelElement>('label'));
    for (const lab of labels) {
      const txt = (lab.textContent ?? '').trim().toLowerCase().replace(/\s*\*\s*$/, '');
      if (txt !== want) continue;
      const forId = lab.getAttribute('for');
      if (forId) {
        const el = document.getElementById(forId);
        if (el) return [el];
      }
      const inner = lab.querySelector<HTMLElement>('input, select, textarea, [role="combobox"]');
      if (inner) return [inner];
    }
    // aria-label match as last resort
    const ariaMatch = Array.from(
      document.querySelectorAll<HTMLElement>('input, select, textarea, [role="combobox"]'),
    ).find((el) => (el.getAttribute('aria-label') ?? '').trim().toLowerCase() === want);
    return ariaMatch ? [ariaMatch] : [];
  }
  function reFind(selector: string, hint?: { label?: string; name?: string }): HTMLElement[] {
    if (hint?.name) {
      const byName = Array.from(document.querySelectorAll<HTMLElement>(`[name="${cssEsc(hint.name)}"]`));
      if (byName.length) return byName;
    }
    if (hint?.label) return findByLabel(hint.label);
    return [];
  }

  // Walk in DOM order when we have it; otherwise fall back to map order.
  const entriesIter: [string, typeof valueMap[string]][] = orderedSelectors
    ? orderedSelectors.map((s) => [s, valueMap[s]] as const).filter((p): p is [string, typeof valueMap[string]] => p[1] !== undefined)
    : Object.entries(valueMap);
  for (const [selector, entry] of entriesIter) {
    const label = selector;
    if (entry.flagged === 'sensitive' || entry.value === '') { results.push({ selector, label, status: 'skipped', reason: entry.flagged ?? 'empty' }); continue; }
    try {
      let nodes = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
      if (!nodes.length) {
        // Stale selector — try the label/name fallback before giving up.
        nodes = reFind(selector, selectorHints?.[selector]);
      }
      if (!nodes.length) { results.push({ selector, label, status: 'failed', reason: 'not found' }); continue; }
      const first = nodes[0]! as HTMLInputElement;
      const type = (first.getAttribute('type') || first.tagName).toLowerCase();

      if (type === 'radio') {
        const match = (nodes as HTMLInputElement[]).find((n) => n.value === entry.value);
        if (!match) { results.push({ selector, label, status: 'failed', reason: 'no option' }); continue; }
        match.checked = true; match.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (type === 'checkbox') {
        first.checked = /^(true|yes|on|1)$/i.test(entry.value); first.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (isComboboxElement(first)) {
        const r = await fillCombobox(first, entry.value);
        if (!r.ok) { results.push({ selector, label, status: 'failed', reason: r.reason }); continue; }
      } else {
        setNative(first as any, entry.value);
      }
      results.push({ selector, label, status: 'filled' });
    } catch (e) {
      results.push({ selector, label, status: 'failed', reason: String((e as Error)?.message ?? e) });
    }
  }
  return results;
}

// Self-contained: injected via executeScript({ func: clearFields, args: [{ fieldSelectors, fileSelectors }] }).
// Empties every field we previously knew about (text/textarea, radios, checkboxes,
// selects) and clears file inputs. Used when the user clicks "Re-open review" on
// the Report screen so they can re-fill cleanly without leftover values from the
// prior pass.
export function clearFields(arg: { fieldSelectors: string[]; fileSelectors: string[] }):
  { selector: string; status: 'cleared' | 'failed' }[] {
  const results: { selector: string; status: 'cleared' | 'failed' }[] = [];
  const setNative = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value); else (el as any).value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  for (const sel of arg.fieldSelectors) {
    try {
      const nodes = Array.from(document.querySelectorAll(sel)) as HTMLElement[];
      if (!nodes.length) { results.push({ selector: sel, status: 'failed' }); continue; }
      const first = nodes[0]! as HTMLInputElement;
      const type = (first.getAttribute('type') || first.tagName).toLowerCase();
      if (type === 'radio') {
        for (const n of nodes as HTMLInputElement[]) { n.checked = false; n.dispatchEvent(new Event('change', { bubbles: true })); }
      } else if (type === 'checkbox') {
        first.checked = false; first.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        setNative(first as any, '');
      }
      results.push({ selector: sel, status: 'cleared' });
    } catch {
      results.push({ selector: sel, status: 'failed' });
    }
  }

  // For React-controlled file widgets (Greenhouse, Lever, Workday) the visible
  // "resume.pdf ✕" chip is rendered from React state, not from input.files.
  // Setting input.files = new DataTransfer().files clears the DOM input but
  // leaves the chip on screen because React doesn't see the change event for
  // file inputs as authoritative. The reliable mechanism is to find the × /
  // remove button their UI exposes and click it — that's the affordance their
  // own state listens to.
  function findRemoveButtonNear(input: HTMLElement): HTMLElement | null {
    let parent: HTMLElement | null = input.parentElement;
    for (let d = 0; parent && d < 6; d++, parent = parent.parentElement) {
      const candidates = parent.querySelectorAll<HTMLElement>('button, [role="button"], a[href="#"]');
      for (const c of candidates) {
        const text = (c.textContent || '').trim();
        const cls = (typeof c.className === 'string' ? c.className : '').toLowerCase();
        const aria = (c.getAttribute('aria-label') || '').toLowerCase();
        const title = (c.getAttribute('title') || '').toLowerCase();
        const data = (c.getAttribute('data-action') || '').toLowerCase();
        // ASCII x/X, multiplication sign ×, en-dash —, or a label/class
        // mentioning remove / delete / clear / close / detach / unattach.
        if (/^[×xX×✕✖]$/.test(text)) return c;
        if (/\b(remove|delete|clear|detach|unattach)\b/.test(`${aria} ${cls} ${title} ${data}`)) return c;
      }
    }
    return null;
  }

  for (const sel of arg.fileSelectors) {
    try {
      const input = document.querySelector(sel) as HTMLInputElement | null;
      if (!input) { results.push({ selector: sel, status: 'failed' }); continue; }
      // 1. Click the React-controlled remove affordance if present.
      const removeBtn = findRemoveButtonNear(input);
      if (removeBtn) removeBtn.click();
      // 2. Also clear input.files for non-React forms / belt-and-suspenders.
      try {
        const dt = new DataTransfer();
        input.files = dt.files;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } catch { /* input may have been removed by the click above */ }
      results.push({ selector: sel, status: 'cleared' });
    } catch {
      results.push({ selector: sel, status: 'failed' });
    }
  }
  return results;
}
