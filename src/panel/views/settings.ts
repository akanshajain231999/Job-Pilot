import { send, navigate } from '../app';
import type { Profile, Artifact } from '../../shared/types';

export async function renderSettings(root: HTMLElement): Promise<void> {
  root.innerHTML = `<p>Loading…</p>`;
  const [profile, apiKey, artifacts] = await Promise.all([
    send<Profile | null>({ type: 'getProfile' }),
    send<string | null>({ type: 'getApiKey' }),
    send<Artifact[]>({ type: 'listArtifacts' }),
  ]);
  root.innerHTML = '';

  const profSec = document.createElement('section');
  profSec.innerHTML = `
    <h3>Profile</h3>
    <label>Name<input id="name" /></label>
    <label>Email<input id="email" /></label>
    <label>Resume (markdown)<textarea id="resume" rows="8"></textarea></label>
    <button class="primary" id="saveProfile">Save profile</button>
  `;
  root.appendChild(profSec);
  if (profile) {
    profSec.querySelector<HTMLInputElement>('#name')!.value = profile.contact.name;
    profSec.querySelector<HTMLInputElement>('#email')!.value = profile.contact.email;
    profSec.querySelector<HTMLTextAreaElement>('#resume')!.value = profile.resumeMarkdown;
  }
  profSec.querySelector<HTMLButtonElement>('#saveProfile')!.onclick = async () => {
    if (!profile) return;
    profile.contact.name = profSec.querySelector<HTMLInputElement>('#name')!.value.trim();
    profile.contact.email = profSec.querySelector<HTMLInputElement>('#email')!.value.trim();
    profile.resumeMarkdown = profSec.querySelector<HTMLTextAreaElement>('#resume')!.value.trim();
    await send({ type: 'updateProfile', profile });
    alert('Profile saved.');
  };

  const appSec = document.createElement('section');
  appSec.style.marginTop = '16px';
  appSec.innerHTML = `<h3>Application data</h3><button id="editAppData">Edit application data</button>`;
  appSec.querySelector<HTMLButtonElement>('#editAppData')!.onclick = () => navigate('application-data');
  root.appendChild(appSec);

  const keySec = document.createElement('section');
  keySec.style.marginTop = '16px';
  keySec.innerHTML = `
    <h3>Anthropic API key</h3>
    <label>API key<input id="apiKey" type="password" /></label>
    <button class="primary" id="saveKey">Save key</button>
  `;
  keySec.querySelector<HTMLInputElement>('#apiKey')!.value = apiKey ?? '';
  keySec.querySelector<HTMLButtonElement>('#saveKey')!.onclick = async () => {
    const v = keySec.querySelector<HTMLInputElement>('#apiKey')!.value.trim();
    await send({ type: 'setApiKey', apiKey: v });
    alert('Key saved.');
  };
  root.appendChild(keySec);

  const artSec = document.createElement('section');
  artSec.style.marginTop = '16px';
  artSec.innerHTML = `<h3>Saved artifacts (${artifacts.length})</h3>`;
  if (artifacts.length > 50) {
    artSec.insertAdjacentHTML('beforeend', `<div class="banner">Storage nearly full. Delete old artifacts.</div>`);
  }
  for (const a of artifacts) {
    const row = document.createElement('div');
    row.style.display = 'flex'; row.style.gap = '8px'; row.style.alignItems = 'center'; row.style.padding = '4px 0';
    row.innerHTML = `<span style="flex:1">${escapeHtml(a.kind)} — ${escapeHtml(a.jobUrl)} (${a.createdAt.slice(0, 10)})</span>`;
    const del = document.createElement('button');
    del.textContent = 'Delete';
    del.onclick = async () => { await send({ type: 'deleteArtifact', id: a.id }); renderSettings(root); };
    row.appendChild(del);
    artSec.appendChild(row);
  }
  root.appendChild(artSec);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
