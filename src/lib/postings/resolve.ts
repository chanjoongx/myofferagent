/**
 * 공고 입력(붙여넣은 본문 또는 주소) → 정리된 공고
 * ------------------------------------------------------------------
 * 순서: 붙여넣은 본문(80자 이상) → 주소 검사 → 공급자 API → 일반 HTML(JSON-LD → 텍스트).
 * 본문이 300자 미만이면 읽지 못한 것으로 봅니다. JS 로만 그리는 페이지와 로그인 벽은 서버 HTML 에
 * 메뉴 몇 줄만 남아, 그것을 공고로 넘기면 모델이 빈칸을 상상으로 채웁니다.
 *
 * 순수 모듈입니다(fetch · now 를 인자로 받아 단위 테스트가 모의합니다).
 */

import type { PostingInput, ResolvedPosting } from '@/lib/types';
import { PostingError } from './errors';
import { fetchGuarded } from './fetch-page';
import { computeFreshness, toIsoDate } from './freshness';
import { clipText, htmlToText, pageTitle, tidyWhitespace } from './html-text';
import { findJobPosting, jobPostingFromJson, type JsonLdJob } from './jsonld';
import { detectProvider, fetchProviderPosting } from './providers';
import { checkPostingUrl, guardPostingUrl } from './url-guard';

export interface ResolveOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  now?: Date;
}

/** 붙여넣은 본문으로 받는 최소 길이. 이보다 짧으면 주소가 있을 때 주소를 읽습니다 */
export const MIN_PASTED_CHARS = 80;
/** 읽어 온 본문이 이보다 짧으면 공고로 보지 않습니다 */
export const MIN_POSTING_CHARS = 300;
export const MAX_POSTING_CHARS = 20_000;

const PAGE_TIMEOUT_MS = 8_000;
const PAGE_MAX_BYTES = 1_500_000;

/**
 * 로그인 벽 · 봇 확인 · JS 필요 안내. 본문이 짧은데(아래 상한) 이런 문구가 있으면 공고가 아닙니다.
 * 긴 공고 본문에 "sign in to apply" 가 들어 있는 것은 흔하므로 길이로 함께 봅니다.
 */
const WALL_TEXT =
  /(enable javascript|javascript is (?:required|disabled)|sign in to (?:view|continue|see)|log ?in to (?:view|continue|see)|verify you are (?:a )?human|access denied|are you a robot|captcha)/i;
const WALL_MAX_CHARS = 1_500;

function finishText(text: string): string {
  return clipText(tidyWhitespace(text), MAX_POSTING_CHARS);
}

function pasted(input: PostingInput, text: string, now: Date): ResolvedPosting {
  /* 화면이 앞서 읽은 공고의 본문을 주소와 함께 되돌려 보내는 경우가 있어, 검사를 통과하는 주소는
   * 카드 링크로 남깁니다(다시 읽지는 않습니다). */
  const check = input.url ? checkPostingUrl(input.url) : null;
  /* 되돌려 받은 날짜는 믿고 싣되 모양은 다시 정리합니다. 신선도는 받은 값을 쓰지 않고 지금 시각으로
   * 다시 계산합니다(어제 읽은 공고가 오늘 마감을 넘겼을 수 있습니다). */
  const datePosted = toIsoDate(input.datePosted, now);
  const validThrough = toIsoDate(input.validThrough, now);
  return {
    company: input.company ?? '',
    title: input.role ?? '',
    location: input.location ?? '',
    url: check?.ok ? check.url.href : '',
    datePosted,
    validThrough,
    freshness: computeFreshness({ datePosted, validThrough }, now),
    source: 'pasted',
    text: finishText(text),
  };
}

function fromJsonLd(job: JsonLdJob, url: string, input: PostingInput, bodyText: string, now: Date): ResolvedPosting {
  const datePosted = toIsoDate(job.datePosted, now);
  const validThrough = toIsoDate(job.validThrough, now);
  return {
    company: job.company || input.company || '',
    title: job.title || input.role || '',
    location: job.location,
    url,
    datePosted,
    validThrough,
    freshness: computeFreshness({ datePosted, validThrough }, now),
    source: 'jsonld',
    text: finishText(bodyText),
  };
}

/** 일반 페이지: JSON-LD 가 본문까지 주면 그것, 아니면 HTML 텍스트(날짜는 JSON-LD 에서라도 살림) */
async function readPage(url: URL, input: PostingInput, opts: ResolveOptions, now: Date): Promise<ResolvedPosting> {
  let page;
  try {
    page = await fetchGuarded(url, {
      fetch: opts.fetch,
      signal: opts.signal,
      timeoutMs: PAGE_TIMEOUT_MS,
      maxBytes: PAGE_MAX_BYTES,
    });
  } catch (err) {
    if (err instanceof PostingError) throw err;
    if (opts.signal?.aborted) throw err;
    throw new PostingError('POSTING_UNREADABLE', 'network');
  }

  if (page.status < 200 || page.status >= 300) {
    throw new PostingError('POSTING_UNREADABLE', `status ${page.status}`);
  }

  const type = page.contentType.toLowerCase();
  if (type.includes('json')) {
    let data: unknown = null;
    try {
      data = JSON.parse(page.body);
    } catch {
      /* 잘렸거나 JSON 이 아님 */
    }
    const job = data ? jobPostingFromJson(data) : null;
    const text = job ? htmlToText(job.descriptionHtml) : '';
    if (!job || text.length < MIN_POSTING_CHARS) throw new PostingError('POSTING_UNREADABLE', 'json');
    return fromJsonLd(job, page.url, input, text, now);
  }
  if (!type.includes('html')) {
    throw new PostingError('POSTING_UNREADABLE', 'content type');
  }

  const job = findJobPosting(page.body);
  const ldText = job ? htmlToText(job.descriptionHtml) : '';
  if (job && ldText.length >= MIN_POSTING_CHARS) {
    return fromJsonLd(job, page.url, input, ldText, now);
  }

  const text = finishText(htmlToText(page.body));
  if (text.length < MIN_POSTING_CHARS || (text.length < WALL_MAX_CHARS && WALL_TEXT.test(text))) {
    throw new PostingError('POSTING_UNREADABLE', 'too short');
  }
  if (job) {
    // 본문은 페이지 텍스트로, 회사 · 날짜는 구조화된 값으로
    return { ...fromJsonLd(job, page.url, input, text, now), source: 'html' };
  }
  return {
    company: input.company ?? '',
    title: pageTitle(page.body) || input.role || '',
    location: '',
    url: page.url,
    datePosted: '',
    validThrough: '',
    freshness: 'unknown',
    source: 'html',
    text,
  };
}

/**
 * 공고를 읽어 정리한다. 실패는 모두 PostingError 입니다(호출자의 취소만 원래 오류 그대로).
 */
export async function resolvePosting(input: PostingInput, opts: ResolveOptions = {}): Promise<ResolvedPosting> {
  const now = opts.now ?? new Date();
  const text = input.text?.trim() ?? '';
  if (text.length >= MIN_PASTED_CHARS) return pasted(input, text, now);

  const rawUrl = input.url?.trim() ?? '';
  if (!rawUrl) throw new PostingError('POSTING_REQUIRED');
  const url = guardPostingUrl(rawUrl);

  const provider = detectProvider(url);
  if (provider) {
    const r = await fetchProviderPosting(provider, url, opts);
    if (r.status === 'found' && r.posting.text.length >= MIN_POSTING_CHARS) {
      return {
        ...r.posting,
        company: r.posting.company || input.company || '',
        title: r.posting.title || input.role || '',
      };
    }
    // 공급자가 실패했거나 공고가 내려갔으면 페이지를 직접 읽어 봅니다(안내 문구라도 남았을 수 있음)
  }

  return readPage(url, input, opts, now);
}
