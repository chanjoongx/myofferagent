import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { callJson, callText } from './openai-client';
import { emptyTally } from './usage';
import type { LlmConfig } from './llm-config';
import { z } from 'zod';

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
