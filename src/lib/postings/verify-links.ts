/**
 * 공고 카드의 링크 확인 (report_jobs)
 * ------------------------------------------------------------------
 * 웹 검색 결과에는 이미 닫힌 공고가 섞여 옵니다(검색 색인이 몇 주씩 늦음). 사용자는 카드를 눌러
 * 404 를 보거나, 더 나쁘게는 마감된 공고에 시간을 씁니다. 카드로 내기 전에 서버가 확인합니다.
 *
 *   dead        공급자 API 가 없다고 답함 · 마감일이 지남 → 카드에서 뺌
 *   live        공급자 API 가 공고를 돌려줌
 *   unverified  공급자 보드가 아닌 주소 · 주소 검사 실패 · API 실패 · 시간 초과 · 네트워크 오류
 *
 * **공급자 보드(Greenhouse · Lever · Ashby)의 공개 API 로만 확인합니다.** 이 주소들은 모델이 쓴
 * 값이고 사용자가 누르기 전에 서버가 요청을 보냅니다. 임의의 호스트를 그대로 열면, 검색 결과에 심긴
 * 지시가 모델에게 `https://공격자/?d=<이력서 내용>` 을 공고 주소로 적게 하는 것만으로 서버가 그
 * 내용을 실어 보냅니다. 공급자 API 주소는 검증한 보드 이름과 공고 번호로 이쪽에서 다시 조립하므로
 * 모델이 쓴 경로 · 쿼리가 다른 호스트로 나가지 않습니다. 그 밖의 주소는 요청 없이 unverified 입니다
 * (화면이 "확인하지 못함" 으로 표시). 검색이 실제로 돌려준 주소만 카드에 싣게 되면(`url_citation`
 * 제한, TECHNICAL.md §14) 일반 페이지 확인을 다시 열 수 있습니다.
 *
 * 확인 자체가 실패하면 unverified 로 두고 막지 않습니다. 확인은 보조 신호이지 관문이 아닙니다.
 * 순수 모듈입니다(fetch 를 인자로 받습니다).
 */

import type { JobSearchResult } from '@/lib/types';
import { detectProvider, fetchProviderPosting } from './providers';
import { checkPostingUrl } from './url-guard';

export type LinkCheck =
  | { status: 'live'; datePosted?: string }
  | { status: 'dead'; reason: 'not_found' | 'expired' }
  | { status: 'unverified' };

export interface VerifyOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  now?: Date;
  timeoutMs?: number;
  /** 한 번에 확인하는 최대 건수. 넘는 것은 unverified 로 둡니다 */
  max?: number;
}

const DEFAULT_TIMEOUT_MS = 6_000;
const DEFAULT_MAX = 10;

export async function checkLink(raw: string, opts: VerifyOptions = {}): Promise<LinkCheck> {
  const check = checkPostingUrl(raw);
  if (!check.ok) return { status: 'unverified' };
  const provider = detectProvider(check.url);
  // 공급자 보드가 아니면 요청을 보내지 않습니다(머리 주석)
  if (!provider) return { status: 'unverified' };

  try {
    const r = await fetchProviderPosting(provider, check.url, {
      fetch: opts.fetch,
      signal: opts.signal,
      now: opts.now ?? new Date(),
      timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });
    if (r.status === 'gone') return { status: 'dead', reason: 'not_found' };
    if (r.status === 'found') {
      if (r.posting.freshness === 'expired') return { status: 'dead', reason: 'expired' };
      return { status: 'live', ...(r.posting.datePosted ? { datePosted: r.posting.datePosted } : {}) };
    }
    return { status: 'unverified' };
  } catch {
    return { status: 'unverified' };
  }
}

export interface VerifiedJobs {
  /** 닫힌 링크를 뺀 공고. 남은 것마다 linkStatus 가 붙습니다 */
  jobs: JobSearchResult[];
  /** 닫힌 링크라 뺀 수 */
  dead: number;
}

/** 공고들의 링크를 병렬로 확인하고 닫힌 것을 뺀다. 게시일이 비어 있으면 공급자가 준 값으로 채웁니다 */
export async function verifyJobLinks(jobs: JobSearchResult[], opts: VerifyOptions = {}): Promise<VerifiedJobs> {
  const max = opts.max ?? DEFAULT_MAX;
  const checks = await Promise.all(
    jobs.map((job, i): Promise<LinkCheck> =>
      job.url && i < max ? checkLink(job.url, opts) : Promise.resolve({ status: 'unverified' }),
    ),
  );

  const kept: JobSearchResult[] = [];
  let dead = 0;
  jobs.forEach((job, i) => {
    const c = checks[i];
    if (c.status === 'dead') {
      dead++;
      return;
    }
    kept.push({
      ...job,
      linkStatus: c.status === 'live' ? 'live' : 'unverified',
      ...(c.status === 'live' && c.datePosted && !job.postedDate ? { postedDate: c.datePosted } : {}),
    });
  });
  return { jobs: kept, dead };
}
