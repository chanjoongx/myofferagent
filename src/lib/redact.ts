/**
 * 로그 · 오류 문구에서 비밀값처럼 보이는 조각을 가립니다.
 * ------------------------------------------------------------------
 * 방문자가 자기 키(BYOK: OpenAI · Anthropic · Google)를 보내므로, 공급자 오류 메시지에 키 조각이
 * 섞여 와도 Workers Logs 에 남지 않게 합니다. 앞 몇 글자만 남겨 어떤 종류였는지는 알 수 있습니다.
 * OpenAI 가 401 메시지에서 스스로 가린 꼴(`sk-abcd****...wxyz`)도 `*` 를 넣어 같이 가립니다
 * (그대로 두면 키의 앞 · 뒤 몇 글자가 로그에 남습니다, 2026-11-16 workerd 로그에서 확인).
 *
 *   sk-proj-...    → sk-proj***
 *   sk-ant-api...  → sk-ant***   (Anthropic 키도 `sk-` 로 시작하므로 같은 규칙에 걸립니다)
 *   AIza...        → AIza***     (Google 키)
 *
 * `server-only` 를 import 하지 않습니다: 단위 테스트가 이 파일을 직접 읽습니다.
 */

const KEY_LIKE = /\b(sk-[A-Za-z0-9]{0,4})[A-Za-z0-9_*-]{6,}/g;
const GOOGLE_KEY_LIKE = /\bAIza[A-Za-z0-9_*-]{6,}/g;
const BEARER = /\b(Bearer\s+)[^\s"']+/gi;

export function redactSecrets(text: string): string {
  return text.replace(KEY_LIKE, '$1***').replace(GOOGLE_KEY_LIKE, 'AIza***').replace(BEARER, '$1***');
}
