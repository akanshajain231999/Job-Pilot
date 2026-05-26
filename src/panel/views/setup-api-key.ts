import { send, navigate } from '../app';
import type { ValidateResult } from '../../shared/types';

export function renderApiKey(root: HTMLElement): void {
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <div class="steps"><div class="dot on"></div><div class="dot"></div><div class="dot"></div></div>
      <h2>Connect your AI key</h2>
      <p class="hint">Job Pilot uses Claude to tailor your resume, write cover letters, and answer questions. Your key is stored locally — nothing leaves your machine except calls to Anthropic.</p>
      <label class="field">Anthropic API key <span class="req">*</span>
        <input id="apiKey" type="password" placeholder="sk-ant-…" autocomplete="off" />
      </label>
      <div class="banner">🔒 Stored only in your browser. Change or remove it anytime in Settings.</div>
      <p id="err" class="error" hidden></p>
      <button id="go" class="btn primary">Validate &amp; continue</button>
    </div>`;
  const input = root.querySelector<HTMLInputElement>('#apiKey')!;
  const btn = root.querySelector<HTMLButtonElement>('#go')!;
  const err = root.querySelector<HTMLParagraphElement>('#err')!;

  btn.onclick = async () => {
    const key = input.value.trim();
    err.hidden = true;
    if (!key.startsWith('sk-ant-')) { err.textContent = 'That does not look like an Anthropic key (starts with sk-ant-).'; err.hidden = false; return; }
    btn.disabled = true; btn.textContent = 'Validating…';
    try {
      const res = await send<ValidateResult>({ type: 'validateApiKey', apiKey: key });
      if (!res.ok) { err.textContent = `Key rejected: ${res.error}`; err.hidden = false; return; }
      await send({ type: 'setApiKey', apiKey: key });
      navigate('resume');
    } catch (e) {
      err.textContent = String((e as Error).message); err.hidden = false;
    } finally {
      btn.disabled = false; btn.textContent = 'Validate & continue';
    }
  };
}
