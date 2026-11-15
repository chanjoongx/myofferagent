/**
 * 방문자 키(BYOK) 요청이 공급자에서 실패했을 때, 사용자가 고칠 수 있는 원인인지 가립니다.
 * ------------------------------------------------------------------
 * 운영자 키의 오류는 사용자에게 자세히 알릴 이유가 없지만, 방문자 키는 본인이 고쳐야 하므로
 * (키 오타, 크레딧 소진, 모델 권한) 원인별 코드를 돌려주고 화면이 번역합니다.
 *
 * OpenAI SDK 오류는 `status` · `code` 를 갖고, Agents SDK 가 감싸면 `cause` 에 들어 있습니다.
 * 우리 원시 호출(`openai-client.ts` 의 OpenAIError)도 같은 두 필드를 씁니다.
 *
 * `server-only` 를 import 하지 않습니다: 단위 테스트가 이 파일을 직접 읽습니다.
 */

export type UserKeyProblem = 'KEY_REJECTED' | 'KEY_QUOTA' | 'KEY_NO_MODEL';

export function classifyUserKeyError(err: unknown): UserKeyProblem | null {
  let cur: unknown = err;
  for (let depth = 0; cur && typeof cur === 'object' && depth < 4; depth++) {
    const e = cur as { status?: unknown; code?: unknown; message?: unknown; cause?: unknown };
    const status = typeof e.status === 'number' ? e.status : undefined;
    const code = typeof e.code === 'string' ? e.code : '';
    const msg = typeof e.message === 'string' ? e.message : '';

    if (status === 401 || code === 'invalid_api_key' || /incorrect api key|invalid api key|invalid_api_key/i.test(msg)) {
      return 'KEY_REJECTED';
    }
    if (code === 'insufficient_quota' || /insufficient_quota|exceeded your current quota/i.test(msg)) {
      return 'KEY_QUOTA';
    }
    if (code === 'model_not_found' || ((status === 403 || status === 404) && /model/i.test(msg))) {
      return 'KEY_NO_MODEL';
    }
    cur = e.cause;
  }
  return null;
}
