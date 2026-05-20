import type { Profile, ApplicationData, ValueMap, CanonicalField } from './types';

const LINK_KEYS: Record<string, CanonicalField> = {
  linkedin: 'linkedinUrl',
  github: 'githubUrl',
  portfolio: 'portfolioUrl',
};

export type BuildValueMapArgs = {
  profile: Profile;
  appData: ApplicationData;
  coverLetterMd: string | null;
};

export function buildValueMap({ profile, appData, coverLetterMd }: BuildValueMapArgs): ValueMap {
  const map: ValueMap = {
    firstName: appData.legalFirstName,
    lastName: appData.legalLastName,
    email: profile.contact.email,
    city: appData.city,
    state: appData.state,
    country: appData.country,
    workAuthorized: appData.workAuthorized ? 'Yes' : 'No',
    requiresSponsorship: appData.requiresSponsorship ? 'Yes' : 'No',
    howDidYouHear: appData.howDidYouHear,
    eeoGender: appData.eeo.gender,
    eeoRace: appData.eeo.race,
    eeoVeteran: appData.eeo.veteran,
    eeoDisability: appData.eeo.disability,
  };

  if (appData.preferredFirstName) map.preferredFirstName = appData.preferredFirstName;
  if (profile.contact.phone) map.phone = profile.contact.phone;

  for (const link of profile.contact.links) {
    const key = LINK_KEYS[link.label.toLowerCase()];
    if (key) map[key] = link.url;
  }

  if (coverLetterMd) map.coverLetterText = coverLetterMd;

  return map;
}
