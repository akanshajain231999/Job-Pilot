// Builds the pdfmake document definition for the cover letter. Reuses the resume
// letterhead (same header + serif type), then a dated, justified body split on
// blank lines. Like the resume PDF, the text is selectable vector text.

import type { Content, TDocumentDefinitions } from 'pdfmake/interfaces';
import type { MasterProfile, DesignSpec } from './types';
import { PAGE_W, marginPt, resumeHeader } from './resume-pdf';

export function buildCoverDoc(
  profile: MasterProfile,
  letterText: string,
  design: DesignSpec,
): TDocumentDefinitions {
  const accent = design.accentColor || '#1a4f8a';
  const margin = marginPt(design.margins);
  const tagline = profile.experience[0]?.title || '';
  const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

  const paragraphs = letterText
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const body: Content[] = paragraphs.map((p) => ({ text: p, alignment: 'justify', margin: [0, 0, 0, 9] }));

  return {
    pageSize: 'LETTER',
    pageMargins: [margin, margin, margin, margin],
    defaultStyle: { font: 'Serif', fontSize: design.sizes.body, lineHeight: 1.2 },
    content: [
      resumeHeader(profile, tagline, design, accent),
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: PAGE_W - margin * 2, y2: 0, lineWidth: 0.7 }], margin: [0, 8, 0, 14] },
      { text: today, margin: [0, 0, 0, 14] },
      ...body,
    ],
  };
}
