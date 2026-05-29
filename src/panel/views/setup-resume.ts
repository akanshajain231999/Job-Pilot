import { send, navigate, setupCtx } from '../app';
import type { ParsedResume } from '../../shared/types';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function renderResume(root: HTMLElement): void {
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <div class="steps"><div class="dot on"></div><div class="dot on"></div><div class="dot"></div></div>
      <h2>Add your resume</h2>
      <p class="hint">Upload your most up-to-date resume PDF once. Claude reads it into a structured profile you'll review next.</p>
      <label class="drop" id="drop">📄 <b>Click to choose your resume PDF</b>
        <input id="file" type="file" accept="application/pdf,.pdf" hidden />
      </label>
      <div id="chip" class="file-chip" hidden></div>
      <label class="field" style="margin-top:16px">LinkedIn URL
        <input id="linkedin" type="url" placeholder="https://linkedin.com/in/…" />
      </label>
      <label class="field">GitHub URL
        <input id="github" type="url" placeholder="https://github.com/…" />
      </label>
      <p id="err" class="error" hidden></p>
      <div class="row">
        <button id="back" class="btn ghost">Back</button>
        <button id="go" class="btn primary" disabled>Parse with AI →</button>
      </div>
      <div id="loading" class="spinner" hidden></div>
    </div>`;

  // Playlist cycled during the parse call so the user sees concrete activity
  // (mirrors the apply-flow progress UX). Each line reflects something the
  // parse prompt is actually asking Claude to extract.
  const PARSE_MESSAGES = [
    'Parsing your resume with Claude…',
    'Reading contact info and links…',
    'Extracting your roles and responsibilities…',
    'Identifying skills and projects…',
    'Inferring layout — fonts, accent color, sections…',
    'Assembling your master profile…',
  ];

  const fileInput = root.querySelector<HTMLInputElement>('#file')!;
  const chip = root.querySelector<HTMLDivElement>('#chip')!;
  const go = root.querySelector<HTMLButtonElement>('#go')!;
  const err = root.querySelector<HTMLParagraphElement>('#err')!;
  const loading = root.querySelector<HTMLDivElement>('#loading')!;
  let pdfBase64 = '';

  fileInput.onchange = async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    chip.hidden = false; chip.textContent = `✓ ${file.name} (${Math.round(file.size / 1024)} KB)`;
    pdfBase64 = await fileToBase64(file);
    go.disabled = false;
  };

  root.querySelector<HTMLButtonElement>('#back')!.onclick = () => navigate('api-key');

  go.onclick = async () => {
    err.hidden = true;
    if (!pdfBase64) return;
    go.disabled = true; loading.hidden = false;
    let msgIdx = 0;
    loading.textContent = PARSE_MESSAGES[0]!;
    const cycleTimer = setInterval(() => {
      msgIdx = (msgIdx + 1) % PARSE_MESSAGES.length;
      loading.textContent = PARSE_MESSAGES[msgIdx]!;
    }, 1700);
    try {
      const parsed = await send<ParsedResume>({ type: 'parseResume', pdfBase64 });
      const linkedin = root.querySelector<HTMLInputElement>('#linkedin')!.value.trim();
      const github = root.querySelector<HTMLInputElement>('#github')!.value.trim();
      if (linkedin) parsed.masterProfile.links.linkedin = linkedin;
      if (github) parsed.masterProfile.links.github = github;
      setupCtx.parsed = parsed;
      navigate('review');
    } catch (e) {
      err.textContent = `${String((e as Error).message)} — you can retry, or continue and fill it in manually.`;
      err.hidden = false;
      const manual = document.createElement('button');
      manual.className = 'btn ghost'; manual.textContent = 'Fill in manually';
      manual.onclick = () => { setupCtx.parsed = null; navigate('review'); };
      err.after(manual);
    } finally {
      clearInterval(cycleTimer);
      go.disabled = false; loading.hidden = true;
    }
  };
}
