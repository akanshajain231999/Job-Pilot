import { describe, it, expect } from 'vitest';
import { buildValueMap } from '../src/shared/field-mapping';
import type { Profile, ApplicationData } from '../src/shared/types';

const profile: Profile = {
  resumeMarkdown: '# Resume',
  personalWebsiteUrl: null,
  preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] },
  contact: {
    name: 'Sam Q. Public',
    email: 'sam@example.com',
    phone: '+1-555-0100',
    links: [
      { label: 'LinkedIn', url: 'https://linkedin.com/in/sam' },
      { label: 'GitHub', url: 'https://github.com/sam' },
      { label: 'Portfolio', url: 'https://sam.dev' },
    ],
  },
};

const appData: ApplicationData = {
  legalFirstName: 'Samuel',
  legalLastName: 'Public',
  preferredFirstName: 'Sam',
  city: 'San Francisco',
  state: 'CA',
  country: 'United States',
  workAuthorized: true,
  requiresSponsorship: false,
  howDidYouHear: 'Other',
  eeo: { gender: 'Decline to self-identify', race: 'Decline to self-identify', veteran: 'I do not wish to answer', disability: 'I do not wish to answer' },
  customAnswers: {},
};

describe('buildValueMap', () => {
  it('uses ApplicationData legal name for firstName/lastName', () => {
    const map = buildValueMap({ profile, appData, coverLetterMd: null });
    expect(map.firstName).toBe('Samuel');
    expect(map.lastName).toBe('Public');
    expect(map.preferredFirstName).toBe('Sam');
  });

  it('uses Profile contact for email and phone', () => {
    const map = buildValueMap({ profile, appData, coverLetterMd: null });
    expect(map.email).toBe('sam@example.com');
    expect(map.phone).toBe('+1-555-0100');
  });

  it('extracts links by label match (case-insensitive)', () => {
    const map = buildValueMap({ profile, appData, coverLetterMd: null });
    expect(map.linkedinUrl).toBe('https://linkedin.com/in/sam');
    expect(map.githubUrl).toBe('https://github.com/sam');
    expect(map.portfolioUrl).toBe('https://sam.dev');
  });

  it('serializes booleans as Yes/No', () => {
    const map = buildValueMap({ profile, appData, coverLetterMd: null });
    expect(map.workAuthorized).toBe('Yes');
    expect(map.requiresSponsorship).toBe('No');
  });

  it('passes through EEO defaults', () => {
    const map = buildValueMap({ profile, appData, coverLetterMd: null });
    expect(map.eeoGender).toBe('Decline to self-identify');
    expect(map.eeoVeteran).toBe('I do not wish to answer');
  });

  it('includes coverLetterText when provided, omits when null', () => {
    expect(buildValueMap({ profile, appData, coverLetterMd: 'Dear team...' }).coverLetterText).toBe('Dear team...');
    expect(buildValueMap({ profile, appData, coverLetterMd: null }).coverLetterText).toBeUndefined();
  });

  it('never sets resumeFile (always uploaded by user)', () => {
    const map = buildValueMap({ profile, appData, coverLetterMd: 'cl' });
    expect(map.resumeFile).toBeUndefined();
  });

  it('omits phone when null', () => {
    const noPhone: Profile = { ...profile, contact: { ...profile.contact, phone: null } };
    expect(buildValueMap({ profile: noPhone, appData, coverLetterMd: null }).phone).toBeUndefined();
  });

  it('produces the same canonical keys when personalWebsiteUrl is set', () => {
    const withSite = { ...profile, personalWebsiteUrl: 'https://example.com' };
    const baseline = buildValueMap({ profile, appData, coverLetterMd: null });
    const withSiteMap = buildValueMap({ profile: withSite, appData, coverLetterMd: null });
    expect(Object.keys(withSiteMap).sort()).toEqual(Object.keys(baseline).sort());
  });
});
