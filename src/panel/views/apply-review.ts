// Review screen — mockup APPLY:REVIEW. Editable summary, skills, per-role
// bullets, cover-letter body, and form answers (with confidence pills). Each
// edit calls onEdit(path) so the controller can record the dirty bit; Regenerate
// preserves edited paths.

import { buildResumeHtml } from '../../shared/resume-template';
import { escapeHtml } from '../../shared/inline-markup';
import type { PreparedJob } from '../../shared/apply-types';
import type { TailoredResume, ValueEntry } from '../../shared/types';

export type ReviewHandlers = {
  onFill: () => void;
  onRegenerate: () => void;
  onBack: () => void;
  onChange: (patch: Partial<PreparedJob>) => void;
  onEdit: (path: string) => void;
};

function answerPillHtml(entry: ValueEntry): string {
  if (entry.flagged === 'sensitive') return '<span class="pill warn">EEO · left blank</span>';
  if (entry.flagged === 'review')    return '<span class="pill warn">⚠ low confidence</span>';
  if (entry.source === 'ai')         return '<span class="pill ai">AI</span>';
  return '<span class="pill ok">auto</span>';
}

export function renderReview(root: HTMLElement, prepared: PreparedJob, h: ReviewHandlers): void {
  let tailored: TailoredResume = prepared.tailored;
  let letterText = prepared.letterText;
  const valueMap = { ...prepared.valueMap };

  const top = `<div class="top">
    <div class="logo">J</div><div class="brand">Job Pilot</div>
    <div class="right"><button id="back" class="btn ghost" style="width:auto;padding:6px 12px">Back</button></div>
  </div>`;

  const roleBlocks = tailored.experience.map((e, i) => `
    <label class="field">${escapeHtml(e.title)} — ${escapeHtml(e.company)} (bullets, one per line)
      <textarea data-edit="resume.experience[${i}].bullets" rows="4">${escapeHtml(e.bullets.join('\n'))}</textarea>
    </label>`).join('');

  const answersHtml = prepared.formSchema.fields.map((f) => {
    const entry = valueMap[f.selector] ?? { value: '', source: 'ai' as const };
    const inputId = `ans_${btoa(f.selector).replace(/=/g, '')}`;
    const inputType = f.type === 'textarea' ? 'textarea' : 'input';
    const valueAttr = inputType === 'input' ? `value="${escapeHtml(entry.value)}"` : '';
    const inner = inputType === 'textarea' ? `<textarea id="${inputId}" data-edit="form.${f.selector}" rows="3">${escapeHtml(entry.value)}</textarea>`
                                            : `<input id="${inputId}" data-edit="form.${f.selector}" ${valueAttr} />`;
    return `<div class="answer ${entry.flagged ? 'flag' : ''}">
      <div class="q">${answerPillHtml(entry)} ${escapeHtml(f.label || f.name)}</div>
      ${inner}
    </div>`;
  }).join('');

  root.innerHTML = `${top}<div class="body">
    <h2>Review &amp; edit</h2>
    <p class="hint">Edit any text — the preview updates live and matches the PDF exactly.</p>

    <div class="card"><h3>Resume preview</h3>
      <div class="preview-shell"><iframe id="preview" class="preview-frame" sandbox=""></iframe></div>
    </div>

    <div class="card"><h3>Resume</h3>
      <label class="field">Summary
        <textarea id="summary" data-edit="resume.summary" rows="4">${escapeHtml(tailored.summary)}</textarea>
      </label>
      <label class="field">Core skills (one per line, <code>**Label**: detail</code>)
        <textarea id="skills" data-edit="resume.skills" rows="5">${escapeHtml(tailored.skills.join('\n'))}</textarea>
      </label>
      ${roleBlocks}
    </div>

    <div class="card"><h3>Cover letter</h3>
      <label class="field">Body (blank line between paragraphs)
        <textarea id="letter" data-edit="cover.body" rows="8">${escapeHtml(letterText)}</textarea>
      </label>
    </div>

    <div class="card"><h3>Form answers</h3>${answersHtml || '<p class="hint">No form fields read from this page.</p>'}</div>

    <div class="row">
      <button id="regen" class="btn ghost">Regenerate (keeps your edits)</button>
      <button id="fill" class="btn primary">Fill the page →</button>
    </div>
    <p class="hint" style="text-align:center;margin-top:8px">Resume &amp; cover letter PDFs render on confirm.</p>
  </div>`;

  const el = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;

  function updatePreview(): void {
    const iframe = el<HTMLIFrameElement>('preview');
    // We don't have designSpec here — pass an empty default; the renderer uses sensible fallbacks.
    iframe.srcdoc = buildResumeHtml(
      { contact: { name: '', email: '', phone: '', city: '', state: '', country: '' }, links: { linkedin: '', github: '', website: '' }, summary: '', experience: [], education: [], skills: [], projects: [], certifications: [] },
      tailored,
      { columns: 1, sectionOrder: ['summary','skills','experience'], fonts: { heading: 'serif', body: 'serif' }, sizes: { name: 22, heading: 13, body: 10 }, accentColor: '#1a4f8a', margins: '0.55in' },
    );
  }
  updatePreview();

  // Wire all editable controls. Each writes back into local mutables, calls
  // onEdit(path) to flip the dirty bit, then onChange to push to the controller.
  el<HTMLTextAreaElement>('summary').oninput = (ev) => {
    tailored = { ...tailored, summary: (ev.target as HTMLTextAreaElement).value };
    h.onEdit('resume.summary'); h.onChange({ tailored }); updatePreview();
  };
  el<HTMLTextAreaElement>('skills').oninput = (ev) => {
    tailored = { ...tailored, skills: (ev.target as HTMLTextAreaElement).value.split('\n').map((s) => s.trim()).filter(Boolean) };
    h.onEdit('resume.skills'); h.onChange({ tailored }); updatePreview();
  };
  root.querySelectorAll<HTMLTextAreaElement>('textarea[data-edit^="resume.experience"]').forEach((ta) => {
    ta.oninput = () => {
      const m = /resume\.experience\[(\d+)\]/.exec(ta.dataset.edit ?? '');
      if (!m) return;
      const i = Number(m[1]);
      const newExp = tailored.experience.map((e, idx) => idx === i ? { ...e, bullets: ta.value.split('\n').map((s) => s.trim()).filter(Boolean) } : e);
      tailored = { ...tailored, experience: newExp };
      h.onEdit(`resume.experience[${i}].bullets`); h.onChange({ tailored }); updatePreview();
    };
  });
  el<HTMLTextAreaElement>('letter').oninput = (ev) => {
    letterText = (ev.target as HTMLTextAreaElement).value;
    h.onEdit('cover.body'); h.onChange({ letterText });
  };
  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-edit^="form."]').forEach((ctrl) => {
    ctrl.oninput = () => {
      const path = ctrl.dataset.edit!;
      const sel = path.slice('form.'.length);
      valueMap[sel] = { ...(valueMap[sel] ?? { source: 'ai' as const, value: '' }), value: ctrl.value };
      h.onEdit(path); h.onChange({ valueMap });
    };
  });

  root.querySelector<HTMLButtonElement>('#back')!.onclick = h.onBack;
  root.querySelector<HTMLButtonElement>('#regen')!.onclick = h.onRegenerate;
  root.querySelector<HTMLButtonElement>('#fill')!.onclick = h.onFill;
}
