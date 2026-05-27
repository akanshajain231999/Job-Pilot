// Service-worker side of PDF rendering. Service workers can't run pdfmake (no DOM),
// so we ensure a single offscreen document exists and round-trip a render request
// to it, getting back the PDF as base64. The offscreen script lives in offscreen.ts.

import { createLogger } from '../shared/logger';
import type { MasterProfile, DesignSpec, TailoredResume } from '../shared/types';

const log = createLogger('pdf');
const OFFSCREEN_URL = 'background/offscreen.html';

let creating: Promise<void> | null = null;

async function ensureOffscreen(): Promise<void> {
  // hasDocument() exists from Chrome 116; guard so we still work on 114–115.
  try {
    if (chrome.offscreen.hasDocument && (await chrome.offscreen.hasDocument())) return;
  } catch { /* fall through to create */ }

  if (!creating) {
    creating = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_URL,
        reasons: ['BLOBS' as chrome.offscreen.Reason],
        justification: 'Render resume and cover-letter PDFs with pdfmake, which needs a DOM.',
      })
      .catch((e: unknown) => {
        // A racing call may have created it first; that specific error is benign.
        if (!/single offscreen/i.test(String(e))) throw e;
      })
      .finally(() => { creating = null; });
  }
  await creating;
}

async function render(msg: Record<string, unknown>): Promise<string> {
  await ensureOffscreen();
  const res = (await chrome.runtime.sendMessage(msg)) as { ok: boolean; base64?: string; error?: string };
  if (!res?.ok || !res.base64) throw new Error(res?.error ?? 'PDF render returned no data');
  log.debug('received pdf', { bytes: res.base64.length });
  return res.base64;
}

export function renderResumePdf(
  profile: MasterProfile,
  tailored: TailoredResume,
  design: DesignSpec,
): Promise<string> {
  return render({ target: 'offscreen', kind: 'resume', profile, tailored, design });
}

export function renderCoverPdf(
  profile: MasterProfile,
  letterText: string,
  design: DesignSpec,
): Promise<string> {
  return render({ target: 'offscreen', kind: 'cover', profile, letterText, design });
}
