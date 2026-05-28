import { send, navigate } from '../app';
import type { StoredProfile } from '../../shared/types';

export async function renderMain(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <h2>You're set up</h2>
      <p class="hint" id="who">Loading…</p>
      <div class="row"><button id="apply" class="btn primary">Apply on this page</button></div>
      <div class="row" style="margin-top:8px"><button id="apply-url" class="btn ghost">Apply by URL</button></div>
      <div class="row" style="margin-top:8px"><button id="tailor" class="btn ghost">Tailor for a job (paste JD)</button></div>

      <div id="apply-url-form" style="display:none;margin-top:12px">
        <label class="field">Paste the job apply URL
          <input id="apply-url-input" type="url" placeholder="https://jobs.lever.co/... or https://boards.greenhouse.io/..." />
        </label>
        <p class="hint" id="apply-url-error" style="color:var(--warn);display:none"></p>
        <div class="row"><button id="apply-url-go" class="btn primary">Open &amp; start apply</button></div>
        <p class="hint">Opens the page in a new tab and jumps to Detect.</p>
      </div>
    </div>`;
  root.querySelector<HTMLButtonElement>('#apply')!.onclick = () => navigate('apply');
  root.querySelector<HTMLButtonElement>('#tailor')!.onclick = () => navigate('documents');

  const urlForm = root.querySelector<HTMLDivElement>('#apply-url-form')!;
  const urlInput = root.querySelector<HTMLInputElement>('#apply-url-input')!;
  const urlError = root.querySelector<HTMLParagraphElement>('#apply-url-error')!;
  root.querySelector<HTMLButtonElement>('#apply-url')!.onclick = () => {
    urlForm.style.display = urlForm.style.display === 'none' ? 'block' : 'none';
    if (urlForm.style.display === 'block') urlInput.focus();
  };
  root.querySelector<HTMLButtonElement>('#apply-url-go')!.onclick = async () => {
    const raw = urlInput.value.trim();
    let parsed: URL;
    try { parsed = new URL(raw); } catch {
      urlError.textContent = 'That doesn’t look like a valid URL.';
      urlError.style.display = 'block';
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      urlError.textContent = 'URL must start with http:// or https://';
      urlError.style.display = 'block';
      return;
    }
    urlError.style.display = 'none';
    // Open the apply page in a new active tab so ats-state evaluates it,
    // then jump the panel to the apply view.
    await chrome.tabs.create({ url: parsed.toString(), active: true });
    navigate('apply');
  };

  const profile = await send<StoredProfile>({ type: 'getProfile' });
  root.querySelector('#who')!.textContent = profile
    ? `Master profile saved for ${profile.masterProfile.contact.name || 'you'}.`
    : 'No profile found.';
}
