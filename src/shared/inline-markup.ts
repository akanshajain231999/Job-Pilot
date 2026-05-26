// Tiny inline-emphasis parser shared by the HTML preview and the pdfmake PDF
// renderer so both treat `**bold**` identically and stay visually in sync.
// (Deliberately minimal: only **bold**, single level, no nesting.)

export type Run = { text: string; bold: boolean };

const BOLD = /\*\*(.+?)\*\*/g;

/** Split a string into bold / non-bold runs on `**...**` markers. */
export function parseInline(s: string): Run[] {
  const runs: Run[] = [];
  let last = 0;
  for (let m = BOLD.exec(s); m; m = BOLD.exec(s)) {
    if (m.index > last) runs.push({ text: s.slice(last, m.index), bold: false });
    runs.push({ text: m[1]!, bold: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) runs.push({ text: s.slice(last), bold: false });
  return runs.length ? runs : [{ text: s, bold: false }];
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Render `**bold**` markup to safe HTML (`<strong>` for bold runs). */
export function inlineToHtml(s: string): string {
  return parseInline(s)
    .map((r) => (r.bold ? `<strong>${escapeHtml(r.text)}</strong>` : escapeHtml(r.text)))
    .join('');
}
