/**
 * 공고 읽기
 * ------------------------------------------------------------------
 * 사용자가 공고 주소를 주면 서버가 읽어 정리합니다(`resolve.ts`). 예전에는 Match Strategy 가
 * 주소를 받아도 읽을 길이 없어, 사용자가 본문을 복사해 붙이거나 모델이 주소만 보고 추측했습니다.
 * report_jobs 의 링크 확인(`verify-links.ts`)은 같은 주소 검사와 공급자 API 만 씁니다.
 *
 * 서버가 여는 주소는 사용자가 준 것이어야 합니다. 화면의 작업(`body.task`)은 사용자가 넣거나 누른
 * 주소이고, 에이전트 도구 `fetch_posting` 은 사용자가 대화에 적은 주소만 읽으며(`user-urls.ts`),
 * 링크 확인은 공급자 API 주소를 이쪽에서 다시 조립합니다. 모델이 쓴 주소를 임의의 호스트로 열지 않습니다.
 */

export { PostingError, type PostingErrorCode } from './errors';
export { resolvePosting, MIN_PASTED_CHARS, MIN_POSTING_CHARS, MAX_POSTING_CHARS, type ResolveOptions } from './resolve';
export { verifyJobLinks, checkLink, type LinkCheck, type VerifiedJobs } from './verify-links';
export { checkPostingUrl, guardPostingUrl } from './url-guard';
export { extractUrls, isUserProvidedUrl } from './user-urls';
export { computeFreshness, toIsoDate } from './freshness';
