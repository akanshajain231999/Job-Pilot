// Self-contained: injected via executeScript({ func: detectForm }). No imports.
// Heuristic: a page is an application form if it has a <form> containing a file
// input or an email/name field, or an "apply" affordance near a form.

export function detectForm(): { isApplicationForm: boolean; formCount: number } {
  const forms = Array.from(document.querySelectorAll('form'));
  const looksLikeApply = (form: Element): boolean => {
    if (form.querySelector('input[type="file"]')) return true;
    if (form.querySelector('input[type="email"], [name*="email" i], [id*="email" i]')) return true;
    if (form.querySelector('[name*="first_name" i], [id*="first_name" i], [autocomplete="given-name"]')) return true;
    return false;
  };
  const applyForms = forms.filter(looksLikeApply);
  const headingHints = /apply|application|submit your/i.test(document.body?.innerText?.slice(0, 2000) || '');
  return {
    isApplicationForm: applyForms.length > 0 || (forms.length > 0 && headingHints),
    formCount: applyForms.length || forms.length,
  };
}
