// Per-job tailoring via the SP1 Claude client. tailorResume rewrites summary,
// per-role bullets, and skills, then zips the rewritten bullets back onto the
// verified profile (company/title/dates preserved). Any missing or malformed
// model output falls back to the original profile content.

import { callClaude, callClaudeJson } from './anthropic-client';
import { tailorResumePrompt, coverLetterPrompt, defaultBudgets } from '../shared/tailor-prompts';
import { createLogger } from '../shared/logger';
import type { MasterProfile, TailoredResume } from '../shared/types';

const log = createLogger('tailor');

type TailorOutput = {
  summary?: string;
  roles?: { index?: number; bullets?: string[] }[];
  skills?: string[];
};

export async function tailorResume(
  apiKey: string,
  profile: MasterProfile,
  jdText: string,
  pages = 1,
): Promise<TailoredResume> {
  const budgets = defaultBudgets(profile, pages);
  const out = await callClaudeJson<TailorOutput>({
    apiKey,
    prompt: tailorResumePrompt(profile, jdText, budgets),
  });
  if (!out) log.warn('tailorResume: no/invalid JSON, falling back to profile');

  const summary = out?.summary?.trim() || profile.summary;
  const skills = out?.skills?.length ? out.skills : profile.skills;
  const experience = profile.experience.map((e, i) => {
    const r = out?.roles?.find((x) => x.index === i);
    const bullets = r?.bullets?.length ? r.bullets : e.bullets;
    return { company: e.company, title: e.title, start: e.start, end: e.end, bullets };
  });

  log.debug('tailored', { roles: experience.length, skills: skills.length, summaryChars: summary.length });
  return { summary, experience, skills };
}

export async function writeCoverLetter(
  apiKey: string,
  profile: MasterProfile,
  jdText: string,
): Promise<string> {
  const text = await callClaude({ apiKey, prompt: coverLetterPrompt(profile, jdText) });
  return text.trim();
}
