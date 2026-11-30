import 'server-only';

/**
 * Anthropic(Claude) 호출: 방문자 키 전용
 * ------------------------------------------------------------------
 * 방문자가 Anthropic 키를 보냈을 때 버튼 작업의 모델 호출(`callText` · `callTextStream`)이 이쪽으로
 * 옵니다(`openai-client.ts` 의 두 함수 맨 앞에서 넘김). 인자와 반환은 그 두 함수와 같습니다.
 * 공식 SDK `@anthropic-ai/sdk` 로만 부릅니다(원시 fetch · OpenAI 호환 엔드포인트를 쓰지 않음).
 *
 * 요청 규칙 (claude-api 스킬 문서 기준, 어기면 400):
 *  - `temperature` · `top_p` · `top_k` 를 보내지 않습니다. `thinking` 은 생략합니다(Opus 5.5 는 thinking
 *    을 끌 수 없고 생략하면 adaptive). 생각의 양은 `output_config.effort` 로만 정합니다(기본 medium).
 *  - thinking 토큰도 `max_tokens` 에 들어가므로, 한 번에 받는 호출은 최소 16000, 스트림은 64000 입니다.
 *  - `claude-opus-5-5` 는 서버 쪽 폴백(`fallbacks: 'default'`, beta `server-side-fallback-2026-07-01`)을
 *    켭니다. 분류기가 정상 요청을 거절해도 같은 호출 안에서 권장 모델로 다시 돕니다. `claude-haiku-5-5`
 *    에는 서버 쪽 폴백이 없어 넣지 않습니다(목록을 보내면 400).
 *  - 어시스턴트 프리필은 쓰지 않습니다. JSON 이 필요하면 system 끝에 지시 한 줄을 붙이고, 응답의 앞뒤
 *    군더더기는 `callJson` 이 걷습니다(`json-extract.ts`). 구조화 출력(`output_config.format`)은 실제
 *    키로 스키마를 검증할 수 있을 때 넣습니다(가짜 키로는 401 이 먼저 나와 스키마 오류를 볼 수 없음).
 *
 * 응답은 `stop_reason` 을 먼저 봅니다. `refusal` 과 `max_tokens` 는 본문을 쓰지 않고 오류로 올립니다
 * (`openai-client.ts` 가 출력 한도를 status 200 · code `length` 로 올리는 것과 같은 꼴). 본문은
 * `content` 의 `text` 블록만 모읍니다(thinking · 폴백 경계 블록은 뺍니다).
 *
 * 클라이언트는 호출마다 만들고 키를 모듈에 붙잡아 두지 않습니다. 같은 isolate 에서 다른 방문자의
 * 요청이 돕니다. 주소는 설정에서 명시해 환경의 ANTHROPIC_BASE_URL 을 읽지 않게 하고, SDK 로그와
 * OpenTelemetry 를 꺼서 요청 내용이 Workers Logs 로 새지 않게 합니다. Node 전용 API 는 쓰지 않습니다
 * (SDK 는 키를 직접 받으면 자격 증명 파일을 읽는 길로 가지 않습니다).
 *
 * 오류는 SDK 가 던진 타입 클래스(`AuthenticationError` 등)를 그대로 올립니다. 방문자 키 문제로 가르는
 * 것은 `provider-errors.ts` 입니다.
 */

import Anthropic from '@anthropic-ai/sdk';
import type { BetaMessage } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { ReasoningEffort } from './llm-config';
import type { CallOptions } from './openai-client';
import { addAnthropicUsage } from './usage';

/** 응답 머리를 받을 때까지의 상한(SDK 의 timeout). 본문 전체의 상한은 아래 신호로 따로 겁니다 */
const CONNECT_TIMEOUT_MS = 90_000;
/** 응답 전체의 상한. thinking 이 늘 켜져 있어 넉넉히 두고, 요청 전체의 300초 상한 안에 둡니다 */
const RESPONSE_DEADLINE_MS = 240_000;
const MAX_RETRIES = 1;
const MIN_MAX_TOKENS = 16_000;
const STREAM_MAX_TOKENS = 64_000;

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** 서버 쪽 폴백을 받는 모델. Haiku 5.5 는 폴백이 없고 목록을 보내면 400 입니다 */
const FALLBACK_MODELS = new Set(['claude-opus-5-5']);

const JSON_ONLY = 'Reply with a single JSON object only, with no explanation and no code fences.';

type Effort = 'low' | 'medium' | 'high';

/** 모델이 거절했거나 출력 한도에 걸린 응답. status 200 은 HTTP 로는 성공이었다는 뜻입니다 */
export class AnthropicCallError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = 'AnthropicCallError';
  }
}

function makeClient(apiKey: string, baseURL: string, timeout: number): Anthropic {
  return new Anthropic({
    apiKey,
    baseURL,
    timeout,
    maxRetries: MAX_RETRIES,
    logLevel: 'off',
    openTelemetry: false,
  });
}

/** 설정의 추론 강도를 Anthropic effort 로. low · medium · high 만 넘기고 나머지는 기본 medium */
function effortOf(raw: ReasoningEffort | undefined): Effort {
  return raw === 'low' || raw === 'high' ? raw : 'medium';
}

interface Prepared {
  client: Anthropic;
  params: {
    model: string;
    max_tokens: number;
    system: string;
    messages: Array<{ role: 'user'; content: string }>;
    output_config: { effort: Effort };
    betas?: string[];
    fallbacks?: 'default';
  };
}

function prepare(systemPrompt: string, userMessage: string, options: CallOptions, stream: boolean): Prepared {
  /* 환경(운영자 키)으로 되돌아가지 않습니다(openai-client 와 같은 규칙) */
  const llm = options.llm;
  if (!llm) throw new Error('LLM 설정이 없습니다: 요청의 공급자 설정 없이 모델을 부르지 않습니다');
  const apiKey = llm.apiKey;
  if (!apiKey) throw new Error(`${llm.apiKeyEnv}가 설정되지 않았습니다`);
  const model = options.model ?? llm.models.standard;

  const fallback = FALLBACK_MODELS.has(model);
  return {
    client: makeClient(apiKey, llm.baseURL, CONNECT_TIMEOUT_MS),
    params: {
      model,
      max_tokens: stream ? STREAM_MAX_TOKENS : Math.max(options.maxTokens ?? 0, MIN_MAX_TOKENS),
      system: options.json ? `${systemPrompt}\n\n${JSON_ONLY}` : systemPrompt,
      messages: [{ role: 'user', content: userMessage }],
      output_config: { effort: effortOf(llm.rawReasoning) },
      ...(fallback ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
    },
  };
}

/** stop_reason 을 먼저 보고, 쓸 수 있는 응답이면 text 블록만 모아 돌려줍니다 */
function readText(message: BetaMessage): string {
  if (message.stop_reason === 'refusal') {
    const category = typeof message.stop_details?.category === 'string' ? ` (${message.stop_details.category})` : '';
    throw new AnthropicCallError(`모델이 요청을 거절했습니다${category}`, 200, 'refusal');
  }
  /* 출력이 잘린 응답: JSON 이면 깨져 있고 편지면 문장이 끊깁니다. 같은 요청을 다시 보내도 같아 재시도하지 않습니다 */
  if (message.stop_reason === 'max_tokens' || message.stop_reason === 'model_context_window_exceeded') {
    throw new AnthropicCallError(`출력 한도에 걸려 끝났습니다 (${message.stop_reason})`, 200, 'length');
  }
  const text = message.content
    .filter((b): b is Extract<typeof b, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('');
  if (!text) throw new Error('Anthropic 응답에 본문이 없습니다');
  return text;
}

/**
 * 스트림으로 받아 `finalMessage()` 를 돌려줍니다. 한 번에 받는 호출도 이 길을 씁니다: Opus 5.5 는
 * thinking 을 끌 수 없어 긴 이력서 하나에 90초를 넘길 수 있고, 스트림이 아니면 그동안 연결에 아무것도
 * 흐르지 않아 중간에서 끊깁니다(SDK 문서도 긴 출력은 스트림으로 받으라고 합니다).
 *
 * 재시도는 SDK(연결 전의 429 · 5xx · 연결 오류, 1번)에 맡기고, 본문이 흐르기 시작한 뒤에는 다시 보내지
 * 않습니다. 끝까지 못 받아도(취소 · 끊김 · 오류) 연결된 뒤라면 공급자는 이미 과금했으므로 요청 수는 셉니다.
 */
async function receive(
  { client, params }: Prepared,
  options: CallOptions,
  onDelta?: (text: string) => void,
): Promise<BetaMessage> {
  const deadline = AbortSignal.timeout(RESPONSE_DEADLINE_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;

  const stream = client.beta.messages.stream(params, { signal });
  let connected = false;
  stream.on('connect', () => {
    connected = true;
  });
  if (onDelta) {
    stream.on('text', (delta) => {
      // 취소 뒤에 받은 조각은 화면으로 흘리지 않습니다(openai-client 의 스트림과 같음)
      if (signal.aborted || !delta) return;
      onDelta(delta);
    });
  }

  let message: BetaMessage | undefined;
  try {
    message = await stream.finalMessage();
    return message;
  } finally {
    /* 본문 없이 끝난 응답(거절 · 한도)도 과금이라 본문을 읽기 전에 셉니다 */
    if (options.usage && (message || connected)) {
      addAnthropicUsage(options.usage, (message ?? stream.currentMessage)?.usage);
    }
  }
}

/** `callText` 와 같은 인자 · 반환. 화면으로 흘리지 않을 뿐 받는 방식은 스트림입니다 */
export async function callAnthropicText(systemPrompt: string, userMessage: string, options: CallOptions): Promise<string> {
  return readText(await receive(prepare(systemPrompt, userMessage, options, false), options));
}

/**
 * `callTextStream` 과 같은 인자 · 반환. text 조각이 올 때마다 `onDelta` 를 부르고, 끝나면
 * `finalMessage()` 의 text 블록을 돌려줍니다. 서버 쪽 폴백이 중간에 돌면 이미 흘린 조각은 그대로 두고
 * 폴백 모델이 이어 씁니다(문서: 스트림의 내용은 무효가 되지 않음).
 */
export async function callAnthropicTextStream(
  systemPrompt: string,
  userMessage: string,
  options: CallOptions,
  onDelta: (text: string) => void,
): Promise<string> {
  return readText(await receive(prepare(systemPrompt, userMessage, options, true), options, onDelta));
}
