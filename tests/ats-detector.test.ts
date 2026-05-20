import { describe, it, expect } from 'vitest';
import { classify } from '../src/background/ats-detector';

describe('classify', () => {
  it.each([
    ['https://boards.greenhouse.io/acme/jobs/12345', 'greenhouse'],
    ['https://boards.greenhouse.io/acme/jobs/12345#app', 'greenhouse'],
    ['https://acme.greenhouse.io/jobs/12345', 'greenhouse'],
    ['https://job-boards.greenhouse.io/acme/jobs/12345', 'greenhouse'],
  ])('classifies %s as greenhouse', (url, expected) => {
    expect(classify(url)).toBe(expected);
  });

  it.each([
    'https://jobs.lever.co/acme/abc-123',
    'https://acme.wd5.myworkdayjobs.com/External/job/xyz',
    'https://www.linkedin.com/jobs/view/42',
    'https://example.com',
    'chrome://extensions',
    'about:blank',
    '',
  ])('returns null for non-greenhouse url %s', (url) => {
    expect(classify(url)).toBeNull();
  });

  it('returns null for malformed input', () => {
    expect(classify('not a url')).toBeNull();
    // @ts-expect-error testing runtime safety
    expect(classify(undefined)).toBeNull();
  });
});
