/**
 * 응답별 사용량을 말풍선 아래 한 줄로 줄여 쓰는 도우미 (화면 전용, 모델 호출 없음)
 */

import type { RunUsage } from './types';

/** 1234 → "1.2k", 56789 → "57k". 정확한 값은 말풍선의 title 로 따로 보여 줍니다 */
export function compactNumber(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1_000) return String(Math.round(n));
  if (n < 10_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  if (n < 1_000_000) return `${Math.round(n / 1_000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

type Translate = (key: string, params?: Record<string, string>) => string;

/** 보이는 한 줄과 title 용 정확한 값. 모델을 한 번도 부르지 않은 실행이면 null */
export function describeUsage(
  usage: RunUsage | undefined,
  t: Translate,
): { short: string; exact: string } | null {
  if (!usage || usage.requests <= 0) return null;
  const input =
    usage.cachedInputTokens > 0
      ? t('usage.inCached', {
          n: compactNumber(usage.inputTokens),
          cached: compactNumber(usage.cachedInputTokens),
        })
      : t('usage.in', { n: compactNumber(usage.inputTokens) });
  const parts = [`${t('usage.prefix')} ${input}`, t('usage.out', { n: compactNumber(usage.outputTokens) })];
  if (usage.webSearches === 1) parts.push(t('usage.searchOne'));
  else if (usage.webSearches > 1) parts.push(t('usage.searchMany', { count: String(usage.webSearches) }));
  const fmt = (n: number) => n.toLocaleString('en-US');
  return {
    short: parts.join(' · '),
    exact: t('usage.exact', {
      input: fmt(usage.inputTokens),
      cached: fmt(usage.cachedInputTokens),
      output: fmt(usage.outputTokens),
      reasoning: fmt(usage.reasoningTokens),
      requests: String(usage.requests),
    }),
  };
}
