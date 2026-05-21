import type { ValueMap, FillReport } from '../shared/types';
import { fillGreenhouse } from '../content/greenhouse-filler';

export async function probeForGreenhouseForm(tabId: number): Promise<boolean> {
  const probe = () => {
    // Legacy Greenhouse
    if (document.querySelector('#application_form')) return true;
    if (document.querySelector('form[action*="apply"]')) return true;
    if (document.querySelector('input[name^="job_application["]')) return true;
    // New Greenhouse (2025+) — find a form with a first-name or email input
    for (const form of document.querySelectorAll('form')) {
      const hasFirst = form.querySelector('input[name="first_name"], input[id="first_name"]');
      const hasEmail = form.querySelector('input[type="email"], input[name="email"], input[id="email"]');
      if (hasFirst || hasEmail) return true;
    }
    // Page mentions "Apply for this job" near a form
    if (document.querySelector('form') &&
        Array.from(document.querySelectorAll('h1,h2,h3,h4'))
          .some(h => /apply for this job/i.test(h.textContent ?? ''))) {
      return true;
    }
    return false;
  };
  const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: probe });
  return Boolean(result?.result);
}

export async function fillActiveTab(valueMap: ValueMap): Promise<FillReport | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return null;
  const [result] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: fillGreenhouse,
    args: [valueMap],
  });
  return (result?.result as FillReport) ?? null;
}
