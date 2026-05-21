export function extractJD(doc: Document = document): string {
  const candidates: (Element | null)[] = [
    doc.querySelector('main'),
    doc.querySelector('[role="main"]'),
    doc.querySelector('article'),
    doc.body,
  ];
  for (const el of candidates) {
    if (!el) continue;
    const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (text.length >= 200) return text;
  }
  return '';
}
