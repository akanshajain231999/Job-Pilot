// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderProfileForm, readProfileForm } from '../../src/panel/views/profile-form';
import { emptyProfile } from '../../src/shared/types';
import type { MasterProfile } from '../../src/shared/types';

describe('profile-form (demographics + workAuth)', () => {
  let root: HTMLDivElement;
  beforeEach(() => {
    root = document.createElement('div');
    document.body.appendChild(root);
  });

  it('renders selects with the current profile values', () => {
    const base: MasterProfile = {
      ...emptyProfile(),
      contact: { ...emptyProfile().contact, name: 'Akansha', email: 'a@x.com' },
      demographics: { gender: 'Female', hispanicLatino: 'No', race: 'Asian', veteranStatus: '', disabilityStatus: '' },
      workAuth: { authorizedToWork: 'Yes', requiresSponsorship: 'No' },
    };
    renderProfileForm(root, base);
    expect((root.querySelector('#gender') as HTMLSelectElement).value).toBe('Female');
    expect((root.querySelector('#hispanicLatino') as HTMLSelectElement).value).toBe('No');
    expect((root.querySelector('#race') as HTMLSelectElement).value).toBe('Asian');
    expect((root.querySelector('#veteranStatus') as HTMLSelectElement).value).toBe('');
    expect((root.querySelector('#disabilityStatus') as HTMLSelectElement).value).toBe('');
    expect((root.querySelector('#authorizedToWork') as HTMLSelectElement).value).toBe('Yes');
    expect((root.querySelector('#requiresSponsorship') as HTMLSelectElement).value).toBe('No');
  });

  it('readProfileForm round-trips demographics + workAuth', () => {
    const base = emptyProfile();
    renderProfileForm(root, base);
    (root.querySelector('#name') as HTMLInputElement).value = 'Akansha Jain';
    (root.querySelector('#email') as HTMLInputElement).value = 'a@x.com';
    (root.querySelector('#gender') as HTMLSelectElement).value = 'Non-binary';
    (root.querySelector('#hispanicLatino') as HTMLSelectElement).value = 'Decline to self-identify';
    (root.querySelector('#race') as HTMLSelectElement).value = 'Two or more races';
    (root.querySelector('#veteranStatus') as HTMLSelectElement).value = 'I am not a protected veteran';
    (root.querySelector('#disabilityStatus') as HTMLSelectElement).value = 'I do not wish to answer';
    (root.querySelector('#authorizedToWork') as HTMLSelectElement).value = 'Yes';
    (root.querySelector('#requiresSponsorship') as HTMLSelectElement).value = 'No';

    const out = readProfileForm(root, base);
    expect(out.contact.name).toBe('Akansha Jain');
    expect(out.contact.email).toBe('a@x.com');
    expect(out.demographics).toEqual({
      gender: 'Non-binary',
      hispanicLatino: 'Decline to self-identify',
      race: 'Two or more races',
      veteranStatus: 'I am not a protected veteran',
      disabilityStatus: 'I do not wish to answer',
    });
    expect(out.workAuth).toEqual({ authorizedToWork: 'Yes', requiresSponsorship: 'No' });
  });

  it('preserves blanks for skipped fields (decline-by-omission)', () => {
    const base = emptyProfile();
    renderProfileForm(root, base);
    (root.querySelector('#name') as HTMLInputElement).value = 'Akansha';
    (root.querySelector('#email') as HTMLInputElement).value = 'a@x.com';
    // leave every demographic + workAuth select at the default ''
    const out = readProfileForm(root, base);
    expect(out.demographics.gender).toBe('');
    expect(out.demographics.race).toBe('');
    expect(out.workAuth.authorizedToWork).toBe('');
    expect(out.workAuth.requiresSponsorship).toBe('');
  });

  it('carries experience/education/projects/certifications through from base (not in the form)', () => {
    const base: MasterProfile = {
      ...emptyProfile(),
      contact: { ...emptyProfile().contact, name: 'A', email: 'a@x' },
      experience: [{ company: 'Anthropic', title: 'PM', start: '2024', end: 'present', bullets: ['shipped X'] }],
      education: [{ school: 'IIT', degree: 'BTech', field: 'CS', start: '2018', end: '2022' }],
      projects: [{ name: 'Side', description: 'd', link: '' }],
      certifications: ['AWS'],
    };
    renderProfileForm(root, base);
    const out = readProfileForm(root, base);
    expect(out.experience).toEqual(base.experience);
    expect(out.education).toEqual(base.education);
    expect(out.projects).toEqual(base.projects);
    expect(out.certifications).toEqual(base.certifications);
  });
});
