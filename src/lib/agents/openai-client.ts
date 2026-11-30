import 'server-only';

/**
 * OpenAI Chat Completions 클라이언트
 * ------------------------------------------------------------------
 * 도구들이 공유하는 저수준 호출 헬퍼입니다.
 *
 * 기존 `callOpenAI` 대비 달라진 점:
 *  1. **타임아웃** — 기존에는 없었습니다. Workers는 요청이 매달려 있으면
 *     CPU/wall-time 한도를 그대로 태우므로 AbortSignal로 반드시 끊습니다.
 *  2. **Retry-After 존중** + 지터(jitter) — 재시도가 동시에 몰리는 것을 막습니다.
 *  3. **파라미터 자가 복구** — 신형 모델이 `temperature` 같은 파라미터를
 *     거부하면 해당 파라미터를 빼고 한 번 더 시도합니다.
 *     (모델 세대가 바뀔 때 앱이 통째로 죽는 것을 방지)
 *  4. **스키마 복구 재시도** — Zod 검증에 실패하면 검증 오류를 붙여 한 번 더
 *     요청합니다. 기존 구현은 곧바로 throw해서 사용자에게 실패로 보였습니다.
 *
 * 공급자: OpenAI · Meta · Google(Gemini 의 OpenAI 호환 엔드포인트)은 이 파일의 Chat Completions 경로를
 * 주소만 바꿔 그대로 탑니다. Anthropic(방문자 키)은 두 함수 맨 앞에서 `anthropic-client.ts` 로 넘깁니다
 * (이 파일에는 Anthropic SDK 호출을 섞지 않습니다). `callJson` 은 `callText` 위에 있어 그대로 탑니다.
 */

import type { z } from 'zod';
import type { LlmConfig, ReasoningEffort } from './llm-config';
import { addChatUsage, type UsageTally } from './usage';
import { callAnthropicText, callAnthropicTextStream } from './anthropic-client';
import { parseModelJson } from './json-extract';

const MAX_RETRIES = 2;
const RETRY_BASE_MS = 800;
const REQUEST_TIMEOUT_MS = 90_000;
/* 주소와 키는 공급자 설정(llm-config.ts)에서 호출마다 읽습니다. */

export interface CallOptions {
  /** 비우면 공급자 설정(llm, 없으면 환경)의 standard 모델 */
  model?: string;
  /** 요청별 공급자 설정(방문자 키 또는 운영자). 없으면 호출하지 않고 오류를 냅니다 */
  llm?: LlmConfig;
  /** 생성 다양성. 신형 추론 모델은 거부할 수 있어 기본은 미전송입니다. */
  temperature?: number;
  /** 응답 상한. 신형 모델은 `max_completion_tokens`를 씁니다. */
  maxTokens?: number;
  /** JSON 강제 여부 */
  json?: boolean;
  signal?: AbortSignal;
  /**
   * 응답을 받은 호출마다 사용량을 더할 곳(보통 `ctx.toolUsage`). 스키마 복구 재시도와 본문 없이
   * 끝난 응답도 과금되므로 함께 셉니다.
   */
  usage?: UsageTally;
}

class OpenAIError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'OpenAIError';
  }
}

/** 취소를 인지하는 sleep — 사용자가 중지를 누르면 백오프 대기(최대 20초)를
 *  끝까지 붙들지 않고 즉시 깨어납니다. */
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });

/** 지수 백오프 + 지터 */
function backoffMs(attempt: number, retryAfter?: string | null): number {
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(seconds * 1000, 20_000);
  }
  const base = RETRY_BASE_MS * 2 ** attempt;
  return base + Math.random() * base * 0.3;
}

/**
 * 자가 복구로 **제거해도 되는** 파라미터 목록.
 *
 * 예전에는 오류 메시지에서 정규식으로 이름을 뽑아 그대로 `delete` 했습니다.
 * 두 가지가 잘못됐습니다:
 *
 * 1. **무한 루프.** `in` 연산자는 프로토타입 체인까지 훑고 `delete`는 상속된
 *    속성을 지우지 못합니다. 그래서 모델이 `constructor`·`toString`·`__proto__`
 *    같은 이름을 언급하면 조건이 영원히 참이 되고, 이 경로에는 sleep도 없어서
 *    400이 돌아오는 속도로 API를 두들깁니다 (Worker CPU 소진).
 *
 * 2. **엉뚱한 키 삭제.** OpenAI는 실제로 이런 오류를 반환합니다:
 *      "Unsupported value: 'messages[0].role' does not support 'system'…"
 *    정규식은 여기서 `messages`를 뽑아내고, 요청에서 메시지를 통째로 지운 뒤
 *    재시도합니다.
 *
 * 그래서 **명시적 허용 목록**만 제거합니다.
 */
const REMOVABLE_PARAMS = ['temperature', 'max_completion_tokens', 'response_format', 'reasoning_effort'] as const;
type RemovableParam = (typeof REMOVABLE_PARAMS)[number];

/** 스트리밍 호출은 `stream_options` 까지 뺄 수 있습니다(`stream` 자체는 빼지 않음: 빼면 응답 모양이 달라짐) */
const STREAM_REMOVABLE_PARAMS = [...REMOVABLE_PARAMS, 'stream_options'] as const;
type StreamRemovableParam = (typeof STREAM_REMOVABLE_PARAMS)[number];

/** 모델이 지원하지 않는다고 밝힌 파라미터가 제거 가능한 것인지 판별 */
function unsupportedParam<P extends string = RemovableParam>(
  message: string,
  allowed: readonly P[] = REMOVABLE_PARAMS as unknown as readonly P[],
): P | null {
  const m = message.match(/unsupported (?:parameter|value)[:\s]+'?([\w.[\]]+)'?/i);
  if (!m) return null;
  // 'reasoning.effort' 처럼 점 표기가 오면 최상위 키만 본다
  const name = m[1].split(/[.[]/)[0];
  return (allowed as readonly string[]).includes(name) ? (name as P) : null;
}

/**
 * 오류 응답 본문에서 메시지와 코드를 꺼낸다(JSON 이 아니면 평문 그대로).
 * OpenAI · Meta 는 `{ error: { message, code } }` 이고, Gemini 의 OpenAI 호환 엔드포인트는 배열로 감싼
 * `[{ error: { code: 400, message, status: "INVALID_ARGUMENT" } }]` 입니다(2026-11-30 가짜 키로 확인).
 * Gemini 의 `code` 는 HTTP 상태 숫자라, 문자열 `status` 를 코드로 씁니다.
 */
function parseErrorText(errorText: string): { message: string; code?: string } {
  try {
    const parsed = JSON.parse(errorText) as unknown;
    const first = (Array.isArray(parsed) ? parsed[0] : parsed) as
      | { error?: { message?: unknown; code?: unknown; status?: unknown } }
      | null
      | undefined;
    const e = first?.error;
    const message = typeof e?.message === 'string' ? e.message : errorText;
    const code = typeof e?.code === 'string' ? e.code : typeof e?.status === 'string' ? e.status : undefined;
    return { message, code };
  } catch {
    return { message: errorText };
  }
}

interface RequestBody {
  model: string;
  messages: Array<{ role: string; content: string }>;
  temperature?: number;
  max_completion_tokens?: number;
  response_format?: { type: 'json_object' };
  /** Meta(muse-spark)는 이게 없으면 추론 토큰이 출력 한도를 먼저 다 씁니다 */
  reasoning_effort?: ReasoningEffort;
}

/**
 * 원문 텍스트를 반환하는 호출. 재시도·타임아웃·파라미터 복구를 처리합니다.
 */
export async function callText(
  systemPrompt: string,
  userMessage: string,
  options: CallOptions,
): Promise<string> {
  if (options.llm?.provider === 'anthropic') return callAnthropicText(systemPrompt, userMessage, options);
  /* 환경으로 되돌아가지 않습니다. 설정이 빠진 호출(실행 컨텍스트를 잃은 도구 등)이
   * 방문자 요청 안에서 운영자 키로 과금되거나, 닫아 둔 운영자 키를 쓰면 안 됩니다. */
  const llm = options.llm;
  if (!llm) throw new Error('LLM 설정이 없습니다: 요청의 공급자 설정 없이 모델을 부르지 않습니다');
  const model = options.model ?? llm.models.standard;
  const apiKey = llm.apiKey;
  if (!apiKey) throw new Error(`${llm.apiKeyEnv}가 설정되지 않았습니다`);
  const apiUrl = `${llm.baseURL}/chat/completions`;

  const body: RequestBody = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMessage },
    ],
  };
  if (options.temperature != null) body.temperature = options.temperature;
  if (options.maxTokens != null) body.max_completion_tokens = options.maxTokens;
  if (options.json) body.response_format = { type: 'json_object' };
  if (llm.rawReasoning) body.reasoning_effort = llm.rawReasoning;

  let lastError: Error = new Error('OpenAI 호출 실패');
  // 파라미터 제거 재시도는 재시도 횟수를 소모하지 않으므로 **별도 상한**을 둡니다.
  // (허용 목록 크기만큼만 일어날 수 있지만, 안전망을 명시해 둡니다.)
  let repairsLeft = REMOVABLE_PARAMS.length;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    // 호출자 취소와 자체 타임아웃을 함께 건다
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeout])
      : timeout;

    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
        signal,
      });

      if (res.ok) {
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
          usage?: unknown;
        };
        if (options.usage) addChatUsage(options.usage, data.usage);
        const content = data.choices?.[0]?.message?.content;
        /* 출력 한도에 걸려 본문 없이 끝난 경우: 같은 요청을 다시 보내도 같은 결과라
         * 재시도하지 않고 바로 알립니다 (Meta 실측: 추론 토큰이 한도를 먼저 씀). */
        /* 본문이 조금 있어도 같습니다. 잘린 JSON 은 못 읽고, 읽으려고 복구 재시도를 하면 같은 자리에서
         * 또 잘려 두 번 과금됩니다. */
        if (data.choices?.[0]?.finish_reason === 'length') {
          throw new OpenAIError(
            content
              ? '출력 한도에 걸려 중간에 끊겼습니다 (max_completion_tokens)'
              : '출력 한도에 걸려 본문 없이 끝났습니다 (max_completion_tokens)',
            200,
            'length',
          );
        }
        if (typeof content !== 'string' || content.length === 0) {
          throw new Error('OpenAI 응답에 content가 없습니다');
        }
        return content;
      }

      const { message, code } = parseErrorText(await res.text());

      // 지원하지 않는 파라미터 → 제거 후 즉시 재시도 (재시도 횟수 소모 없음)
      const bad = res.status === 400 ? unsupportedParam(message) : null;
      // `in`이 아니라 `Object.hasOwn` — 프로토타입 체인은 delete로 지울 수 없어
      // 조건이 영원히 참으로 남습니다.
      if (bad && repairsLeft > 0 && Object.hasOwn(body, bad)) {
        delete (body as unknown as Record<string, unknown>)[bad];
        repairsLeft--;
        console.warn(`[openai] '${bad}' 미지원: 제거 후 재시도 (model=${model})`);
        attempt--;
        continue;
      }

      lastError = new OpenAIError(message, res.status, code);

      // 429 / 5xx만 재시도 대상
      if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
        await sleep(backoffMs(attempt, res.headers.get('retry-after')), options.signal);
        if (options.signal?.aborted) throw lastError;
        continue;
      }
      throw lastError;
    } catch (err) {
      if (err instanceof OpenAIError) throw err;

      lastError = err instanceof Error ? err : new Error(String(err));
      // 호출자가 취소한 경우는 재시도하지 않는다
      if (options.signal?.aborted) throw lastError;

      if (attempt < MAX_RETRIES) {
        await sleep(backoffMs(attempt), options.signal);
        if (options.signal?.aborted) throw lastError;
        continue;
      }
    }
  }

  throw lastError;
}

/**
 * JSON을 강제하고 Zod로 검증해 **타입이 보장된 값**을 반환한다.
 *
 * 검증에 실패하면 실패 사유를 프롬프트에 덧붙여 한 번 더 시도합니다 —
 * LLM은 구체적인 오류를 알려주면 대개 두 번째에 맞춥니다.
 */
export async function callJson<T>(
  schema: z.ZodType<T>,
  systemPrompt: string,
  userMessage: string,
  options: CallOptions,
): Promise<T> {
  let repairHint = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callText(
      systemPrompt + repairHint,
      userMessage,
      { ...options, json: true },
    );

    let parsed: unknown;
    try {
      /* 원문이 올바른 JSON 이면 그대로 읽고, 아니면 코드 울타리 · 설명 글을 걷은 가장 바깥 객체를 읽습니다 */
      parsed = parseModelJson(raw);
    } catch {
      repairHint = `\n\n[재시도] 직전 응답이 유효한 JSON이 아니었습니다. JSON만 출력하세요.`;
      continue;
    }

    const result = schema.safeParse(parsed);
    if (result.success) return result.data;

    const issues = result.error.issues
      .slice(0, 6)
      .map((i) => `- ${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('\n');
    repairHint = `\n\n[재시도] 직전 응답이 스키마와 맞지 않았습니다. 아래를 고쳐 다시 출력하세요:\n${issues}`;
    console.warn('[openai] 스키마 불일치 — 복구 재시도:', issues);
  }

  throw new Error('모델 응답이 예상 스키마와 일치하지 않습니다');
}

/* ────────────────────────────────────────────
   스트리밍 (커버레터)
   ──────────────────────────────────────────── */

/**
 * 스트림 전체의 시간 상한. 한 번에 답을 받는 호출의 시도당 상한과 같은 90초입니다: 400단어 편지는 추론을 포함해
 * 수십 초가 걸리고, 그동안 화면에는 글자가 흘러가므로 사용자가 멈춘 것으로 보지 않습니다.
 */
const STREAM_TIMEOUT_MS = 90_000;

interface StreamRequestBody extends RequestBody {
  stream: true;
  stream_options?: { include_usage: boolean };
}

/** SSE 본문을 줄 단위로 읽어 조각을 넘기고 전체 텍스트를 돌려준다 */
async function readChatStream(
  res: Response,
  options: CallOptions,
  onDelta: (text: string) => void,
): Promise<string> {
  if (!res.body) throw new Error('OpenAI 스트림에 본문이 없습니다');
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let finish: string | undefined;
  let usageCounted = false;
  let finished = false;

  const handleLine = (rawLine: string) => {
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    // event: · id: · 주석(:) 줄은 쓰지 않습니다
    if (!line.startsWith('data:')) return;
    const data = line.slice(5).trim();
    if (!data) return;
    if (data === '[DONE]') {
      finished = true;
      return;
    }
    let chunk: {
      choices?: Array<{ delta?: { content?: string | null }; finish_reason?: string | null }>;
      usage?: unknown;
      error?: { message?: string; code?: string };
    };
    try {
      chunk = JSON.parse(data);
    } catch {
      return;
    }
    if (chunk.error) {
      throw new OpenAIError(chunk.error.message ?? '스트림 오류', 200, chunk.error.code);
    }
    // include_usage 면 마지막 청크(choices 가 빈 배열)에 사용량이 옵니다. 그 전 청크의 usage 는 null
    if (chunk.usage && options.usage && !usageCounted) {
      addChatUsage(options.usage, chunk.usage);
      usageCounted = true;
    }
    const choice = chunk.choices?.[0];
    const delta = choice?.delta?.content;
    if (typeof delta === 'string' && delta.length > 0) {
      text += delta;
      onDelta(delta);
    }
    if (choice?.finish_reason) finish = choice.finish_reason;
  };

  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;
      // 취소 뒤에 이미 받아 둔 조각을 화면으로 더 흘리지 않습니다(중지를 눌렀는데 글자가 이어지면 고장처럼 보임)
      options.signal?.throwIfAborted();
      buffer += decoder.decode(value, { stream: true });
      let start = 0;
      for (let nl = buffer.indexOf('\n', start); nl >= 0 && !finished; nl = buffer.indexOf('\n', start)) {
        handleLine(buffer.slice(start, nl));
        options.signal?.throwIfAborted();
        start = nl + 1;
      }
      buffer = buffer.slice(start);
    }
    if (!finished) {
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer.trim());
    }
  } finally {
    /* 사용량 청크 전에 끝나도(취소 · 끊김 · 오류) 공급자는 이미 과금했으므로 요청 수는 셉니다 */
    if (options.usage && !usageCounted) addChatUsage(options.usage, undefined);
    reader.cancel().catch(() => {});
  }

  /* 문장 중간에서 끊긴 글을 완성본으로 내보내지 않습니다(Anthropic 경로의 max_tokens 처리와 같음) */
  if (finish === 'length') {
    throw new OpenAIError(
      text
        ? '출력 한도에 걸려 중간에 끊겼습니다 (max_completion_tokens)'
        : '출력 한도에 걸려 본문 없이 끝났습니다 (max_completion_tokens)',
      200,
      'length',
    );
  }
  if (!text) throw new Error('OpenAI 응답에 content가 없습니다');
  return text;
}

/**
 * 텍스트를 조각으로 흘려 받는 호출. 조각이 올 때마다 `onDelta` 를 부르고, 끝나면 전체를 돌려줍니다.
 *
 * 재시도는 **첫 바이트 전의 429 · 5xx** 만 합니다. 본문이 흐르기 시작한 뒤 끊기면 다시 보내지
 * 않습니다: 화면에 이미 나간 조각과 새 응답이 이어 붙어 문장이 두 번 나옵니다. 네트워크 오류도
 * 재시도하지 않습니다(어디까지 흘렀는지 알 수 없음). 파라미터 자가 복구와 `llm` 없이는 부르지 않는
 * 규칙은 callText 와 같습니다.
 */
export async function callTextStream(
  systemPrompt: string,
  userMessage: string,
  options: CallOptions,
  onDelta: (text: string) => void,
): Promise<string> {
  if (options.llm?.provider === 'anthropic') return callAnthropicTextStream(systemPrompt, userMessage, options, onDelta);
  const llm = options.llm;
  if (!llm) throw new Error('LLM 설정이 없습니다: 요청의 공급자 설정 없이 모델을 부르지 않습니다');
  const model = options.model ?? llm.models.standard;
  const apiKey = llm.apiKey;
  if (!apiKey) throw new Error(`${llm.apiKeyEnv}가 설정되지 않았습니다`);
  const apiUrl = `${llm.baseURL}/chat/completions`;

  const body: StreamRequestBody = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userMessage },
    ],
    stream: true,
    stream_options: { include_usage: true },
  };
  if (options.temperature != null) body.temperature = options.temperature;
  if (options.maxTokens != null) body.max_completion_tokens = options.maxTokens;
  if (llm.rawReasoning) body.reasoning_effort = llm.rawReasoning;

  let lastError: Error = new Error('OpenAI 스트림 호출 실패');
  let repairsLeft = STREAM_REMOVABLE_PARAMS.length;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    const timeout = AbortSignal.timeout(STREAM_TIMEOUT_MS);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    });

    if (res.ok) return readChatStream(res, options, onDelta);

    const { message, code } = parseErrorText(await res.text());
    const bad: StreamRemovableParam | null =
      res.status === 400 ? unsupportedParam(message, STREAM_REMOVABLE_PARAMS) : null;
    if (bad && repairsLeft > 0 && Object.hasOwn(body, bad)) {
      delete (body as unknown as Record<string, unknown>)[bad];
      repairsLeft--;
      console.warn(`[openai] '${bad}' 미지원: 제거 후 재시도 (stream, model=${model})`);
      attempt--;
      continue;
    }

    lastError = new OpenAIError(message, res.status, code);
    if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
      await sleep(backoffMs(attempt, res.headers.get('retry-after')), options.signal);
      if (options.signal?.aborted) throw lastError;
      continue;
    }
    throw lastError;
  }

  throw lastError;
}
