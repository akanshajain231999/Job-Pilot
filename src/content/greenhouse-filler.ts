import type { ValueMap, FillReport, CanonicalField } from '../shared/types';

// Self-contained: all helpers are nested so that chrome.scripting.executeScript
// can serialize the function and run it correctly in the target page context.
export function fillGreenhouse(map: ValueMap, doc: Document = document): FillReport {
  type LabelMatcher = { field: CanonicalField; patterns: RegExp[] };

  const MATCHERS: LabelMatcher[] = [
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
    for (const m of MATCHERS) {
      if (m.patterns.some(p => p.test(text))) return m.field;
    }
    return null;
  }

  function getLabelText(el: Element): string {
    if (el.id) {
      const lbl = doc.querySelector(`label[for="${el.id}"]`);
      if (lbl?.textContent) return lbl.textContent.trim();
    }
    const parentLabel = el.closest('label');
    if (parentLabel?.textContent) return parentLabel.textContent.trim();
    return '';
  }

  function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): boolean {
    if (el.tagName === 'SELECT') {
      const sel = el as HTMLSelectElement;
      const opt = Array.from(sel.options).find(o => o.value === value || o.textContent?.trim() === value);
      if (!opt) return false;
      sel.value = opt.value;
      return true;
    }
    el.value = value;
    return true;
  }

  function dispatchEvents(el: Element): void {
    const win = doc.defaultView ?? window;
    el.dispatchEvent(new win.Event('input', { bubbles: true }));
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
  }

  function findApplicationForm(): Element | null {
    const legacy = doc.querySelector('#application_form, form[action*="apply"]');
    if (legacy) return legacy;
    const ghLegacyInput = doc.querySelector('input[name^="job_application["]');
    if (ghLegacyInput?.closest('form')) return ghLegacyInput.closest('form');
    // New Greenhouse: pick the form containing a first-name or email input.
    for (const f of doc.querySelectorAll('form')) {
      const hasFirst = f.querySelector('input[name="first_name"], input[id="first_name"]');
      const hasEmail = f.querySelector('input[type="email"], input[name="email"], input[id="email"]');
      if (hasFirst || hasEmail) return f;
    }
    return doc.querySelector('form');
  }

  const filled: FillReport['filled'] = [];
  const skipped: FillReport['skipped'] = [];
  const needsUserAttention: FillReport['needsUserAttention'] = [];

  const form = findApplicationForm();
  if (!form) return { filled, skipped, needsUserAttention };

  const fields = form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    'input, textarea, select'
  );

  for (const el of fields) {
    const tag = el.tagName;
    const type = (el as HTMLInputElement).type;
    if (tag === 'INPUT' && type === 'hidden') continue;
    if (tag === 'INPUT' && type === 'submit') continue;
    if (tag === 'INPUT' && type === 'file') {
      skipped.push({ field: 'resumeFile', reason: 'requires_upload' });
      continue;
    }

    const label = getLabelText(el);
    const canonical = matchCanonical(label) ?? matchCanonical(el.name) ?? matchCanonical(el.id);

    if (canonical && map[canonical] !== undefined) {
      const value = map[canonical]!;
      if (setValue(el, value)) {
        dispatchEvents(el);
        filled.push({ field: canonical, value });
      } else {
        skipped.push({ field: canonical, reason: 'unsupported_type' });
      }
      continue;
    }

    if (canonical && map[canonical] === undefined) {
      skipped.push({ field: canonical, reason: 'no_match' });
      continue;
    }

    if (el.hasAttribute('required') || el.getAttribute('aria-required') === 'true') {
      needsUserAttention.push({ field: el.id || el.name || '(unnamed)', label });
    }
  }

  return { filled, skipped, needsUserAttention };
}
