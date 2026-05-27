import { send, navigate } from '../app';
import type { StoredProfile } from '../../shared/types';

export async function renderMain(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <h2>You're set up</h2>
      <p class="hint" id="who">Loading…</p>
      <div class="row"><button id="tailor" class="btn primary">Tailor for a job</button></div>
      <div class="banner" style="margin-top:14px">🚧 Form-filling &amp; auto-attach arrive in the next sub-projects. Your profile is saved and ready.</div>
    </div>`;
  root.querySelector<HTMLButtonElement>('#tailor')!.onclick = () => navigate('documents');
  const profile = await send<StoredProfile>({ type: 'getProfile' });
  root.querySelector('#who')!.textContent = profile
    ? `Master profile saved for ${profile.masterProfile.contact.name || 'you'}.`
    : 'No profile found.';
}
