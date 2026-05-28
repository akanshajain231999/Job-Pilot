// Prompt that turns a resume (sent as a PDF document block) into a strict-JSON
// MasterProfile + DesignSpec. Rules: extract only what's present; never invent.

export function buildParsePrompt(): string {
  return `You are parsing a resume PDF (attached) into structured JSON.

Return ONLY a single JSON object — no prose, no code fences — with exactly these two keys:

{
  "masterProfile": {
    "contact": { "name": "", "email": "", "phone": "", "city": "", "state": "", "country": "" },
    "links": { "linkedin": "", "github": "", "website": "" },
    "summary": "",
    "experience": [ { "company": "", "title": "", "start": "", "end": "", "bullets": [""] } ],
    "education": [ { "school": "", "degree": "", "field": "", "start": "", "end": "" } ],
    "skills": [""],
    "projects": [ { "name": "", "description": "", "link": "" } ],
    "certifications": [""]
  },
  "designSpec": {
    "columns": 1,
    "sectionOrder": ["summary","experience","education","skills"],
    "fonts": { "heading": "Helvetica", "body": "Helvetica" },
    "sizes": { "name": 22, "heading": 13, "body": 10 },
    "accentColor": "#5b5bf6",
    "margins": "0.75in"
  }
}

Rules:
- Extract ONLY information present in the resume. Do NOT invent or guess facts.
- For any missing string use "" and for any missing list use [].
- "designSpec" is your best-effort reading of the resume's visual layout:
  number of columns, the order sections appear in, approximate font family,
  font sizes in points, the dominant accent color as a hex string, and page margins.
- Keep bullets verbatim where possible; do not summarize them away.
- For "links", scan the entire resume (header, footer, contact line, anywhere)
  for URLs. Capture LinkedIn (linkedin.com/in/...), GitHub (github.com/...),
  and a personal website/portfolio URL. Strip leading "https://" only if the
  resume itself omits it; otherwise preserve as written.`;
}
