// Builds the pdfmake document definition for the tailored resume. It mirrors
// buildResumeHtml: same inputs (profile + tailored content + designSpec), same
// section order (orderSections), same `**bold**` handling (parseInline) — so the
// in-panel HTML preview and the rendered PDF stay visually aligned. Unlike a
// screenshot, pdfmake emits selectable, ATS-parseable vector text. Runs in the
// offscreen document (see background/offscreen.ts).

import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { MasterProfile, DesignSpec, TailoredResume } from './types';
import { parseInline } from './inline-markup';
import { orderSections } from './resume-template';

export const PAGE_W = 612; // US Letter width in points (8.5in × 72)

// designSpec.margins is a CSS-ish string ("0.55in"); convert to PDF points.
export function marginPt(m: string | undefined): number {
  const s = (m || '0.55in').trim();
  const num = parseFloat(s);
  const val = Number.isFinite(num) ? num : 0.55;
  if (s.endsWith('cm')) return val * 28.35;
  if (s.endsWith('pt')) return val;
  if (s.endsWith('px')) return val * 0.75;
  return val * 72; // inches (default)
}

// `**bold**` markup → pdfmake inline runs (used inside a `text` node).
function inlineRuns(s: string): { text: string; bold: boolean }[] {
  return parseInline(s).map((r) => ({ text: r.text, bold: r.bold }));
}

// A standalone text node from `**bold**` markup.
function runs(s: string): Content {
  return { text: inlineRuns(s) };
}

function dateRange(start: string, end: string): string {
  const a = (start || '').trim(), b = (end || '').trim();
  if (a && b) return `${a} – ${b}`;
  return a || b;
}

// A skill renders as "**Label**: detail". If the prompt didn't bold the label,
// bold the text before the first colon ourselves (mirrors renderSkill in the HTML).
function skillContent(s: string): Content {
  if (s.includes('**')) return runs(s);
  const m = /^([^:]+):\s*(.*)$/.exec(s);
  if (m) return { text: [{ text: m[1]!, bold: true }, { text: `: ${m[2]}` }] };
  return { text: s };
}

// Normalize a contact/profile link to { label, href }.
function linkParts(url: string): { label: string; href: string } | null {
  const u = (url || '').trim();
  if (!u) return null;
  const label = u.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
  const href = /^https?:\/\//.test(u) ? u : `https://${u}`;
  return { label, href };
}

/**
 * Two-column header (name/tagline/phone left, accent-colored links right),
 * shared by the resume and the cover letter so both carry the same letterhead.
 */
export function resumeHeader(
  profile: MasterProfile,
  tagline: string,
  design: DesignSpec,
  accent: string,
): Content {
  const { contact, links } = profile;

  const linkNodes: Content[] = [];
  for (const url of [links.linkedin, links.github, links.website]) {
    const p = linkParts(url);
    if (p) linkNodes.push({ text: p.label, link: p.href, color: accent });
  }
  if (contact.email) linkNodes.push({ text: contact.email, link: `mailto:${contact.email}`, color: accent });

  const left: Content[] = [{ text: contact.name, bold: true, fontSize: design.sizes.name }];
  if (tagline) left.push({ text: tagline, italics: true, margin: [0, 2, 0, 0] });
  if (contact.phone) left.push({ text: contact.phone, margin: [0, 1, 0, 0] });

  return {
    columns: [
      { width: '*', stack: left },
      { width: 'auto', alignment: 'right', stack: linkNodes },
    ],
  };
}

export function buildResumeDoc(
  profile: MasterProfile,
  tailored: TailoredResume,
  design: DesignSpec,
): TDocumentDefinitions {
  const accent = design.accentColor || '#1a4f8a';
  const margin = marginPt(design.margins);
  const contentW = PAGE_W - margin * 2;
  const sz = design.sizes;

  // SMALL-CAPS-style heading (uppercase + letter-spacing) over a full-width rule.
  const heading = (t: string): Content[] => [
    { text: t.toUpperCase(), bold: true, fontSize: sz.heading, characterSpacing: 1.2, margin: [0, 9, 0, 1] },
    { canvas: [{ type: 'line', x1: 0, y1: 0, x2: contentW, y2: 0, lineWidth: 0.7 }], margin: [0, 0, 0, 4] },
  ];

  const expEntry = (e: TailoredResume['experience'][number]): Content[] => [
    { text: e.company, bold: true, margin: [0, 4, 0, 0] },
    {
      columns: [
        { text: e.title, italics: true, width: '*' },
        { text: dateRange(e.start, e.end), italics: true, alignment: 'right', width: 'auto' },
      ],
    },
    { ul: e.bullets.map((b) => runs(b)), type: 'circle', margin: [0, 1, 0, 0] },
  ];

  const projEntry = (pr: MasterProfile['projects'][number]): Content[] => {
    const desc: Content[] = inlineRuns(pr.description);
    const p = pr.link ? linkParts(pr.link) : null;
    if (p) desc.push({ text: ` ${p.label}`, link: p.href, color: accent });
    return [
      { text: pr.name, bold: true, margin: [0, 4, 0, 0] },
      { text: desc, margin: [0, 1, 0, 0] },
    ];
  };

  const eduEntry = (ed: MasterProfile['education'][number]): Content[] => {
    const sub = [ed.degree, ed.field].filter(Boolean).join(', ');
    const out: Content[] = [{
      columns: [
        { text: ed.school, bold: true, width: '*' },
        { text: dateRange(ed.start, ed.end), italics: true, alignment: 'right', width: 'auto' },
      ],
      margin: [0, 4, 0, 0],
    }];
    if (sub) out.push({ text: sub, italics: true });
    return out;
  };

  const sections: Record<string, () => Content[]> = {
    summary: () =>
      tailored.summary ? [...heading('Summary'), { text: inlineRuns(tailored.summary), alignment: 'justify' }] : [],
    skills: () =>
      tailored.skills.length ? [...heading('Core Skills'), { ul: tailored.skills.map(skillContent), type: 'circle' }] : [],
    experience: () =>
      tailored.experience.length ? [...heading('Experience'), ...tailored.experience.flatMap(expEntry)] : [],
    projects: () =>
      profile.projects.length ? [...heading('Projects'), ...profile.projects.flatMap(projEntry)] : [],
    education: () =>
      profile.education.length ? [...heading('Education'), ...profile.education.flatMap(eduEntry)] : [],
    certifications: () =>
      profile.certifications.length
        ? [...heading('Certifications'), { ul: profile.certifications.map((c) => runs(c)), type: 'circle' }]
        : [],
  };

  const tagline = tailored.experience[0]?.title || profile.experience[0]?.title || '';
  const body: Content[] = [];
  for (const k of orderSections(design)) body.push(...(sections[k]?.() ?? []));

  return {
    pageSize: 'LETTER',
    pageMargins: [margin, margin, margin, margin],
    defaultStyle: { font: 'Serif', fontSize: sz.body, lineHeight: 1.12 },
    content: [resumeHeader(profile, tagline, design, accent), ...body],
  };
}
