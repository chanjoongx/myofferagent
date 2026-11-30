import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* SDK 생성자의 fetch 옵션에 가짜 fetch 를 넣어 요청과 응답 처리만 봅니다(실제 모델 호출 없음).
 * 키는 모양만 맞춘 가짜입니다. 생성자 인자도 모아 시간 상한 · 재시도 · 주소를 확인합니다. */
const h = vi.hoisted(() => ({
  fetch: vi.fn<(url: string, init: RequestInit) => Promise<Response>>(),
  ctorOptions: [] as Array<Record<string, unknown>>,
}));

vi.mock('server-only', () => ({}));
vi.mock('@anthropic-ai/sdk', async (importOriginal) => {
  const mod = await importOriginal<typeof import('@anthropic-ai/sdk')>();
  class TestAnthropic extends mod.default {
    constructor(opts: ConstructorParameters<typeof mod.default>[0] = {}) {
      h.ctorOptions.push({ ...opts });
      super({ ...opts, fetch: h.fetch as unknown as typeof fetch });
    }
  }
  return { ...mod, default: TestAnthropic };
});

import { AnthropicCallError, callAnthropicText, callAnthropicTextStream } from './anthropic-client';
import { callJson } from './openai-client';
import { classifyUserKeyError } from './provider-errors';
import { emptyTally } from './usage';
import type { LlmConfig } from './llm-config';
import { z } from 'zod';

const KEY = 'sk-ant-api03-' + 'T'.repeat(40);
const llm: LlmConfig = {
  provider: 'anthropic',
  baseURL: 'https://api.anthropic.com',
  apiKey: KEY,
  keySource: 'user',
  apiKeyEnv: 'ANTHROPIC_API_KEY',
  models: { standard: 'claude-opus-5-5', fast: 'claude-haiku-5-5' },
  rawReasoning: 'medium',
  agentLoop: false,
};

/* 한 번에 받는 호출도 스트림으로 받습니다. 완성된 메시지 하나를 SSE 이벤트로 풀어 돌려줍니다
 * (블록은 content_block_start 에 통째로 싣고, 사용량은 시작과 끝에 같은 값을 둡니다). */
function message(over: Record<string, unknown> = {}): Response {
  const full: Record<string, unknown> = {
    id: 'msg_test',
    type: 'message',
    role: 'assistant',
    model: 'claude-opus-5-5',
    content: [{ type: 'text', text: 'ok' }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 5 },
    ...over,
  };
  const { content, stop_reason, stop_sequence, stop_details, usage, ...head } = full;
  const blocks = content as Array<Record<string, unknown>>;
  return sse([
    ev('message_start', { message: { ...head, content: [], stop_reason: null, stop_sequence: null, usage } }),
    ...blocks.flatMap((block, index) => [
      ev('content_block_start', { index, content_block: block }),
      ev('content_block_stop', { index }),
    ]),
    ev('message_delta', { delta: { stop_reason, stop_sequence, ...(stop_details ? { stop_details } : {}) }, usage }),
    ev('message_stop', {}),
  ]);
}

function sent(i = 0): { url: string; headers: Headers; body: Record<string, unknown> } {
  const [url, init] = h.fetch.mock.calls[i];
  return { url: String(url), headers: new Headers(init.headers), body: JSON.parse(String(init.body)) };
}

beforeEach(() => {
  h.fetch.mockReset();
  h.ctorOptions.length = 0;
});
afterEach(() => vi.restoreAllMocks());

describe('anthropic-client: 요청 본문', () => {
  it('Opus 5.5: effort 를 명시하고 sampling · thinking 은 보내지 않으며 서버 쪽 폴백을 켠다', async () => {
    h.fetch.mockResolvedValueOnce(message());
    await callAnthropicText('SYS', 'USER', { llm, maxTokens: 2_000, temperature: 0.2 });

    const { url, headers, body } = sent();
    expect(url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    // SDK 1.x 는 API 키를 `Authorization: Bearer` 로 보냅니다(가짜 키 실측에서 API 가 키로 읽고 401)
    expect(headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      max_tokens: 16_000,
      stream: true,
      system: 'SYS',
      messages: [{ role: 'user', content: 'USER' }],
      output_config: { effort: 'medium' },
      fallbacks: 'default',
    });
    for (const banned of ['temperature', 'top_p', 'top_k', 'thinking', 'betas']) {
      expect(body).not.toHaveProperty(banned);
    }
    // 마지막 메시지가 user 입니다(어시스턴트 프리필 없음)
    expect((body.messages as Array<{ role: string }>).at(-1)?.role).toBe('user');
  });

  it('max_tokens 는 요청값이 16000 보다 크면 그 값을 쓴다', async () => {
    h.fetch.mockResolvedValueOnce(message());
    await callAnthropicText('s', 'u', { llm, maxTokens: 20_000 });
    expect(sent().body.max_tokens).toBe(20_000);
  });

  it('Haiku 5.5 에는 폴백을 넣지 않는다', async () => {
    h.fetch.mockResolvedValueOnce(message({ model: 'claude-haiku-5-5' }));
    await callAnthropicText('s', 'u', { llm, model: 'claude-haiku-5-5' });
    const { headers, body } = sent();
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body).not.toHaveProperty('fallbacks');
    expect(headers.get('anthropic-beta') ?? '').not.toContain('server-side-fallback');
  });

  it('JSON 이 필요하면 system 끝에 영어 지시 한 줄을 붙이고, 울타리 붙은 답도 읽는다', async () => {
    h.fetch.mockResolvedValueOnce(message({ content: [{ type: 'text', text: '```json\n{"a":"x"}\n```' }] }));
    await expect(callJson(z.object({ a: z.string() }), 'SYS', 'u', { llm })).resolves.toEqual({ a: 'x' });
    const system = String(sent().body.system);
    expect(system.startsWith('SYS')).toBe(true);
    expect(system.split('\n').at(-1)).toMatch(/^Reply with a single JSON object only/);
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it('클라이언트를 호출마다 만들고, 주소 · 시간 상한 · 재시도 1번 · 로그 끔을 명시한다', async () => {
    h.fetch.mockResolvedValueOnce(message()).mockResolvedValueOnce(message());
    await callAnthropicText('s', 'u', { llm });
    await callAnthropicText('s', 'u', { llm });
    expect(h.ctorOptions).toHaveLength(2);
    expect(h.ctorOptions[0]).toMatchObject({
      apiKey: KEY,
      baseURL: 'https://api.anthropic.com',
      timeout: 90_000,
      maxRetries: 1,
      logLevel: 'off',
      openTelemetry: false,
    });
  });

  it('공급자 설정이 없으면 요청 전에 오류', async () => {
    await expect(callAnthropicText('s', 'u', {})).rejects.toThrow('LLM 설정이 없습니다');
    expect(h.fetch).not.toHaveBeenCalled();
  });
});

describe('anthropic-client: 응답 처리', () => {
  it('text 블록만 모은다(thinking · 폴백 경계 블록은 뺀다)', async () => {
    h.fetch.mockResolvedValueOnce(
      message({
        content: [
          { type: 'thinking', thinking: '', signature: 'sig' },
          { type: 'fallback', from: { model: 'claude-opus-5-5' }, to: { model: 'claude-opus-5' } },
          { type: 'text', text: 'Hello ' },
          { type: 'text', text: 'world' },
        ],
      }),
    );
    await expect(callAnthropicText('s', 'u', { llm })).resolves.toBe('Hello world');
  });

  it('refusal 은 본문을 쓰지 않고 오류로 올리고, 사용량은 센다', async () => {
    h.fetch.mockResolvedValueOnce(
      message({
        content: [{ type: 'text', text: 'partial' }],
        stop_reason: 'refusal',
        stop_details: { type: 'refusal', category: 'cyber', explanation: null },
      }),
    );
    const usage = emptyTally();
    const err = await callAnthropicText('s', 'u', { llm, usage }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AnthropicCallError);
    expect(err).toMatchObject({ status: 200, code: 'refusal' });
    expect((err as Error).message).not.toContain('partial');
    expect(usage.requests).toBe(1);
  });

  it('max_tokens 는 출력 한도 오류(code length)', async () => {
    h.fetch.mockResolvedValueOnce(message({ stop_reason: 'max_tokens' }));
    await expect(callAnthropicText('s', 'u', { llm })).rejects.toMatchObject({ status: 200, code: 'length' });
  });

  it('사용량: 캐시 읽기 · 쓰기를 입력에 더하고(OpenAI 와 같은 뜻) 추론 토큰을 따로 둔다', async () => {
    h.fetch.mockResolvedValueOnce(
      message({
        usage: {
          input_tokens: 100,
          cache_read_input_tokens: 40,
          cache_creation_input_tokens: 10,
          output_tokens: 30,
          output_tokens_details: { thinking_tokens: 20 },
        },
      }),
    );
    const usage = emptyTally();
    await callAnthropicText('s', 'u', { llm, usage });
    expect(usage).toEqual({ requests: 1, inputTokens: 150, cachedInputTokens: 40, outputTokens: 30, reasoningTokens: 20 });
  });

  it('사용량: 폴백이 돌면 iterations 의 시도마다 더한다(위쪽 usage 는 마지막 시도만)', async () => {
    h.fetch.mockResolvedValueOnce(
      message({
        usage: {
          input_tokens: 50,
          output_tokens: 8,
          iterations: [
            { type: 'message', input_tokens: 50, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
            { type: 'fallback_message', model: 'claude-opus-5', input_tokens: 50, output_tokens: 8, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          ],
        },
      }),
    );
    const usage = emptyTally();
    await callAnthropicText('s', 'u', { llm, usage });
    expect(usage).toMatchObject({ requests: 1, inputTokens: 100, outputTokens: 8 });
  });

  it('401(가짜 키 실측 본문)은 SDK 의 AuthenticationError 로 오고 재시도하지 않으며 KEY_REJECTED 로 갈린다', async () => {
    h.fetch.mockResolvedValue(
      new Response(
        JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' }, request_id: 'req_x' }),
        { status: 401, headers: { 'Content-Type': 'application/json', 'request-id': 'req_x' } },
      ),
    );
    const usage = emptyTally();
    const err = await callAnthropicText('s', 'u', { llm, usage }).catch((e: unknown) => e);
    expect((err as Error).constructor.name).toBe('AuthenticationError');
    expect(err).toMatchObject({ status: 401, type: 'authentication_error' });
    expect(classifyUserKeyError(err)).toBe('KEY_REJECTED');
    expect(h.fetch).toHaveBeenCalledTimes(1);
    expect(usage.requests).toBe(0);
    expect(String((err as Error).message)).not.toContain(KEY);
  });
});

/* ────────────────────────────────────────────
   스트리밍 (모의 SSE 본문)
   ──────────────────────────────────────────── */

const ev = (type: string, data: Record<string, unknown>) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;

function sse(parts: string[], signal?: AbortSignal | null): Response {
  const encoder = new TextEncoder();
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (signal?.aborted) {
        controller.error(new DOMException('aborted', 'AbortError'));
        return;
      }
      if (i < parts.length) controller.enqueue(encoder.encode(parts[i++]));
      else controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream', 'request-id': 'req_s' } });
}

function letterWire(stopReason = 'end_turn'): string[] {
  return [
    ev('message_start', {
      message: {
        id: 'msg_s',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 300, output_tokens: 1 },
      },
    }),
    ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Dear ' } }),
    ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'Hiring Manager,' } }),
    ev('content_block_stop', { index: 0 }),
    ev('message_delta', { delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 40 } }),
    ev('message_stop', {}),
  ];
}

describe('anthropic-client: callAnthropicTextStream', () => {
  it('text 조각을 흘리고 최종 메시지의 본문 · 사용량을 돌려준다(max_tokens 64000)', async () => {
    const parts = letterWire().join('').match(/[\s\S]{1,9}/g)!;
    h.fetch.mockImplementationOnce(async () => sse(parts));
    const deltas: string[] = [];
    const usage = emptyTally();
    const text = await callAnthropicTextStream('s', 'u', { llm, usage, maxTokens: 3_000 }, (d) => deltas.push(d));

    expect(text).toBe('Dear Hiring Manager,');
    expect(deltas.join('')).toBe('Dear Hiring Manager,');
    expect(usage).toMatchObject({ requests: 1, inputTokens: 300, outputTokens: 40 });
    const { body } = sent();
    expect(body).toMatchObject({ stream: true, max_tokens: 64_000, output_config: { effort: 'medium' }, fallbacks: 'default' });
    expect(body).not.toHaveProperty('temperature');
    expect(h.ctorOptions[0]).toMatchObject({ timeout: 90_000, maxRetries: 1 });
  });

  it('스트림이 max_tokens 로 끝나면 오류', async () => {
    h.fetch.mockImplementationOnce(async () => sse(letterWire('max_tokens')));
    await expect(callAnthropicTextStream('s', 'u', { llm }, () => {})).rejects.toMatchObject({ code: 'length' });
  });

  it('취소하면 뒤 조각을 흘리지 않고 끝나며, 연결된 뒤라 요청 수는 센다', async () => {
    const abort = new AbortController();
    h.fetch.mockImplementationOnce(async (_url, init) => sse(letterWire(), init.signal));
    const deltas: string[] = [];
    const usage = emptyTally();
    await expect(
      callAnthropicTextStream('s', 'u', { llm, usage, signal: abort.signal }, (d) => {
        deltas.push(d);
        abort.abort();
      }),
    ).rejects.toThrow();
    expect(deltas).toEqual(['Dear ']);
    expect(usage.requests).toBe(1);
  });
});
