import { callClaudeJson } from './anthropic-client';
import { buildParsePrompt } from '../shared/prompts';
import { emptyProfile, emptyDesignSpec } from '../shared/types';
import type { ParsedResume, MasterProfile, DesignSpec } from '../shared/types';
import { createLogger } from '../shared/logger';

const log = createLogger('parser');

/** Parse a base64 PDF into a ParsedResume. Throws on hard failure (network/auth);
 *  returns a shape-normalized result, filling any missing fields with empties. */
export async function parseResume(apiKey: string, pdfBase64: string): Promise<ParsedResume> {
  const raw = await callClaudeJson<Partial<ParsedResume>>({
    apiKey, prompt: buildParsePrompt(), pdfBase64, maxTokens: 4096,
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
  return { masterProfile, designSpec };
}
