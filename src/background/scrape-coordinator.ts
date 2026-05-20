import type { JobPosting } from '../shared/types';
import { extractJD } from '../content/jd-extractor';

export async function scrapeActiveTab(): Promise<JobPosting | null> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) return null;
  if (!/^https?:/.test(tab.url)) return null;

  const results = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractJD,
  });
  const jdText = (results[0]?.result as string) ?? '';
  return {
    url: tab.url,
    title: tab.title ?? '',
    jdText,
    scrapedAt: new Date().toISOString(),
  };
}
