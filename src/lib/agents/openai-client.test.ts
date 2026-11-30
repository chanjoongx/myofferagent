import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { callJson, callText, callTextStream } from './openai-client';
import { emptyTally } from './usage';
import type { LlmConfig } from './llm-config';
import { z } from 'zod';
import { anthropicSse } from './anthropic-wire.testutil';
import { isOutputLimitError } from './provider-errors';

describe('openai-client: 공급자 설정 없이는 부르지 않음', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('llm 이 없으면 환경(운영자 키)으로 되돌아가지 않고 요청 전에 오류', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubEnv('OPENAI_API_KEY', 'sk-operator-should-not-be-used');
    await expect(callText('s', 'u', {})).rejects.toThrow('LLM 설정이 없습니다');
    await expect(callJson(z.object({ a: z.string() }), 's', 'u', {})).rejects.toThrow('LLM 설정이 없습니다');
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});

/* 모의 fetch 로만 시험합니다(실제 모델 호출 없음). 키는 모양만 맞춘 가짜입니다. */
const fakeLlm: LlmConfig = {
  provider: 'openai',
  baseURL: 'https://example.invalid/v1',
  apiKey: 'sk-test-not-a-real-key',
  keySource: 'user',
  apiKeyEnv: 'OPENAI_API_KEY',
  models: { standard: 'test-model', fast: 'test-model' },
  agentLoop: true,
};

function chatResponse(content: string, usage: unknown): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('openai-client: 도구 직접 호출의 사용량', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('응답의 usage 를 넘겨받은 그릇에 더한다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => chatResponse('ok', { prompt_tokens: 100, completion_tokens: 20 })));
    const usage = emptyTally();
    await callText('s', 'u', { llm: fakeLlm, usage });
    expect(usage).toMatchObject({ requests: 1, inputTokens: 100, outputTokens: 20 });
  });

  it('스키마 복구 재시도도 과금되므로 두 번 모두 센다', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(chatResponse('{"b":1}', { prompt_tokens: 50, completion_tokens: 5 }))
      .mockResolvedValueOnce(chatResponse('{"a":"x"}', { prompt_tokens: 60, completion_tokens: 6 }));
    vi.stubGlobal('fetch', fetchMock);
    const usage = emptyTally();
    await expect(callJson(z.object({ a: z.string() }), 's', 'u', { llm: fakeLlm, usage })).resolves.toEqual({ a: 'x' });
    expect(usage).toMatchObject({ requests: 2, inputTokens: 110, outputTokens: 11 });
  });
});

/* ────────────────────────────────────────────
   callTextStream (모의 SSE 본문만, 실제 호출 없음)
   ──────────────────────────────────────────── */

/** 문자열 조각을 그대로 흘리는 SSE 응답. 조각 경계는 줄 중간이어도 됩니다 */
function sseResponse(parts: string[], signal?: AbortSignal | null): Response {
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
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}
const data = (v: unknown) => `data: ${JSON.stringify(v)}\n\n`;
const deltaChunk = (content: string, finish: string | null = null) => data({ choices: [{ delta: { content }, finish_reason: finish }], usage: null });

describe('openai-client: callTextStream', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('줄 중간에서 갈린 조각을 이어 읽고, 사용량 청크와 [DONE] 을 처리한다', async () => {
    const wire = [
      ': keep-alive\n\n',
      deltaChunk('Dear '),
      deltaChunk('Hiring Manager,'),
      data({ choices: [], usage: { prompt_tokens: 300, completion_tokens: 40, completion_tokens_details: { reasoning_tokens: 10 } } }),
      'data: [DONE]\n\n',
      deltaChunk(' (after done, ignored)'),
    ].join('');
    // 7바이트씩 잘라 보냅니다(한 줄이 여러 조각에 걸침)
    const parts = wire.match(/[\s\S]{1,7}/g)!;
    const fetchMock = vi.fn(async () => sseResponse(parts));
    vi.stubGlobal('fetch', fetchMock);
    const usage = emptyTally();
    const deltas: string[] = [];

    const text = await callTextStream('s', 'u', { llm: fakeLlm, usage, maxTokens: 100 }, (d) => deltas.push(d));

    expect(text).toBe('Dear Hiring Manager,');
    expect(deltas).toEqual(['Dear ', 'Hiring Manager,']);
    expect(usage).toMatchObject({ requests: 1, inputTokens: 300, outputTokens: 40, reasoningTokens: 10 });
    const sent = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(sent).toMatchObject({ stream: true, stream_options: { include_usage: true }, max_completion_tokens: 100 });
  });

  it('사용량 청크 없이 끝나도 요청 하나는 센다(CRLF 줄도 읽음)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([`data: ${JSON.stringify({ choices: [{ delta: { content: 'ok' } }] })}\r\n\r\n`])));
    const usage = emptyTally();
    await expect(callTextStream('s', 'u', { llm: fakeLlm, usage }, () => {})).resolves.toBe('ok');
    expect(usage.requests).toBe(1);
  });

  it('첫 바이트 전의 429 는 Retry-After 만큼 기다렸다 다시 보낸다', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{"error":{"message":"rate"}}', { status: 429, headers: { 'Retry-After': '0.01' } }))
      .mockResolvedValueOnce(sseResponse([deltaChunk('hi'), 'data: [DONE]\n\n']));
    vi.stubGlobal('fetch', fetchMock);
    await expect(callTextStream('s', 'u', { llm: fakeLlm }, () => {})).resolves.toBe('hi');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("'stream_options' 를 거부하면 빼고 다시 보낸다(stream 은 남김)", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "Unsupported parameter: 'stream_options' is not supported with this model." } }), {
          status: 400,
        }),
      )
      .mockResolvedValueOnce(sseResponse([deltaChunk('ok'), 'data: [DONE]\n\n']));
    vi.stubGlobal('fetch', fetchMock);
    await expect(callTextStream('s', 'u', { llm: fakeLlm }, () => {})).resolves.toBe('ok');
    const second = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body));
    expect(second).not.toHaveProperty('stream_options');
    expect(second.stream).toBe(true);
  });

  it('흐르던 중 취소되면 다시 보내지 않고 오류, 이미 쓴 요청은 센다', async () => {
    const abort = new AbortController();
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => sseResponse([deltaChunk('part'), deltaChunk('more')], init?.signal));
    vi.stubGlobal('fetch', fetchMock);
    const usage = emptyTally();
    const deltas: string[] = [];
    await expect(
      callTextStream('s', 'u', { llm: fakeLlm, usage, signal: abort.signal }, (d) => {
        deltas.push(d);
        abort.abort();
      }),
    ).rejects.toThrow();
    expect(deltas).toEqual(['part']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(usage.requests).toBe(1);
  });

  it('스트림 안의 오류 청크 · 본문 없이 한도에 걸린 끝은 오류', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([data({ error: { message: 'server overloaded', code: 'overloaded' } })])));
    await expect(callTextStream('s', 'u', { llm: fakeLlm }, () => {})).rejects.toThrow('server overloaded');

    vi.stubGlobal('fetch', vi.fn(async () => sseResponse([deltaChunk('', 'length'), 'data: [DONE]\n\n'])));
    await expect(callTextStream('s', 'u', { llm: fakeLlm }, () => {})).rejects.toThrow('max_completion_tokens');
  });

  it('글이 흐르다 한도에 걸려 끊기면 완성본으로 돌려주지 않고 오류(code length)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => sseResponse([deltaChunk('Dear Hiring Manager, I am'), deltaChunk('', 'length'), 'data: [DONE]\n\n'])),
    );
    const deltas: string[] = [];
    const err = await callTextStream('s', 'u', { llm: fakeLlm }, (d) => deltas.push(d)).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 200, code: 'length' });
    expect(isOutputLimitError(err)).toBe(true);
    expect(deltas.join('')).toBe('Dear Hiring Manager, I am');
  });

  it('한 번에 받는 호출: 잘린 JSON 은 복구 재시도 없이 바로 오류(과금 1번)', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"a":"x' }, finish_reason: 'length' }],
          usage: { prompt_tokens: 10, completion_tokens: 4000 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const err = await callJson(z.object({ a: z.string() }), 's', 'u', { llm: fakeLlm }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 200, code: 'length' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('llm 이 없으면 요청 전에 오류', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    await expect(callTextStream('s', 'u', {}, () => {})).rejects.toThrow('LLM 설정이 없습니다');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

/* ────────────────────────────────────────────
   Google(Gemini 의 OpenAI 호환 엔드포인트) · JSON 추출 · Anthropic 으로 넘김 (모의 fetch 만)
   ──────────────────────────────────────────── */

const googleLlm: LlmConfig = {
  provider: 'google',
  baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
  apiKey: 'AIza' + 'g'.repeat(35),
  keySource: 'user',
  apiKeyEnv: 'GEMINI_API_KEY',
  models: { standard: 'gemini-4-hydrogen', fast: 'gemini-3.8-flash' },
  rawReasoning: 'low',
  agentLoop: false,
};

describe('openai-client: Google 설정', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Gemini 주소 · Bearer 헤더 · 기본 모델 · reasoning_effort low 로 보낸다', async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => chatResponse('{"a":"x"}', { prompt_tokens: 7, completion_tokens: 3 }));
    vi.stubGlobal('fetch', fetchMock);
    const usage = emptyTally();
    await expect(callJson(z.object({ a: z.string() }), 's', 'u', { llm: googleLlm, usage, maxTokens: 500 })).resolves.toEqual({ a: 'x' });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${googleLlm.apiKey}`);
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      model: 'gemini-4-hydrogen',
      reasoning_effort: 'low',
      response_format: { type: 'json_object' },
      max_completion_tokens: 500,
    });
    expect(usage).toMatchObject({ requests: 1, inputTokens: 7, outputTokens: 3 });
  });

  it('Gemini 의 배열 오류 본문(가짜 키 실측 모양)에서 메시지와 상태 문자열을 읽고 재시도하지 않는다', async () => {
    const wire = JSON.stringify([{ error: { code: 400, message: 'Please pass a valid API key', status: 'INVALID_ARGUMENT' } }]);
    const fetchMock = vi.fn(async () => new Response(wire, { status: 400, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const err = await callText('s', 'u', { llm: googleLlm }).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 400, code: 'INVALID_ARGUMENT', message: 'Please pass a valid API key' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('openai-client: callJson 의 관대한 JSON 읽기', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('코드 울타리와 설명 글이 붙은 응답도 한 번에 읽는다(복구 재시도 없음)', async () => {
    const fetchMock = vi.fn(async () => chatResponse('Sure:\n```json\n{"a":"x"}\n```\nDone.', { prompt_tokens: 1, completion_tokens: 1 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(callJson(z.object({ a: z.string() }), 's', 'u', { llm: fakeLlm })).resolves.toEqual({ a: 'x' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('올바른 JSON 응답(OpenAI)은 예전과 똑같이 읽는다', async () => {
    const raw = '{"a":"{not a fence}"}';
    vi.stubGlobal('fetch', vi.fn(async () => chatResponse(raw, undefined)));
    await expect(callJson(z.object({ a: z.string() }), 's', 'u', { llm: fakeLlm })).resolves.toEqual(JSON.parse(raw));
  });
});

describe('openai-client: Anthropic 설정은 anthropic-client 로 넘긴다', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('Chat Completions 주소로 가지 않고 Messages API 로 간다', async () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      anthropicSse({
        id: 'msg_1',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: 'hi' }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 3, output_tokens: 1 },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const anthropicLlm: LlmConfig = {
      provider: 'anthropic',
      baseURL: 'https://api.anthropic.com',
      apiKey: 'sk-ant-api03-' + 'k'.repeat(40),
      keySource: 'user',
      apiKeyEnv: 'ANTHROPIC_API_KEY',
      models: { standard: 'claude-opus-5-5', fast: 'claude-haiku-5-5' },
      rawReasoning: 'medium',
      agentLoop: false,
    };
    await expect(callText('s', 'u', { llm: anthropicLlm })).resolves.toBe('hi');
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
  });
});
