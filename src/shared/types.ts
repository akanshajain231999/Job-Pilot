import type { PreparedJob } from './apply-types';
import type { FormFieldSchema, FormSchema } from './form-types';

export type MasterProfile = {
  contact: {
    name: string; email: string; phone: string;
    city: string; state: string; country: string;
  };
  links: { linkedin: string; github: string; website: string };
  summary: string;
  experience: { company: string; title: string; start: string; end: string; bullets: string[] }[];
  education: { school: string; degree: string; field: string; start: string; end: string }[];
  skills: string[];
  projects: { name: string; description: string; link: string }[];
  certifications: string[];
  // Stored answers the user provides upfront. Each is an empty string when the
  // user skipped it. The mapper fills these into matching form fields with a
  // 'review' flag so the user always reviews EEO answers before Fill.
  demographics: {
    gender: string;
    hispanicLatino: string;
    race: string;
    veteranStatus: string;
    disabilityStatus: string;
  };
  workAuth: {
    authorizedToWork: string;     // "Yes" / "No" / ""
    requiresSponsorship: string;  // "Yes" / "No" / ""
  };
};

export type DesignSpec = {
  columns: 1 | 2;
  sectionOrder: string[];
  fonts: { heading: string; body: string };
  sizes: { name: number; heading: number; body: number };
  accentColor: string;
  margins: string;
};

export type ParsedResume = { masterProfile: MasterProfile; designSpec: DesignSpec };

// SP2 — per-job tailored content. Rewrites summary, per-role bullets, and skill
// emphasis only; education/projects/certs pass through from the master profile.
export type TailoredResume = {
  summary: string;
  experience: { company: string; title: string; start: string; end: string; bullets: string[] }[];
  skills: string[];
};

export type JobArtifact = {
  jobUrl: string;
  jobTitle: string;
  jdText: string;
  tailored: TailoredResume;
  letterText: string;
  resumePdf: string; // base64
  coverPdf: string;  // base64
  createdAt: string; // ISO
};

export type Message =
  | { type: 'getApiKey' }
  | { type: 'setApiKey'; apiKey: string }
  | { type: 'validateApiKey'; apiKey: string }
  | { type: 'getProfile' }
  | { type: 'saveProfile'; masterProfile: MasterProfile; designSpec: DesignSpec }
  | { type: 'parseResume'; pdfBase64: string }
  | { type: 'fetchJd'; url: string }
  | { type: 'fetchJdFromTab' }
  | { type: 'tailorResume'; jdText: string; pages?: number }
  | { type: 'writeCoverLetter'; jdText: string }
  | { type: 'renderResumePdf'; tailored: TailoredResume }
  | { type: 'renderCoverPdf'; letterText: string }
  | { type: 'saveArtifact'; artifact: JobArtifact }
  | { type: 'listArtifacts' }
  | { type: 'getArtifact'; jobUrl: string }
  | { type: 'deleteArtifact'; jobUrl: string }
  | { type: 'detectForm'; tabId: number; origin: string }
  | { type: 'fillPage'; tabId: number; origin: string; jobUrl: string }
  | { type: 'getTabState' }
  | { type: 'prepareApplication'; tabId: number; url: string }
  | { type: 'regeneratePreparation'; prior: PreparedJob }
  | { type: 'fillNow'; tabId: number; url: string; prior: PreparedJob }
  | { type: 'clearAppliedFields'; tabId: number; url: string; schema: FormSchema }
  | { type: 'regenerateAnswer'; field: FormFieldSchema; jdText: string; hint?: string }
  | { type: 'getDebug' }
  | { type: 'setDebug'; on: boolean };

export type FetchedJd = { jobTitle: string; jdText: string };

export type ValidateResult = { ok: true } | { ok: false; error: string };
export type StoredProfile = { masterProfile: MasterProfile; designSpec: DesignSpec } | null;

export function emptyProfile(): MasterProfile {
  return {
    contact: { name: '', email: '', phone: '', city: '', state: '', country: '' },
    links: { linkedin: '', github: '', website: '' },
    summary: '', experience: [], education: [], skills: [], projects: [], certifications: [],
    demographics: { gender: '', hispanicLatino: '', race: '', veteranStatus: '', disabilityStatus: '' },
    workAuth: { authorizedToWork: '', requiresSponsorship: '' },
  };
}

export function emptyDesignSpec(): DesignSpec {
  return {
    columns: 1, sectionOrder: ['summary', 'experience', 'education', 'skills'],
    fonts: { heading: 'Helvetica', body: 'Helvetica' },
    sizes: { name: 22, heading: 13, body: 10 },
    accentColor: '#5b5bf6', margins: '0.75in',
  };
}

export type {
  FieldType, FormFieldSchema, FileInputSchema, FormSchema,
  CanonicalField, ValueEntry, ValueMap, FieldResult, AttachResult, FillReport,
} from './form-types';
