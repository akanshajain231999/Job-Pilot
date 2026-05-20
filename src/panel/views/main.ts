import { send, bus } from '../app';
import type { JobPosting, PushEvent } from '../../shared/types';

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
