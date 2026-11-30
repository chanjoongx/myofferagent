import { beforeEach, describe, expect, it, vi } from 'vitest';

/* 직행 작업 분배기의 순서와 멈춤을 고정합니다. 파이프라인 자체는 모의로 바꿔 끼우고,
 * 공고 읽기는 모의 fetch 로 진짜 경로를 탑니다(외부 요청 없음). */

vi.mock('server-only', () => ({}));
vi.mock('./import-resume', () => ({ importResume: vi.fn() }));
vi.mock('./ats', () => ({ analyzeResume: vi.fn() }));
vi.mock('./match', () => ({ matchPosting: vi.fn() }));
vi.mock('./cover-letter', () => ({ writeCoverLetter: vi.fn() }));
vi.mock('./bullets', () => ({ improveEntryBullets: vi.fn(), draftEntryBullets: vi.fn() }));

import { runTask, taskAgentName } from './run-task';
import { importResume } from './import-resume';
import { analyzeResume } from './ats';
import { matchPosting } from './match';
import { writeCoverLetter } from './cover-letter';
import { improveEntryBullets } from './bullets';
import { createContext } from '../context';
import { AGENT_NAMES } from '../constants';
import { TaskError } from '@/lib/tasks/errors';
import { coerceResume } from '@/lib/resume/schema';
import type { AgentStreamEvent, CoverLetter, MatchAnalysis } from '@/lib/types';

const filled = () =>
  coerceResume({ basics: { name: 'Kim' }, experience: [{ id: 'e1', company: 'Acme', title: 'Intern', bullets: ['Built the API'] }] });

const LONG = 'You will build and operate payment APIs used by millions of customers across the United States. '.repeat(5);
const pageFetch = vi.fn(async () =>
  new Response(`<title>SWE at Acme</title><p>${LONG}</p>`, { status: 200, headers: { 'content-type': 'text/html' } }),
) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

function recorder() {
  const events: AgentStreamEvent[] = [];
  return { events, emit: (e: AgentStreamEvent) => events.push(e) };
}
const tags = (events: AgentStreamEvent[]) =>
  events.map((e) => (e.type === 'tool_start' || e.type === 'tool_end' ? `${e.type}:${e.tool}` : e.type === 'delta' ? `delta:${e.text}` : e.type));

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'resolved';
  } catch (e) {
    return e instanceof TaskError ? e.code : `other:${(e as Error).message}`;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('runTask', () => {
  it('작업마다 보이는 에이전트', () => {
    expect(taskAgentName('import_resume')).toBe(AGENT_NAMES.ANALYZER);
    expect(taskAgentName('ats_check')).toBe(AGENT_NAMES.ANALYZER);
    expect(taskAgentName('match')).toBe(AGENT_NAMES.MATCH);
    expect(taskAgentName('cover_letter')).toBe(AGENT_NAMES.WRITER);
    expect(taskAgentName('improve_bullets')).toBe(AGENT_NAMES.BUILDER);
    expect(taskAgentName('draft_bullets')).toBe(AGENT_NAMES.BUILDER);
  });

  it('이력서가 비면 모델 · 공고 읽기 전에 RESUME_REQUIRED', async () => {
    const { events, emit } = recorder();
    const ctx = createContext({});
    expect(await codeOf(runTask({ kind: 'ats_check' }, ctx, emit))).toBe('RESUME_REQUIRED');
    expect(
      await codeOf(runTask({ kind: 'match', posting: { url: 'https://acme.com/jobs/1' } }, ctx, emit, { fetch: pageFetch })),
    ).toBe('RESUME_REQUIRED');
    expect(
      await codeOf(runTask({ kind: 'cover_letter', posting: { text: LONG }, tone: 'concise', length: 'standard' }, ctx, emit)),
    ).toBe('RESUME_REQUIRED');
    expect(await codeOf(runTask({ kind: 'import_resume' }, ctx, emit, { resumeText: '   ' }))).toBe('RESUME_REQUIRED');
    expect(events).toEqual([]);
    expect(pageFetch).not.toHaveBeenCalled();
    expect(analyzeResume).not.toHaveBeenCalled();
    expect(importResume).not.toHaveBeenCalled();
  });

  it('match(주소): 공고 읽기 → 매칭 → 요약 조각 순서, 공고 카드를 남긴다', async () => {
    vi.mocked(matchPosting).mockResolvedValueOnce({ summary: 'Good fit.' } as MatchAnalysis);
    const { events, emit } = recorder();
    const ctx = createContext({ resume: filled() });

    const out = await runTask({ kind: 'match', posting: { url: 'https://acme.com/jobs/1' } }, ctx, emit, { fetch: pageFetch });

    expect(tags(events)).toEqual([
      'tool_start:fetch_posting',
      'tool_end:fetch_posting',
      'tool_start:match_posting',
      'tool_end:match_posting',
      'delta:Good fit.',
    ]);
    expect(out).toMatchObject({ agentName: AGENT_NAMES.MATCH, output: 'Good fit.', resumeTouched: false });
    expect(ctx.emitted.posting).toMatchObject({ source: 'html', title: 'SWE at Acme' });
    expect(out.structured.map((s) => s?.type)).toContain('posting');
    expect(vi.mocked(matchPosting).mock.calls[0][1].text).toContain('payment APIs');
  });

  it('match(붙여넣기): 읽기 단계 없이, 공고 카드도 없이', async () => {
    vi.mocked(matchPosting).mockResolvedValueOnce({} as MatchAnalysis);
    const { events, emit } = recorder();
    const ctx = createContext({ resume: filled() });

    await runTask({ kind: 'match', posting: { text: LONG, company: 'Acme' } }, ctx, emit, { fetch: pageFetch });

    expect(tags(events)).toEqual(['tool_start:match_posting', 'tool_end:match_posting']);
    expect(ctx.emitted.posting).toBeNull();
    expect(pageFetch).not.toHaveBeenCalled();
  });

  it('읽지 않는 호스트면 진행 표시를 닫고 코드로 멈춘다(매칭은 부르지 않음)', async () => {
    const { events, emit } = recorder();
    const ctx = createContext({ resume: filled() });
    expect(
      await codeOf(runTask({ kind: 'match', posting: { url: 'https://www.linkedin.com/jobs/view/1' } }, ctx, emit, { fetch: pageFetch })),
    ).toBe('POSTING_BLOCKED_HOST');
    expect(tags(events)).toEqual(['tool_start:fetch_posting', 'tool_end:fetch_posting']);
    expect(matchPosting).not.toHaveBeenCalled();
  });

  it('import_resume: 가져온 뒤 ATS 가 실패해도 이력서는 돌려준다', async () => {
    vi.mocked(importResume).mockImplementationOnce(async (ctx) => {
      ctx.resume = filled();
      ctx.resumeTouched = true;
      return { name: 'Kim', education: 0, experience: 1, projects: 0, skillCount: 0 };
    });
    vi.mocked(analyzeResume).mockRejectedValueOnce(new Error('model 500'));
    const { events, emit } = recorder();
    const ctx = createContext({});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const out = await runTask({ kind: 'import_resume' }, ctx, emit, { resumeText: 'Kim\nSoftware Engineer\n...' });

    expect(out.resumeTouched).toBe(true);
    expect(tags(events)).toEqual([
      'tool_start:import_resume_text',
      'tool_end:import_resume_text',
      'tool_start:analyze_ats',
      'tool_end:analyze_ats',
    ]);
    expect(vi.mocked(importResume).mock.calls[0][1]).toEqual({ text: 'Kim\nSoftware Engineer\n...' });
    warn.mockRestore();
  });

  it('import_resume: 모델이 빈 문서를 내면 기존 이력서를 지우지 않고 IMPORT_EMPTY 로 멈춘다', async () => {
    vi.mocked(importResume).mockImplementationOnce(async (ctx) => {
      ctx.resume = coerceResume({});
      ctx.resumeTouched = true;
      return { name: null, education: 0, experience: 0, projects: 0, skillCount: 0 };
    });
    const { emit } = recorder();
    const existing = filled();
    const ctx = createContext({ resume: existing });

    expect(await codeOf(runTask({ kind: 'import_resume' }, ctx, emit, { resumeText: 'meeting notes, not a resume' }))).toBe('IMPORT_EMPTY');
    expect(ctx.resume).toBe(existing);
    expect(ctx.resumeTouched).toBe(false);
    expect(analyzeResume).not.toHaveBeenCalled();
  });

  it('import_resume: 사용자가 취소했으면 ATS 실패를 삼키지 않는다', async () => {
    vi.mocked(importResume).mockImplementationOnce(async (ctx) => {
      ctx.resume = filled();
      ctx.resumeTouched = true;
      return { name: 'Kim', education: 0, experience: 1, projects: 0, skillCount: 0 };
    });
    const abort = new AbortController();
    vi.mocked(analyzeResume).mockImplementationOnce(async () => {
      abort.abort();
      throw new DOMException('aborted', 'AbortError');
    });
    const ctx = createContext({ signal: abort.signal });
    await expect(runTask({ kind: 'import_resume' }, ctx, () => {}, { resumeText: 'x'.repeat(100) })).rejects.toThrow('aborted');
  });

  it('cover_letter: 편지 조각이 진행 표시 안에서 흐르고, 말풍선 본문은 편지', async () => {
    vi.mocked(writeCoverLetter).mockImplementationOnce(async (_ctx, input, onDelta) => {
      expect(input).toMatchObject({ tone: 'formal', length: 'short' });
      onDelta('Dear ');
      onDelta('team,');
      return { body: 'Dear team,' } as CoverLetter;
    });
    const { events, emit } = recorder();
    const ctx = createContext({ resume: filled() });

    const out = await runTask({ kind: 'cover_letter', posting: { text: LONG }, tone: 'formal', length: 'short' }, ctx, emit);

    expect(tags(events)).toEqual([
      'tool_start:write_cover_letter',
      'delta:Dear ',
      'delta:team,',
      'tool_end:write_cover_letter',
    ]);
    expect(out).toMatchObject({ agentName: AGENT_NAMES.WRITER, output: 'Dear team,' });
  });

  it('불릿 작업: 항목이 없으면 코드가 그대로 올라오고 진행 표시는 닫힌다', async () => {
    vi.mocked(improveEntryBullets).mockRejectedValueOnce(new TaskError('ENTRY_NOT_FOUND'));
    const { events, emit } = recorder();
    const ctx = createContext({ resume: filled() });
    expect(await codeOf(runTask({ kind: 'improve_bullets', section: 'experience', id: 'zz' }, ctx, emit))).toBe('ENTRY_NOT_FOUND');
    expect(tags(events)).toEqual(['tool_start:improve_bullets', 'tool_end:improve_bullets']);
    expect(vi.mocked(improveEntryBullets).mock.calls[0][1]).toEqual({ section: 'experience', id: 'zz' });
  });
});
