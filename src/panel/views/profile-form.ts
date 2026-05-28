import type { MasterProfile } from '../../shared/types';
import { emptyProfile } from '../../shared/types';

// Options for the demographic + work-auth selects. Values are the strings stored
// on the profile AND the strings the form-mapper hands to coerceOption — which
// matches them case-insensitively against the apply form's option labels.
const GENDER_OPTS = ['', 'Male', 'Female', 'Non-binary', 'Decline to self-identify'];
const YN_DECLINE_OPTS = ['', 'Yes', 'No', 'Decline to self-identify'];
const RACE_OPTS = [
  '',
  'American Indian or Alaska Native',
  'Asian',
  'Black or African American',
  'Native Hawaiian or Other Pacific Islander',
  'White',
  'Two or more races',
  'Decline to self-identify',
];
const VETERAN_OPTS = ['', 'I am a protected veteran', 'I am not a protected veteran', 'Decline to self-identify'];
const DISABILITY_OPTS = [
  '',
  'Yes, I have a disability, or have had one in the past',
  'No, I do not have a disability and have not had one in the past',
  'I do not wish to answer',
];
const YN_OPTS = ['', 'Yes', 'No'];

function selectHtml(id: string, current: string, opts: string[]): string {
  return `<select id="${id}">${opts.map((o) => {
    const label = o === '' ? '— Select —' : o;
    const sel = o === current ? ' selected' : '';
    return `<option value="${o.replace(/"/g, '&quot;')}"${sel}>${label}</option>`;
  }).join('')}</select>`;
}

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
        <p class="hint">Pre-filled from your resume if URLs were found. Edit anything that's wrong.</p>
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
      <div class="card"><h3>Work authorization</h3>
        <p class="hint">Used to answer the "Are you authorized to work in the US?" and visa-sponsorship questions on apply pages.</p>
        <label class="field">Authorized to work in the US?${selectHtml('authorizedToWork', p.workAuth.authorizedToWork, YN_OPTS)}</label>
        <label class="field">Will you require visa sponsorship now or in the future?${selectHtml('requiresSponsorship', p.workAuth.requiresSponsorship, YN_OPTS)}</label>
      </div>
      <div class="card"><h3>Demographics (optional)</h3>
        <p class="hint">Companies are required to ask these for EEO reporting. Your answers are stored locally and pre-filled on apply forms — Job Pilot always shows them on the Review screen so you can confirm before filling. Leave anything blank to skip.</p>
        <label class="field">Gender${selectHtml('gender', p.demographics.gender, GENDER_OPTS)}</label>
        <label class="field">Are you Hispanic or Latino?${selectHtml('hispanicLatino', p.demographics.hispanicLatino, YN_DECLINE_OPTS)}</label>
        <label class="field">Race${selectHtml('race', p.demographics.race, RACE_OPTS)}</label>
        <label class="field">Veteran status${selectHtml('veteranStatus', p.demographics.veteranStatus, VETERAN_OPTS)}</label>
        <label class="field">Disability status${selectHtml('disabilityStatus', p.demographics.disabilityStatus, DISABILITY_OPTS)}</label>
      </div>
      <div class="card"><h3>Experience</h3>
        <p class="hint">${p.experience.length} role(s) parsed. Edit in detail later; contact + summary are what applications use most.</p>
        <div class="chips">${p.experience.map(e => `<span class="chip">${e.title || '—'} · ${e.company || '—'}</span>`).join('')}</div>
      </div>
    </form>`;
}

export function readProfileForm(root: HTMLElement, base: MasterProfile): MasterProfile {
  const val = (id: string) => (root.querySelector('#' + id) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)?.value.trim() ?? '';
  const p: MasterProfile = { ...emptyProfile(), ...base };
  p.contact = { name: val('name'), email: val('email'), phone: val('phone'), city: val('city'), state: val('state'), country: val('country') };
  p.links = { linkedin: val('linkedin'), github: val('github'), website: val('website') };
  p.summary = val('summary');
  p.skills = val('skills').split(',').map(s => s.trim()).filter(Boolean);
  p.demographics = {
    gender: val('gender'),
    hispanicLatino: val('hispanicLatino'),
    race: val('race'),
    veteranStatus: val('veteranStatus'),
    disabilityStatus: val('disabilityStatus'),
  };
  p.workAuth = {
    authorizedToWork: val('authorizedToWork'),
    requiresSponsorship: val('requiresSponsorship'),
  };
  return p; // experience/education/projects/certifications carried from base (parsed)
}
