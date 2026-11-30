/**
 * 작업의 화면용 이름 · 요약 · 진행 문구 · 오류 문구
 * ------------------------------------------------------------------
 * 작업 알약과 완료 한 줄은 사람이 읽는 것이라 화면 언어로 씁니다. 모델에게 가는 영어 한 줄은
 * `digest.ts` 의 `describeTaskForModel` 이 따로 만듭니다(화면 언어가 바뀌어도 모델 입력은 그대로).
 */

import { AGENT_NAMES } from '@/lib/agents/constants';
import { KEY_TASKS_ONLY } from '@/lib/key-shape';
import { entryLabel } from '@/lib/resume/locate';
import type { ResumeDocument } from '@/lib/resume/schema';
import type { PostingInput, StructuredData, TaskKind, TaskRequest } from '@/lib/types';

type Translate = (key: string, params?: Record<string, string>) => string;

/**
 * 작업별로 서버가 내세우는 에이전트. 첫 `agent` 이벤트가 오기 전에도 말풍선 이름표가 맞게 보이도록
 * 미리 씁니다(서버 브리프의 표시 에이전트와 같은 표).
 */
export const TASK_AGENT: Record<TaskKind, string> = {
  import_resume: AGENT_NAMES.ANALYZER,
  ats_check: AGENT_NAMES.ANALYZER,
  job_search: AGENT_NAMES.SCOUT,
  match: AGENT_NAMES.MATCH,
  cover_letter: AGENT_NAMES.WRITER,
  improve_bullets: AGENT_NAMES.BUILDER,
  draft_bullets: AGENT_NAMES.BUILDER,
};

/** 첫 도구 이벤트 전의 진행 문구 */
export const TASK_STATUS: Record<TaskKind, string> = {
  import_resume: 'status.importing',
  ats_check: 'status.analyzing',
  job_search: 'status.searching',
  match: 'status.matching',
  cover_letter: 'status.lettering',
  improve_bullets: 'status.writing',
  draft_bullets: 'status.writing',
};

/** 도구 이름 → 진행 문구. 구체적인 이름을 먼저 봅니다(`match_posting` 은 "search" 를 품지 않지만 순서가 의미를 정합니다) */
export function toolStatusKey(tool: string): string {
  if (tool === 'fetch_posting') return 'status.reading';
  if (tool === 'match_posting' || tool === 'report_match') return 'status.matching';
  if (tool === 'write_cover_letter') return 'status.lettering';
  if (tool.includes('search')) return 'status.searching';
  if (tool.includes('ats')) return 'status.analyzing';
  if (tool.includes('import')) return 'status.importing';
  if (/^(set_|upsert_|remove_|improve_|draft_)/.test(tool)) return 'status.writing';
  return 'status.working';
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** 공고 입력을 사람이 알아보는 한 줄로: 회사 · 직함, 없으면 주소의 호스트, 그것도 없으면 "붙여 넣은 공고" */
export function postingLabel(p: PostingInput | null | undefined, t: Translate): string {
  if (!p) return t('task.pasted');
  const named = [p.company, p.role].map((s) => s?.trim()).filter(Boolean).join(' · ');
  if (named) return named;
  if (p.url) return hostOf(p.url);
  return t('task.pasted');
}

/** 작업 알약의 제목 키 */
export function taskTitleKey(kind: TaskKind): string {
  return `task.${kind}`;
}

/** 작업 알약의 둘째 줄. 무엇을 기준으로 무엇을 하는지 */
export function taskSummary(
  task: TaskRequest,
  t: Translate,
  opts: { doc?: ResumeDocument; fileName?: string | null } = {},
): string {
  switch (task.kind) {
    case 'import_resume':
      return opts.fileName || t('task.fromText');
    case 'ats_check': {
      if (task.posting) return t('task.target.posting', { posting: postingLabel(task.posting, t) });
      const role = opts.doc?.targetRole.trim();
      return role ? t('task.target.role', { role }) : t('task.target.roleNone');
    }
    case 'job_search': {
      const f = task.filters;
      const parts = [
        f.role,
        t(`search.level.${f.level}`),
        f.locations.length ? f.locations.join(', ') : t('search.anywhere'),
      ];
      if (f.workMode !== 'any') parts.push(t(`search.mode.${f.workMode}`));
      if (f.needsSponsorship) parts.push(t('task.sponsorship'));
      if (f.keywords?.trim()) parts.push(f.keywords.trim());
      return parts.join(' · ');
    }
    case 'match':
      return postingLabel(task.posting, t);
    case 'cover_letter':
      return [postingLabel(task.posting, t), t(`tone.${task.tone}`), t(`length.${task.length}`)].join(' · ');
    case 'improve_bullets':
    case 'draft_bullets': {
      const label = opts.doc ? entryLabel(opts.doc, task) : '';
      return label || t(`resume.section.${task.section}`);
    }
  }
}

function firstOf<T extends NonNullable<StructuredData>['type']>(
  cards: readonly StructuredData[],
  type: T,
): Extract<NonNullable<StructuredData>, { type: T }> | undefined {
  return cards.find((c): c is Extract<NonNullable<StructuredData>, { type: T }> => c?.type === type);
}

/**
 * 말풍선 본문이 빈 작업 답(카드가 답인 경우)에 화면이 붙이는 한 줄. 서버는 이 경우 빈 문자열을 보내고
 * "화면이 자기 언어로 한 줄을 붙인다" 고 정했습니다. 커버레터는 본문이 카드에 있으므로 여기서도 한 줄입니다.
 */
export function taskDoneLine(task: TaskRequest | undefined, cards: readonly StructuredData[], t: Translate): string {
  const ats = firstOf(cards, 'ats_analysis');
  const jobs = firstOf(cards, 'job_results');
  const match = firstOf(cards, 'match_analysis');
  const letter = firstOf(cards, 'cover_letter');
  const bullets = firstOf(cards, 'bullet_suggestions');

  if (task?.kind === 'import_resume') {
    return ats ? t('done.importAts', { score: String(ats.data.overallScore) }) : t('done.import');
  }
  if (letter) return t('done.letter', { words: String(letter.data.wordCount) });
  if (bullets) return t('done.bullets');
  if (match) return t('done.match', { score: String(match.data.matchScore) });
  if (jobs) return jobs.data.length ? t('done.jobs', { count: String(jobs.data.length) }) : t('done.jobsNone');
  if (ats) return t('done.ats', { score: String(ats.data.overallScore) });
  return t('done.generic');
}

/** 공고를 읽지 못해 본문을 붙여 받아야 하는 오류 */
export const POSTING_RETRY_CODES: ReadonlySet<string> = new Set(['POSTING_BLOCKED_HOST', 'POSTING_UNREADABLE']);

const TASK_ERROR_KEYS = new Set([
  'TASK_INVALID',
  'RESUME_REQUIRED',
  'IMPORT_EMPTY',
  'ENTRY_NOT_FOUND',
  'POSTING_REQUIRED',
  'POSTING_URL_INVALID',
  'POSTING_BLOCKED_HOST',
  'POSTING_UNREADABLE',
]);

/** 서버 오류 코드를 화면 언어로. 모르는 값은 그대로(서버가 이미 사람 문장을 보낸 경우) */
export function errorText(code: string, t: Translate, opts: { sentInvite: boolean }): string {
  if (TASK_ERROR_KEYS.has(code)) return t(`taskError.${code}`);
  switch (code) {
    case 'PAYLOAD_TOO_LARGE':
      return t('chat.tooLarge');
    case 'STREAM_TRUNCATED':
      return t('chat.error');
    case 'AGENT_CLOSED':
      return t('chat.closed');
    case 'INVITE_REQUIRED':
      // 코드를 보냈다가 거절됐는지, 코드 없이 보냈는지(상태 조회 실패 등)에 따라 안내가 다릅니다
      return t(opts.sentInvite ? 'chat.inviteInvalid' : 'access.inviteTitle');
    case 'KEY_REJECTED':
    case 'KEY_INVALID':
      return t('chat.keyRejected');
    case 'KEY_QUOTA':
      return t('chat.keyQuota');
    case 'KEY_NO_MODEL':
      return t('chat.keyNoModel');
    case KEY_TASKS_ONLY:
      return t('chat.keyTasksOnly');
    case 'OUTPUT_LIMIT':
      return t('chat.outputLimit');
    case 'BYOK_DISABLED':
      return t('chat.byokDisabled');
    default:
      return code;
  }
}
