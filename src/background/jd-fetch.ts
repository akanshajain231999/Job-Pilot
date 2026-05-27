// Fetch a job posting's title + description text from a pasted URL, using the
// public JSON APIs of supported ATS (Greenhouse, Lever). Runs in the service
// worker so host_permissions bypass CORS. Unrecognized URLs throw, and the UI
// falls back to manual paste. (General page scraping is SP4 scope; this is the
// reliable, API-backed subset pulled forward.)

import { createLogger } from '../shared/logger';
import type { FetchedJd } from '../shared/types';

const log = createLogger('jd');

type ApiTarget = { kind: 'greenhouse' | 'lever'; url: string };

// Map a public posting URL to its JSON API endpoint.
function detect(rawUrl: string): ApiTarget | null {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return null; }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);

  // Greenhouse: job-boards.greenhouse.io/{board}/jobs/{id}, boards.greenhouse.io/{board}/jobs/{id},
  // or an embed form boards.greenhouse.io/embed/job_app?for={board}&token={id}.
  if (host.endsWith('greenhouse.io')) {
    const jobsIdx = parts.indexOf('jobs');
    if (jobsIdx >= 1 && parts[jobsIdx + 1]) {
      const board = parts[jobsIdx - 1];
      const id = parts[jobsIdx + 1];
      return { kind: 'greenhouse', url: `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${id}?content=true` };
    }
    const board = u.searchParams.get('for');
    const id = u.searchParams.get('token') || u.searchParams.get('gh_jid');
    if (board && id) {
      return { kind: 'greenhouse', url: `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${id}?content=true` };
    }
  }

  // Lever: jobs.lever.co/{company}/{id}
  if (host.endsWith('lever.co') && parts.length >= 2) {
    return { kind: 'lever', url: `https://api.lever.co/v0/postings/${parts[0]}/${parts[1]}` };
  }

  return null;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    const v = ENTITIES[e.toLowerCase()];
    return v !== undefined ? v : m;
  });
}

// Convert (possibly entity-escaped) HTML to readable plain text. Greenhouse
// returns HTML with entities encoded, so we decode first to reveal real tags.
function htmlToText(html: string): string {
  if (!html) return '';
  let s = decodeEntities(html);
  s = s.replace(/<li[^>]*>/gi, '• ');
  s = s.replace(/<\/(p|div|li|ul|ol|h[1-6]|tr)>/gi, '\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeEntities(s); // any entities that were inside the markup
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ').trim();
}

export async function fetchJobDescription(rawUrl: string): Promise<FetchedJd> {
  const target = detect(rawUrl);
  if (!target) {
    throw new Error("Couldn't recognize this job board — only Greenhouse and Lever URLs auto-fill for now. Paste the JD manually.");
  }
  log.debug('fetching', target);
  const res = await fetch(target.url, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Job board returned ${res.status}. Paste the JD manually.`);
  const json = await res.json() as Record<string, any>;

  if (target.kind === 'greenhouse') {
    return { jobTitle: String(json.title ?? ''), jdText: htmlToText(String(json.content ?? '')) };
  }

  // Lever: title in `text`; body in descriptionPlain + each list + additionalPlain.
  const lists: string[] = Array.isArray(json.lists)
    ? json.lists.map((l: any) => `${l?.text ? l.text + '\n' : ''}${htmlToText(String(l?.content ?? ''))}`.trim())
    : [];
  const body = [
    json.descriptionPlain || htmlToText(String(json.description ?? '')),
    ...lists,
    json.additionalPlain || htmlToText(String(json.additional ?? '')),
  ].filter(Boolean).join('\n\n');
  return { jobTitle: String(json.text ?? ''), jdText: body.trim() };
}

/**
 * Grab the JD from the active browser tab. For a recognized ATS URL we use the
 * clean API path; otherwise we inject a heuristic text extractor (uses the
 * existing activeTab + scripting grant, so no broad host permission). The page
 * must be the active tab the panel was opened over.
 */
export async function fetchJdFromActiveTab(): Promise<FetchedJd> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error('No active tab found.');

  if (tab.url && detect(tab.url)) {
    try { return await fetchJobDescription(tab.url); } catch (e) { log.warn('api path failed, scraping', e); }
  }

  let results;
  try {
    results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const main = document.querySelector('main, [role="main"], article');
        const host = main && (main as HTMLElement).innerText.trim().length > 200 ? (main as HTMLElement) : document.body;
        const jdText = ((host?.innerText ?? '').replace(/\n{3,}/g, '\n\n').trim()).slice(0, 20000);
        const jobTitle = (document.querySelector('h1')?.textContent ?? document.title ?? '').trim();
        return { jobTitle, jdText };
      },
    });
  } catch (e) {
    throw new Error("Can't read this tab. Open the job posting as the active tab and reopen the panel from the toolbar, or paste the JD.");
  }

  const out = results?.[0]?.result as FetchedJd | undefined;
  if (!out?.jdText) throw new Error("Couldn't find job text on this page. Paste the JD manually.");
  log.debug('scraped tab', { chars: out.jdText.length });
  return out;
}
