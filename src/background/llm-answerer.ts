import type {
  FormSchema, FormFieldSchema, LlmAnswers, ValueMap, Profile, ApplicationData, JobPosting,
} from '../shared/types';
import { matchCanonical } from '../shared/field-matchers';
import { answerFormFieldsPrompt } from '../shared/prompts';
import { callClaudeJson } from './anthropic-client';

export type AnswerUnknownFieldsArgs = {
  schema: FormSchema;
  canonical: ValueMap;
  profile: Profile;
  appData: ApplicationData;
  jd: JobPosting;
  resumeMarkdown: string;
  tailoredResumeMarkdown: string | null;
  websiteText: string;
  apiKey: string;
  model: string;
};

const UNFILLABLE_TYPES: FormFieldSchema['type'][] = ['file', 'unknown', 'checkbox'];

export async function answerUnknownFields(args: AnswerUnknownFieldsArgs): Promise<LlmAnswers> {
  const unmapped = args.schema.filter(f => {
    if (UNFILLABLE_TYPES.includes(f.type)) return false;
    const canonical = matchCanonical(f.label) ?? matchCanonical(f.fieldId);
    if (canonical && args.canonical[canonical] !== undefined) return false;
    return true;
  });

  if (unmapped.length === 0) return {};

  const prompt = answerFormFieldsPrompt({
    profile: args.profile,
    appData: args.appData,
    jd: args.jd,
    resumeMarkdown: args.resumeMarkdown,
    tailoredResumeMarkdown: args.tailoredResumeMarkdown,
    websiteText: args.websiteText,
    fields: unmapped,
  });

  let raw: Record<string, { answer?: unknown; confidence?: unknown; reasoning?: unknown }> | null = null;
  try {
    raw = await callClaudeJson({
      apiKey: args.apiKey,
      model: args.model,
      prompt,
      maxTokens: 2048,
    });
  } catch {
    raw = null;
  }

  const inputIds = new Set(unmapped.map(f => f.fieldId));
  const out: LlmAnswers = {};
  if (raw && typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw)) {
      if (!inputIds.has(key)) continue;
      if (!value || typeof value !== 'object') continue;
      const ans = String((value as any).answer ?? '');
      const conf: 'high' | 'low' = (value as any).confidence === 'high' ? 'high' : 'low';
      const reasoning = typeof (value as any).reasoning === 'string' ? (value as any).reasoning : undefined;
      const field = unmapped.find(f => f.fieldId === key)!;
      let finalAnswer = ans;
      let finalConf = conf;
      if ((field.type === 'select' || field.type === 'radio') && field.options && field.options.length > 0) {
        const match = field.options.find(o => o.toLowerCase() === ans.toLowerCase());
        if (match) finalAnswer = match;
        else finalConf = 'low';
      }
      out[key] = reasoning ? { answer: finalAnswer, confidence: finalConf, reasoning } : { answer: finalAnswer, confidence: finalConf };
    }
  }
  for (const f of unmapped) {
    if (!out[f.fieldId]) out[f.fieldId] = { answer: '', confidence: 'low' };
  }
  return out;
}
