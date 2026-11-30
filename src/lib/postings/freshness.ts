/**
 * 공고 신선도 (코드가 계산)
 * ------------------------------------------------------------------
 * 모델은 오늘 날짜를 모르고, 공고 본문에서 날짜를 읽게 하면 추측합니다. 게시일 · 마감일이
 * 구조화돼 온 경우(공급자 API · JSON-LD)에만 코드로 계산하고, 없으면 unknown 입니다.
 *
 *   expired  마감일(validThrough)이 오늘보다 앞
 *   fresh    게시 30일 이내 (앞날짜 게시일도 여기: 시계 차이)
 *   aging    31~60일
 *   stale    60일 초과
 *
 * 날은 UTC 달력 날짜로 셉니다. 시각까지 비교하면 같은 날 올린 공고가 시간대에 따라 하루씩 흔들립니다.
 * `now` 를 인자로 받아 경계를 테스트합니다. 순수 모듈입니다.
 */

import type { PostingFreshness } from '@/lib/types';

const DAY_MS = 86_400_000;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 상식 밖의 값(1990년 이전 · 10년 뒤)은 날짜로 보지 않습니다 */
const MIN_YEAR = 1990;
const MAX_AHEAD_MS = 10 * 365 * DAY_MS;

/**
 * 여러 모양의 날짜를 `YYYY-MM-DD`(UTC)로. ISO 문자열 · 날짜만 · 밀리초 숫자(Lever createdAt)를 받습니다.
 * 읽을 수 없으면 빈 문자열.
 */
export function toIsoDate(value: unknown, now: Date = new Date()): string {
  let ms: number;
  if (typeof value === 'number') {
    ms = value;
  } else if (typeof value === 'string') {
    const v = value.trim();
    if (!v) return '';
    if (DATE_ONLY.test(v)) {
      ms = Date.parse(`${v}T00:00:00Z`);
    } else if (/^\d{12,14}$/.test(v)) {
      ms = Number(v);
    } else {
      ms = Date.parse(v);
    }
  } else {
    return '';
  }
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  if (d.getUTCFullYear() < MIN_YEAR || ms > now.getTime() + MAX_AHEAD_MS) return '';
  return d.toISOString().slice(0, 10);
}

function dayNumber(isoDate: string): number {
  return Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / DAY_MS);
}

/** 마감 시각이 지났는가. 날짜만 오면 그날 끝까지 유효로 봅니다 */
function isExpired(validThrough: string, now: Date): boolean {
  const v = validThrough.trim();
  if (!v) return false;
  if (DATE_ONLY.test(v)) {
    const iso = toIsoDate(v, now);
    return iso !== '' && dayNumber(iso) < dayNumber(now.toISOString().slice(0, 10));
  }
  const ms = Date.parse(v);
  return Number.isFinite(ms) && toIsoDate(v, now) !== '' && ms < now.getTime();
}

export function computeFreshness(
  dates: { datePosted?: string; validThrough?: string },
  now: Date = new Date(),
): PostingFreshness {
  if (dates.validThrough && isExpired(dates.validThrough, now)) return 'expired';
  const posted = dates.datePosted ? toIsoDate(dates.datePosted, now) : '';
  if (!posted) return 'unknown';
  const age = dayNumber(now.toISOString().slice(0, 10)) - dayNumber(posted);
  if (age <= 30) return 'fresh';
  if (age <= 60) return 'aging';
  return 'stale';
}
