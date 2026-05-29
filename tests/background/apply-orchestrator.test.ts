import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/background/storage', () => ({
  getApiKey: vi.fn(async () => 'key'),
  getProfile: vi.fn(async () => ({
    masterProfile: {
      contact: { name: 'A', email: 'a@x', phone: '1', city: '', state: '', country: '' },
      links: { linkedin: '', github: '', website: '' },
      summary: 's', experience: [], education: [], skills: [], projects: [], certifications: [],
    },
    designSpec: { columns: 1, sectionOrder: [], fonts: { heading: '', body: '' }, sizes: { name: 1, heading: 1, body: 1 }, accentColor: '', margins: '' },
  })),
}));
vi.mock('../../src/background/artifacts', () => ({ saveArtifact: vi.fn(async (a) => a) }));
vi.mock('../../src/background/jd-fetch', () => ({
  fetchJdFromActiveTab: vi.fn(async () => ({ jobTitle: 'T', jdText: 'JD body' })),
}));
vi.mock('../../src/background/tailor', () => ({
  tailorResume: vi.fn(async () => ({ summary: 'tailored', experience: [], skills: ['S'] })),
  writeCoverLetter: vi.fn(async () => 'Dear team'),
}));
vi.mock('../../src/background/form-mapper', () => ({
  mapFields: vi.fn(async () => ({ '#email': { value: 'a@x', source: 'profile' } })),
}));
vi.mock('../../src/background/pdf-renderer', () => ({
  renderResumePdf: vi.fn(async () => 'base64pdf'),
  renderCoverPdf:  vi.fn(async () => 'base64coverpdf'),
}));
vi.mock('../../src/background/fill-coordinator', () => ({
  detectInTab:         vi.fn(async () => ({ isApplicationForm: true, formCount: 1 })),
  fillApplicationPage: vi.fn(async () => ({ url: 'u', filled: [], needsReview: [], sensitive: [], unfillable: [], attachments: [] })),
}));

// Stub the chrome.scripting.executeScript path readForm goes through.
(globalThis as any).chrome = {
  scripting: { executeScript: vi.fn(async () => [{ result: { url: 'u', fields: [], fileInputs: [] } }]) },
  runtime:   { sendMessage: vi.fn(async () => {}) },
};

import { prepareApplication, regenerateAnswer } from '../../src/background/apply-orchestrator';
import { mapFields } from '../../src/background/form-mapper';

describe('prepareApplication', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  it('composes jd → tailor + cover → readForm → mapFields → saves a PreparedJob', async () => {
    const prepared = await prepareApplication(42, 'https://job-boards.greenhouse.io/x/jobs/1');
    expect(prepared.jobUrl).toBe('https://job-boards.greenhouse.io/x/jobs/1');
    expect(prepared.jobTitle).toBe('T');
    expect(prepared.tailored.summary).toBe('tailored');
    expect(prepared.letterText).toBe('Dear team');
    expect(prepared.valueMap['#email']).toEqual({ value: 'a@x', source: 'profile' });
    expect(prepared.formSchema).toMatchObject({ url: 'u', fields: [], fileInputs: [] });
    expect(prepared.edits).toEqual({});
    expect(prepared.preparedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

describe('regenerateAnswer', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('wraps the field in a 1-element schema and returns the entry from mapFields', async () => {
    vi.mocked(mapFields).mockResolvedValueOnce({
      '#why': { value: 'Because the mission resonates.', source: 'ai', confidence: 0.85 },
    } as any);
    const field = {
      selector: '#why', label: 'Why do you want to work here?', name: 'why',
      type: 'textarea' as const, required: true,
    };
    const out = await regenerateAnswer(field, 'JD text body');
    expect(out).toEqual({ value: 'Because the mission resonates.', source: 'ai', confidence: 0.85 });
    // mapFields was called with exactly this one field, plus a synthetic artifact
    // carrying our jdText (so prompts include the right JD context).
    const callArgs = vi.mocked(mapFields).mock.calls[0];
    expect(callArgs).toBeTruthy();
    expect(callArgs![0].fields).toEqual([field]);
    expect(callArgs![0].fileInputs).toEqual([]);
    expect(callArgs![2].jdText).toBe('JD text body');
  });

  it('falls back to a review-flagged blank entry when mapFields returns no key', async () => {
    vi.mocked(mapFields).mockResolvedValueOnce({} as any);
    const field = { selector: '#x', label: 'X', name: 'x', type: 'text' as const, required: false };
    const out = await regenerateAnswer(field, 'jd');
    expect(out).toEqual({ value: '', source: 'ai', confidence: 0, flagged: 'review' });
  });
});
