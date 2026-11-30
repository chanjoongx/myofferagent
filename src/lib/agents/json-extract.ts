/**
 * 모델 응답에서 JSON 객체 읽기
 * ------------------------------------------------------------------
 * OpenAI 는 `response_format: json_object` 로 JSON 만 돌려주지만, Anthropic 은 이번에 구조화 출력을
 * 쓰지 않고(실제 키로 스키마를 검증할 수 있을 때 넣기로 함) 지시문으로만 JSON 을 받습니다. 그래서
 * 앞뒤에 코드 울타리(```json)나 설명 글이 붙어 올 수 있습니다.
 *
 * `parseModelJson` 은 **먼저 원문 그대로** `JSON.parse` 하고, 실패했을 때만 가장 바깥 `{ ... }` 를
 * 잘라 다시 읽습니다. 원문이 이미 올바른 JSON 이면(OpenAI 응답) 예전과 결과가 같습니다.
 *
 * `server-only` 를 import 하지 않습니다: 단위 테스트가 이 파일을 직접 읽습니다.
 */

/**
 * 첫 `{` 에서 시작해 짝이 맞는 `}` 까지를 돌려줍니다. 문자열 안의 괄호와 이스케이프는 셈에서 뺍니다.
 * 짝이 끝까지 맞지 않으면 마지막 `}` 까지, `{` 가 없으면 원문을 그대로 돌려줍니다.
 */
export function extractJsonObject(raw: string): string {
  const start = raw.indexOf('{');
  if (start < 0) return raw;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return raw.slice(start, i + 1);
    }
  }

  const end = raw.lastIndexOf('}');
  return end > start ? raw.slice(start, end + 1) : raw;
}

/** 원문 그대로 읽고, 안 되면 가장 바깥 객체만 잘라 읽습니다. 둘 다 안 되면 SyntaxError 를 던집니다 */
export function parseModelJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch (err) {
    const inner = extractJsonObject(raw);
    if (inner === raw) throw err;
    return JSON.parse(inner);
  }
}
