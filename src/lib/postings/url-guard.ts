/**
 * 공고 주소 검사
 * ------------------------------------------------------------------
 * 사용자가 준 주소를 서버가 대신 여는 기능은 그대로 두면 SSRF 의 문입니다. 서버 안쪽 주소
 * (127.0.0.1 · 사설망 · 메타데이터 주소)나 우리 사이트 자신을 열게 만들 수 있습니다.
 * Workers 의 fetch 는 사설망에 닿지 않지만, 런타임 사정에 기대지 않고 주소 모양으로 먼저 막습니다.
 *
 * - https 만, 기본 포트만, 사용자 정보(`user:pass@`) 없음
 * - IP 리터럴(v4 · v6) 거절. WHATWG URL 파서가 `https://2130706433` · `https://0x7f.1` 같은
 *   변형을 점 네 개짜리로 바꿔 주므로 파싱한 뒤의 hostname 을 봅니다
 * - 점이 없는 이름 · 특수 용도 이름(localhost · .local · .internal · .test 등) 거절
 * - myofferagent.com 계열 거절(자기 자신을 부르는 고리)
 *
 * DNS 가 공개 이름을 사설 주소로 돌려주는 경우(리바인딩)는 Workers 에서 이름풀이를 직접 할 수 없어
 * 여기서 못 막습니다. 리다이렉트는 홉마다 이 검사를 다시 거칩니다(`fetch-page.ts`).
 *
 * 순수 모듈입니다(단위 테스트가 직접 읽습니다).
 */

import { PostingError } from './errors';

const MAX_URL_LENGTH = 2_048;

/** 특수 용도 이름(RFC 6761 등). 공개 웹에 공고가 있을 수 없습니다 */
const RESERVED_SUFFIXES = ['localhost', 'local', 'internal', 'test', 'invalid', 'example', 'home.arpa', 'onion'];

/** 우리 사이트 자신 */
const OWN_DOMAINS = ['myofferagent.com'];

/**
 * 자동 수집을 약관으로 막는 곳. 기술적으로 열 수 있어도 열지 않고, 화면이 본문을 붙여 넣도록 안내합니다.
 * 나라별 도메인(kr.linkedin.com · indeed.co.uk · glassdoor.ca)과 LinkedIn 단축 주소도 같습니다.
 */
const NO_READ_HOST = /(^|\.)(linkedin|indeed|glassdoor)\.(com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;
const NO_READ_EXACT = new Set(['lnkd.in']);

function endsWithDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/** 점 네 개 숫자(파서가 정규화한 IPv4)이거나 대괄호 IPv6 */
function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[') || host.includes(':');
}

export type UrlCheck =
  | { ok: true; url: URL }
  | { ok: false; code: 'POSTING_URL_INVALID' | 'POSTING_BLOCKED_HOST' };

/** 던지지 않는 검사. 링크 확인(verify-links)은 실패를 "확인 못 함" 으로 다룹니다 */
export function checkPostingUrl(raw: string): UrlCheck {
  if (typeof raw !== 'string') return { ok: false, code: 'POSTING_URL_INVALID' };
  const value = raw.trim();
  if (!value || value.length > MAX_URL_LENGTH) return { ok: false, code: 'POSTING_URL_INVALID' };

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, code: 'POSTING_URL_INVALID' };
  }

  if (url.protocol !== 'https:') return { ok: false, code: 'POSTING_URL_INVALID' };
  if (url.username || url.password) return { ok: false, code: 'POSTING_URL_INVALID' };
  // 파서는 기본 포트(:443)를 빈 문자열로 바꿉니다. 남아 있으면 기본이 아닌 포트입니다
  if (url.port !== '') return { ok: false, code: 'POSTING_URL_INVALID' };

  const host = url.hostname.toLowerCase().replace(/\.+$/, '');
  if (!host || isIpLiteral(host)) return { ok: false, code: 'POSTING_URL_INVALID' };
  if (!host.includes('.') || !/^[a-z0-9._-]+$/.test(host)) return { ok: false, code: 'POSTING_URL_INVALID' };
  if (RESERVED_SUFFIXES.some((s) => endsWithDomain(host, s))) return { ok: false, code: 'POSTING_URL_INVALID' };
  if (OWN_DOMAINS.some((d) => endsWithDomain(host, d))) return { ok: false, code: 'POSTING_URL_INVALID' };

  if (NO_READ_EXACT.has(host) || NO_READ_HOST.test(host)) return { ok: false, code: 'POSTING_BLOCKED_HOST' };

  // 정규화한 이름(끝 점 제거)으로 다시 맞춥니다. 같은 이름의 다른 표기가 검사를 비켜 가지 않게
  url.hostname = host;
  url.hash = '';
  return { ok: true, url };
}

/** 검사에 걸리면 PostingError 를 던진다 */
export function guardPostingUrl(raw: string): URL {
  const r = checkPostingUrl(raw);
  if (!r.ok) throw new PostingError(r.code);
  return r.url;
}
