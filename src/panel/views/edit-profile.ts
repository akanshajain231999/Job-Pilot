import { send, navigate } from '../app';
import { renderProfileForm, readProfileForm } from './profile-form';
import { emptyProfile, emptyDesignSpec } from '../../shared/types';
import type { MasterProfile, DesignSpec, StoredProfile } from '../../shared/types';

// Post-setup profile editor. Loads the current saved profile, lets the user
// change anything, saves back to storage. Reachable from Settings.
export async function renderEditProfile(root: HTMLElement): Promise<void> {
  const stored = await send<StoredProfile>({ type: 'getProfile' });
  const base: MasterProfile = stored?.masterProfile ?? emptyProfile();
  const designSpec: DesignSpec = stored?.designSpec ?? emptyDesignSpec();

  root.innerHTML = `
    <div class="top">
      <div class="logo">J</div><div class="brand">Job Pilot</div>
      <div class="right"><button id="back" class="btn ghost" style="width:auto;padding:6px 12px">Back</button></div>
    </div>
    <div class="body">
      <h2>Edit master profile</h2>
      <p class="hint">Update anything that's changed — this is the source of truth for every future application.</p>
      <div id="form"></div>
      <p id="err" class="error" hidden></p>
      <div class="row">
        <button id="cancel" class="btn ghost">Cancel</button>
        <button id="save" class="btn primary">Save changes</button>
      </div>
    </div>`;

  renderProfileForm(root.querySelector<HTMLDivElement>('#form')!, base);
  root.querySelector<HTMLButtonElement>('#back')!.onclick = () => navigate('settings');
  root.querySelector<HTMLButtonElement>('#cancel')!.onclick = () => navigate('settings');
  root.querySelector<HTMLButtonElement>('#save')!.onclick = async () => {
    const err = root.querySelector<HTMLParagraphElement>('#err')!;
    const profile = readProfileForm(root, base);
    if (!profile.contact.name || !profile.contact.email) {
      err.textContent = 'Name and email are required.'; err.hidden = false; return;
    }
    err.hidden = true;
    await send({ type: 'saveProfile', masterProfile: profile, designSpec });
    navigate('settings');
  };
}
