// Verification harness for the SP2 PDF doc-definition builders (Task 4).
// Renders buildResumeDoc/buildCoverDoc in Node via pdfmake's PdfPrinter using the
// bundled Tinos TTFs, with compression off so we can confirm the rendered text is
// *selectable vector text* (ATS-parseable) — not a rasterized image. Throwaway.
//
//   node scripts/build-and-run-verify.mjs   (bundles this, then runs it)

import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
// @ts-expect-error - pdfmake node printer has no bundled types
import PdfPrinter from 'pdfmake/src/printer.js';
import { buildResumeDoc } from '../src/shared/resume-pdf';
import { buildCoverDoc } from '../src/shared/cover-pdf';
import type { MasterProfile, DesignSpec, TailoredResume } from '../src/shared/types';

// Run from the project root (the bundled harness lives there).
const FONT_DIR = join(process.cwd(), 'src', 'assets', 'fonts');
const fonts = {
  Serif: {
    normal: join(FONT_DIR, 'Tinos-Regular.ttf'),
    bold: join(FONT_DIR, 'Tinos-Bold.ttf'),
    italics: join(FONT_DIR, 'Tinos-Italic.ttf'),
    bolditalics: join(FONT_DIR, 'Tinos-BoldItalic.ttf'),
  },
};

const profile: MasterProfile = {
  contact: { name: 'Akansha Jain', email: 'akanshajain231999@gmail.com', phone: '+1 (510) 714-9893', city: 'San Jose', state: 'CA', country: 'USA' },
  links: { linkedin: 'linkedin.com/in/akansha-jain231999', github: 'github.com/akanshajain231999', website: 'akanshajain231999.github.io' },
  summary: 'Original summary.',
  experience: [
    { company: 'Interactly.ai', title: 'AI Software Engineer', start: 'Nov 2023', end: 'Present', bullets: ['Original bullet one.', 'Original bullet two.'] },
    { company: 'Tata Consultancy Services', title: 'Systems Engineer', start: 'Jul 2019', end: 'Oct 2023', bullets: ['Built data pipelines.'] },
  ],
  education: [{ school: 'Rajasthan Technical University', degree: 'B.Tech', field: 'Computer Science', start: '2015', end: '2019' }],
  skills: ['Python: backends and automation', 'SQL: CTEs and window functions'],
  projects: [{ name: 'EvalAI Contributions', description: 'Open-source eval platform work.', link: 'github.com/Cloud-CV/EvalAI' }],
  certifications: ['AWS Certified Cloud Practitioner'],
};

const tailored: TailoredResume = {
  summary: 'Software engineer with **5+ years** shipping production systems and **agentic AI** automation.',
  experience: [
    { company: 'Interactly.ai', title: 'AI Software Engineer', start: 'Nov 2023', end: 'Present', bullets: ['Architected an **agentic voice copilot** mapping natural language to validated MongoDB pipelines.', 'Implemented **MCP-pattern** tool registry with JSON-schema tool definitions.'] },
    { company: 'Tata Consultancy Services', title: 'Systems Engineer', start: 'Jul 2019', end: 'Oct 2023', bullets: ['Owned **SQL** data pipelines for analytics platforms.'] },
  ],
  skills: ['**Languages**: Python, SQL, TypeScript', '**Agentic AI & LLMs**: tool calling, MCP, orchestration'],
};

const design: DesignSpec = {
  columns: 1,
  sectionOrder: ['summary', 'skills', 'experience', 'projects', 'education', 'certifications'],
  fonts: { heading: 'serif', body: 'serif' },
  sizes: { name: 21, heading: 11.5, body: 9.5 },
  accentColor: '#1a4f8a',
  margins: '0.55in',
};

const printer = new PdfPrinter(fonts);

// @ts-expect-error - pdfjs legacy build ships no types at this path
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

function toBuffer(doc: any): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = printer.createPdfKitDocument(doc);
    const chunks: Buffer[] = [];
    pdf.on('data', (c: Buffer) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
    pdf.end();
  });
}

// Extract text the way a PDF viewer's text-select does (via the font's ToUnicode
// CMap). If words come back as real characters, the PDF text is selectable.
async function extractText(buf: Buffer): Promise<string> {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
  let text = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((it: any) => it.str).join(' ') + ' ';
  }
  return text;
}

async function render(doc: any, file: string, mustContain: string[]): Promise<void> {
  const buf = await toBuffer(doc);
  writeFileSync(file, buf);
  const header = buf.subarray(0, 5).toString('latin1');
  const text = await extractText(buf);
  const missing = mustContain.filter((w) => !text.includes(w));
  console.log(`\n${file}`);
  console.log(`  %PDF header : ${header === '%PDF-' ? 'OK' : 'MISSING (' + header + ')'}`);
  console.log(`  size        : ${buf.length} bytes`);
  console.log(`  selectable  : ${missing.length === 0 ? 'OK — all probe strings extracted as text via ToUnicode' : 'FAIL — missing: ' + missing.join(', ')}`);
  if (header !== '%PDF-' || missing.length) throw new Error(`verification failed for ${file}`);
}

const coverText = 'Dear Hiring Team,\n\nI am excited to apply for this role.\n\nMy background in agentic AI is a strong fit.\n\nSincerely,\nAkansha Jain';

await render(buildResumeDoc(profile, tailored, design), '/tmp/verify-resume.pdf', ['Akansha Jain', 'Software engineer', 'Interactly.ai', 'Python', 'B.Tech']);
await render(buildCoverDoc(profile, coverText, design), '/tmp/verify-cover.pdf', ['Akansha Jain', 'excited to apply']);
console.log('\nAll PDF verifications passed.');
