import { send, navigate } from '../app';
import type { ApplicationData } from '../../shared/types';

function blank(): ApplicationData {
  return {
    legalFirstName: '', legalLastName: '', preferredFirstName: '',
    city: '', state: '', country: 'United States',
    workAuthorized: true, requiresSponsorship: false,
    howDidYouHear: 'Other',
    eeo: { gender: 'Decline to self-identify', race: 'Decline to self-identify', veteran: 'I do not wish to answer', disability: 'I do not wish to answer' },
    customAnswers: {},
  };
}

export async function renderApplicationData(root: HTMLElement): Promise<void> {
  root.innerHTML = `<p>Loading…</p>`;
  const existing = await send<ApplicationData | null>({ type: 'getApplicationData' });
  const data = existing ?? blank();

  root.innerHTML = `
    <h2>Application data</h2>
    <p>Used to fill Greenhouse forms. Stored locally only.</p>

    <h3>Legal name</h3>
    <label>Legal first name *<input id="legalFirstName" /></label>
    <label>Legal last name *<input id="legalLastName" /></label>
    <label>Preferred first name (optional)<input id="preferredFirstName" /></label>

    <h3>Location</h3>
    <label>City *<input id="city" /></label>
    <label>State *<input id="state" /></label>
    <label>Country<input id="country" /></label>

    <h3>Work authorization (US)</h3>
    <label><input type="checkbox" id="workAuthorized" /> Authorized to work in the US</label>
    <label><input type="checkbox" id="requiresSponsorship" /> Will now or in the future require sponsorship</label>

    <h3>How did you hear about us?</h3>
    <label><input id="howDidYouHear" /></label>

    <h3>EEO (defaults to decline)</h3>
    <label>Gender<input id="gender" /></label>
    <label>Race / ethnicity<input id="race" /></label>
    <label>Veteran status<input id="veteran" /></label>
    <label>Disability status<input id="disability" /></label>

    <div style="margin-top:12px">
      <button id="cancel">Cancel</button>
      <button class="primary" id="save">Save</button>
    </div>
  `;

  const set = (id: string, v: string) => { (root.querySelector('#' + id) as HTMLInputElement).value = v; };
  const setCb = (id: string, v: boolean) => { (root.querySelector('#' + id) as HTMLInputElement).checked = v; };
  const get = (id: string) => (root.querySelector('#' + id) as HTMLInputElement).value.trim();
  const getCb = (id: string) => (root.querySelector('#' + id) as HTMLInputElement).checked;

  set('legalFirstName', data.legalFirstName);
  set('legalLastName', data.legalLastName);
  set('preferredFirstName', data.preferredFirstName ?? '');
  set('city', data.city); set('state', data.state); set('country', data.country);
  setCb('workAuthorized', data.workAuthorized);
  setCb('requiresSponsorship', data.requiresSponsorship);
  set('howDidYouHear', data.howDidYouHear);
  set('gender', data.eeo.gender); set('race', data.eeo.race);
  set('veteran', data.eeo.veteran); set('disability', data.eeo.disability);

  root.querySelector<HTMLButtonElement>('#cancel')!.onclick = () => navigate('main');
  root.querySelector<HTMLButtonElement>('#save')!.onclick = async () => {
    const updated: ApplicationData = {
      legalFirstName: get('legalFirstName'),
      legalLastName: get('legalLastName'),
      preferredFirstName: get('preferredFirstName') || undefined,
      city: get('city'), state: get('state'), country: get('country') || 'United States',
      workAuthorized: getCb('workAuthorized'),
      requiresSponsorship: getCb('requiresSponsorship'),
      howDidYouHear: get('howDidYouHear') || 'Other',
      eeo: { gender: get('gender'), race: get('race'), veteran: get('veteran'), disability: get('disability') },
      customAnswers: data.customAnswers,
    };
    if (!updated.legalFirstName || !updated.legalLastName || !updated.city || !updated.state) {
      alert('Legal name, city, and state are required.');
      return;
    }
    await send({ type: 'updateApplicationData', data: updated });
    navigate('main');
  };
}
