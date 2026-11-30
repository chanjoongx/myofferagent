/**
 * 화면 기록을 모델이 읽을 대화 이력으로
 * ------------------------------------------------------------------
 * 작업은 대화 사슬(`lastResponseId`)을 끊고 보내고, 직행 작업은 새 사슬도 돌려주지 않습니다.
 * 그래서 작업 직후나 오류 뒤의 채팅 턴은 화면에 보이는 기록 전체를 보내는데, 카드는 말풍선 본문이
 * 아니라서 그대로면 모델은 방금 화면에 뜬 ATS 점수 · 공고 목록을 모릅니다("2번 공고로 해줘" 가 안 통함).
 * 카드마다 짧은 영어 요약을 만들어 assistant 본문 뒤에 붙이는 것이 그 결과를 알리는 유일한 길입니다.
 *
 * 요약은 영어입니다. 지시문이 영어이고, 화면 언어를 바꿔도 같은 기록이 같은 뜻으로 가야 하기 때문입니다.
 * 본문이 긴 것(커버레터 · 공고 본문)은 빼고 머리 정보만 싣습니다(본문 1MB 상한과 토큰을 아낍니다).
 */

import { entryLabel } from '@/lib/resume/locate';
import type { ResumeDocument } from '@/lib/resume/schema';
import {
  MAX_HISTORY_MESSAGES,
  type ATSAnalysis,
  type BulletSuggestions,
  type CoverLetter,
  type JobSearchResult,
  type MatchAnalysis,
  type PostingInput,
  type ResolvedPosting,
  type StructuredData,
  type TaskRequest,
} from '@/lib/types';
import type { TimelineMessage } from './types';

/** 카드 하나의 요약 상한(글자) */
export const CARD_DIGEST_LIMIT = 1200;
export const CARDS_MARKER = '[Shown to the user as cards]';

/** 서버 페이로드는 신뢰할 수 없는 JSON 이라 문자열이 아닐 수 있습니다. 요약이 던지면 전송 전체가 멈춥니다 */
function str(v: unknown): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
}
function num(v: unknown): string {
  return typeof v === 'number' && Number.isFinite(v) ? String(Math.round(v)) : '?';
}
function arr<T>(v: unknown): T[] {
  return Array.isArray(v) ? (v as T[]) : [];
}

function clamp(text: string, limit = CARD_DIGEST_LIMIT): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`;
}

/** 앞에서 `max` 개만 쉼표로 잇고 나머지는 개수로 */
function listOf(items: unknown, max: number): string {
  const all = arr<unknown>(items).map(str).filter(Boolean);
  const shown = all.slice(0, max);
  const more = all.length - shown.length;
  return shown.join(', ') + (more > 0 ? ` (+${more} more)` : '');
}

function section(s: unknown): string {
  const o = (s ?? {}) as { score?: unknown; maxScore?: unknown };
  return `${num(o.score)}/${num(o.maxScore)}`;
}

function digestAts(a: ATSAnalysis): string {
  const s = (a.sections ?? {}) as Partial<ATSAnalysis['sections']>;
  const target =
    a.target?.kind === 'posting'
      ? ` against posting ${[str(a.target.company), str(a.target.title)].filter(Boolean).join(', ')}`
      : a.target?.kind === 'role' && str(a.target.role)
        ? ` against target role ${str(a.target.role)}`
        : '';
  const parts = [
    `ATS check: ${num(a.overallScore)}/100${target}.`,
    `Sections: format ${section(s.formatCompatibility)}, keywords ${section(s.keywordOptimization)}, achievements ${section(s.achievementQuality)}, structure ${section(s.structuralCompleteness)}, readability ${section(s.readability)}, grammar ${section(s.grammar)}.`,
  ];
  const missing = listOf(s.keywordOptimization?.missing, 8);
  if (missing) parts.push(`Missing keywords: ${missing}.`);
  const weak = arr(s.achievementQuality?.weakBullets).length;
  if (weak) parts.push(`Weak bullets: ${weak}.`);
  return parts.join(' ');
}

function digestJobs(jobs: JobSearchResult[]): string {
  const list = arr<JobSearchResult>(jobs);
  let out = `Job results (${list.length}):`;
  list.forEach((j, i) => {
    const line = `\n${i + 1}. ${[str(j?.company), str(j?.position)].filter(Boolean).join(', ')}; ${str(j?.location) || 'location unknown'}; sponsorship ${str(j?.sponsorship) || 'unknown'}; ${str(j?.url) || 'no link'}`;
    // 목록이 길면 줄 단위로 끊어 반쯤 잘린 주소가 모델에 가지 않게 합니다
    if (out.length + line.length > CARD_DIGEST_LIMIT - 20) {
      if (!out.endsWith('more)')) out += `\n(+${list.length - i} more)`;
      return;
    }
    out += line;
  });
  return out;
}

function digestMatch(m: MatchAnalysis): string {
  const who = [str(m.company) || str(m.posting?.company), str(m.role) || str(m.posting?.title)].filter(Boolean).join(', ');
  const parts = [`Match analysis${who ? ` for ${who}` : ''}: ${num(m.matchScore)}/100.`];
  parts.push(
    `Required skills ${num(m.skillMatch?.required?.percentage)}%, preferred ${num(m.skillMatch?.preferred?.percentage)}%.`,
  );
  const unmet = listOf(m.skillMatch?.required?.unmet, 8);
  if (unmet) parts.push(`Missing required skills: ${unmet}.`);
  const missing = listOf(m.keywordGap?.missing, 8);
  if (missing) parts.push(`Missing keywords: ${missing}.`);
  const edits = arr(m.resumeEdits).length;
  if (edits) parts.push(`Suggested edits: ${edits}.`);
  return parts.join(' ');
}

function digestLetter(c: CoverLetter): string {
  const who = [str(c.company), str(c.role)].filter(Boolean).join(', ');
  const warn = arr(c.warnings).length;
  return `Cover letter${who ? ` for ${who}` : ''}: ${num(c.wordCount)} words, tone ${str(c.tone)}, length ${str(c.length)}${warn ? `, ${warn} unsupported figures flagged` : ''}. Body not included.`;
}

function digestBullets(b: BulletSuggestions): string {
  const items = arr<BulletSuggestions['items'][number]>(b.items);
  const options = items.reduce((n, it) => n + arr(it?.options).length, 0);
  const what = b.mode === 'draft' ? 'Draft bullets' : 'Bullet alternatives';
  return `${what} for ${str(b.entryLabel) || `${str(b.section)} entry`} (${str(b.section)}): ${items.length} bullets, ${options} options to pick from.`;
}

function digestPosting(p: ResolvedPosting): string {
  const who = [str(p.company), str(p.title)].filter(Boolean).join(', ') || 'unknown posting';
  return `Posting: ${who}; ${str(p.location) || 'location unknown'}; posted ${str(p.datePosted) || 'unknown'}; freshness ${str(p.freshness) || 'unknown'}; ${str(p.url) || 'pasted text'}. Body not included.`;
}

function digestOne(card: NonNullable<StructuredData>): string {
  switch (card.type) {
    case 'ats_analysis':
      return digestAts(card.data);
    case 'job_results':
      return digestJobs(card.data);
    case 'match_analysis':
      return digestMatch(card.data);
    case 'cover_letter':
      return digestLetter(card.data);
    case 'bullet_suggestions':
      return digestBullets(card.data);
    case 'posting':
      return digestPosting(card.data);
    default:
      return '';
  }
}

/** 카드들을 모델이 읽을 짧은 영어 요약으로 (카드당 1,200자 안쪽) */
export function digestStructured(data: readonly StructuredData[] | undefined): string {
  return arr<StructuredData>(data)
    .filter((c): c is NonNullable<StructuredData> => !!c && typeof c === 'object' && 'type' in c)
    .map((c) => {
      try {
        return clamp(digestOne(c));
      } catch {
        return '';
      }
    })
    .filter(Boolean)
    .join('\n');
}

/** assistant 본문 뒤에 카드 요약을 붙입니다 */
export function withDigest(content: string, data: readonly StructuredData[] | undefined): string {
  const digest = digestStructured(data);
  if (!digest) return content;
  return content.trim() ? `${content}\n\n${CARDS_MARKER}\n${digest}` : `${CARDS_MARKER}\n${digest}`;
}

function postingForModel(p: PostingInput | undefined): string {
  if (!p) return 'pasted posting';
  const named = [str(p.company), str(p.role)].filter(Boolean).join(', ');
  if (named) return named;
  if (str(p.url)) return str(p.url);
  return 'pasted posting text';
}

const LEVEL_TEXT = { intern: 'internship', new_grad: 'new grad', entry: 'entry level' } as const;

/**
 * 작업 알약을 모델이 읽을 영어 한 줄로.
 * 예: `[Action] ATS check against posting: Stripe, Software Engineer New Grad`
 */
export function describeTaskForModel(task: TaskRequest, doc?: ResumeDocument): string {
  switch (task.kind) {
    case 'import_resume':
      return '[Action] Import my resume from the uploaded text and run an ATS check';
    case 'ats_check':
      return task.posting
        ? `[Action] ATS check against posting: ${postingForModel(task.posting)}`
        : '[Action] ATS check against my target role';
    case 'job_search': {
      const f = task.filters;
      const parts = [
        str(f.role) || 'any role',
        LEVEL_TEXT[f.level] ?? str(f.level),
        f.locations.length ? `locations ${f.locations.map(str).join('; ')}` : 'anywhere in the US',
        `work mode ${f.workMode}`,
      ];
      if (f.needsSponsorship) parts.push('needs visa sponsorship');
      if (str(f.keywords)) parts.push(`keywords ${str(f.keywords)}`);
      return `[Action] Job search: ${parts.join(', ')}`;
    }
    case 'match':
      return `[Action] Match analysis against posting: ${postingForModel(task.posting)}`;
    case 'cover_letter':
      return `[Action] Cover letter (${task.tone}, ${task.length}) for posting: ${postingForModel(task.posting)}`;
    case 'improve_bullets':
    case 'draft_bullets': {
      const label = (doc && entryLabel(doc, task)) || `${task.section} entry ${task.id}`;
      return task.kind === 'improve_bullets'
        ? `[Action] Suggest alternatives for the bullets of ${label}`
        : `[Action] Draft bullets from my notes for ${label}`;
    }
  }
}

/**
 * 서버로 보낼 대화 이력. 시스템 안내는 빼고, 작업 알약은 영어 한 줄로, assistant 답은 카드 요약을 붙여 보냅니다.
 * 서버가 어차피 마지막 `MAX_HISTORY_MESSAGES` 개만 쓰고, 무제한으로 보내면 긴 세션에서 본문 1MB 상한(413)에
 * 걸려 이후 모든 전송이 실패합니다.
 */
export function toWireHistory(
  messages: readonly TimelineMessage[],
  doc?: ResumeDocument,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  return messages
    .filter((m) => m.role !== 'system')
    .map((m) => {
      if (m.role === 'user') {
        return { role: 'user' as const, content: m.task ? describeTaskForModel(m.task, doc) : m.content };
      }
      return { role: 'assistant' as const, content: withDigest(m.content, m.structuredData) };
    })
    // 내용도 카드도 없는 답(중단 직후 등)은 모델에게 아무 뜻이 없습니다
    .filter((m) => m.content.trim().length > 0)
    .slice(-MAX_HISTORY_MESSAGES);
}
