import { send, navigate } from '../app';
import type { StoredProfile } from '../../shared/types';

export async function renderMain(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <h2>You're set up</h2>
      <p class="hint" id="who">Loading…</p>
      <div class="row"><button id="apply" class="btn primary">Apply on this page</button></div>
      <div class="row" style="margin-top:8px"><button id="tailor" class="btn ghost">Tailor for a job (paste JD)</button></div>
    </div>`;
  root.querySelector<HTMLButtonElement>('#apply')!.onclick = () => navigate('apply');
  root.querySelector<HTMLButtonElement>('#tailor')!.onclick = () => navigate('documents');
  const profile = await send<StoredProfile>({ type: 'getProfile' });
  root.querySelector('#who')!.textContent = profile
    ? `Master profile saved for ${profile.masterProfile.contact.name || 'you'}.`
    : 'No profile found.';
}
