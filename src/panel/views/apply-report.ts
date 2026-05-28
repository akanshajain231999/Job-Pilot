// Report screen — mockup APPLY:FILL REPORT. Shows what was filled, what
// needs review, what's sensitive (blanked by design), unfillable rows, and
// the attachment results. Restates the no-submit invariant.

import { escapeHtml } from '../../shared/inline-markup';
import type { FillReport, FieldResult, AttachResult } from '../../shared/types';

export type ReportHandlers = { onReopen: () => void };

function row(icon: string, cls: 'ok' | 'warn', text: string): string {
  return `<div class="report-row"><span class="tick ${cls}">${icon}</span> ${escapeHtml(text)}</div>`;
}
function fieldLine(r: FieldResult, defaultMsg: string): string {
  const label = r.label || r.selector;
  return `${label}${r.reason ? ' — ' + r.reason : ''} (${defaultMsg})`;
}
function attachLine(a: AttachResult): string {
  if (a.status === 'attached') return `${a.kind === 'resume' ? 'Resume' : 'Cover letter'} attached (${a.method ?? 'input'})`;
  return `${a.kind === 'resume' ? 'Resume' : 'Cover letter'} — attach manually${a.reason ? ` (${a.reason})` : ''}`;
}

export function renderReport(root: HTMLElement, report: FillReport, h: ReportHandlers): void {
  const filledRows   = row('✓', 'ok',   `${report.filled.length} fields filled`);
  const attachRows   = report.attachments.map((a) => row(a.status === 'attached' ? '✓' : '!', a.status === 'attached' ? 'ok' : 'warn', attachLine(a))).join('');
  const reviewRows   = report.needsReview.map((r) => row('!', 'warn', fieldLine(r, 'needs your review'))).join('');
  const sensitiveRows = report.sensitive.map((r) => row('!', 'warn', fieldLine(r, 'EEO — your input'))).join('');
  const failRows     = report.unfillable.map((r) => row('!', 'warn', fieldLine(r, 'unfillable'))).join('');

  root.innerHTML = `<div class="top">
    <div class="logo">J</div><div class="brand">Job Pilot</div>
  </div>
  <div class="body">
    <h2>Filled — your turn to submit</h2>
    <p class="hint">I filled what I could. Review the page, fix anything flagged, then click the site's Submit button yourself.</p>
    <div class="card"><h3>Result</h3>
      ${filledRows}
      ${attachRows}
      ${reviewRows}
      ${sensitiveRows}
      ${failRows}
    </div>
    <div class="banner"><span class="em">👀</span><div>Job Pilot never submits for you. Review and submit on the page when ready.</div></div>
    <div class="row"><button id="reopen" class="btn ghost">Re-open review</button></div>
  </div>`;

  root.querySelector<HTMLButtonElement>('#reopen')!.onclick = h.onReopen;
}
