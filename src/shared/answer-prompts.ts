// Prompt Claude to answer the custom (non-canonical, non-sensitive) application
// questions from the profile + JD. Returns JSON keyed by selector.
//
// For select/radio fields we send BOTH option value and label so the model can
// reason over human-readable options (Greenhouse uses opaque numeric IDs as
// values), then we hand the chosen value back — coerceOption case-insensitively
// rescues label-matches if the model returns a label instead.

import type { MasterProfile } from './types';
import type { FormFieldSchema } from './form-types';
import { stripJdBoilerplate } from './jd-clean';

const TYPE_FORMAT_RULES = [
  '- type "number": answer with digits only — e.g. "5", NOT "5 years". Use the profile\'s actual numeric value (years of experience, etc.). If unsure, confidence 0.',
  '- type "date": answer in YYYY-MM-DD format. If only a year is known, use YYYY-01-01.',
  '- type "url": answer with a complete URL beginning with https://.',
  '- type "tel"/"email"/"text": one short phrase, no surrounding prose.',
  '- type "textarea": grounded in the profile + JD. For "why this company / role / our mission" questions, write 2-3 short paragraphs (blank line between). For factual short-answer textareas, 1-3 sentences. Never write filler like "N/A" or "see resume" — return "" with confidence 0 instead.',
  '- type "select"/"radio": return the OPTION VALUE that matches the best option for this candidate. Match by the option LABEL, not the value (values may be opaque IDs). **YOU MUST ALWAYS pick one of the listed options — pick the CLOSEST match even if no option is a perfect fit. The form will reject answers that are not exactly one of the option values. Examples of mapping:** "yes" → "Yes, frequently" if the candidate has done this often; "highly familiar — I have built production RAG systems" → the option labeled "Highly familiar"; "5+ years" → the option labeled "5–10 years". Only return answer "" with confidence 0 if the profile genuinely has zero signal on this question (e.g., demographic questions the user has chosen to skip). **If the "options" array is empty `[]`, that means we could not capture this dropdown\'s choices at read time — DO NOT make up an answer; return "" with confidence 0 so the user can pick manually.**',
  '- type "checkbox": "true" if the candidate satisfies the condition, "false" if not.',
].join('\n');

export function customQuestionsPrompt(
  profile: MasterProfile,
  jdText: string,
  questions: FormFieldSchema[],
  hint?: string,
): string {
  const qs = questions.map((q) => ({
    selector: q.selector,
    question: q.label,
    type: q.type,
    required: q.required,
    options: q.options?.map((o) => ({ value: o.value, label: o.label })) ?? undefined,
  }));
  const profileView = {
    name: profile.contact.name,
    location: [profile.contact.city, profile.contact.state, profile.contact.country].filter(Boolean).join(', '),
    summary: profile.summary,
    skills: profile.skills,
    experience: profile.experience,
    education: profile.education,
    projects: profile.projects,
    certifications: profile.certifications,
    links: profile.links,
  };
  // When the user clicks ✎ on a Review row, they pass a free-text hint
  // ("make it more concise", "emphasize my RAG work", etc.). We surface it as
  // explicit USER GUIDANCE so Claude treats it as a constraint on this run
  // without breaking the per-type format rules above.
  const guidanceBlock = hint?.trim()
    ? `\nUSER GUIDANCE FOR THIS REGENERATION (highest priority short of the format/no-invent rules):\n"""\n${hint.trim()}\n"""\n`
    : '';
  return [
    'You are filling a job application for the candidate below. Answer each question truthfully, grounded ONLY in the candidate profile and (where relevant) the job description.',
    '',
    'Output format — return ONLY JSON, no prose or code fences:',
    '{ "answers": [ { "selector": "<verbatim from input>", "answer": "<see type rules>", "confidence": <0..1> } ] }',
    '',
    'GENERAL RULES:',
    '- Never invent facts not supported by the profile (no fake degrees, employers, dates, numbers).',
    '- If the profile doesn\'t support an answer, return answer "" with confidence 0. Do NOT guess.',
    '- "confidence" reflects how directly the profile/JD answers the question. 0.9+ for explicitly stated facts, 0.4–0.7 for reasonable inferences, 0 for unsupported.',
    '- Treat questions about the COMPANY/role specifically (e.g., "why do you want to work here") as JD-grounded — reference what the JD says, then connect to the candidate\'s real experience.',
    '',
    'PER-TYPE FORMAT (very important — the form WILL reject malformed answers):',
    TYPE_FORMAT_RULES,
    guidanceBlock,
    `CANDIDATE PROFILE:\n${JSON.stringify(profileView, null, 2)}`,
    '',
    `JOB DESCRIPTION:\n${stripJdBoilerplate(jdText).slice(0, 6000)}`,
    '',
    `QUESTIONS:\n${JSON.stringify(qs, null, 2)}`,
  ].join('\n');
}
