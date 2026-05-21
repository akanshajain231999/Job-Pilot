import type { FormSchema, FormFieldSchema } from '../shared/types';

export function extractFormSchema(doc: Document = document): FormSchema {
  // Self-contained for chrome.scripting.executeScript serialization.

  function getLabelText(el: Element): string {
    if (el.id) {
      const lbl = doc.querySelector(`label[for="${el.id}"]`);
      if (lbl?.textContent) return lbl.textContent.trim();
    }
    const parentLabel = el.closest('label');
    if (parentLabel?.textContent) return parentLabel.textContent.replace(el.textContent ?? '', '').trim();
    const legend = el.closest('fieldset')?.querySelector('legend');
    if (legend?.textContent) return legend.textContent.trim();
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) return ariaLabel.trim();
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const ref = doc.getElementById(labelledBy);
      if (ref?.textContent) return ref.textContent.trim();
    }
    return '';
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

  function classifyInputType(el: HTMLInputElement): FormFieldSchema['type'] {
    switch (el.type) {
      case 'text': case 'search': return 'text';
      case 'email': return 'email';
      case 'tel': return 'tel';
      case 'url': return 'url';
      case 'number': return 'number';
      case 'date': case 'datetime-local': case 'month': case 'week': return 'date';
      case 'file': return 'file';
      default: return 'unknown';
    }
  }

  const schema: FormSchema = [];
  const form = findApplicationForm();
  if (!form) return schema;

  const handledRadioGroups = new Set<string>();
  const fields = Array.from(form.querySelectorAll<HTMLElement>('input, textarea, select'));

  fields.forEach((el, index) => {
    const tag = el.tagName;
    const inputType = (el as HTMLInputElement).type;

    if (tag === 'INPUT' && (inputType === 'hidden' || inputType === 'submit' || inputType === 'button')) return;

    if (tag === 'INPUT' && inputType === 'radio') {
      const name = (el as HTMLInputElement).name;
      if (handledRadioGroups.has(name)) return;
      handledRadioGroups.add(name);
      const groupEls = Array.from(form.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${name}"]`));
      const options = groupEls.map(r => {
        const lbl = r.closest('label')?.textContent?.replace(r.textContent ?? '', '').trim()
          ?? doc.querySelector(`label[for="${r.id}"]`)?.textContent?.trim()
          ?? r.value;
        return (lbl ?? '').trim();
      }).filter(Boolean);
      const groupLabel = el.closest('fieldset')?.querySelector('legend')?.textContent?.trim() ?? '';
      const required = groupEls.some(r => r.hasAttribute('required') || r.getAttribute('aria-required') === 'true');
      schema.push({
        fieldId: name || `apr-field-${index}`,
        label: groupLabel,
        type: 'radio',
        options,
        required,
      });
      return;
    }

    const fieldId = el.id || (el as HTMLInputElement).name || `apr-field-${index}`;
    const label = getLabelText(el);
    const required = el.hasAttribute('required') || el.getAttribute('aria-required') === 'true';

    if (tag === 'TEXTAREA') {
      schema.push({ fieldId, label, type: 'textarea', required });
      return;
    }

    if (tag === 'SELECT') {
      const options = Array.from((el as HTMLSelectElement).options)
        .map(o => o.textContent?.trim() ?? o.value)
        .filter(Boolean);
      schema.push({ fieldId, label, type: 'select', options, required });
      return;
    }

    if (tag === 'INPUT') {
      const t = classifyInputType(el as HTMLInputElement);
      if (inputType === 'checkbox') {
        schema.push({ fieldId, label, type: 'checkbox', required });
        return;
      }
      schema.push({ fieldId, label, type: t, required });
      return;
    }
  });

  return schema;
}
