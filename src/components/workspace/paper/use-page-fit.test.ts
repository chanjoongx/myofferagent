import { describe, expect, it } from 'vitest';
import { paginate, type FitUnit } from './use-page-fit';

// 종이 위 여백 36pt, 글자 영역 720pt, 기준선 아래 몫 3pt(실제 값은 jake-css 의 JAKE_PAGE · jakeTailPt)
const OPTS = { contentTop: 36, textHeight: 720, tail: 3 };

/** 위에서부터 높이 h 인 단위를 n 개 쌓습니다 */
function stack(n: number, h: number, keepEvery?: number): FitUnit[] {
  return Array.from({ length: n }, (_, i) => ({
    top: 36 + i * h,
    bottom: 36 + (i + 1) * h,
    keepNext: keepEvery ? i % keepEvery === 0 : undefined,
  }));
}

describe('paginate', () => {
  it('빈 종이는 1쪽, 채움 0', () => {
    expect(paginate([], OPTS)).toEqual({ pages: 1, fill: 0 });
  });

  it('채움이 1 아래면 1쪽입니다', () => {
    const fit = paginate(stack(50, 12), OPTS);
    expect(fit.pages).toBe(1);
    expect(fit.fill).toBeCloseTo((600 - 3) / 720);
  });

  it('마지막 줄 기준선이 글자 영역 아래 끝에 딱 닿으면 아직 1쪽입니다', () => {
    const units = [{ top: 36, bottom: 36 + 720 + 3 }];
    expect(paginate(units, OPTS)).toEqual({ pages: 1, fill: 1 });
  });

  it('채움이 1 을 넘으면 넘친 단위부터 다음 쪽입니다', () => {
    const fit = paginate(stack(70, 12), OPTS);
    expect(fit.fill).toBeGreaterThan(1);
    expect(fit.pages).toBe(2);
  });

  it('넘친 양이 한 쪽을 넘으면 쪽을 더 엽니다', () => {
    expect(paginate(stack(130, 12), OPTS).pages).toBe(3);
  });

  it('제목처럼 다음과 함께 가야 하는 단위는 같이 넘어갑니다', () => {
    // u2 가 넘칩니다. 제목 u1 이 keepNext 면 둘째 쪽이 u1 위 끝(736)에서 시작해 12pt 가 더 차고,
    // 그 12pt 때문에 u3 이 셋째 쪽으로 밀립니다. keepNext 가 없으면 둘째 쪽은 u2 위 끝(748)에서 시작합니다.
    const units = (keep: boolean): FitUnit[] => [
      { top: 36, bottom: 736 },
      { top: 736, bottom: 748, keepNext: keep },
      { top: 748, bottom: 770 },
      { top: 770, bottom: 1465 },
    ];
    expect(paginate(units(false), OPTS).pages).toBe(2);
    expect(paginate(units(true), OPTS).pages).toBe(3);
  });

  it('쪽 머리에 놓인 단위가 한 쪽보다 크면 그대로 두고 다음 단위부터 셉니다', () => {
    const units: FitUnit[] = [
      { top: 36, bottom: 36 + 900 },
      { top: 936, bottom: 948 },
    ];
    expect(paginate(units, OPTS).pages).toBe(2);
  });
});
