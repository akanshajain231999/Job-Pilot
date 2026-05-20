export type Profile = {
  resumeMarkdown: string;
  preferences: {
    targetRoles: string[];
    locations: string[];
    minSalary: number | null;
    mustHaves: string[];
    dealbreakers: string[];
  };
  contact: {
    name: string;
    email: string;
    phone: string | null;
    links: { label: string; url: string }[];
  };
};

export type ApplicationData = {
  legalFirstName: string;
  legalLastName: string;
  preferredFirstName?: string;
  city: string;
  state: string;
  country: string;
  workAuthorized: boolean;
  requiresSponsorship: boolean;
  howDidYouHear: string;
  eeo: {
    gender: string;
    race: string;
    veteran: string;
    disability: string;
  };
  customAnswers: Record<string, string>;
};

export type JobPosting = {
  url: string;
  title: string;
  jdText: string;
  scrapedAt: string;
};

export type CanonicalField =
  | 'firstName' | 'lastName' | 'preferredFirstName'
  | 'email' | 'phone'
  | 'city' | 'state' | 'country'
  | 'linkedinUrl' | 'githubUrl' | 'portfolioUrl'
  | 'workAuthorized' | 'requiresSponsorship'
  | 'howDidYouHear'
  | 'eeoGender' | 'eeoRace' | 'eeoVeteran' | 'eeoDisability'
  | 'coverLetterText'
  | 'resumeFile';

export type ValueMap = Partial<Record<CanonicalField, string>>;

export type FillReport = {
  filled: { field: CanonicalField; value: string }[];
  skipped: { field: CanonicalField | string; reason: 'no_match' | 'unsupported_type' | 'requires_upload' }[];
  needsUserAttention: { field: string; label: string }[];
};

export type Artifact =
  | { kind: 'tailored-resume'; jobUrl: string; markdown: string; createdAt: string; id: string }
  | { kind: 'cover-letter';    jobUrl: string; markdown: string; createdAt: string; id: string };

export type AtsKind = 'greenhouse' | null;

export type Message =
  | { type: 'setProfilePart'; patch: Partial<Profile> }
  | { type: 'getProfile' }
  | { type: 'getApiKey' }
  | { type: 'setApiKey'; apiKey: string }
  | { type: 'updateProfile'; profile: Profile }
  | { type: 'updateApplicationData'; data: ApplicationData }
  | { type: 'getApplicationData' }
  | { type: 'scrape' }
  | { type: 'tailor'; jobUrl: string }
  | { type: 'writeCoverLetter'; jobUrl: string }
  | { type: 'classifyActiveTab' }
  | { type: 'preFillCheck' }
  | { type: 'fill'; valueMap: ValueMap }
  | { type: 'listArtifacts' }
  | { type: 'deleteArtifact'; id: string };

export type PushEvent =
  | { type: 'atsChanged'; kind: AtsKind }
  | { type: 'tailorChunk'; text: string }
  | { type: 'tailorDone'; artifactId: string }
  | { type: 'coverLetterChunk'; text: string }
  | { type: 'coverLetterDone'; artifactId: string };
