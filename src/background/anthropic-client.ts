import { createLogger } from '../shared/logger';
import type { ValidateResult } from '../shared/types';

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';
export const MODEL = 'claude-sonnet-4-6';
const log = createLogger('claude');

type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'document'; source: { type: 'base64'; media_type: 'application/pdf'; data: string } };

export type CallArgs = {
  apiKey: string;
  prompt: string;
  pdfBase64?: string;
  model?: string;
  maxTokens?: number;
};

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export async function callClaude(args: CallArgs): Promise<string> {
  const content: ContentBlock[] = [];
  if (args.pdfBase64) {
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: args.pdfBase64 } });
  }
  content.push({ type: 'text', text: args.prompt });

  const body = JSON.stringify({
    model: args.model ?? MODEL,
    max_tokens: args.maxTokens ?? 4096,
    messages: [{ role: 'user', content }],
  });
  const headers = {
    'content-type': 'application/json',
    'x-api-key': args.apiKey,
    'anthropic-version': API_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  };

  const delays = [1000, 2000, 4000];
  log.debug('request', { model: args.model ?? MODEL, hasPdf: Boolean(args.pdfBase64), promptChars: args.prompt.length });
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    const res = await fetch(API_URL, { method: 'POST', headers, body });
    if (res.ok) {
      const json = await res.json() as { content?: { type: string; text?: string }[] };
      const text = json.content?.find(c => c.type === 'text')?.text ?? '';
      log.debug('response', { chars: text.length, attempt });
      return text;
    }
    if (res.status === 429 || res.status === 529) {
      lastErr = new Error(`Anthropic ${res.status}`);
      log.warn('retrying', { status: res.status, attempt });
      if (attempt < delays.length) await sleep(delays[attempt]!);
      continue;
    }
    const errText = await res.text();
    log.error('http error', res.status, errText.slice(0, 300));
    throw new Error(`Anthropic ${res.status}: ${errText.slice(0, 200)}`);
  }
  throw lastErr ?? new Error('Anthropic: exhausted retries');
}

export async function callClaudeJson<T>(args: CallArgs): Promise<T | null> {
  const text = await callClaude(args);
  const stripped = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(stripped) as T; } catch { return null; }
}

export async function validateKey(apiKey: string): Promise<ValidateResult> {
  try {
    await callClaude({ apiKey, prompt: 'ping', maxTokens: 1 });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e) };
  }
}
