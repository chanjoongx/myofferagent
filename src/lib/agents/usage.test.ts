import { describe, expect, it } from 'vitest';
import { Usage } from '@openai/agents';
import { addAnthropicUsage, addChatUsage, emptyTally, fromAgentUsage, toRunUsage, usageLogLine } from './usage';

describe('usage: 도구 직접 호출(Chat Completions)', () => {
  it('prompt · completion · 캐시 · 추론 토큰을 더하고 요청을 센다', () => {
    const t = emptyTally();
    addChatUsage(t, {
      prompt_tokens: 1200,
      completion_tokens: 300,
      prompt_tokens_details: { cached_tokens: 1024 },
      completion_tokens_details: { reasoning_tokens: 120 },
    });
    addChatUsage(t, { prompt_tokens: 800, completion_tokens: 50 });
    expect(t).toEqual({
      requests: 2,
      inputTokens: 2000,
      cachedInputTokens: 1024,
      outputTokens: 350,
      reasoningTokens: 120,
    });
  });

  it('usage 가 없거나 이상한 값이면 요청만 세고 토큰은 0 으로 본다', () => {
    const t = emptyTally();
    addChatUsage(t, undefined);
    addChatUsage(t, { prompt_tokens: -5, completion_tokens: 'many', prompt_tokens_details: null });
    expect(t).toEqual({ ...emptyTally(), requests: 2 });
  });
});

describe('usage: 에이전트 본체(Agents SDK Usage)', () => {
  it('SDK 가 요청마다 쌓은 세부 항목에서 캐시 · 추론 토큰을 더한다', () => {
    const u = new Usage();
    u.add(
      new Usage({
        inputTokens: 5000,
        outputTokens: 400,
        totalTokens: 5400,
        inputTokensDetails: { cached_tokens: 4096 },
        outputTokensDetails: { reasoning_tokens: 256 },
      }),
    );
    u.add(new Usage({ inputTokens: 6000, outputTokens: 200, totalTokens: 6200 }));
    expect(fromAgentUsage(u)).toEqual({
      requests: 2,
      inputTokens: 11000,
      cachedInputTokens: 4096,
      outputTokens: 600,
      reasoningTokens: 256,
    });
  });

  it('없으면 0', () => {
    expect(fromAgentUsage(undefined)).toEqual(emptyTally());
  });
});

describe('usage: 합계와 로그 한 줄', () => {
  const agent = { requests: 3, inputTokens: 9000, cachedInputTokens: 4000, outputTokens: 700, reasoningTokens: 300 };
  const tools = { requests: 1, inputTokens: 1500, cachedInputTokens: 0, outputTokens: 200, reasoningTokens: 0 };

  it('본체와 도구를 더하고 웹 검색 수를 싣는다', () => {
    expect(toRunUsage(agent, tools, 2)).toEqual({
      requests: 4,
      inputTokens: 10500,
      cachedInputTokens: 4000,
      outputTokens: 900,
      reasoningTokens: 300,
      webSearches: 2,
    });
  });

  it('로그는 한 줄이고 수치 · 공급자 · 모델 · 키 출처만 담는다', () => {
    const line = usageLogLine({
      session: 'sess_1\nforged line',
      outcome: 'done',
      provider: 'openai',
      model: 'gpt-5.5',
      keySource: 'user',
      agent,
      tools,
      webSearches: 2,
      ms: 4321,
    });
    expect(line).not.toMatch(/[\r\n]/);
    expect(line).toBe(
      '[usage] session=sess_1_forged_line outcome=done task=chat provider=openai model=gpt-5.5 key=user ' +
        'requests=4 agent_requests=3 tool_requests=1 input=10500 cached=4000 output=900 ' +
        'reasoning=300 web_search=2 ms=4321',
    );
  });

  it('작업 요청은 task 에 종류가 남고, 본문은 들어가지 않는다', () => {
    const line = usageLogLine({
      session: 's',
      outcome: 'error',
      task: 'cover_letter',
      provider: 'openai',
      model: 'gpt-5.5',
      keySource: 'operator',
      agent: emptyTally(),
      tools,
      webSearches: 0,
      ms: 10,
    });
    expect(line).toContain(' task=cover_letter ');
    expect(line).toContain(' outcome=error ');
  });
});

describe('usage: Anthropic Messages', () => {
  it('본문 없이 끝났거나 usage 가 이상해도 요청은 세고 이상한 값은 0 으로 본다', () => {
    const t = emptyTally();
    addAnthropicUsage(t, undefined);
    addAnthropicUsage(t, { input_tokens: -5, output_tokens: 'x', cache_read_input_tokens: null });
    expect(t).toEqual({ requests: 2, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0 });
  });

  it('iterations 에 시도가 없으면(압축 항목만) 위쪽 usage 를 쓴다', () => {
    const t = emptyTally();
    addAnthropicUsage(t, { input_tokens: 9, output_tokens: 4, iterations: [{ type: 'compaction', input_tokens: 999, output_tokens: 999 }] });
    expect(t).toMatchObject({ inputTokens: 9, outputTokens: 4 });
  });
});
