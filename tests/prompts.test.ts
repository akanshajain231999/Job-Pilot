import { describe, it, expect } from 'vitest';
import { tailorResumePrompt, coverLetterPrompt, answerFormFieldsPrompt } from '../src/shared/prompts';
import type { Profile, JobPosting, FormSchema, ApplicationData } from '../src/shared/types';

const profile: Profile = {
  resumeMarkdown: '# Resume of Sam',
  personalWebsiteUrl: 'https://example.com',
  preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] },
  contact: { name: 'Sam', email: 'sam@example.com', phone: null, links: [] },
};

const jd: JobPosting = {
  url: 'https://job-boards.greenhouse.io/x/y',
  title: 'Engineer',
  jdText: 'We are hiring.',
  scrapedAt: '2026-05-21T00:00:00Z',
};

const appData: ApplicationData = {
  legalFirstName: 'Samuel', legalLastName: 'Public',
  city: 'SF', state: 'CA', country: 'United States',
  workAuthorized: true, requiresSponsorship: false,
  howDidYouHear: 'Other',
  eeo: { gender: 'Decline to self-identify', race: 'Decline to self-identify', veteran: 'I do not wish to answer', disability: 'I do not wish to answer' },
  customAnswers: {},
};

describe('tailorResumePrompt', () => {
  it('omits PERSONAL WEBSITE section when websiteText is empty', () => {
    const p = tailorResumePrompt(profile, jd, '');
    expect(p).not.toMatch(/PERSONAL WEBSITE/);
  });
  it('includes PERSONAL WEBSITE section when provided', () => {
    const p = tailorResumePrompt(profile, jd, 'website content here');
    expect(p).toMatch(/PERSONAL WEBSITE/);
    expect(p).toMatch(/website content here/);
  });
});

describe('coverLetterPrompt', () => {
  it('includes website section when provided', () => {
    const p = coverLetterPrompt(profile, null, jd, 'web text');
    expect(p).toMatch(/PERSONAL WEBSITE/);
    expect(p).toMatch(/web text/);
  });
});

describe('answerFormFieldsPrompt', () => {
  const schema: FormSchema = [
    { fieldId: 'years_python', label: 'Years of Python', type: 'number', required: true },
    { fieldId: 'why', label: 'Why this role?', type: 'textarea', required: true },
  ];

  it('includes profile + resume + JD + fields JSON', () => {
    const p = answerFormFieldsPrompt({
      profile, appData, jd,
      resumeMarkdown: '# Resume',
      tailoredResumeMarkdown: null,
      websiteText: '',
      fields: schema,
    });
    expect(p).toMatch(/APPLICANT PROFILE/);
    expect(p).toMatch(/RESUME/);
    expect(p).toMatch(/JOB DESCRIPTION/);
    expect(p).toMatch(/FORM FIELDS TO ANSWER/);
    expect(p).toMatch(/years_python/);
    expect(p).toMatch(/why/);
  });

  it('truncates JD to 4000 chars', () => {
    const longJd = { ...jd, jdText: 'x'.repeat(8000) };
    const p = answerFormFieldsPrompt({
      profile, appData, jd: longJd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '', fields: schema,
    });
    const after = p.split('JOB DESCRIPTION')[1] ?? '';
    const before = after.split('FORM FIELDS TO ANSWER')[0] ?? '';
    expect(before.length).toBeLessThan(4500);
  });

  it('prefers tailored resume when provided', () => {
    const p = answerFormFieldsPrompt({
      profile, appData, jd,
      resumeMarkdown: '# Original',
      tailoredResumeMarkdown: '# Tailored',
      websiteText: '', fields: schema,
    });
    expect(p).toMatch(/# Tailored/);
    expect(p).not.toMatch(/# Original/);
  });
});
