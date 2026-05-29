// Length-aware prompts for per-job tailoring. The resume prompt rewrites only
// summary text, per-role bullets, and skill emphasis — it never restates
// company names, titles, or dates (tailor.ts zips bullets back onto the
// verified profile), so the model cannot mangle or invent those facts.

import type { MasterProfile } from './types';

export type SectionBudgets = {
  summaryWords: number;   // target word count for the summary
  bulletsPerRole: number; // max bullets to keep per role
  wordsPerBullet: number; // soft cap per bullet
  skillLines: number;     // target number of skill lines
};

/** Heuristic budgets so tailored text fits ~`pages` page(s) without overflow. */
export function defaultBudgets(profile: MasterProfile, pages = 1): SectionBudgets {
  const roles = Math.max(profile.experience.length, 1);
  const perRole = roles <= 2 ? 4 : roles <= 4 ? 3 : 2;
  return {
    summaryWords: 55,
    bulletsPerRole: perRole * pages,
    wordsPerBullet: 28,
    skillLines: Math.min(Math.max(profile.skills.length, 3), 5),
  };
}

// Compact profile view the model rewrites from (roles index-aligned to output).
function profileForPrompt(p: MasterProfile) {
  return {
    summary: p.summary,
    skills: p.skills,
    experience: p.experience.map((e, i) => ({
      index: i, company: e.company, title: e.title, bullets: e.bullets,
    })),
  };
}

import { stripJdBoilerplate } from './jd-clean';

export function tailorResumePrompt(
  profile: MasterProfile,
  jdText: string,
  budgets: SectionBudgets,
): string {
  return `You are tailoring an existing resume to a specific job description (JD).

RESUME (source of truth — only rephrase/re-emphasize what is here):
${JSON.stringify(profileForPrompt(profile), null, 2)}

JOB DESCRIPTION:
"""
${stripJdBoilerplate(jdText)}
"""

Return ONLY a single JSON object — no prose, no code fences — with exactly:

{
  "summary": "",
  "roles": [ { "index": 0, "bullets": [""] } ],
  "skills": [""]
}

Rules:
- NEVER invent facts, employers, dates, titles, metrics, or technologies. Only
  rephrase, reorder, and emphasize content already in the RESUME above.
- "roles" MUST be index-aligned to the experience entries above (same "index"
  for each). Rewrite only the bullets; do not output company/title/dates.
- Emphasize, truthfully, the experience most relevant to the JD. Surface real
  keywords from the JD that the candidate genuinely has.
- Wrap 3–6 of the most important terms per section in **double asterisks** for
  bold emphasis (as the resume's existing design does).
- Each skill line is "**Label**: detail" — keep the label bold.

Length budget (stay within these so the resume fits the page):
- summary: about ${budgets.summaryWords} words, one paragraph.
- bullets: at most ${budgets.bulletsPerRole} per role, about ${budgets.wordsPerBullet} words each;
  keep the strongest, drop the weakest if over budget.
- skills: about ${budgets.skillLines} lines.`;
}

export function coverLetterPrompt(profile: MasterProfile, jdText: string): string {
  return `You are writing the BODY of a cover letter for this candidate and job.

CANDIDATE (source of truth — do not invent facts):
${JSON.stringify(profileForPrompt(profile), null, 2)}

JOB DESCRIPTION:
"""
${stripJdBoilerplate(jdText)}
"""

Write 3–4 short body paragraphs (no greeting, no sign-off, no date — the
template adds those). Plain text only; separate paragraphs with a blank line.

Rules:
- Ground every claim in the CANDIDATE data above; never invent experience.
- Open with genuine, specific interest in this role; connect the candidate's
  real, most-relevant experience to the JD's needs; close with a brief call to
  action. Confident, concise, not effusive.
- Return ONLY the paragraph text — no JSON, no labels, no markdown.`;
}
