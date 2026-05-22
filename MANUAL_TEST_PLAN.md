# Manual integration test plan — AutoProjectResume v1

Run before each release tag.

## Setup
- `npm install && npm run build`
- Chrome `chrome://extensions` → Developer mode → Load unpacked → select `dist/`

## Test 1 — Onboarding
- [ ] Fresh install. Click extension icon. Side panel opens on onboarding step 1.
- [ ] Paste a real resume (>200 chars). Next.
- [ ] Fill name, email, LinkedIn URL. Next.
- [ ] Paste a real Anthropic API key starting with `sk-`. Finish.
- [ ] Lands on main view with nav showing Main | Settings.

## Test 2 — Scrape
- [ ] Open a real Greenhouse job posting tab. Click **Scrape this tab**.
- [ ] JD preview renders with title and first 800 chars of JD.
- [ ] Repeat with a real Lever posting and a real Workday posting.

## Test 3 — Tailor and cover letter
- [ ] After scraping, click **Tailor resume**. Streamed markdown appears.
- [ ] Click **Copy** — paste into a text editor, confirm content matches.
- [ ] Click **Download .md** — file downloads.
- [ ] Click **Write cover letter**. Streamed markdown appears, references the role and company.

## Test 4 — Settings
- [ ] Open Settings tab. Edit profile name. Save. Reload extension. Confirm name persists.
- [ ] Saved artifacts list shows the tailored resume and cover letter just generated. Delete one — confirm gone after reload.

## Test 5 — Application data
- [ ] Settings → Edit application data. Fill legal name, city/state, work auth. Save.
- [ ] Reload, return to view, confirm persistence.

## Test 6 — Greenhouse auto-fill
- [ ] Open a real Greenhouse application form (one with multiple required fields).
- [ ] **Fill application** button visible.
- [ ] Click it. Confirmation table shows your canonical values.
- [ ] Edit one value (e.g. preferred name). Confirm and fill.
- [ ] Verify Greenhouse form is now populated. Resume upload field is empty — confirm it's listed in skipped.
- [ ] Unknown required fields appear in "needs your attention".
- [ ] Submit button on the Greenhouse form has NOT been clicked.
- [ ] Manually upload a PDF, review, and click Submit yourself.

## Test 7 — Error paths
- [ ] Bad API key (replace with garbage). Click Tailor — error banner appears.
- [ ] Network offline. Click Tailor — error banner.
- [ ] Side panel on `chrome://extensions` — Scrape button disabled / no JD extracted.
- [ ] Side panel on a non-Greenhouse tab — Fill application button hidden.

## Test 8 — Persistence
- [ ] Close Chrome entirely. Reopen. Confirm profile, API key, artifacts still present.
- [ ] Last scraped JD is wiped (it lives in `chrome.storage.session`).

## Test 9 — LLM-driven form fill (v1.1)

### 9.1 Personal-website context
- [ ] Settings → set Personal website to `https://akanshajain231999.github.io/`. Grant permission.
- [ ] Open a Greenhouse application form with a "What projects have you worked on?" textarea.
- [ ] Click **Fill application**. Verify the review screen shows an LLM answer that references content visible on the website (e.g., a project the resume doesn't mention).

### 9.2 LLM offline
- [ ] On a Greenhouse application form, disable Wi-Fi.
- [ ] Click **Fill application**. After ~5 seconds the review screen renders with a banner: "Couldn't generate tailored answers — only standard fields will be filled."
- [ ] Confirm. Canonical fields fill correctly; tailored block is empty.

### 9.3 Long-form textarea
- [ ] Open a Greenhouse form with a multi-paragraph "Why this role?" textarea.
- [ ] Click Fill. Verify the LLM produces a 2–4 sentence answer referencing a JD specific.

### 9.4 Option-constrained select
- [ ] Open a Greenhouse form with a "How did you hear about us?" select.
- [ ] Click Fill. Verify the LLM answer maps to one of the actual option strings.

### 9.5 Acknowledge-skip gate
- [ ] On a Greenhouse form with a resume upload field, click Fill.
- [ ] Confirm-and-fill is disabled.
- [ ] Tick the resume acknowledge checkbox. Confirm-and-fill enables.

### 9.6 Inline edit
- [ ] On the review screen, edit an LLM-generated row to a custom value.
- [ ] Click Confirm. Verify the form on the page receives the edited value, not the LLM's original.
