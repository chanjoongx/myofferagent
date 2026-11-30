/**
 * 다음 행동 칩 · 진행 단계 값
 * ------------------------------------------------------------------
 * 답이 끝난 뒤 사용자가 무엇을 칠지 고민하지 않게, 마지막 카드를 보고 다음에 할 일을 버튼으로 냅니다.
 * 모델에게 묻지 않고 카드 종류 · 이력서 상태 · 공고 보유 여부만으로 정하는 순수 함수입니다
 * (같은 화면이면 늘 같은 칩이 나와야 사용자가 배웁니다).
 */

import { scoreRules } from '@/lib/resume/ats';
import { locateBullet } from '@/lib/resume/locate';
import { completeness, isEmptyResume, type ResumeDocument } from '@/lib/resume/schema';
import type {
  JobSearchFilters,
  LetterLength,
  LetterTone,
  PostingInput,
  ResolvedPosting,
  StructuredData,
  TaskRequest,
} from '@/lib/types';
import type { TimelineMessage } from './types';

export type PostingMode = 'match' | 'ats' | 'cover';

export type NextStepAction =
  | { type: 'task'; task: TaskRequest }
  | { type: 'search'; filters?: JobSearchFilters }
  | { type: 'posting'; mode: PostingMode };

export interface NextStep {
  /** 화면 키 겸 i18n 키 꼬리 (`next.<id>`) */
  id: string;
  action: NextStepAction;
  /** AI 가 잠겨 있어 누를 수 없음 */
  locked: boolean;
}

/** 서버가 읽어 둔 공고를 다음 작업 입력으로. 본문(`text`)을 실어 같은 주소를 다시 읽지 않게 합니다 */
export function postingInputFrom(p: ResolvedPosting): PostingInput {
  return {
    text: p.text,
    ...(p.company ? { company: p.company } : {}),
    ...(p.title ? { role: p.title } : {}),
    ...(p.url ? { url: p.url } : {}),
    // 지역 · 날짜도 되돌려 보냅니다. 서버가 같은 주소를 다시 읽지 않고도 다음 카드에 신선도를 다시 계산해 붙입니다
    ...(p.location ? { location: p.location } : {}),
    ...(p.datePosted ? { datePosted: p.datePosted } : {}),
    ...(p.validThrough ? { validThrough: p.validThrough } : {}),
  };
}

type Card = NonNullable<StructuredData>;
type CardOf<T extends Card['type']> = Extract<Card, { type: T }>;

function cardOf<T extends Card['type']>(cards: readonly StructuredData[] | undefined, type: T): CardOf<T> | undefined {
  return (cards ?? []).find((c): c is CardOf<T> => c?.type === type);
}

/**
 * 한 답의 카드 가운데 다음 행동을 정하는 카드. 공고 요약은 다른 카드와 함께 오는 머리 정보라 마지막 순위입니다.
 * 한 실행에서 공고 목록과 매칭이 함께 오면(Scout → Match) 더 나아간 쪽(매칭)을 봅니다.
 */
const PRIMARY_ORDER: readonly Card['type'][] = [
  'cover_letter',
  'bullet_suggestions',
  'match_analysis',
  'job_results',
  'ats_analysis',
  'posting',
];

export function primaryCard(cards: readonly StructuredData[] | undefined): Card | undefined {
  for (const type of PRIMARY_ORDER) {
    const hit = (cards ?? []).find((c) => c?.type === type);
    if (hit) return hit;
  }
  return undefined;
}

/** 이 답의 카드가 가리키는 공고 입력. 본문을 아는 쪽(메시지에 남긴 입력)을 먼저, 없으면 카드의 주소 */
function postingFor(message: TimelineMessage, summary?: { url?: string; company?: string; title?: string }): PostingInput | null {
  if (message.postingInput) return message.postingInput;
  if (summary?.url) {
    return {
      url: summary.url,
      ...(summary.company ? { company: summary.company } : {}),
      ...(summary.title ? { role: summary.title } : {}),
    };
  }
  return null;
}

export interface NextStepInput {
  /** 마지막 답 (스트리밍 · 오류가 아닌 assistant 메시지) */
  last: TimelineMessage | null;
  doc: ResumeDocument;
  aiLocked: boolean;
  /** 직전 공고 검색 조건 ("검색 조건 바꾸기" 가 이 값으로 양식을 엽니다) */
  lastSearch: JobSearchFilters | null;
  /**
   * 보낼 키가 버튼 작업만 되는가(Anthropic · Google 키, `session/key-access.ts`).
   * 그러면 에이전트 루프가 필요한 칩(공고 검색)은 잠그지 않고 아예 내지 않습니다. 누를 수 없는 칩이 다음 할 일로
   * 남으면 길을 막은 것처럼 보이고, 같은 일을 하는 버튼(레일 · 런처)이 이유와 함께 잠겨 있습니다.
   */
  tasksOnly?: boolean;
}

/** 이 칩이 에이전트 루프(공고 검색)로 가는가 */
function needsLoop(action: NextStepAction): boolean {
  return action.type === 'search' || (action.type === 'task' && action.task.kind === 'job_search');
}

export function nextSteps({ last, doc, aiLocked, lastSearch, tasksOnly = false }: NextStepInput): NextStep[] {
  if (!last || last.role !== 'assistant' || last.streaming || last.isError) return [];
  const card = primaryCard(last.structuredData);
  if (!card) return [];

  const steps: Array<Omit<NextStep, 'locked'>> = [];
  const hasResume = !isEmptyResume(doc);

  switch (card.type) {
    case 'ats_analysis': {
      /* 약한 불릿이 든 첫 항목. 모델이 원문을 조금 바꿔 인용하면 못 찾는데, 그때는 칩을 내지 않습니다
         (엉뚱한 항목을 다듬는 것보다 낫습니다) */
      for (const weak of card.data.sections?.achievementQuality?.weakBullets ?? []) {
        const at = typeof weak === 'string' ? locateBullet(doc, weak) : null;
        if (at) {
          steps.push({ id: 'improveWeak', action: { type: 'task', task: { kind: 'improve_bullets', section: at.section, id: at.id } } });
          break;
        }
      }
      steps.push({ id: 'findJobs', action: { type: 'search' } });
      if (hasResume) steps.push({ id: 'tailor', action: { type: 'posting', mode: 'match' } });
      break;
    }
    case 'job_results':
      steps.push({ id: 'refineSearch', action: { type: 'search', ...(lastSearch ? { filters: lastSearch } : {}) } });
      break;
    case 'match_analysis': {
      const posting = postingFor(last, card.data.posting);
      steps.push(
        posting
          ? { id: 'writeLetter', action: { type: 'task', task: { kind: 'cover_letter', posting, tone: 'concise', length: 'standard' } } }
          : { id: 'writeLetter', action: { type: 'posting', mode: 'cover' } },
      );
      steps.push(
        posting
          ? { id: 'atsPosting', action: { type: 'task', task: { kind: 'ats_check', posting } } }
          : { id: 'atsPosting', action: { type: 'posting', mode: 'ats' } },
      );
      break;
    }
    case 'cover_letter': {
      const posting = postingFor(last, card.data.posting);
      if (!posting) break;
      const tone: LetterTone = card.data.tone ?? 'concise';
      const length: LetterLength = card.data.length ?? 'standard';
      const again = (id: string, next: { tone: LetterTone; length: LetterLength }) =>
        steps.push({ id, action: { type: 'task', task: { kind: 'cover_letter', posting, ...next } } });
      if (length !== 'short') again('shorter', { tone, length: 'short' });
      if (tone !== 'warm') again('warmer', { tone: 'warm', length });
      if (tone !== 'formal') again('formal', { tone: 'formal', length });
      break;
    }
    case 'bullet_suggestions':
      steps.push({ id: 'rescore', action: { type: 'task', task: { kind: 'ats_check' } } });
      break;
    case 'posting': {
      const posting = postingFor(last, card.data) ?? postingInputFrom(card.data);
      steps.push({ id: 'tailor', action: { type: 'task', task: { kind: 'match', posting } } });
      break;
    }
  }

  return steps.filter((s) => !(tasksOnly && needsLoop(s.action))).map((s) => ({ ...s, locked: aiLocked }));
}

/* ────────────────────────────────────────────
   진행 단계 (레일)
   ──────────────────────────────────────────── */

export interface JourneyStats {
  /** 01 이력서: 완성도 % */
  resumePercent: number;
  /** 02 점검: 이번 세션의 마지막 ATS 총점 (없으면 null) */
  atsScore: number | null;
  /** 02 점검: 모델 없이 계산한 규칙 점수 (65점 만점) */
  rulesScore: number;
  /** 03 공고: 이번 세션에 받은 공고 수 */
  jobsCount: number;
  /** 04 지원: 마지막 매칭 점수 (없으면 null) */
  matchScore: number | null;
  /** 04 지원: 커버레터를 받았는가 */
  letterReady: boolean;
}

export function journeyStats(messages: readonly TimelineMessage[], doc: ResumeDocument): JourneyStats {
  let atsScore: number | null = null;
  let matchScore: number | null = null;
  let jobsCount = 0;
  let letterReady = false;
  for (const m of messages) {
    if (m.role !== 'assistant' || !m.structuredData) continue;
    const ats = cardOf(m.structuredData, 'ats_analysis');
    if (ats && typeof ats.data.overallScore === 'number') atsScore = ats.data.overallScore;
    const match = cardOf(m.structuredData, 'match_analysis');
    if (match && typeof match.data.matchScore === 'number') matchScore = match.data.matchScore;
    const jobs = cardOf(m.structuredData, 'job_results');
    if (jobs && Array.isArray(jobs.data)) jobsCount += jobs.data.length;
    if (cardOf(m.structuredData, 'cover_letter')) letterReady = true;
  }

  const rules = scoreRules(doc);
  const rulesScore =
    rules.formatCompatibility.score +
    rules.structuralCompleteness.score +
    rules.achievementQuality.score +
    rules.readability.score;

  return {
    resumePercent: completeness(doc).percent,
    atsScore,
    rulesScore,
    jobsCount,
    matchScore,
    letterReady,
  };
}

/** 단계마다 끝났는가. 지금 단계(모바일 막대에 보이는 것)는 끝나지 않은 첫 단계입니다 */
export function stageDone(stats: JourneyStats): [boolean, boolean, boolean, boolean] {
  return [
    stats.resumePercent >= 80,
    stats.atsScore !== null,
    stats.jobsCount > 0,
    stats.matchScore !== null || stats.letterReady,
  ];
}

export function currentStage(stats: JourneyStats): 1 | 2 | 3 | 4 {
  const done = stageDone(stats);
  const idx = done.findIndex((d) => !d);
  return (idx < 0 ? 4 : idx + 1) as 1 | 2 | 3 | 4;
}
