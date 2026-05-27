// Per-job document review. Paste a JD, generate AI-tailored resume text + a cover
// letter, edit either, and watch a live HTML preview (the exact markup the PDF
// mirrors) update as you type. "Render PDFs" produces selectable-text resume +
// cover PDFs via the offscreen renderer; "Save" persists the JobArtifact.

import { send, navigate } from '../app';
import { buildResumeHtml, baselineTailored } from '../../shared/resume-template';
import type { StoredProfile, MasterProfile, DesignSpec, TailoredResume, JobArtifact, FetchedJd } from '../../shared/types';

type State = {
  profile: MasterProfile;
  design: DesignSpec;
  tailored: TailoredResume;
  letterText: string;
  resumePdf: string | null;
  coverPdf: string | null;
};

function base64ToUrl(b64: string): string {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
}

export async function renderDocumentReview(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div class="top">
      <div class="logo">J</div><div class="brand">Job Pilot</div>
      <div class="right"><button id="back" class="btn ghost" style="width:auto;padding:6px 12px">Back</button></div>
    </div>
    <div class="body"><p class="spinner">Loading profile…</p></div>`;
  root.querySelector<HTMLButtonElement>('#back')!.onclick = () => navigate('main');

  const stored = await send<StoredProfile>({ type: 'getProfile' });
  const body = root.querySelector<HTMLDivElement>('.body')!;
  if (!stored) {
    body.innerHTML = `<div class="banner">No master profile found. Finish setup first.</div>`;
    return;
  }

  const state: State = {
    profile: stored.masterProfile,
    design: stored.designSpec,
    tailored: baselineTailored(stored.masterProfile),
    letterText: '',
    resumePdf: null,
    coverPdf: null,
  };

  body.innerHTML = `
    <h2>Tailor for a job</h2>
    <p class="hint">Paste the job description, generate tailored content, edit anything, then render PDFs.</p>

    <label class="field">Job title
      <input id="jobTitle" type="text" placeholder="Senior Software Engineer" />
    </label>
    <label class="field" style="margin-bottom:6px">Job URL</label>
    <div class="row">
      <input id="jobUrl" type="text" placeholder="Greenhouse or Lever URL" />
      <button id="fetchJd" class="btn ghost" style="width:auto;white-space:nowrap;padding:11px 14px">Fetch JD</button>
    </div>
    <div style="margin:6px 0 14px"><button id="useTab" class="linklike">or grab the JD from the current browser tab</button></div>
    <label class="field">Job description
      <textarea id="jd" rows="6" placeholder="Paste the JD here, or Fetch JD from a Greenhouse/Lever URL above…"></textarea>
    </label>
    <label class="field">Resume length
      <select id="pages"><option value="1">1 page</option><option value="2">2 pages</option></select>
    </label>
    <div class="row">
      <button id="gen" class="btn primary">Generate tailored content</button>
    </div>
    <p id="status" class="hint" style="margin-top:10px" hidden></p>
    <p id="err" class="error" hidden></p>

    <div id="editor" hidden></div>

    <div id="previewWrap" hidden>
      <div class="card"><h3>Live preview</h3><div class="preview-shell"><iframe id="preview" class="preview-frame" sandbox=""></iframe></div></div>
      <div class="row">
        <button id="render" class="btn primary">Render PDFs</button>
      </div>
      <div id="pdfOut" class="row" hidden></div>
      <div class="row">
        <button id="save" class="btn ghost" disabled>Save to artifacts</button>
      </div>
    </div>`;

  const el = <T extends HTMLElement>(id: string) => body.querySelector<T>(`#${id}`)!;
  const status = el<HTMLParagraphElement>('status');
  const err = el<HTMLParagraphElement>('err');
  const setStatus = (s: string | null) => { status.textContent = s ?? ''; status.hidden = !s; };
  const setError = (s: string | null) => { err.textContent = s ?? ''; err.hidden = !s; };

  function updatePreview(): void {
    const iframe = el<HTMLIFrameElement>('preview');
    iframe.srcdoc = buildResumeHtml(state.profile, state.tailored, state.design);
  }

  // Rendered PDFs are stale once content changes; clear them and disable saving.
  function invalidatePdfs(): void {
    state.resumePdf = null;
    state.coverPdf = null;
    el<HTMLDivElement>('pdfOut').hidden = true;
    el<HTMLButtonElement>('save').disabled = true;
  }

  // Build the editable fields from current state. Called once per (re)generate;
  // keystrokes thereafter only mutate state + refresh the preview (focus-safe).
  function renderEditor(): void {
    const roleBlocks = state.tailored.experience.map((e, i) => `
      <label class="field">${e.title} — ${e.company} (bullets, one per line)
        <textarea data-role="${i}" rows="4">${e.bullets.join('\n')}</textarea>
      </label>`).join('');

    el<HTMLDivElement>('editor').innerHTML = `
      <div class="card"><h3>Resume</h3>
        <label class="field">Summary
          <textarea id="summary" rows="4">${state.tailored.summary}</textarea>
        </label>
        <label class="field">Core skills (one per line, <code>**Label**: detail</code>)
          <textarea id="skills" rows="5">${state.tailored.skills.join('\n')}</textarea>
        </label>
        ${roleBlocks}
      </div>
      <div class="card"><h3>Cover letter</h3>
        <label class="field">Body (blank line between paragraphs)
          <textarea id="letter" rows="8">${state.letterText}</textarea>
        </label>
      </div>`;

    el<HTMLTextAreaElement>('summary').oninput = (ev) => {
      state.tailored.summary = (ev.target as HTMLTextAreaElement).value;
      invalidatePdfs(); updatePreview();
    };
    el<HTMLTextAreaElement>('skills').oninput = (ev) => {
      state.tailored.skills = (ev.target as HTMLTextAreaElement).value.split('\n').map((s) => s.trim()).filter(Boolean);
      invalidatePdfs(); updatePreview();
    };
    body.querySelectorAll<HTMLTextAreaElement>('textarea[data-role]').forEach((ta) => {
      ta.oninput = () => {
        const i = Number(ta.dataset.role);
        state.tailored.experience[i]!.bullets = ta.value.split('\n').map((s) => s.trim()).filter(Boolean);
        invalidatePdfs(); updatePreview();
      };
    });
    el<HTMLTextAreaElement>('letter').oninput = (ev) => {
      state.letterText = (ev.target as HTMLTextAreaElement).value;
      invalidatePdfs();
    };

    el<HTMLDivElement>('editor').hidden = false;
    el<HTMLDivElement>('previewWrap').hidden = false;
    updatePreview();
  }

  // Shared by both JD-import buttons: run the fetch, fill the JD + (blank) title.
  async function importJd(btn: HTMLButtonElement, busyLabel: string, run: () => Promise<FetchedJd>): Promise<void> {
    setError(null);
    const prev = btn.textContent;
    btn.disabled = true; btn.textContent = busyLabel;
    try {
      const { jobTitle, jdText } = await run();
      el<HTMLTextAreaElement>('jd').value = jdText;
      const titleInput = el<HTMLInputElement>('jobTitle');
      if (jobTitle && !titleInput.value.trim()) titleInput.value = jobTitle;
      setStatus(`Imported ${jdText.length.toLocaleString()} characters. Review the description, then generate.`);
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    } finally {
      btn.disabled = false; btn.textContent = prev;
    }
  }

  el<HTMLButtonElement>('fetchJd').onclick = () => {
    const url = el<HTMLInputElement>('jobUrl').value.trim();
    if (!url) { setError('Paste a job URL first.'); return; }
    return importJd(el<HTMLButtonElement>('fetchJd'), 'Fetching…', () => send<FetchedJd>({ type: 'fetchJd', url }));
  };

  el<HTMLButtonElement>('useTab').onclick = () =>
    importJd(el<HTMLButtonElement>('useTab'), 'Reading tab…', () => send<FetchedJd>({ type: 'fetchJdFromTab' }));

  el<HTMLButtonElement>('gen').onclick = async () => {
    const jdText = el<HTMLTextAreaElement>('jd').value.trim();
    if (!jdText) { setError('Paste a job description first.'); return; }
    setError(null);
    const btn = el<HTMLButtonElement>('gen');
    btn.disabled = true;
    setStatus('Tailoring resume and writing cover letter…');
    try {
      const pages = Number(el<HTMLSelectElement>('pages').value) || 1;
      const [tailored, letterText] = await Promise.all([
        send<TailoredResume>({ type: 'tailorResume', jdText, pages }),
        send<string>({ type: 'writeCoverLetter', jdText }),
      ]);
      state.tailored = tailored;
      state.letterText = letterText;
      invalidatePdfs();
      renderEditor();
      setStatus('Tailored. Edit anything below — the preview updates live.');
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      setStatus(null);
    } finally {
      btn.textContent = 'Regenerate from JD';
      btn.disabled = false;
    }
  };

  el<HTMLButtonElement>('render').onclick = async () => {
    setError(null);
    const btn = el<HTMLButtonElement>('render');
    btn.disabled = true; setStatus('Rendering PDFs…');
    try {
      const [resumePdf, coverPdf] = await Promise.all([
        send<string>({ type: 'renderResumePdf', tailored: state.tailored }),
        send<string>({ type: 'renderCoverPdf', letterText: state.letterText }),
      ]);
      state.resumePdf = resumePdf;
      state.coverPdf = coverPdf;
      const out = el<HTMLDivElement>('pdfOut');
      out.innerHTML = `
        <a class="btn ghost" href="${base64ToUrl(resumePdf)}" target="_blank" rel="noopener">Open resume PDF</a>
        <a class="btn ghost" href="${base64ToUrl(coverPdf)}" target="_blank" rel="noopener">Open cover PDF</a>`;
      out.hidden = false;
      el<HTMLButtonElement>('save').disabled = false;
      setStatus('PDFs ready. Open to verify, then save.');
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
      setStatus(null);
    } finally {
      btn.disabled = false;
    }
  };

  el<HTMLButtonElement>('save').onclick = async () => {
    if (!state.resumePdf || !state.coverPdf) return;
    setError(null);
    const artifact: JobArtifact = {
      jobUrl: el<HTMLInputElement>('jobUrl').value.trim() || `job-${Date.now()}`,
      jobTitle: el<HTMLInputElement>('jobTitle').value.trim(),
      jdText: el<HTMLTextAreaElement>('jd').value.trim(),
      tailored: state.tailored,
      letterText: state.letterText,
      resumePdf: state.resumePdf,
      coverPdf: state.coverPdf,
      createdAt: new Date().toISOString(),
    };
    try {
      await send<JobArtifact>({ type: 'saveArtifact', artifact });
      setStatus('Saved to artifacts.');
    } catch (e) {
      setError(String((e as Error)?.message ?? e));
    }
  };
}
