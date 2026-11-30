/**
 * 주소 검사를 홉마다 다시 하는 GET
 * ------------------------------------------------------------------
 * `redirect: 'follow'` 에 맡기면 첫 주소만 검사하고, 공개 주소가 사설 주소로 리다이렉트하는 우회를
 * 막지 못합니다. 그래서 `redirect: 'manual'` 로 받아 Location 을 직접 따라가며 매번 검사합니다.
 *
 * - 타임아웃은 모든 홉과 본문 읽기를 합친 시간입니다(호출자 취소 신호와 함께 겁니다)
 * - 본문은 스트림으로 읽으며 상한에서 끊습니다. 큰 페이지를 통째로 메모리에 올리지 않습니다
 * - 쿠키를 보내지 않습니다(서버의 fetch 에는 쿠키 저장소가 없고, Cookie 머리글을 만들지 않습니다)
 * - User-Agent 는 일반 문자열입니다. 사이트 이름 · 연락처를 넣지 않습니다
 *
 * 순수 모듈입니다(fetch 를 인자로 받아 단위 테스트가 모의합니다).
 */

import { PostingError } from './errors';
import { checkPostingUrl } from './url-guard';

export interface GuardedFetchOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs: number;
  maxBytes: number;
  maxRedirects?: number;
  accept?: string;
}

export interface FetchedPage {
  status: number;
  /** 리다이렉트를 따라간 뒤의 주소 */
  url: string;
  contentType: string;
  /** 2xx 일 때만 읽습니다. 그 밖에는 빈 문자열 */
  body: string;
  truncated: boolean;
}

const USER_AGENT = 'Mozilla/5.0 (compatible; JobPostingReader/1.0)';
const DEFAULT_ACCEPT = 'text/html,application/xhtml+xml,application/ld+json,application/json;q=0.9,*/*;q=0.5';
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

function charsetOf(contentType: string): string {
  const m = contentType.match(/charset\s*=\s*["']?([\w.:-]+)/i);
  return m ? m[1].toLowerCase() : 'utf-8';
}

function decoderFor(contentType: string): TextDecoder {
  try {
    return new TextDecoder(charsetOf(contentType));
  } catch {
    return new TextDecoder('utf-8');
  }
}

/** 본문을 상한까지만 읽는다. 넘으면 나머지를 취소하고 읽은 데까지 돌려줍니다 */
export async function readCapped(
  res: Response,
  maxBytes: number,
): Promise<{ text: string; truncated: boolean }> {
  const decoder = decoderFor(res.headers.get('content-type') ?? '');
  if (!res.body) {
    const text = await res.text();
    return text.length > maxBytes ? { text: text.slice(0, maxBytes), truncated: true } : { text, truncated: false };
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const room = maxBytes - size;
      if (value.byteLength > room) {
        if (room > 0) chunks.push(value.subarray(0, room));
        size = maxBytes;
        truncated = true;
        break;
      }
      chunks.push(value);
      size += value.byteLength;
    }
  } finally {
    // 취소는 기다리지 않습니다(discard 주석)
    if (truncated) reader.cancel().catch(() => {});
    else reader.releaseLock();
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    all.set(c, offset);
    offset += c.byteLength;
  }
  return { text: decoder.decode(all), truncated };
}

/**
 * 읽지 않을 본문을 버린다. 취소를 기다리지 않습니다: 갈라진(tee) 스트림은 다른 쪽까지 취소돼야
 * 약속이 풀려, 기다리면 응답 하나에 묶여 시간 초과까지 멈출 수 있습니다.
 */
function discard(res: Response): void {
  try {
    res.body?.cancel().catch(() => {});
  } catch {
    /* 이미 잠김 · 닫힘 */
  }
}

/**
 * 검사를 통과한 주소로 GET 한다. 리다이렉트가 검사에 걸리면 PostingError 를 던지고,
 * 홉이 상한을 넘으면 POSTING_UNREADABLE 입니다. 네트워크 오류 · 시간 초과는 그대로 던집니다.
 */
export async function fetchGuarded(start: URL, opts: GuardedFetchOptions): Promise<FetchedPage> {
  const doFetch = opts.fetch ?? fetch;
  const timeout = AbortSignal.timeout(opts.timeoutMs);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  const maxRedirects = opts.maxRedirects ?? 3;

  let current = start;
  for (let hop = 0; ; hop++) {
    const res = await doFetch(current.href, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: opts.accept ?? DEFAULT_ACCEPT,
        'Accept-Language': 'en-US,en;q=0.8',
        'User-Agent': USER_AGENT,
      },
      signal,
    });

    if (REDIRECTS.has(res.status)) {
      const location = res.headers.get('location');
      discard(res);
      if (!location) {
        return { status: res.status, url: current.href, contentType: '', body: '', truncated: false };
      }
      if (hop >= maxRedirects) throw new PostingError('POSTING_UNREADABLE', 'too many redirects');
      let next: string;
      try {
        next = new URL(location, current).href;
      } catch {
        throw new PostingError('POSTING_URL_INVALID', 'bad redirect');
      }
      const check = checkPostingUrl(next);
      if (!check.ok) throw new PostingError(check.code, 'redirect target');
      current = check.url;
      continue;
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (res.status < 200 || res.status >= 300) {
      discard(res);
      return { status: res.status, url: current.href, contentType, body: '', truncated: false };
    }
    const { text, truncated } = await readCapped(res, opts.maxBytes);
    return { status: res.status, url: current.href, contentType, body: text, truncated };
  }
}
