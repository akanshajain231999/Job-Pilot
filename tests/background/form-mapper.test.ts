import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/background/anthropic-client', () => ({
  callClaudeJson: vi.fn(async () => ({
    answers: [
      { selector: '[name="auth_radio"]', answer: 'yes', confidence: 0.9 },
      { selector: '#years_python', answer: '5', confidence: 0.4 },
      { selector: '#custom_42', answer: 'Because I admire the mission.', confidence: 0.8 },
    ],
  })),
}));

import { mapFields } from '../../src/background/form-mapper';
import type { FormSchema, MasterProfile, JobArtifact } from '../../src/shared/types';

const profile: MasterProfile = {
  contact: { name: 'Akansha Jain', email: 'a@x.com', phone: '+1 555', city: 'San Jose', state: 'CA', country: 'USA' },
  links: { linkedin: 'linkedin.com/in/akansha', github: '', website: '' },
  summary: 's', experience: [], education: [], skills: ['Python'], projects: [], certifications: [],
  demographics: { gender: 'Female', hispanicLatino: 'No', race: 'Asian', veteranStatus: '', disabilityStatus: '' },
  workAuth: { authorizedToWork: 'Yes', requiresSponsorship: 'No' },
};
const artifact: JobArtifact = {
  jobUrl: 'u', jobTitle: 't', jdText: 'We need Python.', tailored: { summary: '', experience: [], skills: [] },
  letterText: 'Dear team', resumePdf: '', coverPdf: '', createdAt: '2026-05-27',
};
const schema: FormSchema = {
  url: 'u',
  fileInputs: [],
  fields: [
    { selector: '#first_name', label: 'First Name', name: 'first_name', type: 'text', required: true },
    { selector: '#email', label: 'Email', name: 'email', type: 'email', required: true },
    { selector: '#linkedin', label: 'LinkedIn URL', name: 'linkedin', type: 'text', required: false },
    { selector: '#gender', label: 'Gender', name: 'gender', type: 'select', required: false, options: [{ value: 'Female', label: 'Female' }] },
    { selector: '[name="auth_radio"]', label: 'Authorized to work?', name: 'auth_radio', type: 'radio', required: false, options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
    { selector: '#years_python', label: 'Years of Python', name: 'years_python', type: 'text', required: true },
    { selector: '#custom_42', label: 'Why do you want to work here?', name: 'custom_42', type: 'textarea', required: true },
    // Greenhouse-style phone-country widget — small select labeled "Country"
    // with options carrying dialing codes. Mapper should resolve from
    // profile.contact.phone's leading "+1", not profile.contact.country.
    { selector: '#country', label: 'Country', name: 'country', type: 'select', required: false, options: [
      { value: 'us', label: 'United States (+1)' },
      { value: 'gb', label: 'United Kingdom (+44)' },
      { value: 'in', label: 'India (+91)' },
    ] },
  ],
};

describe('mapFields', () => {
  let vm: Awaited<ReturnType<typeof mapFields>>;
  beforeEach(async () => { vm = await mapFields(schema, profile, artifact, 'key'); });

  it('fills canonical fields from profile', () => {
    expect(vm['#first_name']).toEqual({ value: 'Akansha', source: 'profile' });
    expect(vm['#email']!.value).toBe('a@x.com');
    expect(vm['#linkedin']!.value).toBe('linkedin.com/in/akansha');
  });
  it('fills demographic fields from profile with review flag (coerced to form option)', () => {
    expect(vm['#gender']).toEqual({ value: 'Female', source: 'profile', flagged: 'review' });
  });
  it('fills work auth from profile with review flag (yes/no constrained)', () => {
    expect(vm['[name="auth_radio"]']).toEqual({ value: 'yes', source: 'profile', flagged: 'review' });
  });
  it('uses AI answers for non-demographic custom questions, with confidence flags', () => {
    expect(vm['#years_python']).toMatchObject({ value: '5', source: 'ai', flagged: 'review' }); // 0.4 < 0.7
    expect(vm['#custom_42']!.value).toContain('mission');
  });
  it('resolves the Greenhouse "Country" phone-code widget from the user phone dialing code', () => {
    // profile.contact.phone = '+1 555' -> '+1' -> "United States (+1)" option value "us"
    expect(vm['#country']).toEqual({ value: 'us', source: 'profile' });
  });
});

describe('coerceOption (select/radio answer matching)', () => {
  it('substring-matches a short AI answer to a longer option label', async () => {
    const schema2: FormSchema = {
      url: 'u', fileInputs: [],
      fields: [{ selector: '#led', label: 'Have you led customer discussions?', name: 'led', type: 'select', required: true,
        options: [
          { value: 'freq', label: 'Yes, frequently' },
          { value: 'occ',  label: 'Occasionally' },
          { value: 'rare', label: 'Rarely' },
          { value: 'never', label: 'Never' },
        ] }],
    };
    const cc = await import('../../src/background/anthropic-client');
    vi.mocked(cc.callClaudeJson).mockResolvedValueOnce({
      answers: [{ selector: '#led', answer: 'yes', confidence: 0.85 }],
    } as any);
    const out = await mapFields(schema2, profile, artifact, 'key');
    expect(out['#led']).toMatchObject({ value: 'freq', source: 'ai' });
  });

  it('falls back to word-overlap when neither exact nor substring matches', async () => {
    const schema2: FormSchema = {
      url: 'u', fileInputs: [],
      fields: [{ selector: '#fam', label: 'How familiar are you with RAG?', name: 'fam', type: 'select', required: true,
        options: [
          { value: 'a', label: 'Highly familiar' },
          { value: 'b', label: 'Somewhat familiar' },
          { value: 'c', label: 'Not familiar at all' },
        ] }],
    };
    const cc = await import('../../src/background/anthropic-client');
    vi.mocked(cc.callClaudeJson).mockResolvedValueOnce({
      answers: [{ selector: '#fam', answer: 'Highly — I have built production RAG systems', confidence: 0.9 }],
    } as any);
    const out = await mapFields(schema2, profile, artifact, 'key');
    expect(out['#fam']).toMatchObject({ value: 'a', source: 'ai' });
  });

  it('refuses to fill a dropdown when options is empty (combobox we could not parse)', async () => {
    const schema2: FormSchema = {
      url: 'u', fileInputs: [],
      fields: [{ selector: '#mystery', label: 'Pick one', name: 'mystery', type: 'select', required: true, options: [] }],
    };
    const cc = await import('../../src/background/anthropic-client');
    vi.mocked(cc.callClaudeJson).mockResolvedValueOnce({
      answers: [{ selector: '#mystery', answer: 'something the AI made up', confidence: 0.9 }],
    } as any);
    const out = await mapFields(schema2, profile, artifact, 'key');
    expect(out['#mystery']).toMatchObject({ value: '', source: 'ai', flagged: 'review' });
  });

  it('returns the value untouched for fields without options', async () => {
    const schema2: FormSchema = {
      url: 'u', fileInputs: [],
      fields: [{ selector: '#why', label: 'Why us?', name: 'why', type: 'textarea', required: true }],
    };
    const cc = await import('../../src/background/anthropic-client');
    vi.mocked(cc.callClaudeJson).mockResolvedValueOnce({
      answers: [{ selector: '#why', answer: 'Because the mission resonates.', confidence: 0.9 }],
    } as any);
    const out = await mapFields(schema2, profile, artifact, 'key');
    expect(out['#why']).toMatchObject({ value: 'Because the mission resonates.' });
  });
});

describe('mapFields with no demographic answers stored', () => {
  it('leaves the matched demographic field blank with sensitive flag', async () => {
    const blankProfile: MasterProfile = {
      ...profile,
      demographics: { gender: '', hispanicLatino: '', race: '', veteranStatus: '', disabilityStatus: '' },
      workAuth: { authorizedToWork: '', requiresSponsorship: '' },
    };
    const vm = await mapFields(schema, blankProfile, artifact, 'key');
    expect(vm['#gender']).toEqual({ value: '', source: 'profile', flagged: 'sensitive' });
  });
});
