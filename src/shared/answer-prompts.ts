// Prompt Claude to answer the custom (non-canonical, non-sensitive) application
// questions from the profile + JD. Returns JSON keyed by selector. Select/radio
// answers must be one of the provided option values.

import type { MasterProfile } from './types';
import type { FormFieldSchema } from './form-types';

export function customQuestionsPrompt(profile: MasterProfile, jdText: string, questions: FormFieldSchema[]): string {
  const qs = questions.map((q) => ({
    selector: q.selector,
    question: q.label,
    type: q.type,
    options: q.options?.map((o) => o.value) ?? undefined,
  }));
  return [
    'You are filling a job application for the candidate. Using ONLY the candidate profile and the job description, answer each question truthfully and concisely.',
    'Rules: never invent facts not supported by the profile. For select/radio questions, the answer MUST be exactly one of the given option values. If you cannot answer from the profile, set confidence to 0 and answer "".',
    '',
    'Return ONLY JSON: { "answers": [ { "selector": string, "answer": string, "confidence": number /*0..1*/ } ] }',
    '',
    `CANDIDATE PROFILE:\n${JSON.stringify({ summary: profile.summary, experience: profile.experience, skills: profile.skills, education: profile.education }, null, 2)}`,
    '',
    `JOB DESCRIPTION:\n${jdText.slice(0, 6000)}`,
    '',
    `QUESTIONS:\n${JSON.stringify(qs, null, 2)}`,
  ].join('\n');
}
