// Review screen — mockup APPLY:REVIEW. Editable summary, skills, per-role
// bullets, cover-letter body, and form answers (with confidence pills). Each
// edit calls onEdit(path) so the controller can record the dirty bit; Regenerate
// preserves edited paths.

import { buildResumeHtml } from '../../shared/resume-template';
import { escapeHtml } from '../../shared/inline-markup';
import type { PreparedJob } from '../../shared/apply-types';
import type { TailoredResume, ValueEntry, MasterProfile, DesignSpec } from '../../shared/types';

export type ReviewHandlers = {
  onFill: () => void;
  onRegenerate: () => void;
  onBack: () => void;
  onChange: (patch: Partial<PreparedJob>) => void;
  onEdit: (path: string) => void;
  onRegenerateField: (selector: string, hint?: string) => Promise<ValueEntry>;
  onClearEverything: () => Promise<void>;
};

function answerPillHtml(entry: ValueEntry): string {
  if (entry.flagged === 'sensitive') return '<span class="pill warn">EEO · left blank</span>';
  if (entry.flagged === 'review')    return '<span class="pill warn">⚠ low confidence</span>';
  if (entry.source === 'ai')         return '<span class="pill ai">AI</span>';
  return '<span class="pill ok">auto</span>';
}

export function renderReview(root: HTMLElement, prepared: PreparedJob, masterProfile: MasterProfile, designSpec: DesignSpec, h: ReviewHandlers): void {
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
    const dataEdit = `form.${escapeHtml(f.selector)}`;
    // Always render textareas so long AI answers wrap and scroll vertically
    // instead of getting clipped in a single-line <input>. Starting rows scales
    // with the answer length (1 row for short, more for long, capped at 4 so
    // tall answers scroll internally instead of pushing the page around).
    // If the schema captured this field as a dropdown with real options, show
    // it as a real <select> so the user picks from the SAME options the form
    // exposes — never types free text the form would reject. Otherwise show a
    // textarea (wraps long answers vertically).
    const hasOptions = f.type === 'select' && Array.isArray(f.options) && f.options.length > 0;
    let inner: string;
    if (hasOptions) {
      const currentLower = entry.value.toLowerCase();
      const optionsHtml = ['<option value="">— Pick from the form\'s options —</option>']
        .concat(f.options!.map((o) => {
          const isSelected = entry.value === o.value
            || entry.value === o.label
            || o.label.toLowerCase() === currentLower
            || o.value.toLowerCase() === currentLower;
          return `<option value="${escapeHtml(o.value)}"${isSelected ? ' selected' : ''}>${escapeHtml(o.label)}</option>`;
        })).join('');
      inner = `<select id="${inputId}" data-edit="${dataEdit}" class="answer-select">${optionsHtml}</select>`;
    } else {
      const initialRows = Math.min(4, Math.max(1, Math.ceil(entry.value.length / 70)));
      inner = `<textarea id="${inputId}" data-edit="${dataEdit}" rows="${initialRows}">${escapeHtml(entry.value)}</textarea>`;
    }
    // Show a confirm ✓ on any flagged row so the human can mark "I've reviewed
    // this, leave it as-is" without having to edit. Clears the flag, marks the
    // field dirty so Regenerate preserves it.
    const confirmBtn = entry.flagged
      ? `<button type="button" class="confirm-btn" data-confirm-id="${inputId}" title="Confirm — I've reviewed this">✓</button>`
      : '';
    // Show ↻ regen on AI-generated rows so the user can ask Claude for a fresh
    // answer if they don't like the current one. ✎ does the same thing but
    // first reveals an inline textarea where the user can give Claude guidance
    // ("be more concise", "emphasize my RAG work", etc.).
    const regenBtn = entry.source === 'ai'
      ? `<button type="button" class="regen-field-btn" data-regen-id="${inputId}" title="Regenerate this answer with Claude">↻</button>`
      : '';
    const regenWithHintBtn = entry.source === 'ai'
      ? `<button type="button" class="regen-hint-btn" data-hint-id="${inputId}" title="Regenerate with your guidance to Claude">✎</button>`
      : '';
    const hintForm = entry.source === 'ai'
      ? `<div class="hint-form" data-hint-form="${inputId}" hidden>
          <textarea class="hint-input" placeholder="Tell Claude what to do differently — e.g. 'be more concise', 'emphasize my RAG work', 'use a more formal tone'…" rows="2"></textarea>
          <div class="hint-actions">
            <button type="button" class="btn ghost btn-sm hint-cancel">Cancel</button>
            <button type="button" class="btn primary btn-sm hint-submit">Regenerate with this guidance</button>
          </div>
        </div>`
      : '';
    return `<div class="answer ${entry.flagged ? 'flag' : ''}" data-row-id="${inputId}">
      <div class="q">${answerPillHtml(entry)} ${escapeHtml(f.label || f.name)}${confirmBtn}${regenBtn}${regenWithHintBtn}</div>
      ${inner}
      ${hintForm}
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

    <div class="card">
      <h3>Application questions &amp; your answers</h3>
      ${answersHtml || '<p class="hint">No form fields read from this page.</p>'}
      <div class="row" style="justify-content:flex-end;margin-top:10px">
        <button id="confirm-all" type="button" class="btn ghost btn-sm">✓ Confirm all flagged</button>
      </div>
    </div>

    <div class="row">
      <button id="regen" class="btn ghost">Regenerate (keeps your edits)</button>
      <button id="fill" class="btn primary">Fill the page →</button>
    </div>
    <p class="hint" style="text-align:center;margin-top:8px">Resume &amp; cover letter PDFs render on confirm.</p>

    <div class="row" style="margin-top:14px;justify-content:center">
      <button id="clear-everything" class="btn linklike" style="color:var(--warn)">Clear &amp; start over</button>
    </div>
    <p class="hint" style="text-align:center;font-size:11.5px">Wipes the apply page, deletes the saved draft for this job, and goes back to Detect.</p>
  </div>`;

  const el = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`)!;

  function updatePreview(): void {
    const iframe = el<HTMLIFrameElement>('preview');
    iframe.srcdoc = buildResumeHtml(masterProfile, tailored, designSpec);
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
  root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[data-edit^="form."]').forEach((ctrl) => {
    const handler = (): void => {
      const path = ctrl.dataset.edit!;
      const sel = path.slice('form.'.length);
      valueMap[sel] = { ...(valueMap[sel] ?? { source: 'ai' as const, value: '' }), value: ctrl.value };
      h.onEdit(path); h.onChange({ valueMap });
    };
    // <select> fires 'change' on pick (and not 'input' on older Safari); text
    // controls fire 'input' as the user types. Wire both — they're idempotent.
    ctrl.oninput = handler;
    ctrl.onchange = handler;
  });

  // Confirm-low-confidence buttons. Click clears the 'review'/'sensitive' flag,
  // marks the field dirty so Regenerate preserves the human's confirmation, and
  // updates the row UI in-place (no full re-render).
  root.querySelectorAll<HTMLButtonElement>('button[data-confirm-id]').forEach((btn) => {
    btn.onclick = () => {
      const rowId = btn.dataset.confirmId!;
      const row = root.querySelector<HTMLDivElement>(`div[data-row-id="${rowId}"]`);
      const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${rowId}`);
      if (!row || !input) return;
      const sel = (input.dataset.edit ?? '').slice('form.'.length);
      if (!sel) return;
      const prior = valueMap[sel] ?? { source: 'ai' as const, value: '' };
      const next = { ...prior, flagged: undefined };
      valueMap[sel] = next;
      h.onEdit(`form.${sel}`); h.onChange({ valueMap });
      // Update the row without re-rendering: replace the pill, drop .flag, remove the button.
      row.classList.remove('flag');
      const pill = row.querySelector<HTMLSpanElement>('.pill');
      if (pill) pill.outerHTML = answerPillHtml(next);
      btn.remove();
    };
  });

  // Confirm-all: clear every remaining flagged row in one click.
  const confirmAllBtn = root.querySelector<HTMLButtonElement>('#confirm-all');
  function refreshConfirmAllVisibility(): void {
    if (!confirmAllBtn) return;
    const remaining = root.querySelectorAll('button[data-confirm-id]').length;
    confirmAllBtn.style.display = remaining > 0 ? '' : 'none';
  }
  refreshConfirmAllVisibility();
  if (confirmAllBtn) {
    confirmAllBtn.onclick = () => {
      root.querySelectorAll<HTMLButtonElement>('button[data-confirm-id]').forEach((b) => b.click());
      refreshConfirmAllVisibility();
    };
  }
  // Wrap each row's confirm onclick to also refresh the Confirm-all visibility.
  root.querySelectorAll<HTMLButtonElement>('button[data-confirm-id]').forEach((b) => {
    const prior = b.onclick;
    b.onclick = (ev) => {
      if (prior) prior.call(b, ev);
      refreshConfirmAllVisibility();
    };
  });

  // Shared "after a regen succeeds" DOM-patcher — used by both the ↻ no-hint
  // path and the ✎ with-hint path so a future change touches one place.
  async function runRegen(rowId: string, hint: string | undefined, btn: HTMLButtonElement, originalLabel: string): Promise<void> {
    const row = root.querySelector<HTMLDivElement>(`div[data-row-id="${rowId}"]`);
    const input = root.querySelector<HTMLInputElement | HTMLTextAreaElement>(`#${rowId}`);
    if (!row || !input) return;
    const sel = (input.dataset.edit ?? '').slice('form.'.length);
    if (!sel) return;
    btn.disabled = true;
    btn.textContent = '⋯';
    try {
      const next = await h.onRegenerateField(sel, hint);
      // Defensive: if the background returned nothing (e.g., stale extension
      // before reload, switch case missing) treat it as an error instead of
      // crashing on `next.value`.
      if (!next || typeof next.value !== 'string') {
        throw new Error('No answer returned. Reload the extension at chrome://extensions and try again.');
      }
      valueMap[sel] = next;
      h.onEdit(`form.${sel}`); h.onChange({ valueMap });
      input.value = next.value;
      const pill = row.querySelector<HTMLSpanElement>('.pill');
      if (pill) pill.outerHTML = answerPillHtml(next);
      row.classList.toggle('flag', !!next.flagged);
      if (!next.flagged) row.querySelector<HTMLButtonElement>('button[data-confirm-id]')?.remove();
    } catch (e) {
      console.error('regenerate field failed', e);
      btn.title = String((e as Error).message);
    } finally {
      btn.textContent = originalLabel;
      btn.disabled = false;
    }
  }

  // ↻ — regen with no guidance.
  root.querySelectorAll<HTMLButtonElement>('button[data-regen-id]').forEach((btn) => {
    btn.onclick = () => { void runRegen(btn.dataset.regenId!, undefined, btn, '↻'); };
  });

  // ✎ — toggle a small inline form for user guidance, then regen on Submit.
  root.querySelectorAll<HTMLButtonElement>('button[data-hint-id]').forEach((btn) => {
    btn.onclick = () => {
      const id = btn.dataset.hintId!;
      const form = root.querySelector<HTMLDivElement>(`div[data-hint-form="${id}"]`);
      if (!form) return;
      const showing = !form.hidden;
      form.hidden = showing;
      if (!showing) form.querySelector<HTMLTextAreaElement>('.hint-input')?.focus();
    };
  });
  root.querySelectorAll<HTMLDivElement>('div[data-hint-form]').forEach((form) => {
    const id = form.dataset.hintForm!;
    const input = form.querySelector<HTMLTextAreaElement>('.hint-input')!;
    const submit = form.querySelector<HTMLButtonElement>('.hint-submit')!;
    const cancel = form.querySelector<HTMLButtonElement>('.hint-cancel')!;
    cancel.onclick = () => { input.value = ''; form.hidden = true; };
    submit.onclick = async () => {
      const hint = input.value.trim();
      if (!hint) { input.focus(); return; }
      await runRegen(id, hint, submit, 'Regenerate with this guidance');
      form.hidden = true;
      input.value = '';
    };
  });

  root.querySelector<HTMLButtonElement>('#back')!.onclick = h.onBack;
  root.querySelector<HTMLButtonElement>('#regen')!.onclick = h.onRegenerate;
  root.querySelector<HTMLButtonElement>('#fill')!.onclick = h.onFill;
  root.querySelector<HTMLButtonElement>('#clear-everything')!.onclick = () => {
    if (confirm('Clear the apply page, delete the saved draft for this job, and start over?')) {
      void h.onClearEverything();
    }
  };
}
