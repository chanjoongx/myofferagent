/**
 * 채용 공급자의 공개 API (Greenhouse · Lever · Ashby)
 * ------------------------------------------------------------------
 * 세 곳의 공고 페이지는 JS 로 그리거나 본문이 HTML 속에 흩어져 있지만, 같은 공고를 공개 JSON API 로도
 * 내줍니다(인증 없음, 지원자용 공개 보드). 주소 모양으로 알아보고 API 를 부르면 본문 · 게시일을
 * 구조화된 값으로 얻습니다. 응답 모양은 관대하게 읽고(빠진 필드는 빈 값), 실패하면 호출자가
 * 일반 HTML 경로로 내려갑니다.
 *
 * Greenhouse 공고가 회사 자체 도메인(`stripe.com/jobs/search?gh_jid=…`)에 붙어 있으면 보드 이름을
 * 알 수 없으므로 추측해서 API 를 부르지 않고 일반 HTML 경로로 갑니다.
 *
 * 필드 이름은 2026-11-30 에 세 API 의 실제 응답으로 확인했습니다.
 *  - Greenhouse 상세: title · location.name · content(HTML 이스케이프된 본문) · company_name ·
 *    first_published · updated_at · application_deadline
 *  - Lever: text(직함) · categories.location · descriptionPlain · lists[{text, content(HTML)}] ·
 *    additionalPlain · createdAt(ms) · workplaceType. 회사 이름 필드는 없습니다
 *  - Ashby 보드: { jobs: [{ id, title, location, publishedAt, isRemote, workplaceType, employmentType,
 *    descriptionPlain, descriptionHtml }] }. 보드 전체가 한 응답이라 이 경로만 상한이 4 MB 입니다
 */

import type { ResolvedPosting } from '@/lib/types';
import { fetchGuarded } from './fetch-page';
import { computeFreshness, toIsoDate } from './freshness';
import { clipText, decodeEntities, htmlToText, tidyWhitespace } from './html-text';

export type ProviderMatch =
  | { kind: 'greenhouse'; board: string; id: string }
  | { kind: 'lever'; org: string; id: string; eu: boolean }
  | { kind: 'ashby'; org: string; id: string };

/** 경로에 끼워 넣는 조각. `.`·`..` 같은 경로 이동이나 다른 문자는 받지 않습니다 */
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const safeSlug = (s: string | undefined | null): s is string => !!s && SLUG.test(s) && !/^\.+$/.test(s);

export function detectProvider(url: URL): ProviderMatch | null {
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') {
    // /{board}/jobs/{id}
    if (parts.length >= 3 && parts[1] === 'jobs' && safeSlug(parts[0]) && /^\d{1,20}$/.test(parts[2])) {
      return { kind: 'greenhouse', board: parts[0], id: parts[2] };
    }
    // /embed/job_app?for={board}&token={id}
    const board = url.searchParams.get('for');
    const token = url.searchParams.get('token');
    if (parts[0] === 'embed' && safeSlug(board) && token && /^\d{1,20}$/.test(token)) {
      return { kind: 'greenhouse', board, id: token };
    }
    return null;
  }

  if (host === 'jobs.lever.co' || host === 'jobs.eu.lever.co') {
    if (parts.length >= 2 && safeSlug(parts[0]) && /^[0-9a-f-]{8,64}$/i.test(parts[1])) {
      return { kind: 'lever', org: parts[0], id: parts[1], eu: host === 'jobs.eu.lever.co' };
    }
    return null;
  }

  if (host === 'jobs.ashbyhq.com') {
    if (parts.length >= 2 && safeSlug(parts[0]) && /^[0-9a-f-]{8,64}$/i.test(parts[1])) {
      return { kind: 'ashby', org: parts[0], id: parts[1] };
    }
    return null;
  }

  return null;
}

export type ProviderResult =
  /** 읽었음 */
  | { status: 'found'; posting: ResolvedPosting }
  /** API 가 그 공고는 없다고 답함(404 · 보드에 없음). 링크 확인에서 "닫힌 공고" 의 근거입니다 */
  | { status: 'gone' }
  /** 네트워크 · 형식 문제로 모름 */
  | { status: 'failed' };

export interface ProviderOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  now?: Date;
  timeoutMs?: number;
}

const API_TIMEOUT_MS = 8_000;
const API_MAX_BYTES = 1_500_000;
const ASHBY_MAX_BYTES = 4_000_000;
const MAX_TEXT = 20_000;

/** "acme-corp" → "Acme Corp". 회사 이름 필드가 없는 공급자(Lever · Ashby)에서만 씁니다 */
export function prettySlug(slug: string): string {
  return slug
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

const s = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const line = (v: unknown, max = 200): string => clipText(tidyWhitespace(decodeEntities(s(v))), max);

async function getJson(href: string, maxBytes: number, opts: ProviderOptions): Promise<{ status: number; data: unknown }> {
  const page = await fetchGuarded(new URL(href), {
    fetch: opts.fetch,
    signal: opts.signal,
    timeoutMs: opts.timeoutMs ?? API_TIMEOUT_MS,
    maxBytes,
    maxRedirects: 1,
    accept: 'application/json',
  });
  if (page.status < 200 || page.status >= 300) return { status: page.status, data: null };
  try {
    return { status: page.status, data: JSON.parse(page.body) };
  } catch {
    return { status: page.status, data: null };
  }
}

function build(
  fields: Omit<ResolvedPosting, 'freshness' | 'text'> & { text: string },
  now: Date,
): ResolvedPosting {
  return {
    ...fields,
    text: clipText(tidyWhitespace(fields.text), MAX_TEXT),
    freshness: computeFreshness({ datePosted: fields.datePosted, validThrough: fields.validThrough }, now),
  };
}

async function greenhouse(m: Extract<ProviderMatch, { kind: 'greenhouse' }>, url: URL, opts: ProviderOptions) {
  const href = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(m.board)}/jobs/${m.id}`;
  const { status, data } = await getJson(href, API_MAX_BYTES, opts);
  if (status === 404) return { status: 'gone' } as const;
  if (!data || typeof data !== 'object') return { status: 'failed' } as const;
  const j = data as Record<string, unknown>;
  const now = opts.now ?? new Date();
  // content 는 HTML 을 한 번 더 이스케이프한 문자열입니다: 한 번 풀면 HTML, 그다음 평문화
  const text = htmlToText(decodeEntities(s(j.content)));
  const location = j.location && typeof j.location === 'object' ? (j.location as { name?: unknown }).name : '';
  return {
    status: 'found',
    posting: build(
      {
        company: line(j.company_name) || prettySlug(m.board),
        title: line(j.title),
        location: line(location),
        url: url.href,
        // updated_at 은 수정 시각이라 게시일로 쓰지 않습니다(오래된 공고가 늘 새것처럼 보임)
        datePosted: toIsoDate(j.first_published, now),
        validThrough: toIsoDate(j.application_deadline, now),
        source: 'greenhouse',
        text,
      },
      now,
    ),
  } as const;
}

async function lever(m: Extract<ProviderMatch, { kind: 'lever' }>, url: URL, opts: ProviderOptions) {
  const base = m.eu ? 'https://api.eu.lever.co' : 'https://api.lever.co';
  const href = `${base}/v0/postings/${encodeURIComponent(m.org)}/${encodeURIComponent(m.id)}`;
  const { status, data } = await getJson(href, API_MAX_BYTES, opts);
  if (status === 404) return { status: 'gone' } as const;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { status: 'failed' } as const;
  const j = data as Record<string, unknown>;
  const now = opts.now ?? new Date();

  const sections: string[] = [s(j.descriptionPlain) || htmlToText(s(j.description))];
  if (Array.isArray(j.lists)) {
    for (const item of j.lists.slice(0, 20)) {
      if (!item || typeof item !== 'object') continue;
      const li = item as { text?: unknown; content?: unknown };
      const heading = line(li.text);
      // content 는 `<li>` 들만 있는 조각이라 목록 기호가 붙어 나옵니다
      const body = htmlToText(s(li.content));
      if (heading || body) sections.push([heading, body].filter(Boolean).join('\n'));
    }
  }
  sections.push(s(j.additionalPlain) || htmlToText(s(j.additional)));

  const categories = (j.categories && typeof j.categories === 'object' ? j.categories : {}) as Record<string, unknown>;
  let location = line(categories.location);
  if (!location && Array.isArray(categories.allLocations)) {
    location = line(categories.allLocations.filter((x) => typeof x === 'string').slice(0, 5).join('; '));
  }
  if (s(j.workplaceType).toLowerCase() === 'remote' && !/remote/i.test(location)) {
    location = location ? `${location} (Remote)` : 'Remote';
  }

  return {
    status: 'found',
    posting: build(
      {
        company: prettySlug(m.org),
        title: line(j.text),
        location,
        url: url.href,
        datePosted: toIsoDate(j.createdAt, now),
        validThrough: '',
        source: 'lever',
        text: sections.filter((x) => x.trim()).join('\n\n'),
      },
      now,
    ),
  } as const;
}

async function ashby(m: Extract<ProviderMatch, { kind: 'ashby' }>, url: URL, opts: ProviderOptions) {
  const href = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(m.org)}`;
  const { status, data } = await getJson(href, ASHBY_MAX_BYTES, opts);
  if (status === 404) return { status: 'gone' } as const;
  const jobs = data && typeof data === 'object' ? (data as { jobs?: unknown }).jobs : null;
  if (!Array.isArray(jobs)) return { status: 'failed' } as const;
  const wanted = m.id.toLowerCase();
  const job = jobs.find((x) => x && typeof x === 'object' && s((x as { id?: unknown }).id).toLowerCase() === wanted);
  // 보드는 읽었는데 그 공고가 없으면 내려간 공고입니다
  if (!job) return { status: 'gone' } as const;
  const j = job as Record<string, unknown>;
  const now = opts.now ?? new Date();

  let location = line(j.location);
  const remote = j.isRemote === true || s(j.workplaceType).toLowerCase() === 'remote';
  if (remote && !/remote/i.test(location)) location = location ? `${location} (Remote)` : 'Remote';

  return {
    status: 'found',
    posting: build(
      {
        company: prettySlug(m.org),
        title: line(j.title),
        location,
        url: url.href,
        datePosted: toIsoDate(j.publishedAt, now),
        validThrough: '',
        source: 'ashby',
        text: s(j.descriptionPlain) || htmlToText(s(j.descriptionHtml)),
      },
      now,
    ),
  } as const;
}

/**
 * 공급자 API 로 공고를 읽는다. 던지지 않습니다: 네트워크 오류도 failed 로 돌려주고 호출자가
 * 일반 경로로 내려갑니다. 단, 호출자가 취소했으면 그 오류를 그대로 던집니다(취소 뒤에 더 일하지 않게).
 */
export async function fetchProviderPosting(
  match: ProviderMatch,
  url: URL,
  opts: ProviderOptions = {},
): Promise<ProviderResult> {
  try {
    switch (match.kind) {
      case 'greenhouse':
        return await greenhouse(match, url, opts);
      case 'lever':
        return await lever(match, url, opts);
      case 'ashby':
        return await ashby(match, url, opts);
    }
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    return { status: 'failed' };
  }
}
