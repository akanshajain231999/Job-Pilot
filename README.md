# Job Pilot

A Chrome MV3 side-panel extension that auto-fills job applications across any ATS (Greenhouse, Lever, Ashby, Workday, etc.) using Claude.

## Flow

1. **Setup** — user uploads a resume; the extension parses it into a structured `MasterProfile` (streamed from Claude with live progress events).
2. **Apply on this page** — content scripts detect the application form, read its fields/labels/options (`detect`, `read-form`), and ship a `FormSchema` to the background worker.
3. **Map** — the background mapper sends the schema + profile + job description to Claude, which returns answers constrained to each field's actual options (no hallucinated dropdown values).
4. **Review** — the side panel shows every answer with ✓ confirm, ↻ regenerate, and ✎ hint-driven regenerate buttons; flagged/sensitive answers stay editable.
5. **Fill** — content scripts type into inputs, click react-select/Downshift/Google Places options, and attach the resume PDF via native `HTMLInputElement` setters that bypass React's `_valueTracker`. It never clicks Submit.

## Stack

TypeScript + esbuild, no UI framework (vanilla DOM in the panel), vitest + jsdom for tests, Anthropic SSE streaming for progress, pdfjs/pdfmake for the resume/cover documents.

## Scripts

- `npm run build` — production bundle
- `npm run dev` — watch mode
- `npm test` — vitest run
- `npm run typecheck` — `tsc --noEmit`
