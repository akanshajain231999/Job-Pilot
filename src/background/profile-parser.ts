import { callClaudeJson } from './anthropic-client';
import { buildParsePrompt } from '../shared/prompts';
import { emptyProfile, emptyDesignSpec } from '../shared/types';
import type { ParsedResume, MasterProfile, DesignSpec } from '../shared/types';
import { createLogger } from '../shared/logger';

const log = createLogger('parser');

// When the streaming response surfaces one of these top-level JSON keys for
// the first time, broadcast the matching progress message to the panel. The
// regex matches the key as it would appear in the model's JSON output (with
// the opening quote and colon), so a key appearing inside a string value
// won't fire a false event.
const KEY_PROGRESS: { key: string; message: string }[] = [
  { key: 'masterProfile', message: 'Streaming structured profile back from Claude…' },
  { key: 'contact',       message: 'Reading your contact info…' },
  { key: 'links',         message: 'Extracting LinkedIn / GitHub / website URLs…' },
  { key: 'summary',       message: 'Got your summary…' },
  { key: 'experience',    message: 'Pulling out your work experience…' },
  { key: 'education',     message: 'Extracting your education…' },
  { key: 'skills',        message: 'Listing your skills…' },
  { key: 'projects',      message: 'Finding your projects…' },
  { key: 'certifications',message: 'Catching your certifications…' },
  { key: 'designSpec',    message: 'Inferring layout — fonts, accent color, sections…' },
];

function broadcastParseProgress(message: string): void {
  chrome.runtime.sendMessage({ kind: 'parse-progress', message }).catch(() => { /* no receivers */ });
}

/** Parse a base64 PDF into a ParsedResume. Throws on hard failure (network/auth);
 *  returns a shape-normalized result, filling any missing fields with empties.
 *  Streams the response so the setup view can show real progress events as
 *  each top-level JSON key arrives. */
export async function parseResume(apiKey: string, pdfBase64: string): Promise<ParsedResume> {
  const seen = new Set<string>();
  broadcastParseProgress('Sending your resume PDF to Claude…');
  const raw = await callClaudeJson<Partial<ParsedResume>>({
    apiKey, prompt: buildParsePrompt(), pdfBase64, maxTokens: 4096,
    onProgress: (accumulated) => {
      for (const { key, message } of KEY_PROGRESS) {
        if (seen.has(key)) continue;
        // Match a JSON key boundary: "<key>" followed by optional whitespace + ":"
        if (new RegExp(`"${key}"\\s*:`).test(accumulated)) {
          seen.add(key);
          broadcastParseProgress(message);
        }
      }
    },
  });
  if (!raw) throw new Error('Could not parse the resume — the model returned invalid JSON. Try again.');

  const masterProfile: MasterProfile = { ...emptyProfile(), ...(raw.masterProfile ?? {}) };
  masterProfile.contact = { ...emptyProfile().contact, ...(raw.masterProfile?.contact ?? {}) };
  masterProfile.links = { ...emptyProfile().links, ...(raw.masterProfile?.links ?? {}) };
  const designSpec: DesignSpec = { ...emptyDesignSpec(), ...(raw.designSpec ?? {}) };

  log.info('parsed', {
    name: masterProfile.contact.name,
    experience: masterProfile.experience.length,
    skills: masterProfile.skills.length,
  });
  broadcastParseProgress(`Assembled your profile: ${masterProfile.experience.length} role${masterProfile.experience.length === 1 ? '' : 's'}, ${masterProfile.skills.length} skill${masterProfile.skills.length === 1 ? '' : 's'}`);
  return { masterProfile, designSpec };
}
