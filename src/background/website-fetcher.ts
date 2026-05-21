const MAX_CHARS = 3000;
const TIMEOUT_MS = 500;

export async function fetchWebsiteContent(url: string | null): Promise<string> {
  if (!url) return '';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return '';
    const html = await res.text();
    return extractText(html);
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function extractText(html: string): string {
  let cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');

  const mainMatch = cleaned.match(/<main[\s\S]*?<\/main>/i);
  const source = mainMatch ? mainMatch[0] : cleaned;

  const text = source
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

  return text.slice(0, MAX_CHARS);
}
