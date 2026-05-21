const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';

export type CallClaudeArgs = {
  apiKey: string;
  model: string;
  prompt: string;
  maxTokens?: number;
  _sleep?: (ms: number) => Promise<void>;
};

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export async function callClaude(args: CallClaudeArgs): Promise<string> {
  const sleepFn = args._sleep ?? sleep;
  const body = JSON.stringify({
    model: args.model,
    max_tokens: args.maxTokens ?? 4096,
    messages: [{ role: 'user', content: args.prompt }],
  });
  const headers = {
    'content-type': 'application/json',
    'x-api-key': args.apiKey,
    'anthropic-version': API_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  };

  const delays = [1000, 2000, 4000];
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    const res = await fetch(API_URL, { method: 'POST', headers, body });
    if (res.ok) {
      const json = await res.json() as { content?: { type: string; text?: string }[] };
      const text = json.content?.find(c => c.type === 'text')?.text ?? '';
      return text;
    }
    if (res.status === 429 || res.status === 529) {
      lastErr = new Error(`Anthropic ${res.status}`);
      if (attempt < delays.length) await sleepFn(delays[attempt]!);
      continue;
    }
    const errText = await res.text();
    throw new Error(`Anthropic ${res.status}: ${errText}`);
  }
  throw lastErr ?? new Error('Anthropic: exhausted retries');
}

export async function callClaudeJson<T = unknown>(args: CallClaudeArgs): Promise<T | null> {
  const text = await callClaude(args);
  const stripped = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(stripped) as T;
  } catch {
    return null;
  }
}
