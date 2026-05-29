import { describe, it, expect } from 'vitest';
import { stripJdBoilerplate } from '../../src/shared/jd-clean';

describe('stripJdBoilerplate', () => {
  it('cuts a trailing EEO statement', () => {
    const jd = `What you'll do:
- Build product
- Ship features

Anthropic is an Equal Opportunity Employer. All qualified applicants will receive consideration without regard to race, color, religion, sex, sexual orientation, gender identity, national origin, disability, or veteran status.`;
    const out = stripJdBoilerplate(jd);
    expect(out).toContain('Build product');
    expect(out).not.toMatch(/equal opportunity/i);
    expect(out).not.toMatch(/all qualified applicants/i);
  });

  it('cuts diversity-commitment boilerplate at the tail', () => {
    const jd = `Role: PM\n\nResponsibilities: do PM stuff.\n\nWe are committed to building a diverse team and welcome candidates from all backgrounds.`;
    const out = stripJdBoilerplate(jd);
    expect(out).toContain('Responsibilities');
    expect(out).not.toMatch(/diverse team/i);
  });

  it('removes inline accommodation / no-recruiter / salary-range filler lines', () => {
    const jd = [
      'About the role:',
      'Lead the data platform.',
      '',
      'If you require an accommodation please contact us.',
      'No agency calls please.',
      'Salary range: $150K-$250K.',
      '',
      'Skills required: Python, SQL.',
    ].join('\n');
    const out = stripJdBoilerplate(jd);
    expect(out).toContain('Lead the data platform');
    expect(out).toContain('Skills required: Python, SQL');
    expect(out).not.toMatch(/accommodation/i);
    expect(out).not.toMatch(/no agency calls/i);
    expect(out).not.toMatch(/salary range/i);
  });

  it('dedupes identical multi-word paragraphs (templated repeats)', () => {
    const repeated = 'You will own the lifecycle of one of our flagship products.';
    const jd = `${repeated}\n\nResponsibilities: PM stuff.\n\n${repeated}\n\nMust-have: Python.`;
    const out = stripJdBoilerplate(jd);
    const occurrences = out.split(repeated).length - 1;
    expect(occurrences).toBe(1);
    expect(out).toContain('Must-have: Python');
  });

  it('keeps short bullet-style repeats (would over-trim if dedupe killed them)', () => {
    const jd = `- TypeScript\n\n- TypeScript`;
    const out = stripJdBoilerplate(jd);
    // 2 words "- TypeScript" is below the 4-word floor so dedupe should NOT
    // collapse them.
    expect((out.match(/TypeScript/g) ?? []).length).toBe(2);
  });

  it('returns empty string for empty input', () => {
    expect(stripJdBoilerplate('')).toBe('');
  });

  it('passes a clean JD through unchanged (modulo whitespace tidy)', () => {
    const jd = `Role: Senior PM\n\nResponsibilities:\n- Ship features\n- Talk to customers\n\nMust-have: 5 years PM.`;
    const out = stripJdBoilerplate(jd);
    expect(out).toContain('Senior PM');
    expect(out).toContain('Ship features');
    expect(out).toContain('5 years PM');
  });
});
