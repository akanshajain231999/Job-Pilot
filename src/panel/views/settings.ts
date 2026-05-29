import { send, navigate } from '../app';
import type { StoredProfile } from '../../shared/types';

export async function renderSettings(root: HTMLElement): Promise<void> {
  const [apiKey, profile, debug] = await Promise.all([
    send<string | null>({ type: 'getApiKey' }),
    send<StoredProfile>({ type: 'getProfile' }),
    send<boolean>({ type: 'getDebug' }),
  ]);
  const masked = apiKey ? `sk-ant-••••${apiKey.slice(-4)}` : 'not set';
  root.innerHTML = `
    <div class="top"><div class="logo">J</div><div class="brand">Job Pilot</div></div>
    <div class="body">
      <h2>Settings</h2>
      <div class="card"><h3>Account</h3>
        <div class="toggle"><div><div>Anthropic API key</div><div class="hint">${masked}</div></div></div>
        <div class="toggle"><div><div>Master profile</div><div class="hint">${profile?.masterProfile.contact.name ?? 'none'}</div></div>
          <button id="edit-profile-btn" class="btn ghost" style="width:auto;padding:4px 10px;font-size:12px">Edit</button>
        </div>
      </div>
      <div class="card"><h3>Developer</h3>
        <div class="toggle"><div><div>Debug mode</div><div class="hint">Print every log to the Chrome console</div></div>
          <div id="sw" class="sw ${debug ? 'on' : ''}"></div></div>
      </div>
    </div>`;
  const sw = root.querySelector<HTMLDivElement>('#sw')!;
  sw.onclick = async () => {
    const on = !sw.classList.contains('on');
    sw.classList.toggle('on', on);
    await send({ type: 'setDebug', on });
  };
  const editBtn = root.querySelector<HTMLButtonElement>('#edit-profile-btn');
  if (editBtn) editBtn.onclick = () => navigate('edit-profile');
}
