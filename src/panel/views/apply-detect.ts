// Detect screen — mockup APPLY:DETECT. Shows one of: form detected (Prepare),
// no form on this page, known ATS but permission needed, or unknown site.

import { escapeHtml } from '../../shared/inline-markup';
import type { TabState } from '../../shared/apply-types';

export type DetectHandlers = {
  onPrepare: () => void;
  onCheckPage: () => void;
  onBack: () => void;
};

export function renderDetect(root: HTMLElement, tab: TabState | null, h: DetectHandlers): void {
  const hostLine = (host: string) => `<div class="hint">${escapeHtml(host)}</div>`;
  const top = `<div class="top">
    <div class="logo">J</div><div class="brand">Job Pilot</div>
    <div class="right"><button id="back" class="btn ghost" style="width:auto;padding:6px 12px">Back</button></div>
  </div>`;

  let body = '';
  if (!tab || tab.kind === 'unknown') {
    body = `<div class="body">
      <h2>Open a job application page</h2>
      <p class="hint">Job Pilot detects application forms on supported job boards. Open a job posting in this tab, then come back.</p>
    </div>`;
  } else if (tab.kind === 'checking') {
    body = `<div class="body"><p class="spinner">Checking this page…</p></div>`;
  } else if (tab.kind === 'unsupported') {
    body = `<div class="body">
      <h2>Not auto-detected</h2>
      ${hostLine(tab.host)}
      <p class="hint">This site isn't one we recognize automatically (Greenhouse / Lever today). You can still ask Job Pilot to check it.</p>
      <div class="row"><button id="check" class="btn primary">Check this page</button></div>
    </div>`;
  } else if (tab.kind === 'known-ats' && !tab.hasForm) {
    body = `<div class="body">
      <h2>${escapeHtml(tab.host)} page detected</h2>
      <p class="hint">No application form on this URL. Open the apply page (often a "Apply" button on the posting).</p>
    </div>`;
  } else {
    const title = tab.jobTitle || 'this role';
    body = `<div class="body">
      <div class="banner"><span class="em">✓</span><div><b>Application form detected</b><br/>${escapeHtml(tab.host)} · ${escapeHtml(title)}</div></div>
      <p class="hint">I'll tailor your resume &amp; cover letter to this role, then prepare answers for the form. You review everything before anything is filled.</p>
      <div class="row"><button id="prepare" class="btn primary">✨ Prepare application</button></div>
      <p class="hint" style="text-align:center;margin-top:8px">Nothing is submitted automatically.</p>
    </div>`;
  }

  root.innerHTML = top + body;
  root.querySelector<HTMLButtonElement>('#back')?.addEventListener('click', h.onBack);
  root.querySelector<HTMLButtonElement>('#prepare')?.addEventListener('click', h.onPrepare);
  root.querySelector<HTMLButtonElement>('#check')?.addEventListener('click', h.onCheckPage);
}
