import { describe, expect, it } from 'vitest';
import { t } from './i18n';
import { compactNumber, describeUsage } from './usage-format';

const en = (key: string, params?: Record<string, string>) => t('en', key, params);
const ko = (key: string, params?: Record<string, string>) => t('ko', key, params);

describe('compactNumber', () => {
  it.each([
    [0, '0'],
    [512, '512'],
    [1000, '1k'],
    [3412, '3.4k'],
    [56789, '57k'],
    [1_250_000, '1.3M'],
    [Number.NaN, '0'],
  ])('%s → %s', (n, out) => {
    expect(compactNumber(n)).toBe(out);
  });
});

describe('describeUsage', () => {
  const usage = {
    requests: 4,
    inputTokens: 10500,
    cachedInputTokens: 4000,
    outputTokens: 900,
    reasoningTokens: 300,
    webSearches: 2,
  };

  it('영어: 캐시와 웹 검색을 함께 줄여 쓴다', () => {
    expect(describeUsage(usage, en)?.short).toBe('Tokens 11k in (4k cached) · 900 out · 2 web searches');
  });

  it('한국어', () => {
    expect(describeUsage({ ...usage, webSearches: 1 }, ko)?.short).toBe(
      '토큰 입력 11k(캐시 4k) · 출력 900 · 웹 검색 1회',
    );
  });

  it('title 에는 정확한 값', () => {
    expect(describeUsage(usage, en)?.exact).toBe(
      'Input 10,500 tokens (4,000 cached), output 900 tokens (300 reasoning), 4 model requests',
    );
  });

  it('캐시 · 검색이 없으면 빼고, 모델을 안 불렀으면 null', () => {
    expect(describeUsage({ ...usage, cachedInputTokens: 0, webSearches: 0 }, en)?.short).toBe(
      'Tokens 11k in · 900 out',
    );
    expect(describeUsage({ ...usage, requests: 0 }, en)).toBeNull();
    expect(describeUsage(undefined, en)).toBeNull();
  });
});
