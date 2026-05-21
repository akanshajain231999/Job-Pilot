import type { Profile, JobPosting, FormSchema, ApplicationData } from './types';

export function tailorResumePrompt(profile: Profile, jd: JobPosting, websiteText: string = ''): string {
  return `You are helping a job seeker tailor their resume to a specific posting.

# Job posting
Title: ${jd.title}
URL: ${jd.url}

${jd.jdText}

# Candidate's current resume (markdown)
${profile.resumeMarkdown}
${websiteText ? `\n# PERSONAL WEBSITE\n${websiteText}\n` : ''}
# Candidate preferences
- Target roles: ${profile.preferences.targetRoles.join(', ') || '(none)'}
- Must-haves: ${profile.preferences.mustHaves.join(', ') || '(none)'}
- Dealbreakers: ${profile.preferences.dealbreakers.join(', ') || '(none)'}

# Task
Rewrite the resume to emphasize experience and skills relevant to this posting. Preserve all factual claims; do not invent experience. Output valid markdown only — no preamble, no commentary.`;
}

export function coverLetterPrompt(
  profile: Profile,
  tailoredResumeMd: string | null,
  jd: JobPosting,
  websiteText: string = '',
): string {
  const resume = tailoredResumeMd ?? profile.resumeMarkdown;
  return `Write a cover letter for the following job posting, using the resume below as the candidate's background.

# Job posting
Title: ${jd.title}
URL: ${jd.url}

${jd.jdText}

# Candidate resume (markdown)
${resume}
${websiteText ? `\n# PERSONAL WEBSITE\n${websiteText}\n` : ''}
# Candidate contact
Name: ${profile.contact.name}
Email: ${profile.contact.email}

# Task
Write a ~250-word cover letter in markdown. Open with a specific reference to the role and company. Cite one or two concrete pieces of the candidate's experience that match the posting. Close with a clear call to action. No filler, no clichés.`;
}

export type AnswerFormFieldsArgs = {
  profile: Profile;
  appData: ApplicationData;
  jd: JobPosting;
  resumeMarkdown: string;
  tailoredResumeMarkdown: string | null;
  websiteText: string;
  fields: FormSchema;
};

export function answerFormFieldsPrompt(args: AnswerFormFieldsArgs): string {
  const resume = args.tailoredResumeMarkdown ?? args.resumeMarkdown;
  const jdTruncated = args.jd.jdText.slice(0, 4000);
  const links = args.profile.contact.links.map(l => `${l.label}: ${l.url}`).join(', ') || '(none)';

  return `You help a job applicant fill out an application form. You are given the applicant's resume, optional personal-website content, profile, the job description, and a list of form fields the applicant hasn't already answered through their saved profile. For each field, produce a JSON object with answer, confidence, and an optional one-sentence reasoning. Rules:
- Answer in first person, matching the resume's tone.
- For radio/select fields, answer MUST be one of the provided options strings verbatim. If none fit, choose the closest and set confidence to "low".
- For numeric fields (years of experience, etc.), derive from the resume's timeline. If the resume doesn't support a specific number, estimate conservatively and set confidence to "low".
- For long-form textareas ("Why are you interested in this role?", "Tell us about yourself"): write 2-4 sentences. Reference one specific aspect of the job description and one specific point from the resume or personal website. Don't fabricate experience.
- For sensitive questions (salary, citizenship, demographics) where the profile doesn't supply an answer: return an empty string and confidence "low". Do not guess.
- Output ONLY a JSON object keyed by the exact fieldId strings provided. No prose, no markdown fences.

APPLICANT PROFILE
Name: ${args.appData.legalFirstName} ${args.appData.legalLastName}
Location: ${args.appData.city}, ${args.appData.state}, ${args.appData.country}
Work authorization: ${args.appData.workAuthorized ? 'Authorized' : 'Not authorized'}
Requires sponsorship: ${args.appData.requiresSponsorship ? 'Yes' : 'No'}
Links: ${links}

RESUME (markdown)
${resume}
${args.websiteText ? `\nPERSONAL WEBSITE\n${args.websiteText}\n` : ''}
JOB DESCRIPTION
${jdTruncated}

FORM FIELDS TO ANSWER
${JSON.stringify(args.fields, null, 2)}

Return JSON: { "<fieldId>": { "answer": "...", "confidence": "high"|"low", "reasoning": "..." }, ... }`;
}
