/**
 * 방문자 키(BYOK) 요청이 공급자에서 실패했을 때, 사용자가 고칠 수 있는 원인인지 가립니다.
 * ------------------------------------------------------------------
 * 운영자 키의 오류는 사용자에게 자세히 알릴 이유가 없지만, 방문자 키는 본인이 고쳐야 하므로
 * (키 오타, 크레딧 소진, 모델 권한) 원인별 코드를 돌려주고 화면이 번역합니다.
 *
 * 공급자별 오류 모양:
 *  - OpenAI · Meta: OpenAI SDK 오류는 `status` · `code` 를 갖고, Agents SDK 가 감싸면 `cause` 에 들어
 *    있습니다. 우리 원시 호출(`openai-client.ts` 의 OpenAIError)도 같은 두 필드를 씁니다.
 *  - Anthropic: 공식 SDK 의 타입 클래스로 가릅니다. 가짜 키로 본 모양(2026-11-30)은
 *    `AuthenticationError`, status 401, type `authentication_error`, 메시지 `invalid x-api-key`.
 *    한도 · 모델 없음은 claude-api 스킬 문서 기준이고 실제로는 보지 못했습니다: 402 `billing_error`
 *    (`PaymentRequiredError`), 월 지출 상한 429(`error.details.error_code` 가
 *    `enforced_spend_limit_reached`), 모델 없음 404 `not_found_error`(메시지가 `model:` 로 시작).
 *  - Google(Gemini 의 OpenAI 호환 엔드포인트): 가짜 키로 본 모양(2026-11-30)은 HTTP 400,
 *    `status: "INVALID_ARGUMENT"`, 메시지 `Please pass a valid API key` 입니다(401 이 아님). 400 은
 *    잘못된 인자와 같은 상태라 이 경우만 메시지로 가립니다. 한도 · 모델 없음은 Gemini API 오류 문서
 *    기준이고 이 엔드포인트에서 보지 못했습니다: 402 `payment_required`(선불 크레딧 소진), 429
 *    `quota_exceeded`(일일 한도. 분당 한도 `rate_limit_exceeded` 는 키 문제가 아님), 404 `model_not_found`.
 *
 * `server-only` 를 import 하지 않습니다: 단위 테스트가 이 파일을 직접 읽습니다.
 */

import {
  APIError as AnthropicAPIError,
  AuthenticationError as AnthropicAuthError,
  NotFoundError as AnthropicNotFoundError,
  PaymentRequiredError as AnthropicPaymentError,
  RateLimitError as AnthropicRateLimitError,
} from '@anthropic-ai/sdk';

export type UserKeyProblem = 'KEY_REJECTED' | 'KEY_QUOTA' | 'KEY_NO_MODEL';

/** Anthropic SDK 오류를 타입으로 가릅니다. 키 문제가 아닌 APIError 는 null(다른 규칙으로 넘기지 않음) */
function classifyAnthropic(e: AnthropicAPIError): UserKeyProblem | null {
  if (e instanceof AnthropicAuthError) return 'KEY_REJECTED';
  if (e instanceof AnthropicPaymentError) return 'KEY_QUOTA';
  if (e instanceof AnthropicRateLimitError && e.errorCode === 'enforced_spend_limit_reached') return 'KEY_QUOTA';
  if (e instanceof AnthropicNotFoundError && /^model:/i.test(e.apiMessage ?? '')) return 'KEY_NO_MODEL';
  return null;
}

/** 출력 한도에 걸려 끝난 응답에 화면이 받는 코드 */
export const OUTPUT_LIMIT = 'OUTPUT_LIMIT';

/**
 * 모델이 출력 한도에 걸려 끝났는가. 세 클라이언트 모두 HTTP 로는 성공(200)이고 code 가 `length` 인
 * 오류로 올립니다. 같은 요청을 다시 보내도 같아서, 화면은 일반 오류 대신 입력을 줄이라고 안내합니다.
 */
export function isOutputLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { status?: unknown; code?: unknown };
  return e.status === 200 && e.code === 'length';
}

export function classifyUserKeyError(err: unknown): UserKeyProblem | null {
  let cur: unknown = err;
  for (let depth = 0; cur && typeof cur === 'object' && depth < 4; depth++) {
    if (cur instanceof AnthropicAPIError) return classifyAnthropic(cur);

    const e = cur as { status?: unknown; code?: unknown; message?: unknown; cause?: unknown };
    const status = typeof e.status === 'number' ? e.status : undefined;
    const code = typeof e.code === 'string' ? e.code : '';
    const msg = typeof e.message === 'string' ? e.message : '';

    if (
      status === 401 ||
      code === 'invalid_api_key' ||
      /incorrect api key|invalid api key|invalid_api_key/i.test(msg) ||
      /* Gemini: 키가 틀리면 401 이 아니라 400 INVALID_ARGUMENT 로 옵니다 */
      (status === 400 && /pass a valid api key|api key not valid|api_key_invalid/i.test(msg))
    ) {
      return 'KEY_REJECTED';
    }
    if (
      code === 'insufficient_quota' ||
      code === 'quota_exceeded' ||
      code === 'payment_required' ||
      status === 402 ||
      /insufficient_quota|exceeded your current quota/i.test(msg)
    ) {
      return 'KEY_QUOTA';
    }
    if (code === 'model_not_found' || ((status === 403 || status === 404) && /model/i.test(msg))) {
      return 'KEY_NO_MODEL';
    }
    cur = e.cause;
  }
  return null;
}
