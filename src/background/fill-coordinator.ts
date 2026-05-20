import type { ValueMap, FillReport } from '../shared/types';
import { fillGreenhouse } from '../content/greenhouse-filler';

export async function probeForGreenhouseForm(tabId: number): Promise<boolean> {
  const probe = () => {
    return Boolean(
      document.querySelector('#application_form') ||
      document.querySelector('form[action*="apply"]') ||
      document.querySelector('input[name^="job_application["]')
    );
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
