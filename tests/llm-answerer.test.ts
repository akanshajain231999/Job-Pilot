import { describe, it, expect, vi, beforeEach } from 'vitest';
import { answerUnknownFields } from '../src/background/llm-answerer';
import type { Profile, ApplicationData, JobPosting, FormSchema, ValueMap } from '../src/shared/types';

const profile: Profile = {
  resumeMarkdown: '# Resume',
  personalWebsiteUrl: null,
  preferences: { targetRoles: [], locations: [], minSalary: null, mustHaves: [], dealbreakers: [] },
  contact: { name: 'Sam', email: 'sam@example.com', phone: null, links: [] },
};
const appData: ApplicationData = {
  legalFirstName: 'Samuel', legalLastName: 'Public',
  city: 'SF', state: 'CA', country: 'United States',
  workAuthorized: true, requiresSponsorship: false,
  howDidYouHear: 'Other',
  eeo: { gender: 'Decline to self-identify', race: 'Decline to self-identify', veteran: 'I do not wish to answer', disability: 'I do not wish to answer' },
  customAnswers: {},
};
const jd: JobPosting = { url: 'u', title: 't', jdText: 'jd', scrapedAt: '' };

const FETCH = vi.fn();
beforeEach(() => {
  FETCH.mockReset();
  // @ts-expect-error
  global.fetch = FETCH;
});

function mockLlm(response: unknown) {
  FETCH.mockResolvedValue({
    ok: true,
    json: async () => ({ content: [{ type: 'text', text: JSON.stringify(response) }] }),
  });
}

describe('answerUnknownFields', () => {
  it('filters out canonical-covered fields before calling LLM', async () => {
    const schema: FormSchema = [
      { fieldId: 'first_name', label: 'First Name', type: 'text', required: true },
      { fieldId: 'years_python', label: 'Years of Python', type: 'number', required: true },
    ];
    const canonical: ValueMap = { firstName: 'Samuel' };
    mockLlm({ years_python: { answer: '5', confidence: 'high' } });
    const out = await answerUnknownFields({
      schema, canonical, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.years_python).toBeDefined();
    expect(out.first_name).toBeUndefined();
    const requestBody = JSON.parse((FETCH.mock.calls[0] as any)[1].body);
    const prompt: string = requestBody.messages[0].content;
    expect(prompt).toMatch(/years_python/);
    expect(prompt).not.toMatch(/"fieldId":\s*"first_name"/);
  });

  it('synthesizes empty low-confidence answer for missing keys', async () => {
    const schema: FormSchema = [
      { fieldId: 'missing', label: 'Missing', type: 'text', required: true },
    ];
    mockLlm({});
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.missing).toEqual({ answer: '', confidence: 'low' });
  });

  it('drops unknown returned fieldIds', async () => {
    const schema: FormSchema = [
      { fieldId: 'known', label: 'Known', type: 'text', required: true },
    ];
    mockLlm({ known: { answer: 'x', confidence: 'high' }, ghost: { answer: 'y', confidence: 'high' } });
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.known).toBeDefined();
    expect((out as any).ghost).toBeUndefined();
  });

  it('downgrades to low-confidence on option mismatch for select', async () => {
    const schema: FormSchema = [
      { fieldId: 'how', label: 'How did you hear?', type: 'select', options: ['LinkedIn', 'Friend'], required: true },
    ];
    mockLlm({ how: { answer: 'Twitter', confidence: 'high' } });
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.how?.confidence).toBe('low');
  });

  it('normalizes option casing on radio/select when match is case-insensitive', async () => {
    const schema: FormSchema = [
      { fieldId: 'how', label: 'How?', type: 'select', options: ['LinkedIn', 'Friend'], required: true },
    ];
    mockLlm({ how: { answer: 'linkedin', confidence: 'high' } });
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.how?.answer).toBe('LinkedIn');
    expect(out.how?.confidence).toBe('high');
  });

  it('returns empty object when LLM fails entirely', async () => {
    FETCH.mockRejectedValue(new Error('boom'));
    const schema: FormSchema = [
      { fieldId: 'a', label: 'a', type: 'text', required: false },
    ];
    const out = await answerUnknownFields({
      schema, canonical: {}, profile, appData, jd,
      resumeMarkdown: '# r', tailoredResumeMarkdown: null, websiteText: '',
      apiKey: 'sk-x', model: 'claude-sonnet-4-6',
    });
    expect(out.a).toEqual({ answer: '', confidence: 'low' });
  });
});
