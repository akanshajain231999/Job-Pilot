import { describe, it, expect } from 'vitest';
import { tailorResumePrompt, coverLetterPrompt } from '../src/shared/prompts';
import type { Profile, JobPosting } from '../src/shared/types';

const profile: Profile = {
  resumeMarkdown: '# Sam Public\n- Built X at Acme',
  preferences: { targetRoles: ['SWE'], locations: ['Remote'], minSalary: null, mustHaves: ['Remote'], dealbreakers: ['On-call'] },
  contact: { name: 'Sam', email: 's@x.com', phone: null, links: [] },
};
const jd: JobPosting = {
  url: 'https://x.com/jd',
  title: 'Senior Engineer',
  jdText: 'We need someone who can build X.',
  scrapedAt: '2026-05-20T00:00:00Z',
};

describe('tailorResumePrompt', () => {
  it('includes the resume markdown verbatim', () => {
    expect(tailorResumePrompt(profile, jd)).toContain(profile.resumeMarkdown);
  });
  it('includes the JD text verbatim', () => {
    expect(tailorResumePrompt(profile, jd)).toContain(jd.jdText);
  });
  it('mentions the job title', () => {
    expect(tailorResumePrompt(profile, jd)).toContain('Senior Engineer');
  });
  it('asks for markdown output', () => {
    expect(tailorResumePrompt(profile, jd).toLowerCase()).toContain('markdown');
  });
});

describe('coverLetterPrompt', () => {
  it('includes tailored resume markdown when provided', () => {
    expect(coverLetterPrompt(profile, '# Tailored\n- thing', jd)).toContain('# Tailored');
  });
  it('falls back to original resume markdown when no tailored version', () => {
    expect(coverLetterPrompt(profile, null, jd)).toContain(profile.resumeMarkdown);
  });
  it('includes JD text', () => {
    expect(coverLetterPrompt(profile, null, jd)).toContain(jd.jdText);
  });
});
