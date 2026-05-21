import type {
  FillReport, FormSchema, StagedFill, ValueMap, Profile, ApplicationData, JobPosting,
} from '../shared/types';
import { fillGreenhouse } from '../content/greenhouse-filler';
import { extractFormSchema } from '../content/form-extractor';
import { buildValueMap } from '../shared/field-mapping';
import { matchCanonical } from '../shared/field-matchers';
import { answerUnknownFields } from './llm-answerer';
import { fetchWebsiteContent } from './website-fetcher';

export async function probeForGreenhouseForm(tabId: number): Promise<boolean> {
  const probe = () => {
    if (document.querySelector('#application_form')) return true;
    if (document.querySelector('form[action*="apply"]')) return true;
    if (document.querySelector('input[name^="job_application["]')) return true;
    if (document.querySelector('#application-form, .application--form, .application--container')) return true;
    if (document.querySelector('input[id="first_name"], input[autocomplete="given-name"]')) return true;
    for (const form of document.querySelectorAll('form')) {
      const hasFirst = form.querySelector('input[name="first_name"], input[id="first_name"]');
      const hasEmail = form.querySelector('input[type="email"], input[name="email"], input[id="email"]');
      if (hasFirst || hasEmail) return true;
    }
    if (document.querySelector('form') &&
        Array.from(document.querySelectorAll('h1,h2,h3,h4'))
          .some(h => /apply for this job/i.test(h.textContent ?? ''))) {
      return true;
    }
    return false;
  };
  try {
    const [result] = await chrome.scripting.executeScript({ target: { tabId }, func: probe });
    return Boolean(result?.result);
  } catch {
    return false;
  }
}

export type StageFillArgs = {
  tabId: number;
  profile: Profile;
  appData: ApplicationData;
  jd: JobPosting;
  tailoredResumeMarkdown: string | null;
  coverLetterMd: string | null;
  apiKey: string;
  model: string;
  hasWebsitePermission: boolean;
};

const UNFILLABLE_TYPES = new Set(['file', 'unknown', 'checkbox']);

export async function stageFill(args: StageFillArgs): Promise<StagedFill> {
  const [extractResult] = await chrome.scripting.executeScript({
    target: { tabId: args.tabId },
    func: extractFormSchema,
  });
  const schema: FormSchema = (extractResult?.result as FormSchema) ?? [];

  const canonical = buildValueMap({
    profile: args.profile,
    appData: args.appData,
    coverLetterMd: args.coverLetterMd,
  });

  let websiteText = '';
  let websiteFetchStatus: StagedFill['websiteFetchStatus'] = 'skipped';
  if (args.profile.personalWebsiteUrl && args.hasWebsitePermission) {
    websiteText = await fetchWebsiteContent(args.profile.personalWebsiteUrl);
    websiteFetchStatus = websiteText ? 'ok' : 'failed';
  }

  let llmAnswers: Record<string, { answer: string; confidence: 'high' | 'low'; reasoning?: string }> = {};
  let llmStatus: StagedFill['llmStatus'] = 'ok';
  try {
    llmAnswers = await answerUnknownFields({
      schema, canonical,
      profile: args.profile,
      appData: args.appData,
      jd: args.jd,
      resumeMarkdown: args.profile.resumeMarkdown,
      tailoredResumeMarkdown: args.tailoredResumeMarkdown,
      websiteText,
      apiKey: args.apiKey,
      model: args.model,
    });
  } catch {
    llmStatus = 'failed';
    llmAnswers = {};
  }

  const canonicalCoveredIds = new Set<string>();
  for (const f of schema) {
    const c = matchCanonical(f.label) ?? matchCanonical(f.fieldId);
    if (c && canonical[c] !== undefined) canonicalCoveredIds.add(f.fieldId);
  }

  const llmRows: StagedFill['llmRows'] = [];
  const unfillable: StagedFill['unfillable'] = [];
  for (const f of schema) {
    if (canonicalCoveredIds.has(f.fieldId)) continue;
    if (UNFILLABLE_TYPES.has(f.type)) {
      const reason: StagedFill['unfillable'][number]['reason'] =
        f.type === 'file' ? 'requires_upload'
          : f.type === 'checkbox' ? 'unknown_type'
            : 'unknown_type';
      unfillable.push({ fieldId: f.fieldId, label: f.label, reason });
      continue;
    }
    const ans = llmAnswers[f.fieldId] ?? { answer: '', confidence: 'low' as const };
    llmRows.push({
      fieldId: f.fieldId,
      label: f.label,
      answer: ans.answer,
      confidence: ans.confidence,
      type: f.type,
      options: f.options,
    });
  }

  return { canonical, llmRows, unfillable, websiteFetchStatus, llmStatus };
}

export type FillActiveTabArgs = {
  tabId: number;
  canonical: ValueMap;
  byFieldId: Record<string, string>;
  acknowledgedSkips: string[];
};

export async function fillActiveTab(args: FillActiveTabArgs): Promise<FillReport | null> {
  const [result] = await chrome.scripting.executeScript({
    target: { tabId: args.tabId },
    func: fillGreenhouse,
    args: [{ canonical: args.canonical, byFieldId: args.byFieldId, acknowledgedSkips: args.acknowledgedSkips }],
  });
  return (result?.result as FillReport) ?? null;
}
