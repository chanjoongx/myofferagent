import 'server-only';

/**
 * 직행 작업 분배기
 * ------------------------------------------------------------------
 * 화면이 작업을 명시해 보내면(`body.task`) 모델에게 길을 묻지 않고 정해진 순서로 돕니다:
 * (필요하면) 공고 읽기 → 파이프라인 → 카드. 자유 채팅으로 "이력서 분석" 을 하면 gpt-5.5 호출이
 * 4~5번(Triage · Analyzer 턴 · 도구 · 서술) 줄줄이 붙었는데, 여기서는 작업마다 1~2번입니다.
 *
 * 화면의 진행 표시는 채팅과 같은 이벤트(`agent` · `tool_start` · `tool_end` · `delta`)로 갑니다.
 * 카드는 `ctx.emitted` 에 쌓이고 route 가 done(정상) 또는 structured(오류) 로 보냅니다.
 *
 * 구인 검색(`job_search`)은 여기로 오지 않습니다: 유료 웹 검색을 여러 번 고르는 일이라 에이전트
 * 루프(Job Scout)가 맡습니다(route.ts).
 */

import type { AgentStreamEvent, ResolvedPosting, StructuredData, TaskKind, TaskRequest, PostingInput } from '@/lib/types';
import { isEmptyResume } from '@/lib/resume/schema';
import { TaskError } from '@/lib/tasks/errors';
import { resolvePosting } from '@/lib/postings';
import { AGENT_NAMES } from '../constants';
import { collectStructured, type AppContext } from '../context';
import { importResume } from './import-resume';
import { analyzeResume } from './ats';
import { matchPosting } from './match';
import { writeCoverLetter } from './cover-letter';
import { draftEntryBullets, improveEntryBullets } from './bullets';

export type DirectTask = Exclude<TaskRequest, { kind: 'job_search' }>;

export interface TaskOutcome {
  agentName: string;
  /** 말풍선 본문. 커버레터는 편지, 매칭은 요약, 나머지는 빈 문자열(카드가 답입니다) */
  output: string;
  structured: StructuredData[];
  resumeTouched: boolean;
}

export interface RunTaskOptions {
  /** import_resume 의 원문(route 가 길이를 검사하고 자른 값) */
  resumeText?: string | null;
  /** 테스트용: 공고 읽기의 fetch · 시각 */
  fetch?: typeof fetch;
  now?: Date;
}

type Emit = (e: AgentStreamEvent) => void;

/** 작업마다 화면에 보이는 에이전트. 사이드바의 완료 표시와 말풍선의 이름이 이것을 씁니다 */
export function taskAgentName(kind: TaskKind): string {
  switch (kind) {
    case 'import_resume':
    case 'ats_check':
      return AGENT_NAMES.ANALYZER;
    case 'match':
      return AGENT_NAMES.MATCH;
    case 'cover_letter':
      return AGENT_NAMES.WRITER;
    case 'improve_bullets':
    case 'draft_bullets':
      return AGENT_NAMES.BUILDER;
    case 'job_search':
      return AGENT_NAMES.SCOUT;
  }
}

/** 단계 하나를 tool_start · tool_end 로 감싼다. 실패해도 tool_end 를 보내 화면의 진행 표시를 닫습니다 */
async function step<T>(emit: Emit, tool: string, fn: () => Promise<T>): Promise<T> {
  emit({ type: 'tool_start', tool });
  try {
    return await fn();
  } finally {
    emit({ type: 'tool_end', tool });
  }
}

function requireResume(ctx: AppContext): void {
  if (isEmptyResume(ctx.resume)) throw new TaskError('RESUME_REQUIRED');
}

/**
 * 공고를 정리한다. 주소에서 읽을 때만 `fetch_posting` 단계를 보이고 공고 카드를 남깁니다
 * (화면이 본문을 들고 있다가 다음 작업에 `text` 로 되돌려 보내 같은 주소를 다시 읽지 않게).
 */
async function postingFor(
  input: PostingInput,
  ctx: AppContext,
  emit: Emit,
  opts: RunTaskOptions,
): Promise<ResolvedPosting> {
  const willFetch = (input.text?.trim().length ?? 0) < 80 && !!input.url?.trim();
  const read = () => resolvePosting(input, { signal: ctx.signal, fetch: opts.fetch, now: opts.now });
  const posting = willFetch ? await step(emit, 'fetch_posting', read) : await read();
  if (posting.source !== 'pasted') ctx.emitted.posting = posting;
  return posting;
}

export async function runTask(task: DirectTask, ctx: AppContext, emit: Emit, opts: RunTaskOptions = {}): Promise<TaskOutcome> {
  const agentName = taskAgentName(task.kind);
  let output = '';

  switch (task.kind) {
    case 'import_resume': {
      const text = opts.resumeText?.trim() ?? '';
      if (!text) throw new TaskError('RESUME_REQUIRED', 'no resume text');
      /* 이력서가 아닌 글(다른 문서 · 글자 없는 스캔본)을 올리면 모델이 빈 문서를 냅니다. 그대로 돌려주면
       * 화면이 이미 있던 이력서를 빈 문서로 바꾸므로, 덮어쓰기 전의 문서로 되돌리고 멈춥니다. */
      const before = ctx.resume;
      const beforeTouched = ctx.resumeTouched;
      await step(emit, 'import_resume_text', () => importResume(ctx, { text }));
      if (isEmptyResume(ctx.resume)) {
        ctx.resume = before;
        ctx.resumeTouched = beforeTouched;
        throw new TaskError('IMPORT_EMPTY');
      }
      /* 가져오기가 끝나면 ATS 를 이어서 돌립니다(한 요청에 모델 호출 2번). ATS 가 실패해도 가져온
       * 이력서는 돌려줍니다: 사용자는 다시 올리지 않고 점검만 다시 누르면 됩니다. */
      try {
        await step(emit, 'analyze_ats', () => analyzeResume(ctx));
      } catch (err) {
        if (ctx.signal?.aborted) throw err;
        const name = err instanceof Error ? err.name : 'Error';
        console.warn(`[task] import_resume 뒤 ATS 실패(이력서는 돌려줌): ${name}`);
      }
      break;
    }

    case 'ats_check': {
      requireResume(ctx);
      const posting = task.posting ? await postingFor(task.posting, ctx, emit, opts) : undefined;
      await step(emit, 'analyze_ats', () => analyzeResume(ctx, { posting }));
      break;
    }

    case 'match': {
      // 이력서부터 봅니다: 없으면 공고를 읽는 비용(외부 요청)도 들일 까닭이 없습니다
      requireResume(ctx);
      const posting = await postingFor(task.posting, ctx, emit, opts);
      const match = await step(emit, 'match_posting', () => matchPosting(ctx, posting));
      if (match.summary) {
        output = match.summary;
        emit({ type: 'delta', text: match.summary });
      }
      break;
    }

    case 'cover_letter': {
      requireResume(ctx);
      const posting = await postingFor(task.posting, ctx, emit, opts);
      const letter = await step(emit, 'write_cover_letter', () =>
        writeCoverLetter(ctx, { posting, tone: task.tone, length: task.length }, (text) => emit({ type: 'delta', text })),
      );
      output = letter.body;
      break;
    }

    case 'improve_bullets':
      await step(emit, 'improve_bullets', () => improveEntryBullets(ctx, { section: task.section, id: task.id }));
      break;

    case 'draft_bullets':
      await step(emit, 'draft_bullets', () =>
        draftEntryBullets(ctx, { section: task.section, id: task.id, notes: task.notes }),
      );
      break;
  }

  return { agentName, output, structured: collectStructured(ctx), resumeTouched: ctx.resumeTouched };
}
