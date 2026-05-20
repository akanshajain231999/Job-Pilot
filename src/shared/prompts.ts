import type { Profile, JobPosting } from './types';

export function tailorResumePrompt(profile: Profile, jd: JobPosting): string {
  return `You are helping a job seeker tailor their resume to a specific posting.

# Job posting
Title: ${jd.title}
URL: ${jd.url}

${jd.jdText}

# Candidate's current resume (markdown)
${profile.resumeMarkdown}

# Candidate preferences
- Target roles: ${profile.preferences.targetRoles.join(', ') || '(none)'}
- Must-haves: ${profile.preferences.mustHaves.join(', ') || '(none)'}
- Dealbreakers: ${profile.preferences.dealbreakers.join(', ') || '(none)'}

# Task
Rewrite the resume to emphasize experience and skills relevant to this posting. Preserve all factual claims; do not invent experience. Output valid markdown only — no preamble, no commentary.`;
}

export function coverLetterPrompt(profile: Profile, tailoredResumeMd: string | null, jd: JobPosting): string {
  const resume = tailoredResumeMd ?? profile.resumeMarkdown;
  return `Write a cover letter for the following job posting, using the resume below as the candidate's background.

# Job posting
Title: ${jd.title}
URL: ${jd.url}

${jd.jdText}

# Candidate resume (markdown)
${resume}

# Candidate contact
Name: ${profile.contact.name}
Email: ${profile.contact.email}

# Task
Write a ~250-word cover letter in markdown. Open with a specific reference to the role and company. Cite one or two concrete pieces of the candidate's experience that match the posting. Close with a clear call to action. No filler, no clichés.`;
}
