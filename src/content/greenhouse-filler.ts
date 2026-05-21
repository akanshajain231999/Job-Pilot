import type { ValueMap, FillReport, CanonicalField } from '../shared/types';

export type FillGreenhouseArgs = {
  canonical: ValueMap;
  byFieldId: Record<string, string>;
  acknowledgedSkips: string[];
};

export function fillGreenhouse(args: FillGreenhouseArgs, doc: Document = document): FillReport {
  // Self-contained: all helpers nested so chrome.scripting.executeScript can serialize.
  const MATCHERS: { field: CanonicalField; patterns: RegExp[] }[] = [
    { field: 'firstName',          patterns: [/first[\s_-]?name/i] },
    { field: 'lastName',           patterns: [/last[\s_-]?name|surname/i] },
    { field: 'preferredFirstName', patterns: [/preferred[\s_-]?(first[\s_-]?)?name/i] },
    { field: 'email',              patterns: [/e-?mail/i] },
    { field: 'phone',              patterns: [/phone|mobile/i] },
    { field: 'city',               patterns: [/^city$|current city/i] },
    { field: 'state',              patterns: [/^state$|province|region/i] },
    { field: 'country',            patterns: [/country/i] },
    { field: 'linkedinUrl',        patterns: [/linked.?in/i] },
    { field: 'githubUrl',          patterns: [/github/i] },
    { field: 'portfolioUrl',       patterns: [/portfolio|website|personal site/i] },
    { field: 'workAuthorized',     patterns: [/authori[sz]ed to work/i] },
    { field: 'requiresSponsorship',patterns: [/require.*sponsor/i] },
    { field: 'howDidYouHear',      patterns: [/how did you hear/i] },
    { field: 'eeoGender',          patterns: [/^gender/i] },
    { field: 'eeoRace',            patterns: [/race|ethnicity/i] },
    { field: 'eeoVeteran',         patterns: [/veteran/i] },
    { field: 'eeoDisability',      patterns: [/disab/i] },
    { field: 'coverLetterText',    patterns: [/cover letter/i] },
  ];

  function matchCanonical(text: string): CanonicalField | null {
    if (!text) return null;
    for (const m of MATCHERS) if (m.patterns.some(p => p.test(text))) return m.field;
    return null;
  }

  function getLabelText(el: Element): string {
    if (el.id) {
      const lbl = doc.querySelector(`label[for="${el.id}"]`);
      if (lbl?.textContent) return lbl.textContent.trim();
    }
    const parentLabel = el.closest('label');
    if (parentLabel?.textContent) return parentLabel.textContent.trim();
    const legend = el.closest('fieldset')?.querySelector('legend');
    if (legend?.textContent) return legend.textContent.trim();
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) return ariaLabel.trim();
    return '';
  }

  function fieldIdOf(el: HTMLElement, index: number): string {
    return el.id || (el as HTMLInputElement).name || `apr-field-${index}`;
  }

  function setText(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    el.value = value;
  }

  function setSelect(el: HTMLSelectElement, value: string): boolean {
    const opt = Array.from(el.options).find(
      o => o.value === value
        || o.textContent?.trim().toLowerCase() === value.toLowerCase()
        || o.value.toLowerCase() === value.toLowerCase(),
    );
    if (!opt) return false;
    el.value = opt.value;
    return true;
  }

  function setRadioGroup(name: string, value: string): boolean {
    const radios = Array.from(doc.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`));
    for (const r of radios) {
      const lbl = r.closest('label')?.textContent?.trim()
        ?? doc.querySelector(`label[for="${r.id}"]`)?.textContent?.trim()
        ?? r.value;
      if ((lbl ?? '').toLowerCase() === value.toLowerCase() || r.value.toLowerCase() === value.toLowerCase()) {
        r.checked = true;
        r.dispatchEvent(new (doc.defaultView ?? window).Event('input', { bubbles: true }));
        r.dispatchEvent(new (doc.defaultView ?? window).Event('change', { bubbles: true }));
        return true;
      }
    }
    return false;
  }

  function dispatchEvents(el: Element): void {
    const win = doc.defaultView ?? window;
    el.dispatchEvent(new win.Event('input', { bubbles: true }));
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
  }

  function findApplicationForm(): Element | null {
    const legacy = doc.querySelector('#application_form, form[action*="apply"]');
    if (legacy) return legacy;
    const modern = doc.querySelector('#application-form, .application--form');
    if (modern) return modern.closest('form') ?? modern;
    const ghLegacyInput = doc.querySelector('input[name^="job_application["]');
    if (ghLegacyInput?.closest('form')) return ghLegacyInput.closest('form');
    const firstNameInput = doc.querySelector('input[id="first_name"], input[autocomplete="given-name"]');
    if (firstNameInput?.closest('form')) return firstNameInput.closest('form');
    for (const f of doc.querySelectorAll('form')) {
      const hasFirst = f.querySelector('input[name="first_name"], input[id="first_name"]');
      const hasEmail = f.querySelector('input[type="email"], input[name="email"], input[id="email"]');
      if (hasFirst || hasEmail) return f;
    }
    return doc.querySelector('form');
  }

  const filled: FillReport['filled'] = [];
  const failed: FillReport['failed'] = [];
  const acknowledgedSkipped: FillReport['acknowledgedSkipped'] = [];

  const form = findApplicationForm();
  if (!form) return { filled, failed, acknowledgedSkipped };

  const handledRadioGroups = new Set<string>();
  const fields = Array.from(form.querySelectorAll<HTMLElement>('input, textarea, select'));

  fields.forEach((el, index) => {
    const tag = el.tagName;
    const type = (el as HTMLInputElement).type;
    if (tag === 'INPUT' && (type === 'hidden' || type === 'submit' || type === 'button')) return;

    const fieldId = fieldIdOf(el, index);
    const label = getLabelText(el);

    if (tag === 'INPUT' && type === 'file') {
      if (args.acknowledgedSkips.includes(fieldId)) {
        acknowledgedSkipped.push({ fieldId, label, reason: 'requires_upload' });
      }
      return;
    }

    if (tag === 'INPUT' && type === 'radio') {
      const name = (el as HTMLInputElement).name;
      if (handledRadioGroups.has(name)) return;
      handledRadioGroups.add(name);
      const groupFieldId = name || fieldId;
      const llmAns = args.byFieldId[groupFieldId];
      if (llmAns !== undefined) {
        if (setRadioGroup(name, llmAns)) {
          filled.push({ fieldId: groupFieldId, label, value: llmAns, source: 'llm' });
        } else {
          failed.push({ fieldId: groupFieldId, label, reason: 'option_not_found' });
        }
      }
      return;
    }

    if (tag === 'INPUT' && type === 'checkbox') {
      // Skip in v1.1; LLM-answerer marks these as unknown_type upstream.
      return;
    }

    // LLM-by-fieldId path takes priority (explicit override beats canonical inference).
    const llmAns = args.byFieldId[fieldId];
    if (llmAns !== undefined) {
      if (tag === 'SELECT') {
        if (setSelect(el as HTMLSelectElement, llmAns)) {
          dispatchEvents(el);
          filled.push({ fieldId, label, value: llmAns, source: 'llm' });
        } else {
          failed.push({ fieldId, label, reason: 'option_not_found' });
        }
      } else {
        setText(el as HTMLInputElement | HTMLTextAreaElement, llmAns);
        dispatchEvents(el);
        filled.push({ fieldId, label, value: llmAns, source: 'llm' });
      }
      return;
    }

    // Canonical path second.
    const canonical = matchCanonical(label) ?? matchCanonical((el as HTMLInputElement).name) ?? matchCanonical(el.id);
    if (canonical && args.canonical[canonical] !== undefined) {
      const value = args.canonical[canonical]!;
      if (tag === 'SELECT') {
        if (setSelect(el as HTMLSelectElement, value)) {
          dispatchEvents(el);
          filled.push({ fieldId, label, value, source: 'canonical' });
        } else {
          failed.push({ fieldId, label, reason: 'option_not_found' });
        }
      } else {
        setText(el as HTMLInputElement | HTMLTextAreaElement, value);
        dispatchEvents(el);
        filled.push({ fieldId, label, value, source: 'canonical' });
      }
      return;
    }
  });

  return { filled, failed, acknowledgedSkipped };
}
