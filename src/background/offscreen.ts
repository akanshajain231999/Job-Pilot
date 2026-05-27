// Offscreen-document renderer. Service workers have no DOM, and pdfmake's browser
// build needs one, so PDF generation lives here. The service worker (pdf-renderer.ts)
// posts a render request; we build the pdfmake doc definition from the same shared
// builders the HTML preview mirrors, embed the bundled Tinos serif as pdfmake's
// virtual file system, and return the PDF as base64.

import pdfMake from 'pdfmake/build/pdfmake';
import TinosRegular from '../assets/fonts/Tinos-Regular.ttf';
import TinosBold from '../assets/fonts/Tinos-Bold.ttf';
import TinosItalic from '../assets/fonts/Tinos-Italic.ttf';
import TinosBoldItalic from '../assets/fonts/Tinos-BoldItalic.ttf';
import type { TDocumentDefinitions } from 'pdfmake/interfaces';
import { buildResumeDoc } from '../shared/resume-pdf';
import { buildCoverDoc } from '../shared/cover-pdf';
import { createLogger } from '../shared/logger';
import type { MasterProfile, DesignSpec, TailoredResume } from '../shared/types';

const log = createLogger('offscreen');

// pdfmake's typed surface differs across 0.2/0.3; vfs/fonts are set as properties.
const pm = pdfMake as unknown as {
  vfs: Record<string, string>;
  fonts: Record<string, { normal: string; bold: string; italics: string; bolditalics: string }>;
  createPdf: (doc: TDocumentDefinitions) => { getBase64: (cb?: (data: string) => void) => unknown };
};

pm.vfs = {
  'Tinos-Regular.ttf': TinosRegular,
  'Tinos-Bold.ttf': TinosBold,
  'Tinos-Italic.ttf': TinosItalic,
  'Tinos-BoldItalic.ttf': TinosBoldItalic,
};
// Override the default Roboto so designSpec's serif look is the only registered font.
pm.fonts = {
  Serif: {
    normal: 'Tinos-Regular.ttf',
    bold: 'Tinos-Bold.ttf',
    italics: 'Tinos-Italic.ttf',
    bolditalics: 'Tinos-BoldItalic.ttf',
  },
};

// pdfmake 0.2.x getBase64 takes a callback; 0.3.x returns a Promise. Support both.
function toBase64(doc: TDocumentDefinitions): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const ret = pm.createPdf(doc).getBase64((data: string) => resolve(data));
      if (ret && typeof (ret as Promise<string>).then === 'function') {
        (ret as Promise<string>).then(resolve, reject);
      }
    } catch (e) {
      reject(e);
    }
  });
}

type RenderMessage =
  | { target: 'offscreen'; kind: 'resume'; profile: MasterProfile; tailored: TailoredResume; design: DesignSpec }
  | { target: 'offscreen'; kind: 'cover'; profile: MasterProfile; letterText: string; design: DesignSpec };

chrome.runtime.onMessage.addListener((msg: RenderMessage, _sender, sendResponse) => {
  if (msg?.target !== 'offscreen') return; // not addressed to the renderer
  const doc =
    msg.kind === 'resume'
      ? buildResumeDoc(msg.profile, msg.tailored, msg.design)
      : buildCoverDoc(msg.profile, msg.letterText, msg.design);
  toBase64(doc)
    .then((base64) => { log.debug('rendered', msg.kind, { bytes: base64.length }); sendResponse({ ok: true, base64 }); })
    .catch((e) => { log.error('render failed', msg.kind, e); sendResponse({ ok: false, error: String(e?.message ?? e) }); });
  return true; // async response
});

log.info('offscreen renderer ready');
