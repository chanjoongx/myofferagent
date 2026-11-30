/**
 * 작업 공간이 함께 쓰는 클래스 묶음
 * ------------------------------------------------------------------
 * 랜딩과 같은 말투로 맞춥니다: 주 버튼은 accent 알약, 보조 버튼은 테두리 알약, 작은 라벨은 대문자 넓은 자간
 * (한국어는 대문자가 없어 자간만 좁힙니다). 본문 글자는 12px 아래로 내리지 않고, 11px 는 그 작은 라벨에만 씁니다.
 */

export const btnPrimary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-sm font-semibold text-surface transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100 disabled:active:scale-100';

export const btnSecondary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-surface-border bg-surface px-4 text-sm text-text-primary transition-colors hover:border-text-secondary/60 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-surface-border';

/** 카드 안의 작은 행동 */
export const btnSmall =
  'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full border border-surface-border px-3 text-[13px] text-text-primary transition-colors hover:border-accent/50 hover:text-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-surface-border disabled:hover:text-text-primary';

export const btnSmallPrimary =
  'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full bg-accent px-3.5 text-[13px] font-semibold text-surface transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100';

/** 켜고 끄는 칩. 켜진 쪽은 `chipOn` 을 더합니다 */
export const chip =
  'inline-flex min-h-8 items-center gap-1.5 rounded-full border border-surface-border px-3 text-[13px] text-text-primary transition-colors hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-surface-border';
export const chipOn = 'border-accent/70 bg-accent/10 text-accent';

/** 대문자 작은 라벨 (11px 는 여기에만) */
export const smallLabel =
  'text-[11px] font-medium uppercase tracking-[0.18em] text-text-secondary [&:lang(ko)]:tracking-[0.04em]';

export const panel = 'rounded-2xl border border-surface-border bg-surface-elevated';

export const field =
  'w-full min-w-0 rounded-xl border border-surface-border bg-surface px-3 py-2 text-base text-text-primary outline-none transition-colors placeholder:text-text-secondary focus:border-accent/50 focus:ring-1 focus:ring-accent/20 sm:text-sm';

export const fieldLabel = 'mb-1.5 block text-[13px] font-medium text-text-primary';

/** 점수 비율 → 막대 색. 낮으면 주황, 중간은 노랑 (라이트 테마는 한 단계 어둡게) */
export function scoreTone(ratio: number): string {
  if (ratio >= 0.7) return 'bg-accent';
  if (ratio >= 0.4) return 'bg-yellow-400 light:bg-yellow-600';
  return 'bg-orange-400 light:bg-orange-600';
}

export function scoreText(ratio: number): string {
  if (ratio >= 0.7) return 'text-accent';
  if (ratio >= 0.4) return 'text-yellow-400 light:text-yellow-700';
  return 'text-orange-400 light:text-orange-700';
}
