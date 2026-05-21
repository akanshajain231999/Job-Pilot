export type Profile = {
  resumeMarkdown: string;
  personalWebsiteUrl: string | null;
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

export type FormFieldSchema = {
  fieldId: string;
  label: string;
  type:
    | 'text' | 'email' | 'tel' | 'url' | 'number' | 'date'
    | 'textarea'
    | 'select' | 'radio' | 'checkbox'
    | 'file' | 'unknown';
  options?: string[];
  required: boolean;
};

export type FormSchema = FormFieldSchema[];

export type LlmAnswers = Record<string, {
  answer: string;
  confidence: 'high' | 'low';
  reasoning?: string;
}>;

export type StagedFill = {
  canonical: ValueMap;
  llmRows: {
    fieldId: string;
    label: string;
    answer: string;
    confidence: 'high' | 'low';
    type: FormFieldSchema['type'];
    options?: string[];
  }[];
  unfillable: {
    fieldId: string;
    label: string;
    reason: 'requires_upload' | 'captcha' | 'signature' | 'unknown_type';
  }[];
  // 'ok' = fetched + extracted; 'skipped' = URL null or origin permission missing;
  // 'failed' = fetch errored (network/CORS/4xx/5xx/timeout).
  websiteFetchStatus: 'ok' | 'skipped' | 'failed';
  llmStatus: 'ok' | 'failed';
};

export type FillReport = {
  filled: { fieldId: string; label: string; value: string; source: 'canonical' | 'llm' }[];
  failed: { fieldId: string; label: string; reason: 'unsupported_type' | 'option_not_found' }[];
  acknowledgedSkipped: { fieldId: string; label: string; reason: string }[];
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
  | { type: 'stageFill' }
  | { type: 'fill'; canonical: ValueMap; byFieldId: Record<string, string>; acknowledgedSkips: string[] }
  | { type: 'listArtifacts' }
  | { type: 'deleteArtifact'; id: string };

export type PushEvent =
  | { type: 'atsChanged'; kind: AtsKind }
  | { type: 'tailorChunk'; text: string }
  | { type: 'tailorDone'; artifactId: string }
  | { type: 'coverLetterChunk'; text: string }
  | { type: 'coverLetterDone'; artifactId: string };
