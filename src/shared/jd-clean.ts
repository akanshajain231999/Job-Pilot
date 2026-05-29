// Strip boilerplate from a JD before it's sent to Claude. Goals:
//   - Drop EEO statements / equal-opportunity legalese (usually at the tail).
//   - Drop accommodations / no-recruiters / salary-range filler lines.
//   - Dedupe identical paragraphs (some templates repeat the same blurb).
// Keep the body of the role + responsibilities + must-haves untouched.
//
// This runs BEFORE the 6,000-char slice so the cap covers actual content,
// not legal copy.

// Phrases that almost always begin a trailing EEO / legal section. Cut from
// the first match to the end of the JD.
const TRAILER_START = new RegExp(
  [
    '\\b(?:we are|we\'re) (?:an |a )?equal opportunity employer\\b',
    '\\bequal opportunity employer\\b',
    '\\bequal employment opportunity\\b',
    '\\bEEO statement\\b',
    '\\ball qualified applicants will receive consideration\\b',
    '\\bwe are committed to (?:building |creating |fostering )?(?:a |an )?diverse\\b',
    '\\bwe celebrate diversity\\b',
    '\\bwe do not discriminate\\b',
    '\\bprotected (?:class|veteran status)\\b',
    '\\bany other characteristic protected by\\b',
    '\\baffirmative action employer\\b',
  ].join('|'),
  'i',
);

// Inline filler lines anywhere in the JD.
const LINE_FILTERS: RegExp[] = [
  /^\s*(?:if you (?:require|need) (?:an )?accommodation|accommodations are available)/i,
  /^\s*(?:no (?:agency calls|recruiters|third[- ]party)|please no agencies|do not contact us with unsolicited)/i,
  /^\s*(?:salary range|compensation range|salary commensurate|pay range)\b/i,
  /^\s*(?:please note (?:that )?(?:we do not|this position|the salary))/i,
];

export function stripJdBoilerplate(jd: string): string {
  if (!jd) return '';
  // 1. Cut trailing EEO / legal section.
  const cutAt = jd.search(TRAILER_START);
  let out = cutAt > 0 ? jd.slice(0, cutAt) : jd;
  // 2. Drop inline filler lines.
  out = out.split('\n').filter((l) => !LINE_FILTERS.some((r) => r.test(l))).join('\n');
  // 3. Dedupe identical paragraphs (4+ words to avoid killing short bullets).
  const paragraphs = out.split(/\n\s*\n/);
  const seen = new Set<string>();
  const deduped = paragraphs.filter((p) => {
    const key = p.trim();
    if (key.split(/\s+/).length < 4) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  out = deduped.join('\n\n');
  // 4. Tidy whitespace.
  return out.replace(/\n{3,}/g, '\n\n').trim();
}
