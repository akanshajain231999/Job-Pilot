export function extractJD(doc: Document = document): string {
  const candidates: (Element | null)[] = [
    doc.querySelector('main'),
    doc.querySelector('[role="main"]'),
    doc.querySelector('article'),
    doc.body,
  ];
  for (const el of candidates) {
    if (!el) continue;
    const text = normalize(el.textContent ?? '');
    if (text.length >= 200) return text;
  }
  return '';
}

function normalize(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}
