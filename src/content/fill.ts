// Self-contained: injected via executeScript({ func: fillFields, args: [valueMap] }).
// No imports. Writes values into fields and dispatches input/change so framework
// listeners (React/Vue) register the change. Blank entries are skipped (sensitive
// or no-answer). Returns a FieldResult[] (shape mirrors src/shared/form-types.ts).

export function fillFields(valueMap: Record<string, { value: string; flagged?: 'review' | 'sensitive' }>):
  { selector: string; label: string; status: 'filled' | 'skipped' | 'failed'; reason?: string }[] {

  const results: ReturnType<typeof fillFields> = [];
  const setNative = (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value); else (el as any).value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  for (const [selector, entry] of Object.entries(valueMap)) {
    const label = selector;
    if (entry.flagged === 'sensitive' || entry.value === '') { results.push({ selector, label, status: 'skipped', reason: entry.flagged ?? 'empty' }); continue; }
    try {
      const nodes = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
      if (!nodes.length) { results.push({ selector, label, status: 'failed', reason: 'not found' }); continue; }
      const first = nodes[0]! as HTMLInputElement;
      const type = (first.getAttribute('type') || first.tagName).toLowerCase();

      if (type === 'radio') {
        const match = (nodes as HTMLInputElement[]).find((n) => n.value === entry.value);
        if (!match) { results.push({ selector, label, status: 'failed', reason: 'no option' }); continue; }
        match.checked = true; match.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (type === 'checkbox') {
        first.checked = /^(true|yes|on|1)$/i.test(entry.value); first.dispatchEvent(new Event('change', { bubbles: true }));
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
