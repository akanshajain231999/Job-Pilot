import { send, bus, getState, navigate } from '../app';
import type { JobPosting, PushEvent, ApplicationData, ValueMap, FillReport, StagedFill } from '../../shared/types';

const state = {
  jd: null as JobPosting | null,
  tailoredMd: '',
  coverLetterMd: '',
  generating: null as 'tailor' | 'cover' | null,
};

export function renderMain(root: HTMLElement): void {
  root.innerHTML = '';

  const scrapeSection = document.createElement('section');
  scrapeSection.innerHTML = `
    <button class="primary" id="scrape">Scrape this tab</button>
    <div id="scrapeHint" style="margin-top:6px"></div>
    <div id="jdPreview" style="margin-top:8px"></div>
  `;
  root.appendChild(scrapeSection);

  const scrapeBtn = root.querySelector<HTMLButtonElement>('#scrape')!;
  scrapeBtn.onclick = async () => {
    const jd = await send<JobPosting | null>({ type: 'scrape' });
    state.jd = jd;
    renderJdPreview(root);
  };

  // Disable scrape when active tab is not a web page
  chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
    const url = tab?.url ?? '';
    if (!url || url.startsWith('chrome://') || url.startsWith('chrome-extension://')) {
      scrapeBtn.disabled = true;
      root.querySelector('#scrapeHint')!.textContent = 'Open a job posting tab first.';
    }
  });

  // Fill application section
  const fillSection = document.createElement('section');
  fillSection.id = 'fillSection';
  fillSection.style.marginTop = '16px';
  root.appendChild(fillSection);

  const refreshFill = () => {
    const kind = getState().atsKind;
    fillSection.innerHTML = '';
    if (kind === 'greenhouse') {
      fillSection.innerHTML = `<button class="primary" id="fill">Fill application</button>`;
      fillSection.querySelector<HTMLButtonElement>('#fill')!.onclick = () => startFillFlow(root);
    } else {
      fillSection.innerHTML = `<small style="color:#888">Auto-fill works on Greenhouse forms in v1.</small>`;
    }
  };
  refreshFill();
  bus.addEventListener('atsChanged', () => refreshFill());

  renderJdPreview(root);
}

function renderJdPreview(root: HTMLElement): void {
  const target = root.querySelector('#jdPreview')!;
  target.innerHTML = '';

  if (!state.jd) return;

  if (state.jd.jdText.length < 200) {
    target.innerHTML = `
      <div class="banner">Couldn't read this page automatically. Paste the job description here.</div>
      <textarea id="jdManual" rows="8"></textarea>
      <div style="margin-top:6px"><button class="primary" id="useManual">Use this JD</button></div>
    `;
    target.querySelector<HTMLButtonElement>('#useManual')!.onclick = () => {
      state.jd!.jdText = target.querySelector<HTMLTextAreaElement>('#jdManual')!.value.trim();
      renderJdPreview(root);
    };
    return;
  }

  target.innerHTML = `
    <h3>${escapeHtml(state.jd.title)}</h3>
    <pre class="md">${escapeHtml(state.jd.jdText.slice(0, 800))}${state.jd.jdText.length > 800 ? '…' : ''}</pre>
    <div style="display:flex; gap:8px; margin-top:8px">
      <button class="primary" id="tailor" ${state.generating ? 'disabled' : ''}>Tailor resume</button>
      <button class="primary" id="cover"  ${state.generating ? 'disabled' : ''}>Write cover letter</button>
    </div>
    <div id="output" style="margin-top:12px"></div>
  `;

  target.querySelector<HTMLButtonElement>('#tailor')!.onclick = () => runTailor(root);
  target.querySelector<HTMLButtonElement>('#cover')!.onclick  = () => runCover(root);
}

function runTailor(root: HTMLElement): void {
  state.generating = 'tailor'; state.tailoredMd = '';
  const out = root.querySelector('#output')!;
  out.innerHTML = `<h4>Tailored resume</h4><pre class="md" id="tailorOut"></pre>`;
  const handler = (e: Event) => {
    const ev = (e as CustomEvent<PushEvent>).detail;
    if (ev.type === 'tailorChunk') {
      state.tailoredMd += ev.text;
      out.querySelector<HTMLPreElement>('#tailorOut')!.textContent = state.tailoredMd;
    } else if (ev.type === 'tailorDone') {
      state.generating = null;
      appendCopyDownload(out, 'tailored-resume', state.tailoredMd);
      bus.removeEventListener('tailorChunk', handler);
      bus.removeEventListener('tailorDone',  handler);
    }
  };
  bus.addEventListener('tailorChunk', handler);
  bus.addEventListener('tailorDone',  handler);
  send({ type: 'tailor', jobUrl: state.jd!.url }).catch(err => {
    out.innerHTML = `<div class="banner error">${escapeHtml(String(err))}</div>`;
    state.generating = null;
  });
}

function runCover(root: HTMLElement): void {
  state.generating = 'cover'; state.coverLetterMd = '';
  const out = root.querySelector('#output')!;
  out.innerHTML = `<h4>Cover letter</h4><pre class="md" id="coverOut"></pre>`;
  const handler = (e: Event) => {
    const ev = (e as CustomEvent<PushEvent>).detail;
    if (ev.type === 'coverLetterChunk') {
      state.coverLetterMd += ev.text;
      out.querySelector<HTMLPreElement>('#coverOut')!.textContent = state.coverLetterMd;
    } else if (ev.type === 'coverLetterDone') {
      state.generating = null;
      appendCopyDownload(out, 'cover-letter', state.coverLetterMd);
      bus.removeEventListener('coverLetterChunk', handler);
      bus.removeEventListener('coverLetterDone',  handler);
    }
  };
  bus.addEventListener('coverLetterChunk', handler);
  bus.addEventListener('coverLetterDone',  handler);
  send({ type: 'writeCoverLetter', jobUrl: state.jd!.url }).catch(err => {
    out.innerHTML = `<div class="banner error">${escapeHtml(String(err))}</div>`;
    state.generating = null;
  });
}

function appendCopyDownload(out: Element, kind: 'tailored-resume' | 'cover-letter', md: string): void {
  const row = document.createElement('div');
  row.style.marginTop = '8px';
  row.innerHTML = `<button id="copy">Copy</button> <button id="download">Download .md</button>`;
  out.appendChild(row);
  row.querySelector<HTMLButtonElement>('#copy')!.onclick = () => navigator.clipboard.writeText(md);
  row.querySelector<HTMLButtonElement>('#download')!.onclick = () => {
    const blob = new Blob([md], { type: 'text/markdown' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${kind}.md`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

async function startFillFlow(root: HTMLElement): Promise<void> {
  const probe = await send<{ hasForm: boolean }>({ type: 'preFillCheck' });
  if (!probe.hasForm) {
    showFillBanner(
      root,
      'Could not detect the application form on the active browser tab. Click the job tab (not the side panel), wait for the form to finish loading, then try again. If the form is inside an embedded frame on a company careers site, open the Greenhouse job URL directly (job-boards.greenhouse.io).',
      'error',
    );
    return;
  }

  const appData = await send<ApplicationData | null>({ type: 'getApplicationData' });
  if (!appData) {
    showFillBanner(root, 'First, save your application data.', 'banner');
    setTimeout(() => navigate('application-data'), 800);
    return;
  }

  const out = ensureFillOutput(root);
  out.innerHTML = `<div class="banner">Reading form and generating tailored answers…</div>`;

  const res = await send<StagedFill | { error: string }>({ type: 'stageFill' });
  if ('error' in res) {
    showFillBanner(root, `Couldn't stage fill: ${res.error}`, 'error');
    return;
  }

  renderReview(root, res, appData);
}

function renderReview(root: HTMLElement, staged: StagedFill, appData: ApplicationData): void {
  const out = ensureFillOutput(root);
  const llmFailedBanner = staged.llmStatus === 'failed'
    ? `<div class="banner banner-warning">Couldn't generate tailored answers — only standard fields will be filled. Edit other fields manually before submitting.</div>`
    : '';

  const canonicalRowsHtml = (Object.entries(staged.canonical) as [string, string][])
    .map(([k, v]) => `
      <div class="review-row">
        <label>${escapeHtml(k)}</label>
        <input data-canonical-key="${escapeAttr(k)}" value="${escapeAttr(String(v))}" />
      </div>`).join('');

  const llmRowsHtml = staged.llmRows.map(r => {
    const labelHtml = `<label>${escapeHtml(r.label || r.fieldId)}${r.confidence === 'low' ? ' <span class="pill">review</span>' : ''}</label>`;
    let inputHtml: string;
    if ((r.type === 'select' || r.type === 'radio') && r.options && r.options.length > 0) {
      const opts = r.options.map(o =>
        `<option value="${escapeAttr(o)}" ${o === r.answer ? 'selected' : ''}>${escapeHtml(o)}</option>`).join('');
      inputHtml = `<select data-llm-id="${escapeAttr(r.fieldId)}">${opts}</select>`;
    } else if (r.type === 'textarea') {
      inputHtml = `<textarea rows="4" data-llm-id="${escapeAttr(r.fieldId)}">${escapeHtml(r.answer)}</textarea>`;
    } else {
      inputHtml = `<input data-llm-id="${escapeAttr(r.fieldId)}" value="${escapeAttr(r.answer)}" />`;
    }
    return `<div class="review-row review-row-llm ${r.confidence === 'low' ? 'review-row-low-conf' : ''}">${labelHtml}${inputHtml}</div>`;
  }).join('');

  const unfillableHtml = staged.unfillable.map(u => `
    <div class="review-row review-row-skip">
      <label><input type="checkbox" data-skip-id="${escapeAttr(u.fieldId)}" /> ${escapeHtml(u.label || u.fieldId)} — ${escapeHtml(u.reason)}</label>
    </div>`).join('');

  out.innerHTML = `
    <div class="review-screen">
      ${llmFailedBanner}
      <section><h3>Standard info</h3>${canonicalRowsHtml || '<small>(no canonical fields)</small>'}</section>
      <section><h3>Tailored answers</h3>${llmRowsHtml || '<small>(no extra fields to answer)</small>'}</section>
      ${staged.unfillable.length ? `<section><h3>Will not auto-fill</h3>${unfillableHtml}<small>Tick each to acknowledge you'll handle these manually after submit.</small></section>` : ''}
      <div style="margin-top:12px">
        <button id="cancelFill">Cancel</button>
        <button class="primary" id="confirmFill">Confirm and fill</button>
      </div>
    </div>
  `;

  const confirmBtn = out.querySelector<HTMLButtonElement>('#confirmFill')!;
  const updateConfirmEnabled = () => {
    const skipBoxes = out.querySelectorAll<HTMLInputElement>('input[data-skip-id]');
    const allChecked = Array.from(skipBoxes).every(b => b.checked);
    confirmBtn.disabled = !allChecked;
  };
  updateConfirmEnabled();
  out.querySelectorAll<HTMLInputElement>('input[data-skip-id]').forEach(b => {
    b.addEventListener('change', updateConfirmEnabled);
  });

  out.querySelector<HTMLButtonElement>('#cancelFill')!.onclick = () => { out.innerHTML = ''; };
  confirmBtn.onclick = async () => {
    const canonical: Record<string, string> = {};
    out.querySelectorAll<HTMLInputElement>('input[data-canonical-key]').forEach(inp => {
      canonical[inp.dataset.canonicalKey!] = inp.value;
    });
    const byFieldId: Record<string, string> = {};
    out.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-llm-id]').forEach(inp => {
      const id = (inp as HTMLElement).dataset.llmId!;
      byFieldId[id] = (inp as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).value;
    });
    const acknowledgedSkips: string[] = [];
    out.querySelectorAll<HTMLInputElement>('input[data-skip-id]').forEach(inp => {
      if (inp.checked) acknowledgedSkips.push(inp.dataset.skipId!);
    });

    // Persist canonical edits back to applicationData (existing behavior).
    const updatedAppData = applyEditsToAppData(appData, staged.canonical, canonical as ValueMap);
    if (updatedAppData) await send({ type: 'updateApplicationData', data: updatedAppData });

    const report = await send<FillReport | null>({
      type: 'fill', canonical: canonical as ValueMap, byFieldId, acknowledgedSkips,
    });
    if (!report) {
      showFillBanner(root, 'Fill failed: no report returned.', 'error');
      return;
    }
    renderFillReport(out, report);
  };
}

function applyEditsToAppData(orig: ApplicationData, before: ValueMap, after: ValueMap): ApplicationData | null {
  let changed = false;
  const updated = structuredClone(orig);
  const setIfChanged = <K extends keyof ValueMap>(k: K, apply: (v: string) => void) => {
    const a = after[k];
    if (a !== undefined && a !== before[k]) { apply(a); changed = true; }
  };
  setIfChanged('firstName',           v => updated.legalFirstName = v);
  setIfChanged('lastName',            v => updated.legalLastName = v);
  setIfChanged('preferredFirstName',  v => updated.preferredFirstName = v);
  setIfChanged('city',                v => updated.city = v);
  setIfChanged('state',               v => updated.state = v);
  setIfChanged('country',             v => updated.country = v);
  setIfChanged('howDidYouHear',       v => updated.howDidYouHear = v);
  setIfChanged('workAuthorized',      v => updated.workAuthorized = v.toLowerCase() === 'yes');
  setIfChanged('requiresSponsorship', v => updated.requiresSponsorship = v.toLowerCase() === 'yes');
  setIfChanged('eeoGender',           v => updated.eeo.gender = v);
  setIfChanged('eeoRace',             v => updated.eeo.race = v);
  setIfChanged('eeoVeteran',          v => updated.eeo.veteran = v);
  setIfChanged('eeoDisability',       v => updated.eeo.disability = v);
  return changed ? updated : null;
}

function renderFillReport(out: Element, report: FillReport): void {
  const filledList = report.filled.length
    ? `<ul>${report.filled.map(f => `<li>${escapeHtml(f.label || f.fieldId)} <span class="pill">${f.source}</span></li>`).join('')}</ul>`
    : '<small>(none)</small>';
  const failedList = report.failed.length
    ? `<ul>${report.failed.map(f => `<li>${escapeHtml(f.label || f.fieldId)} — ${escapeHtml(f.reason)}</li>`).join('')}</ul>`
    : '';
  const skippedList = report.acknowledgedSkipped.length
    ? `<ul>${report.acknowledgedSkipped.map(s => `<li>${escapeHtml(s.label || s.fieldId)} — ${escapeHtml(s.reason)}</li>`).join('')}</ul>`
    : '';
  out.innerHTML = `
    <h4>Fill complete</h4>
    <p><strong>Filled (${report.filled.length}):</strong></p>${filledList}
    ${report.failed.length ? `<p><strong>Failed (${report.failed.length}):</strong></p>${failedList}` : ''}
    ${report.acknowledgedSkipped.length ? `<p><strong>You'll handle manually:</strong></p>${skippedList}` : ''}
    ${report.filled.length === 0 && report.failed.length === 0 && report.acknowledgedSkipped.length === 0
      ? `<div class="banner error">Filled 0 fields. Greenhouse may have changed.</div>` : ''}
  `;
}

function ensureFillOutput(root: HTMLElement): HTMLElement {
  let out = root.querySelector<HTMLElement>('#fillOutput');
  if (!out) {
    out = document.createElement('div');
    out.id = 'fillOutput';
    out.style.marginTop = '12px';
    root.querySelector('#fillSection')!.appendChild(out);
  }
  return out;
}

function showFillBanner(root: HTMLElement, msg: string, kind: 'banner' | 'error'): void {
  const out = ensureFillOutput(root);
  out.innerHTML = `<div class="banner ${kind === 'error' ? 'error' : ''}">${escapeAttr(msg)}</div>`;
}

function escapeAttr(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
