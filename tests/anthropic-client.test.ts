import { describe, it, expect, vi, beforeEach } from 'vitest';
import { callClaude, callClaudeJson } from '../src/background/anthropic-client';

describe('callClaude', () => {
  beforeEach(() => { vi.restoreAllMocks(); });

  it('POSTs to api.anthropic.com with required headers', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }), { status: 200 })
    );
    await callClaude({ apiKey: 'sk-test', model: 'claude-sonnet-4-6', prompt: 'hi' });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    const headers = (init!.headers as Record<string, string>);
    expect(headers['x-api-key']).toBe('sk-test');
    expect(headers['anthropic-version']).toBeTruthy();
    expect(headers['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(headers['content-type']).toBe('application/json');
  });

  it('returns assistant text on success', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ content: [{ type: 'text', text: 'hello world' }] }), { status: 200 })
    );
    const r = await callClaude({ apiKey: 'sk', model: 'claude-sonnet-4-6', prompt: 'p' });
    expect(r).toBe('hello world');
  });

  it('retries on 429 with backoff and eventually succeeds', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('rate', { status: 429 }))
      .mockResolvedValueOnce(new Response('rate', { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ content: [{ type: 'text', text: 'ok' }] }), { status: 200 }));
    const r = await callClaude({ apiKey: 'sk', model: 'claude-sonnet-4-6', prompt: 'p', _sleep: () => Promise.resolve() });
    expect(r).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('throws on 401 without retry', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('bad key', { status: 401 }));
    await expect(callClaude({ apiKey: 'sk', model: 'claude-sonnet-4-6', prompt: 'p' })).rejects.toThrow(/401/);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('throws after 3 retry attempts on 429', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('rate', { status: 429 }));
    await expect(callClaude({ apiKey: 'sk', model: 'claude-sonnet-4-6', prompt: 'p', _sleep: () => Promise.resolve() })).rejects.toThrow();
  });
});

describe('callClaudeJson', () => {
  it('parses a JSON response', async () => {
    // @ts-expect-error
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: '{"a": 1}' }] }),
    });
    const out = await callClaudeJson({ apiKey: 'sk-x', model: 'claude-sonnet-4-6', prompt: 'hi' });
    expect(out).toEqual({ a: 1 });
  });

  it('strips markdown code fences before parsing', async () => {
    // @ts-expect-error
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: '```json\n{"a": 2}\n```' }] }),
    });
    const out = await callClaudeJson({ apiKey: 'sk-x', model: 'claude-sonnet-4-6', prompt: 'hi' });
    expect(out).toEqual({ a: 2 });
  });

  it('returns null on unparseable response', async () => {
    // @ts-expect-error
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: 'not json at all' }] }),
    });
    const out = await callClaudeJson({ apiKey: 'sk-x', model: 'claude-sonnet-4-6', prompt: 'hi' });
    expect(out).toBeNull();
  });
});
