/**
 * 이력서 칸의 출처 (에이전트가 쓴 칸 표시)
 * ------------------------------------------------------------------
 * 이력서 정본은 두 경로로 바뀝니다. 사용자가 패널에서 직접 고치거나, 에이전트의 도구가 서버에서
 * 고친 문서를 돌려받아 `applyServerDoc` 으로 병합하거나. 두 번째 경로에서 "요청 때 문서(base)와
 * 서버 문서의 차이"를 보면 어느 칸을 에이전트가 썼는지 코드가 압니다. 그 칸의 경로를 따로 저장해
 * 패널 표시 · HTML 속성 · 내보내기 메타데이터에 씁니다.
 *
 * 경로 모양: `basics.email` · `targetRole` · `skills.tools` · `experience.<id>.bullets`
 *
 * 정한 규칙(한계도 여기 적습니다):
 *  - 단위는 칸입니다. 불릿 배열은 칸 하나라, 에이전트가 불릿 하나만 고쳐도 그 항목의 불릿 전체가 표시됩니다.
 *  - 사용자가 나중에 그 칸을 고쳐도 표시는 남습니다("AI 도움을 받은 칸"). 덜 표시하는 쪽보다
 *    더 표시하는 쪽을 골랐습니다. 칸을 비우거나 항목을 지우면 표시도 사라집니다.
 *  - PDF 를 올려 에이전트가 구조화(import_resume_text)한 칸도 모델이 옮겨 적은 것이라 표시됩니다.
 *  - 이 기능 전에 만든 이력서와 다른 기기의 이력서는 출처를 모릅니다(표시 없음).
 */

import { LIST_SECTIONS, type ListSection, type ResumeDocument } from './schema';

export type FieldPath = string;

/** 저장값 상한. 항목 20개 × 섹션 3 × 칸 8 ≈ 480 이지만 실제로 채워지는 칸은 훨씬 적습니다 */
export const MAX_AI_PATHS = 400;

/** 사람이 읽는 내용이 아닌 칸 */
const NOT_CONTENT = new Set(['id', 'current']);

function filled(v: unknown): boolean {
  if (typeof v === 'string') return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return false;
}

/** 문서의 채워진 칸을 경로 → 값(JSON 문자열)으로 펼칩니다 */
export function flattenFields(doc: ResumeDocument): Map<FieldPath, string> {
  const out = new Map<FieldPath, string>();
  const put = (path: string, v: unknown) => {
    if (filled(v)) out.set(path, JSON.stringify(v));
  };
  for (const [k, v] of Object.entries(doc.basics)) put(`basics.${k}`, v);
  put('targetRole', doc.targetRole);
  for (const [k, v] of Object.entries(doc.skills)) put(`skills.${k}`, v);
  for (const section of LIST_SECTIONS) {
    for (const entry of doc[section]) {
      for (const [k, v] of Object.entries(entry)) {
        if (!NOT_CONTENT.has(k)) put(`${section}.${entry.id}.${k}`, v);
      }
    }
  }
  return out;
}

/**
 * 에이전트가 이번 응답에서 쓴 칸. base 에서 바뀌었고 병합 결과에 서버 값이 그대로 남은 칸만 셉니다.
 * 사용자가 응답을 기다리는 동안 같은 칸을 고쳤으면 병합에서 사용자 값이 이기므로 넣지 않습니다.
 */
export function agentWrittenPaths(
  base: ResumeDocument,
  server: ResumeDocument,
  merged: ResumeDocument,
): FieldPath[] {
  const before = flattenFields(base);
  const after = flattenFields(merged);
  const out: FieldPath[] = [];
  for (const [path, value] of flattenFields(server)) {
    if (before.get(path) === value) continue;
    if (after.get(path) !== value) continue;
    out.push(path);
  }
  return out;
}

/** 저장된 경로 가운데 지금 문서에 값이 남은 것만 */
export function activeAiPaths(stored: readonly string[], doc: ResumeDocument): Set<FieldPath> {
  const fields = flattenFields(doc);
  return new Set(stored.filter((p) => fields.has(p)));
}

/** 서버 쓰기를 반영한 다음 저장값. 지금 문서에 없는 경로는 버리고 상한을 지킵니다 */
export function nextAiPaths(
  stored: readonly string[],
  base: ResumeDocument,
  server: ResumeDocument,
  merged: ResumeDocument,
): FieldPath[] {
  const next = activeAiPaths(stored, merged);
  for (const p of agentWrittenPaths(base, server, merged)) next.add(p);
  return [...next].slice(-MAX_AI_PATHS);
}

/** 경로 묶음(`basics.` · `skills.` · `experience.<id>.`)에 표시된 칸이 하나라도 있는가 */
export function hasAiUnder(ai: ReadonlySet<FieldPath>, prefix: string): boolean {
  for (const p of ai) if (p === prefix || p.startsWith(prefix)) return true;
  return false;
}

export function entryPath(section: ListSection, id: string, field?: string): FieldPath {
  return field ? `${section}.${id}.${field}` : `${section}.${id}.`;
}

/** 저장소에서 읽은 값이 경로 목록 모양인지(손상 · 다른 탭의 이상한 쓰기 방어) */
export function isPathList(v: unknown): v is string[] {
  return (
    Array.isArray(v) &&
    v.length <= MAX_AI_PATHS &&
    v.every((p) => typeof p === 'string' && p.length > 0 && p.length <= 160)
  );
}
