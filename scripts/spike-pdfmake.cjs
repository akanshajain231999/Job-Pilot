// SPIKE (throwaway): assess whether pdfmake can mimic the LaTeX-style resume
// with selectable vector text. Run: node scripts/spike-pdfmake.cjs
// Renders to /tmp/spike-resume.pdf. Uses system Times New Roman as a serif
// stand-in for Latin Modern (final font choice is a follow-up).
const fs = require('fs');
const PdfPrinter = require('pdfmake/src/printer.js');

const F = '/System/Library/Fonts/Supplemental/';
const fonts = {
  Serif: {
    normal: F + 'Times New Roman.ttf',
    bold: F + 'Times New Roman Bold.ttf',
    italics: F + 'Times New Roman Italic.ttf',
    bolditalics: F + 'Times New Roman Bold Italic.ttf',
  },
};
const ACCENT = '#1a4f8a';
const PAGE_W = 612, MARGIN = 40, CONTENT_W = PAGE_W - MARGIN * 2;

// fake small-caps ruled section heading
const heading = (t) => [
  { text: t.toUpperCase(), font: 'Serif', bold: true, fontSize: 11.5,
    characterSpacing: 1.5, margin: [0, 8, 0, 1] },
  { canvas: [{ type: 'line', x1: 0, y1: 0, x2: CONTENT_W, y2: 0, lineWidth: 0.7 }],
    margin: [0, 0, 0, 4] },
];

// inline runs: ['plain', ['bold', true]] -> text array with bold
const runs = (parts) => parts.map((p) => Array.isArray(p) ? { text: p[0], bold: true } : { text: p });

const link = (label) => ({ text: label, color: ACCENT });

const doc = {
  pageSize: 'LETTER',
  pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN],
  defaultStyle: { font: 'Serif', fontSize: 9.5, lineHeight: 1.05 },
  content: [
    // ---- two-column header ----
    {
      columns: [
        {
          width: '*',
          stack: [
            { text: 'Akansha Jain', bold: true, fontSize: 21 },
            { text: 'Software Engineer — Agentic AI, LLM Production, MCP & Cloud Platforms',
              italics: true, fontSize: 9.5, margin: [0, 2, 0, 0] },
            { text: 'U.S. Work Authorized · Remote / Hybrid', italics: true, margin: [0, 1, 0, 0] },
            { text: '+1 (510) 714-9893', margin: [0, 1, 0, 0] },
          ],
        },
        {
          width: 'auto',
          alignment: 'right',
          stack: [
            link('akansha-jain231999'),
            link('akanshajain231999.github.io'),
            link('akanshajain231999@gmail.com'),
          ],
        },
      ],
    },
    ...heading('Summary'),
    {
      alignment: 'justify',
      text: runs([
        'Software engineer ', ['(B.Tech CSE)', true], ' with 5+ years shipping production systems — including ',
        ['3+ years', true], ' of backend, data, and analytics platforms before current ',
        ['agentic AI', true], ' work. Build ', ['LLM-powered', true],
        ' automation with retrieval, evaluation, and structured outputs; deep ',
        ['SQL', true], ', ', ['Python', true], ', and ', ['cloud', true],
        ' grounding. Comfortable owning a feature from design through production and on-call.',
      ]),
    },
    ...heading('Core Skills'),
    {
      ul: [
        runs([['Languages & Query', true], ': Python (LLM backends, services, automation); SQL (CTEs, windows, deduplication); JavaScript/TypeScript (production React); Java (early jobs)']),
        runs([['Agentic AI & LLMs', true], ': Multi-step tool/function calling; MCP integrations and JSON-schema tool definitions; orchestration patterns (LangChain/LangGraph-style workflows); Gemini and commercial LLM APIs']),
        runs([['AI-Assisted Development', true], ': Dark/Cursor, GitHub Copilot, and Claude Code for prototyping research concepts into production demos; structured prompts, output schemas, and iterative evaluation under real workloads']),
        runs([['Cloud, Containers & APIs', true], ': Docker; AWS (ECS, EC2, SQS); GCP; Kubernetes basics; CI/CD (GitHub Actions); REST API design']),
        runs([['Reliability, Evaluation & Enterprise', true], ': Live-traffic debugging; regression awareness; benchmarking mindset via EvalAI; RBAC, auditability, and trusted metrics (200+ users); cross-functional delivery with product, design, and ops']),
      ],
      type: 'circle',
    },
    ...heading('Experience'),
    {
      columns: [
        { text: 'Interactly.ai', bold: true, width: '*' },
        { text: 'California, USA', alignment: 'right', width: 'auto' },
      ],
      margin: [0, 2, 0, 0],
    },
    {
      columns: [
        { text: 'AI Software Engineer', italics: true, width: '*' },
        { text: 'Nov 2023 – Present', italics: true, alignment: 'right', width: 'auto' },
      ],
    },
    {
      ul: [
        runs(['Architected and deployed an ', ['agentic voice copilot', true], ': natural language to validated MongoDB aggregation pipelines via Google Gemini — repeatable, auditable data access for non-technical hospital operations users.']),
        runs(['Implemented ', ['agentic workflows', true], ' end-to-end: MCP-pattern tool registry (query execution, summarization, charts), JSON-schema tool definitions, and a results-rendering layer; reusable prompt/workflow blocks.']),
        runs(['Owned production ', ['WebSocket', true], ' service from prototype to deploy: route binding, instantiation, read-only enforcement, observability, and safe fallbacks for invalid model output — aligned to enterprise security and auditability requirements.']),
      ],
      type: 'circle',
      margin: [0, 1, 0, 0],
    },
  ],
};

const printer = new PdfPrinter(fonts);
const pdf = printer.createPdfKitDocument(doc);
const out = fs.createWriteStream('/tmp/spike-resume.pdf');
pdf.pipe(out);
pdf.end();
out.on('finish', () => console.log('wrote /tmp/spike-resume.pdf', fs.statSync('/tmp/spike-resume.pdf').size, 'bytes'));
