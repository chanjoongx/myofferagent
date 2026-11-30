import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/* 작업 요청이 채팅과 같은 관문(접근 판정 · 형식 · 속도 제한)을 지나고, 직행 작업 · 구인 검색 작업이
 * 정해진 이벤트를 내는지 고정합니다. 모델은 부르지 않습니다(runTask · Runner 를 모의로 바꿔 끼움). */

vi.mock('server-only', () => ({}));
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: vi.fn(async () => false) }));
vi.mock('@/lib/agents/pipelines/run-task', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agents/pipelines/run-task')>()),
  runTask: vi.fn(),
}));
vi.mock('@/lib/agents/runner', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agents/runner')>()),
  getRunner: vi.fn(),
}));

import { POST } from './route';
import { runTask } from '@/lib/agents/pipelines/run-task';
import { getRunner } from '@/lib/agents/runner';
import { TaskError } from '@/lib/tasks/errors';
import type { AgentStreamEvent } from '@/lib/types';
import { anthropicSse } from '@/lib/agents/anthropic-wire.testutil';

/* 모양만 맞춘 가짜 방문자 키(실제 키 아님, 어디에도 요청이 나가지 않음) */
const FAKE_KEY = 'sk-test-' + 'x'.repeat(32);

function post(body: unknown): Request {
  return new Request('https://myofferagent.com/api/agent', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function events(res: Response): Promise<AgentStreamEvent[]> {
  const text = await res.text();
  return text
    .split('\n\n')
    .filter((b) => b.startsWith('data: '))
    .map((b) => JSON.parse(b.slice(6)) as AgentStreamEvent);
}

const resumeDoc = { basics: { name: 'Kim' }, experience: [{ id: 'e1', company: 'Acme', title: 'Intern', bullets: ['Built the API'] }] };

let logs: string[] = [];
beforeEach(() => {
  vi.clearAllMocks();
  logs = [];
  vi.stubEnv('AGENT_ACCESS', 'closed');
  vi.stubEnv('AGENT_BYOK', '');
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('POST /api/agent: 작업 요청', () => {
  it('운영자 키가 닫혀 있으면 작업도 모델 전에 막힌다(우회 길 없음)', async () => {
    const res = await POST(post({ task: { kind: 'ats_check' }, resumeDoc }));
    expect(res.status).toBe(503);
    expect(await events(res)).toEqual([{ type: 'error', message: 'AGENT_CLOSED' }]);
    expect(runTask).not.toHaveBeenCalled();
  });

  it('모양이 틀린 작업은 400 TASK_INVALID', async () => {
    const res = await POST(post({ task: { kind: 'rm -rf' }, apiKey: FAKE_KEY }));
    expect(res.status).toBe(400);
    expect(await events(res)).toEqual([{ type: 'error', message: 'TASK_INVALID' }]);
  });

  it('작업이 없으면 지금처럼 messages 가 있어야 한다', async () => {
    const res = await POST(post({ apiKey: FAKE_KEY }));
    expect(res.status).toBe(400);
    expect(await events(res)).toEqual([{ type: 'error', message: 'messages must be an array' }]);
  });

  it('직행 작업: agent → 단계 → done(사슬 없음 · 카드 · 사용량), 로그에 task=', async () => {
    vi.mocked(runTask).mockImplementationOnce(async (task, ctx, emit) => {
      expect(task).toEqual({ kind: 'match', posting: { text: 'x'.repeat(100) } });
      expect(ctx.llm?.keySource).toBe('user');
      emit({ type: 'tool_start', tool: 'match_posting' });
      emit({ type: 'tool_end', tool: 'match_posting' });
      emit({ type: 'delta', text: 'Good fit.' });
      return { agentName: 'Match Strategy', output: 'Good fit.', structured: [], resumeTouched: false };
    });

    const res = await POST(
      post({ task: { kind: 'match', posting: { text: 'x'.repeat(100) } }, messages: [], resumeDoc, apiKey: FAKE_KEY, language: 'en' }),
    );
    const ev = await events(res);

    expect(ev.map((e) => e.type)).toEqual(['agent', 'tool_start', 'tool_end', 'delta', 'done']);
    expect(ev[0]).toEqual({ type: 'agent', name: 'Match Strategy' });
    const done = ev[4] as Extract<AgentStreamEvent, { type: 'done' }>;
    expect(done.payload).toMatchObject({ output: 'Good fit.', activeAgent: 'Match Strategy', completedAgents: ['Match Strategy'] });
    expect(done.payload).not.toHaveProperty('lastResponseId');
    expect(done.payload).not.toHaveProperty('resumeDoc');
    expect(done.payload.usage).toBeDefined();
    expect(getRunner).not.toHaveBeenCalled();

    const usageLine = logs.find((l) => l.startsWith('[usage]'))!;
    expect(usageLine).toContain('task=match');
    expect(usageLine).toContain('outcome=done');
    expect(logs.join('\n')).not.toContain(FAKE_KEY);
  });

  it('직행 작업 오류: 카드를 먼저 살리고 코드를 message 로', async () => {
    vi.mocked(runTask).mockImplementationOnce(async (_task, ctx, emit) => {
      emit({ type: 'tool_start', tool: 'fetch_posting' });
      emit({ type: 'tool_end', tool: 'fetch_posting' });
      ctx.emitted.posting = {
        company: 'Acme',
        title: 'SWE',
        location: '',
        url: 'https://acme.com/jobs/1',
        datePosted: '',
        validThrough: '',
        freshness: 'unknown',
        source: 'html',
        text: 'body',
      };
      throw new TaskError('POSTING_UNREADABLE', 'test');
    });

    const res = await POST(post({ task: { kind: 'match', posting: { url: 'https://acme.com/jobs/1' } }, resumeDoc, apiKey: FAKE_KEY }));
    const ev = await events(res);

    /* 모델이 한 번도 답하지 않았으므로(가짜 키) 서버가 읽어 온 공고 본문은 돌려주지 않습니다 */
    expect(ev.map((e) => e.type)).toEqual(['agent', 'tool_start', 'tool_end', 'error']);
    expect(ev[3]).toEqual({ type: 'error', message: 'POSTING_UNREADABLE' });
    expect(logs.find((l) => l.startsWith('[usage]'))).toContain('outcome=error');
  });

  it('직행 작업 오류: 모델이 답한 뒤라면 읽어 온 공고 카드를 살린다', async () => {
    vi.mocked(runTask).mockImplementationOnce(async (_task, ctx) => {
      ctx.emitted.posting = {
        company: 'Acme',
        title: 'SWE',
        location: '',
        url: 'https://acme.com/jobs/1',
        datePosted: '',
        validThrough: '',
        freshness: 'unknown',
        source: 'html',
        text: 'body',
      };
      ctx.toolUsage.requests += 1;
      throw Object.assign(new Error('cut'), { status: 200, code: 'length' });
    });

    const res = await POST(post({ task: { kind: 'match', posting: { url: 'https://acme.com/jobs/1' } }, resumeDoc, apiKey: FAKE_KEY }));
    const ev = await events(res);

    expect(ev.map((e) => e.type)).toEqual(['agent', 'structured', 'error']);
    expect(ev[1]).toMatchObject({ type: 'structured', data: [{ type: 'posting' }] });
    // 출력 한도에 걸린 실행은 일반 오류 문구 대신 전용 코드를 받습니다
    expect(ev[2]).toEqual({ type: 'error', message: 'OUTPUT_LIMIT' });
  });

  it('구인 검색 작업: 조립한 메시지로 Job Scout 에서 시작하고 예전 사슬에 붙이지 않는다', async () => {
    const run = vi.fn(async () => ({
      async *[Symbol.asyncIterator]() {
        /* 이벤트 없음 */
      },
      completed: Promise.resolve(),
      finalOutput: 'Here are the roles.',
      currentAgent: { name: 'Job Scout' },
      lastResponseId: 'resp_new',
      state: { usage: { requests: 1, inputTokens: 10, outputTokens: 5 } },
    }));
    vi.mocked(getRunner).mockReturnValue({ run } as unknown as ReturnType<typeof getRunner>);

    const res = await POST(
      post({
        task: { kind: 'job_search', filters: { role: 'Backend Engineer', level: 'intern', locations: ['Seattle, WA'], workMode: 'any', needsSponsorship: true } },
        lastResponseId: 'resp_old',
        activeAgentName: 'Resume Builder',
        resumeText: 'R'.repeat(200),
        resumeDoc,
        apiKey: FAKE_KEY,
      }),
    );
    const ev = await events(res);

    const [agent, items, opts] = run.mock.calls[0] as unknown as [{ name: string }, Array<{ role: string; content: string }>, Record<string, unknown>];
    expect(agent.name).toBe('Job Scout');
    expect(items).toHaveLength(1);
    expect(items[0].content).toContain('- Role: Backend Engineer');
    expect(items[0].content).not.toContain('RESUME_TEXT');
    expect(opts).not.toHaveProperty('previousResponseId');
    expect(ev[0]).toEqual({ type: 'agent', name: 'Job Scout' });
    const done = ev.at(-1) as Extract<AgentStreamEvent, { type: 'done' }>;
    expect(done.payload).toMatchObject({ output: 'Here are the roles.', lastResponseId: 'resp_new' });
    expect(logs.find((l) => l.startsWith('[usage]'))).toContain('task=job_search');
  });

  it('작업 없는 채팅은 그대로 task=chat 으로 기록하고 사슬을 잇는다', async () => {
    const run = vi.fn(async () => ({
      async *[Symbol.asyncIterator]() {},
      completed: Promise.resolve(),
      finalOutput: 'hi',
      currentAgent: { name: 'Triage Agent' },
      lastResponseId: 'resp_2',
      state: { usage: undefined },
    }));
    vi.mocked(getRunner).mockReturnValue({ run } as unknown as ReturnType<typeof getRunner>);

    const res = await POST(post({ messages: [{ role: 'user', content: 'hello' }], lastResponseId: 'resp_1', apiKey: FAKE_KEY }));
    await events(res);

    const opts = (run.mock.calls[0] as unknown as [unknown, unknown, Record<string, unknown>])[2];
    expect(opts.previousResponseId).toBe('resp_1');
    expect(logs.find((l) => l.startsWith('[usage]'))).toContain('task=chat');
  });
});

/* ────────────────────────────────────────────
   방문자 Anthropic · Google 키 (가짜 fetch 만, 실제 요청 없음)
   ──────────────────────────────────────────── */

const ANT_KEY = 'sk-ant-api03-' + 'q'.repeat(40);
const GOO_KEY = 'AIza' + 'q'.repeat(35);

const atsJson = JSON.stringify({
  keywordOptimization: { score: 18, matched: ['API'], missing: ['Kubernetes'] },
  grammar: { score: 9, errors: [] },
});

/** route.test 의 runTask 모의를 이번 한 번만 실제 파이프라인으로 돌립니다 */
async function useRealRunTaskOnce() {
  const actual = await vi.importActual<typeof import('@/lib/agents/pipelines/run-task')>('@/lib/agents/pipelines/run-task');
  vi.mocked(runTask).mockImplementationOnce((...args) => actual.runTask(...args));
}

describe('POST /api/agent: Anthropic · Google 방문자 키', () => {
  let fetchMock: ReturnType<typeof vi.fn<(url: string, init: RequestInit) => Promise<Response>>>;
  beforeEach(() => {
    fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  for (const [name, key] of [
    ['anthropic', ANT_KEY],
    ['google', GOO_KEY],
  ] as const) {
    it(`${name} 키로 자유 채팅 · 공고 검색은 모델 전에 400 KEY_TASKS_ONLY, 밖으로 요청 0번`, async () => {
      const chat = await POST(post({ messages: [{ role: 'user', content: 'hello' }], apiKey: key }));
      expect(chat.status).toBe(400);
      expect(await events(chat)).toEqual([{ type: 'error', message: 'KEY_TASKS_ONLY' }]);

      const search = await POST(
        post({
          task: { kind: 'job_search', filters: { role: 'Backend Engineer', level: 'intern', locations: [], workMode: 'any', needsSponsorship: false } },
          resumeDoc,
          apiKey: key,
        }),
      );
      expect(search.status).toBe(400);
      expect(await events(search)).toEqual([{ type: 'error', message: 'KEY_TASKS_ONLY' }]);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(getRunner).not.toHaveBeenCalled();
      expect(runTask).not.toHaveBeenCalled();
      expect(logs.find((l) => l.startsWith('[usage]'))).toBeUndefined();
    });
  }

  it('OpenAI 키의 채팅은 그대로 에이전트 루프로 간다(거절 없음)', async () => {
    const run = vi.fn(async () => ({
      async *[Symbol.asyncIterator]() {},
      completed: Promise.resolve(),
      finalOutput: 'hi',
      currentAgent: { name: 'Triage Agent' },
      lastResponseId: 'resp_9',
      state: { usage: undefined },
    }));
    vi.mocked(getRunner).mockReturnValue({ run } as unknown as ReturnType<typeof getRunner>);
    const res = await POST(post({ messages: [{ role: 'user', content: 'hello' }], apiKey: FAKE_KEY }));
    expect(res.status).toBe(200);
    await events(res);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('anthropic 키의 직행 작업은 Anthropic Messages API 로 가고 로그에 provider · model 이 맞게 찍힌다', async () => {
    await useRealRunTaskOnce();
    fetchMock.mockResolvedValueOnce(
      anthropicSse({
        id: 'msg_r',
        type: 'message',
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: atsJson }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: { input_tokens: 120, output_tokens: 60 },
      }),
    );

    const res = await POST(post({ task: { kind: 'ats_check' }, resumeDoc, apiKey: ANT_KEY, language: 'en' }));
    const ev = await events(res);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer ${ANT_KEY}`);
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'claude-opus-5-5', output_config: { effort: 'medium' } });

    const done = ev.at(-1) as Extract<AgentStreamEvent, { type: 'done' }>;
    expect(done.type).toBe('done');
    expect(done.payload.structuredData.some((s) => s?.type === 'ats_analysis')).toBe(true);
    expect(done.payload.usage).toMatchObject({ requests: 1, inputTokens: 120, outputTokens: 60 });

    const usageLine = logs.find((l) => l.startsWith('[usage]'))!;
    expect(usageLine).toContain('provider=anthropic');
    expect(usageLine).toContain('model=claude-opus-5-5');
    expect(usageLine).toContain('key=user');
    expect(usageLine).toContain('task=ats_check');
    expect(logs.join('\n')).not.toContain(ANT_KEY);
  });

  it('google 키의 직행 작업은 Gemini 의 OpenAI 호환 주소로 가고 로그에 provider · model 이 맞게 찍힌다', async () => {
    await useRealRunTaskOnce();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: atsJson } }], usage: { prompt_tokens: 80, completion_tokens: 40 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const res = await POST(post({ task: { kind: 'ats_check' }, resumeDoc, apiKey: GOO_KEY, language: 'en' }));
    const ev = await events(res);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${GOO_KEY}`);
    expect(JSON.parse(String(init.body))).toMatchObject({ model: 'gemini-4-hydrogen', reasoning_effort: 'low' });
    expect(ev.at(-1)?.type).toBe('done');

    const usageLine = logs.find((l) => l.startsWith('[usage]'))!;
    expect(usageLine).toContain('provider=google');
    expect(usageLine).toContain('model=gemini-4-hydrogen');
    expect(logs.join('\n')).not.toContain(GOO_KEY);
  });

  it('가짜 키 거절(실측 응답 모양)은 두 공급자 모두 KEY_REJECTED 로 알린다', async () => {
    await useRealRunTaskOnce();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' }, request_id: 'req_1' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const ant = await events(await POST(post({ task: { kind: 'ats_check' }, resumeDoc, apiKey: ANT_KEY })));
    expect(ant.at(-1)).toEqual({ type: 'error', message: 'KEY_REJECTED' });

    await useRealRunTaskOnce();
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify([{ error: { code: 400, message: 'Please pass a valid API key', status: 'INVALID_ARGUMENT' } }]), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const goo = await events(await POST(post({ task: { kind: 'ats_check' }, resumeDoc, apiKey: GOO_KEY })));
    expect(goo.at(-1)).toEqual({ type: 'error', message: 'KEY_REJECTED' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(logs.join('\n')).not.toMatch(/sk-ant-api03-q|AIzaqqq/);
  });
});
