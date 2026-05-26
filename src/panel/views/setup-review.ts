import { send, navigate, setupCtx } from '../app';
import { renderProfileForm, readProfileForm } from './profile-form';
import { emptyProfile, emptyDesignSpec } from '../../shared/types';
import type { MasterProfile, DesignSpec } from '../../shared/types';

export function renderReview(root: HTMLElement): void {
  const base: MasterProfile = setupCtx.parsed?.masterProfile ?? emptyProfile();
  const designSpec: DesignSpec = setupCtx.parsed?.designSpec ?? emptyDesignSpec();

  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <div class="steps"><div class="dot on"></div><div class="dot on"></div><div class="dot on"></div></div>
      <h2>Review your profile</h2>
      <p class="hint">Claude extracted this from your resume. Edit anything that's off — this becomes the source of truth for every application.</p>
      <div id="form"></div>
      <p id="err" class="error" hidden></p>
      <div class="row">
        <button id="back" class="btn ghost">Back</button>
        <button id="save" class="btn primary">Save &amp; finish</button>
      </div>
    </div>`;

  renderProfileForm(root.querySelector<HTMLDivElement>('#form')!, base);
  root.querySelector<HTMLButtonElement>('#back')!.onclick = () => navigate('resume');

  root.querySelector<HTMLButtonElement>('#save')!.onclick = async () => {
    const err = root.querySelector<HTMLParagraphElement>('#err')!;
    const profile = readProfileForm(root, base);
    if (!profile.contact.name || !profile.contact.email) {
      err.textContent = 'Name and email are required.'; err.hidden = false; return;
    }
    await send({ type: 'saveProfile', masterProfile: profile, designSpec });
    setupCtx.parsed = null;
    navigate('main');
  };
}
