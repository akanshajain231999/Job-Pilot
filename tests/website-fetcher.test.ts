import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchWebsiteContent } from '../src/background/website-fetcher';

const FETCH = vi.fn();
beforeEach(() => {
  FETCH.mockReset();
  // @ts-expect-error override global fetch
  global.fetch = FETCH;
});

describe('fetchWebsiteContent', () => {
  it('returns empty string for null url', async () => {
    const out = await fetchWebsiteContent(null);
    expect(out).toBe('');
  });

  it('strips <script> and <style>, prefers <main>', async () => {
    FETCH.mockResolvedValue({
      ok: true,
      text: async () =>
        `<html><head><style>body{}</style><script>x=1</script></head>
         <body><main>Hello world from main.</main><div>Sidebar</div></body></html>`,
    });
    const out = await fetchWebsiteContent('https://example.com');
    expect(out).toContain('Hello world from main.');
    expect(out).not.toContain('x=1');
    expect(out).not.toContain('body{}');
    expect(out).not.toContain('Sidebar');
  });

  it('falls back to <body> when no <main>', async () => {
    FETCH.mockResolvedValue({
      ok: true,
      text: async () => '<html><body><p>Just body</p></body></html>',
    });
    const out = await fetchWebsiteContent('https://example.com');
    expect(out).toContain('Just body');
  });

  it('truncates to 3000 chars', async () => {
    const big = 'a'.repeat(10000);
    FETCH.mockResolvedValue({
      ok: true,
      text: async () => `<html><body>${big}</body></html>`,
    });
    const out = await fetchWebsiteContent('https://example.com');
    expect(out.length).toBeLessThanOrEqual(3000);
  });

  it('returns empty string on network error', async () => {
    FETCH.mockRejectedValue(new Error('boom'));
    const out = await fetchWebsiteContent('https://example.com');
    expect(out).toBe('');
  });

  it('returns empty string on non-ok response', async () => {
    FETCH.mockResolvedValue({ ok: false, status: 404, text: async () => '' });
    const out = await fetchWebsiteContent('https://example.com');
    expect(out).toBe('');
  });
});
