/**
 * 작업 요청 검증 (`body.task`)
 * ------------------------------------------------------------------
 * 화면이 보낸 작업을 모양만 보고 정리합니다. 문자열은 거절하지 않고 상한까지 자릅니다:
 * 공고 본문이 조금 길다고 작업 전체가 400 으로 끝나면 사용자는 까닭을 알 수 없습니다
 * (이력서 스키마가 거절 대신 절삭을 쓰는 것과 같은 이유, `resume/schema.ts`).
 * 모르는 kind 나 꼭 있어야 할 값(불릿 작업의 항목 id 등)이 없을 때만 null 입니다.
 *
 * 순수 모듈입니다(`server-only` 없음). 화면도 보내기 전에 같은 함수로 맞춰 볼 수 있습니다.
 */

import { z } from 'zod';
import type {
  BulletSection,
  JobLevel,
  JobSearchFilters,
  LetterLength,
  LetterTone,
  PostingInput,
  TaskRequest,
  WorkMode,
} from '@/lib/types';

/* 화면에서도 이 파일이 zod 스키마를 만들므로 eval 시험을 끕니다(`resume/schema.ts` 머리말과 같은 까닭) */
z.config({ jitless: true });

export const TASK_LIMITS = {
  role: 120,
  location: 80,
  locations: 5,
  keywords: 200,
  postingUrl: 2_000,
  postingText: 20_000,
  postingField: 200,
  /** ISO 날짜 · 시각 문자열 하나가 들어갈 길이 */
  postingDate: 40,
  notes: 4_000,
  id: 64,
} as const;

/**
 * 앞뒤 공백을 걷고 상한까지 자른다. 끝에서 서로게이트 쌍이 반으로 잘리면 그 반쪽도 버립니다
 * (홀로 남은 서로게이트는 모델 API 가 400 으로 거부합니다, route.ts 의 clampText 와 같은 규칙).
 */
export function clip(value: string, max: number): string {
  const t = value.trim();
  const cut = t.length > max ? t.slice(0, max) : t;
  return (/[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut).trimEnd();
}

/** 문자열이면 잘라 맞추고, 아니면 빈 문자열 */
const looseText = (max: number) => z.unknown().transform((v) => (typeof v === 'string' ? clip(v, max) : ''));

const PostingShape = z
  .object({
    url: looseText(TASK_LIMITS.postingUrl),
    text: looseText(TASK_LIMITS.postingText),
    company: looseText(TASK_LIMITS.postingField),
    role: looseText(TASK_LIMITS.postingField),
    location: looseText(TASK_LIMITS.postingField),
    datePosted: looseText(TASK_LIMITS.postingDate),
    validThrough: looseText(TASK_LIMITS.postingDate),
  })
  .partial();

/** 빈 칸은 빼고 돌려준다. 객체가 아니면 빈 입력(뒤에서 POSTING_REQUIRED 로 이어짐) */
function parsePosting(raw: unknown): PostingInput {
  const r = PostingShape.safeParse(raw);
  if (!r.success) return {};
  const out: PostingInput = {};
  if (r.data.url) out.url = r.data.url;
  if (r.data.text) out.text = r.data.text;
  if (r.data.company) out.company = r.data.company;
  if (r.data.role) out.role = r.data.role;
  if (r.data.location) out.location = r.data.location;
  if (r.data.datePosted) out.datePosted = r.data.datePosted;
  if (r.data.validThrough) out.validThrough = r.data.validThrough;
  return out;
}

const LEVELS = ['intern', 'new_grad', 'entry'] as const satisfies readonly JobLevel[];
const WORK_MODES = ['any', 'remote', 'hybrid', 'onsite'] as const satisfies readonly WorkMode[];
const TONES = ['concise', 'warm', 'formal'] as const satisfies readonly LetterTone[];
const LENGTHS = ['short', 'standard'] as const satisfies readonly LetterLength[];
const SECTIONS = ['experience', 'projects'] as const satisfies readonly BulletSection[];

const FiltersShape = z.object({
  role: looseText(TASK_LIMITS.role),
  level: z.enum(LEVELS).catch('new_grad'),
  locations: z
    .unknown()
    .transform((v) => (Array.isArray(v) ? v : []))
    .transform((list) => {
      const seen = new Set<string>();
      const out: string[] = [];
      for (const item of list) {
        if (out.length >= TASK_LIMITS.locations) break;
        if (typeof item !== 'string') continue;
        const loc = clip(item, TASK_LIMITS.location);
        const key = loc.toLowerCase();
        if (!loc || seen.has(key)) continue;
        seen.add(key);
        out.push(loc);
      }
      return out;
    }),
  workMode: z.enum(WORK_MODES).catch('any'),
  /* 빠지면 true: 이 앱의 주 사용자는 미국 취업 자격이 없는 한국 국적자라, 모르면 거르는 쪽이 안전합니다 */
  needsSponsorship: z.boolean().catch(true),
  keywords: looseText(TASK_LIMITS.keywords),
});

function parseFilters(raw: unknown): JobSearchFilters {
  const r = FiltersShape.safeParse(raw && typeof raw === 'object' ? raw : {});
  const f = r.success ? r.data : FiltersShape.parse({});
  return {
    role: f.role,
    level: f.level,
    locations: f.locations,
    workMode: f.workMode,
    needsSponsorship: f.needsSponsorship,
    ...(f.keywords ? { keywords: f.keywords } : {}),
  };
}

const EntryShape = z.object({
  section: z.enum(SECTIONS),
  id: z.string().transform((s) => clip(s, TASK_LIMITS.id)).pipe(z.string().min(1)),
});

/**
 * 작업 요청을 검증해 정리된 값을 돌려준다. 받아들일 수 없으면 null(route 가 400 TASK_INVALID).
 * 던지는 getter · Proxy 같은 입력도 null 로 끝납니다(신뢰할 수 없는 본문의 첫 관문).
 */
export function parseTask(raw: unknown): TaskRequest | null {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const t = raw as Record<string, unknown>;
    switch (t.kind) {
      case 'import_resume':
        return { kind: 'import_resume' };

      case 'ats_check': {
        const posting = parsePosting(t.posting);
        return posting.url || posting.text ? { kind: 'ats_check', posting } : { kind: 'ats_check' };
      }

      case 'job_search':
        return { kind: 'job_search', filters: parseFilters(t.filters) };

      case 'match':
        return { kind: 'match', posting: parsePosting(t.posting) };

      case 'cover_letter':
        return {
          kind: 'cover_letter',
          posting: parsePosting(t.posting),
          tone: z.enum(TONES).catch('concise').parse(t.tone),
          length: z.enum(LENGTHS).catch('standard').parse(t.length),
        };

      case 'improve_bullets': {
        const e = EntryShape.safeParse(t);
        return e.success ? { kind: 'improve_bullets', section: e.data.section, id: e.data.id } : null;
      }

      case 'draft_bullets': {
        const e = EntryShape.safeParse(t);
        const notes = typeof t.notes === 'string' ? clip(t.notes, TASK_LIMITS.notes) : '';
        if (!e.success || !notes) return null;
        return { kind: 'draft_bullets', section: e.data.section, id: e.data.id, notes };
      }

      default:
        return null;
    }
  } catch {
    return null;
  }
}
