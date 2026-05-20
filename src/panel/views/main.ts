import { send, bus, getState, navigate } from '../app';
import { buildValueMap } from '../../shared/field-mapping';
import type { JobPosting, PushEvent, ApplicationData, Profile, ValueMap, FillReport, Artifact } from '../../shared/types';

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
    showFillBanner(root, 'No Greenhouse application form on this page yet. Click Apply on the listing first.', 'error');
    return;
  }

  const appData = await send<ApplicationData | null>({ type: 'getApplicationData' });
  if (!appData) {
    showFillBanner(root, 'First, save your application data.', 'banner');
    setTimeout(() => navigate('application-data'), 800);
    return;
  }

  const [profile, artifacts] = await Promise.all([
    send<Profile | null>({ type: 'getProfile' }),
    send<Artifact[]>({ type: 'listArtifacts' }),
  ]);
  if (!profile) { showFillBanner(root, 'Profile not set.', 'error'); return; }
  const coverArtifact = artifacts.filter(a => a.kind === 'cover-letter').pop();
  const valueMap = buildValueMap({ profile, appData, coverLetterMd: coverArtifact?.markdown ?? null });

  renderFillConfirm(root, valueMap, appData);
}

function renderFillConfirm(root: HTMLElement, valueMap: ValueMap, appData: ApplicationData): void {
  const out = ensureFillOutput(root);
  const fields = Object.entries(valueMap) as [keyof ValueMap, string][];
  out.innerHTML = `
    <h4>Review values to fill</h4>
    <p>Edit any value, then Confirm. The extension never clicks Submit.</p>
    <table style="width:100%; border-collapse:collapse">
      ${fields.map(([k, v]) => `
        <tr>
          <td style="padding:4px; width:40%; vertical-align:top"><code>${k}</code></td>
          <td style="padding:4px"><input data-key="${k}" value="${escapeAttr(v)}" /></td>
        </tr>`).join('')}
    </table>
    <div style="margin-top:8px">
      <button id="cancelFill">Cancel</button>
      <button class="primary" id="confirmFill">Confirm and fill</button>
    </div>
    <p style="margin-top:8px"><small>Resume file: you will need to upload manually. File uploads cannot be automated.</small></p>
  `;
  out.querySelector<HTMLButtonElement>('#cancelFill')!.onclick = () => { out.innerHTML = ''; };
  out.querySelector<HTMLButtonElement>('#confirmFill')!.onclick = async () => {
    const edited: ValueMap = {};
    out.querySelectorAll<HTMLInputElement>('input[data-key]').forEach(i => {
      const k = i.dataset.key as keyof ValueMap;
      edited[k] = i.value;
    });
    const updatedAppData = applyEditsToAppData(appData, valueMap, edited);
    if (updatedAppData) await send({ type: 'updateApplicationData', data: updatedAppData });

    const report = await send<FillReport>({ type: 'fill', valueMap: edited });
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
  out.innerHTML = `
    <h4>Fill report</h4>
    <p><strong>Filled (${report.filled.length}):</strong> ${report.filled.map(f => f.field).join(', ') || '(none)'}</p>
    <p><strong>Skipped (${report.skipped.length}):</strong> ${report.skipped.map(s => `${s.field} — ${s.reason}`).join('; ') || '(none)'}</p>
    ${report.skipped.some(s => s.reason === 'requires_upload') ? `<div class="banner">Resume upload required: most ATS forms want a PDF or DOCX. Convert your tailored .md in your editor before uploading.</div>` : ''}
    ${report.needsUserAttention.length ? `<div class="banner"><strong>Needs your attention:</strong><ul>${report.needsUserAttention.map(n => `<li>${escapeAttr(n.label)}</li>`).join('')}</ul></div>` : ''}
    ${report.filled.length === 0 && report.needsUserAttention.length === 0 ? `<div class="banner error">Filled 0 fields. Greenhouse may have changed. Report this if it keeps happening.</div>` : ''}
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
