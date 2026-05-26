import type { MasterProfile } from '../../shared/types';
import { emptyProfile } from '../../shared/types';

export function renderProfileForm(root: HTMLElement, p: MasterProfile): void {
  const v = (s: string) => s.replace(/"/g, '&quot;');
  root.innerHTML = `
    <form id="profileForm">
      <div class="card"><h3>Contact</h3>
        <label class="field">Full name<input id="name" value="${v(p.contact.name)}" /></label>
        <label class="field">Email<input id="email" value="${v(p.contact.email)}" /></label>
        <label class="field">Phone<input id="phone" value="${v(p.contact.phone)}" /></label>
        <label class="field">City<input id="city" value="${v(p.contact.city)}" /></label>
        <label class="field">State<input id="state" value="${v(p.contact.state)}" /></label>
        <label class="field">Country<input id="country" value="${v(p.contact.country)}" /></label>
      </div>
      <div class="card"><h3>Links</h3>
        <label class="field">LinkedIn<input id="linkedin" value="${v(p.links.linkedin)}" /></label>
        <label class="field">GitHub<input id="github" value="${v(p.links.github)}" /></label>
        <label class="field">Website<input id="website" value="${v(p.links.website)}" /></label>
      </div>
      <div class="card"><h3>Summary</h3>
        <textarea id="summary" rows="4">${p.summary}</textarea>
      </div>
      <div class="card"><h3>Skills (comma-separated)</h3>
        <input id="skills" value="${v(p.skills.join(', '))}" />
      </div>
      <div class="card"><h3>Experience</h3>
        <p class="hint">${p.experience.length} role(s) parsed. Edit in detail later; contact + summary are what applications use most.</p>
        <div class="chips">${p.experience.map(e => `<span class="chip">${e.title || '—'} · ${e.company || '—'}</span>`).join('')}</div>
      </div>
    </form>`;
}

export function readProfileForm(root: HTMLElement, base: MasterProfile): MasterProfile {
  const val = (id: string) => (root.querySelector('#' + id) as HTMLInputElement | HTMLTextAreaElement)?.value.trim() ?? '';
  const p: MasterProfile = { ...emptyProfile(), ...base };
  p.contact = { name: val('name'), email: val('email'), phone: val('phone'), city: val('city'), state: val('state'), country: val('country') };
  p.links = { linkedin: val('linkedin'), github: val('github'), website: val('website') };
  p.summary = val('summary');
  p.skills = val('skills').split(',').map(s => s.trim()).filter(Boolean);
  return p; // experience/education/projects/certifications carried from base (parsed)
}
