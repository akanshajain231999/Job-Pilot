// Builds the self-contained HTML resume that powers the in-panel live preview.
// The PDF renderer (SP2 Task 4) mirrors this layout, so both consume the same
// inputs: the master profile (contact/links + pass-through sections), the
// per-job tailored content (summary/experience/skills), and the designSpec
// (sizes, accent, margins, section order). The LaTeX-style look itself is fixed.

import type { MasterProfile, DesignSpec, TailoredResume } from './types';
import { inlineToHtml, escapeHtml } from './inline-markup';

const SERIF = `'Latin Modern Roman', 'Tinos', 'Times New Roman', Georgia, serif`;

export const DEFAULT_ORDER = ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'];

// Normalize a designSpec section label to a canonical renderer key.
export function sectionKey(raw: string): string {
  const s = raw.toLowerCase();
  if (s.includes('summary') || s.includes('profile') || s.includes('objective')) return 'summary';
  if (s.includes('skill')) return 'skills';
  if (s.includes('experience') || s.includes('employment') || s.includes('work')) return 'experience';
  if (s.includes('project')) return 'projects';
  if (s.includes('education')) return 'education';
  if (s.includes('cert')) return 'certifications';
  return s;
}

/**
 * Canonical section order for a designSpec: its sectionOrder first (normalized
 * and de-duped to known keys), then any remaining known sections. Shared by the
 * HTML preview and the PDF renderer so the two never drift in ordering.
 */
export function orderSections(design: DesignSpec): string[] {
  const known = new Set(DEFAULT_ORDER);
  const ordered: string[] = [];
  for (const raw of design.sectionOrder?.length ? design.sectionOrder : DEFAULT_ORDER) {
    const k = sectionKey(raw);
    if (known.has(k) && !ordered.includes(k)) ordered.push(k);
  }
  for (const k of DEFAULT_ORDER) if (!ordered.includes(k)) ordered.push(k);
  return ordered;
}

/** A baseline "tailored" view straight from the profile (preview before AI tailoring). */
export function baselineTailored(p: MasterProfile): TailoredResume {
  return {
    summary: p.summary,
    experience: p.experience.map((e) => ({ ...e, bullets: [...e.bullets] })),
    skills: [...p.skills],
  };
}

// A skill entry renders as "**Label**: detail". If the prompt didn't already
// bold the label, bold the text before the first colon ourselves.
function renderSkill(s: string): string {
  if (s.includes('**')) return inlineToHtml(s);
  const m = /^([^:]+):\s*(.*)$/.exec(s);
  if (m) return `<strong>${escapeHtml(m[1]!)}</strong>: ${escapeHtml(m[2]!)}`;
  return escapeHtml(s);
}

function dateRange(start: string, end: string): string {
  const a = (start || '').trim(), b = (end || '').trim();
  if (a && b) return `${escapeHtml(a)} – ${escapeHtml(b)}`;
  return escapeHtml(a || b);
}

function section(title: string, inner: string): string {
  if (!inner.trim()) return '';
  return `<section><h2>${escapeHtml(title)}</h2>${inner}</section>`;
}

export function buildResumeHtml(
  profile: MasterProfile,
  tailored: TailoredResume,
  design: DesignSpec,
): string {
  const { contact, links } = profile;
  const sz = design.sizes;
  const accent = design.accentColor || '#1a4f8a';
  const margins = design.margins || '0.55in';

  // Right-side contact links (label = readable form, href = full URL).
  const linkItems: string[] = [];
  const pushLink = (url: string) => {
    const u = (url || '').trim();
    if (!u) return;
    const label = u.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '');
    const href = /^https?:\/\//.test(u) ? u : `https://${u}`;
    linkItems.push(`<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`);
  };
  pushLink(links.linkedin);
  pushLink(links.github);
  pushLink(links.website);
  if (contact.email) linkItems.push(`<a href="mailto:${escapeHtml(contact.email)}">${escapeHtml(contact.email)}</a>`);

  // Tagline: profile has no dedicated field, so derive from the latest role.
  const tagline = tailored.experience[0]?.title || profile.experience[0]?.title || '';

  const renderers: Record<string, () => string> = {
    summary: () =>
      tailored.summary
        ? section('Summary', `<p class="summary">${inlineToHtml(tailored.summary)}</p>`)
        : '',
    skills: () =>
      tailored.skills.length
        ? section('Core Skills', `<ul class="skills">${tailored.skills.map((s) => `<li>${renderSkill(s)}</li>`).join('')}</ul>`)
        : '',
    experience: () =>
      tailored.experience.length
        ? section('Experience', tailored.experience.map((e) => `
            <div class="entry">
              <div class="row"><span class="org">${escapeHtml(e.company)}</span></div>
              <div class="row"><span class="role">${escapeHtml(e.title)}</span><span class="dates">${dateRange(e.start, e.end)}</span></div>
              <ul class="bullets">${e.bullets.map((b) => `<li>${inlineToHtml(b)}</li>`).join('')}</ul>
            </div>`).join(''))
        : '',
    projects: () =>
      profile.projects.length
        ? section('Projects', profile.projects.map((pr) => {
            const link = pr.link ? ` <a href="${escapeHtml(/^https?:\/\//.test(pr.link) ? pr.link : `https://${pr.link}`)}">${escapeHtml(pr.link.replace(/^https?:\/\//, ''))}</a>` : '';
            return `<div class="entry"><div class="row"><span class="org">${escapeHtml(pr.name)}</span></div><p class="proj">${inlineToHtml(pr.description)}${link}</p></div>`;
          }).join(''))
        : '',
    education: () =>
      profile.education.length
        ? section('Education', profile.education.map((ed) => `
            <div class="entry">
              <div class="row"><span class="org">${escapeHtml(ed.school)}</span><span class="dates">${dateRange(ed.start, ed.end)}</span></div>
              <div class="row"><span class="role">${escapeHtml([ed.degree, ed.field].filter(Boolean).join(', '))}</span></div>
            </div>`).join(''))
        : '',
    certifications: () =>
      profile.certifications.length
        ? section('Certifications', `<ul class="bullets">${profile.certifications.map((c) => `<li>${inlineToHtml(c)}</li>`).join('')}</ul>`)
        : '',
  };

  // Order: designSpec.sectionOrder first (normalized, de-duped), then any
  // remaining known sections that have data.
  const ordered: string[] = [];
  for (const raw of design.sectionOrder?.length ? design.sectionOrder : DEFAULT_ORDER) {
    const k = sectionKey(raw);
    if (renderers[k] && !ordered.includes(k)) ordered.push(k);
  }
  for (const k of DEFAULT_ORDER) if (!ordered.includes(k)) ordered.push(k);

  const body = ordered.map((k) => renderers[k]?.() ?? '').join('');

  return `<!doctype html><html><head><meta charset="utf-8">
<style>
  :root { --accent: ${accent}; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: #fff; color: #111; }
  .page {
    font-family: ${SERIF};
    font-size: ${sz.body}pt;
    line-height: 1.28;
    width: 8.5in;
    min-height: 11in;
    padding: ${margins};
    margin: 0 auto;
    background: #fff;
  }
  .header { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
  .header .left { flex: 1; min-width: 0; }
  .name { font-size: ${sz.name}pt; font-weight: 700; line-height: 1.05; }
  .tagline { font-style: italic; margin-top: 2px; }
  .phone { margin-top: 2px; }
  .links { text-align: right; white-space: nowrap; }
  .links a { display: block; color: var(--accent); text-decoration: none; }
  section { margin-top: 11px; }
  h2 {
    font-variant: small-caps; font-weight: 700; letter-spacing: 0.04em;
    font-size: ${sz.heading}pt; margin: 0 0 3px;
    border-bottom: 0.7pt solid #111; padding-bottom: 1px;
  }
  p { margin: 0; }
  .summary { text-align: justify; }
  ul { margin: 2px 0 0; padding-left: 1.1em; }
  ul.skills { list-style-type: none; padding-left: 0; }
  ul.skills li { margin-bottom: 1px; }
  ul.bullets { list-style-type: circle; }
  ul.bullets li { margin-bottom: 1px; padding-left: 2px; }
  .entry { margin-top: 5px; }
  .entry .row { display: flex; justify-content: space-between; gap: 12px; }
  .org { font-weight: 700; }
  .role { font-style: italic; }
  .dates { font-style: italic; white-space: nowrap; }
  .proj { margin-top: 1px; }
  a { color: var(--accent); }
</style></head>
<body><div class="page">
  <div class="header">
    <div class="left">
      <div class="name">${escapeHtml(contact.name)}</div>
      ${tagline ? `<div class="tagline">${escapeHtml(tagline)}</div>` : ''}
      ${contact.phone ? `<div class="phone">${escapeHtml(contact.phone)}</div>` : ''}
    </div>
    <div class="links">${linkItems.join('')}</div>
  </div>
  ${body}
</div></body></html>`;
}
