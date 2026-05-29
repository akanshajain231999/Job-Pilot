// Turn a FormSchema into a ValueMap: deterministic profile/artifact values for
// canonical fields, Claude answers (with confidence) for custom questions, and
// blanks flagged 'sensitive' for EEO/salary fields. Pure-ish: Claude is injected
// via the apiKey arg through callClaudeJson.

import { callClaudeJson } from './anthropic-client';
import { customQuestionsPrompt } from '../shared/answer-prompts';
import { matchCanonical, matchDemographic, isSensitive, isPhoneCountryWidget, extractDialingCode } from '../shared/field-matchers';
import type { DemographicField } from '../shared/field-matchers';
import { createLogger } from '../shared/logger';
import type { MasterProfile, JobArtifact, CanonicalField } from '../shared/types';
import type { FormSchema, FormFieldSchema, ValueMap } from '../shared/types';

const log = createLogger('mapper');
const CONFIDENCE_FLOOR = 0.7;

function demographicValue(d: DemographicField, profile: MasterProfile): string {
  switch (d) {
    case 'gender':              return profile.demographics.gender;
    case 'hispanicLatino':      return profile.demographics.hispanicLatino;
    case 'race':                return profile.demographics.race;
    case 'veteranStatus':       return profile.demographics.veteranStatus;
    case 'disabilityStatus':    return profile.demographics.disabilityStatus;
    case 'authorizedToWork':    return profile.workAuth.authorizedToWork;
    case 'requiresSponsorship': return profile.workAuth.requiresSponsorship;
  }
}

function canonicalValue(c: CanonicalField, profile: MasterProfile, artifact: JobArtifact): string {
  const nameParts = profile.contact.name.trim().split(/\s+/);
  switch (c) {
    case 'firstName':   return nameParts[0] ?? '';
    case 'lastName':    return nameParts.length > 1 ? nameParts.slice(1).join(' ') : '';
    case 'fullName':    return profile.contact.name;
    case 'email':       return profile.contact.email;
    case 'phone':       return profile.contact.phone;
    case 'city':        return profile.contact.city;
    case 'state':       return profile.contact.state;
    case 'country':     return profile.contact.country;
    case 'location':    return [profile.contact.city, profile.contact.state].filter(Boolean).join(', ');
    case 'linkedin':    return profile.links.linkedin;
    case 'github':      return profile.links.github;
    case 'website':     return profile.links.website;
    case 'coverLetter': return artifact.letterText;
  }
}

// Constrain a select/radio answer to a real option. Tries, in order:
//   1. Exact value match.
//   2. Case-insensitive value or label match.
//   3. Substring: answer contained in an option label, or an option label
//      contained in the answer (handles "yes" -> "Yes, frequently",
//      "5 years" -> "5-10 years", "highly familiar — I built ..." -> "Highly familiar").
//   4. Largest word-overlap match (handles "I have led customer discussions" ->
//      "Yes, I have led customer discussions").
function coerceOption(field: FormFieldSchema, answer: string): { value: string; ok: boolean } {
  if (!field.options) return { value: answer, ok: true };
  // Field is a dropdown but we couldn't capture its options (combobox /
  // react-select with portal-rendered popup). Refuse any guess — leaving the
  // field blank is strictly better than filling text the form will reject.
  if (field.options.length === 0) return { value: '', ok: false };
  const trimmed = answer.trim();
  if (!trimmed) return { value: '', ok: false };

  const exact = field.options.find((o) => o.value === trimmed);
  if (exact) return { value: exact.value, ok: true };

  const lower = trimmed.toLowerCase();
  const ci = field.options.find((o) =>
    o.value.toLowerCase() === lower || o.label.toLowerCase() === lower,
  );
  if (ci) return { value: ci.value, ok: true };

  const sub = field.options.find((o) => {
    const lab = o.label.toLowerCase();
    return lab.length >= 2 && (lab.includes(lower) || lower.includes(lab));
  });
  if (sub) return { value: sub.value, ok: true };

  const ansWords = new Set(lower.split(/\W+/).filter((w) => w.length > 2));
  if (ansWords.size > 0) {
    let bestScore = 0;
    let best: typeof field.options[number] | null = null;
    for (const o of field.options) {
      const labelWords = o.label.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
      let score = 0;
      for (const w of labelWords) if (ansWords.has(w)) score++;
      if (score > bestScore) { bestScore = score; best = o; }
    }
    if (best && bestScore >= 1) return { value: best.value, ok: true };
  }

  return { value: '', ok: false };
}

export async function mapFields(
  schema: FormSchema,
  profile: MasterProfile,
  artifact: JobArtifact,
  apiKey: string,
  hint?: string,
): Promise<ValueMap> {
  const valueMap: ValueMap = {};
  const custom: FormFieldSchema[] = [];

  for (const field of schema.fields) {
    if (isSensitive(field)) { valueMap[field.selector] = { value: '', source: 'profile', flagged: 'sensitive' }; continue; }
    const d = matchDemographic(field);
    if (d) {
      const raw = demographicValue(d, profile);
      if (!raw) { valueMap[field.selector] = { value: '', source: 'profile', flagged: 'sensitive' }; continue; }
      // Coerce to a real form option when we have them. If options are missing
      // (combobox we couldn't scrape) or no option matched, still preserve the
      // user's stored answer as the value so they see it on Review. Blanking
      // a known-good profile answer is worse than showing it with the review
      // pill — they can always click ✓ confirm to accept.
      const { value, ok } = coerceOption(field, raw);
      valueMap[field.selector] = ok && value
        ? { value, source: 'profile', flagged: 'review' }
        : { value: raw, source: 'profile', flagged: 'review' };
      continue;
    }
    const c = matchCanonical(field);
    if (c) {
      // Special-case: a field labeled "Country" that's really the phone
      // dialing-code widget. Resolve from the user's phone number, not
      // profile.contact.country (which would otherwise produce garbage).
      let value: string;
      if (c === 'country' && isPhoneCountryWidget(field)) {
        const code = extractDialingCode(profile.contact.phone);
        if (code) {
          const codeRe = new RegExp(`\\${code}\\b`); // e.g. /\+1\b/
          value = field.options?.find((o) => codeRe.test(`${o.value} ${o.label}`))?.value ?? '';
        } else {
          value = '';
        }
      } else {
        value = canonicalValue(c, profile, artifact);
      }
      if (value) valueMap[field.selector] = { value, source: 'profile' };
      else custom.push(field); // canonical but profile has no value -> let AI try
    } else {
      custom.push(field);
    }
  }

  if (custom.length) {
    const out = await callClaudeJson<{ answers: { selector: string; answer: string; confidence: number }[] }>({
      apiKey, prompt: customQuestionsPrompt(profile, artifact.jdText, custom, hint),
    });
    const byId = new Map(custom.map((f) => [f.selector, f]));
    for (const a of out?.answers ?? []) {
      const field = byId.get(a.selector);
      if (!field) continue;
      const { value, ok } = coerceOption(field, a.answer ?? '');
      const confidence = ok ? (a.confidence ?? 0) : 0;
      if (!value) { valueMap[field.selector] = { value: '', source: 'ai', confidence: 0, flagged: 'review' }; continue; }
      valueMap[field.selector] = { value, source: 'ai', confidence, flagged: confidence < CONFIDENCE_FLOOR ? 'review' : undefined };
    }
    // Custom fields with no answer at all -> flagged for review, blank.
    for (const f of custom) if (!valueMap[f.selector]) valueMap[f.selector] = { value: '', source: 'ai', confidence: 0, flagged: 'review' };
  }

  log.debug('mapped', { fields: schema.fields.length, ai: custom.length });
  return valueMap;
}
