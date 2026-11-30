/**
 * 카드에서 고른 문장을 이력서에 반영 (모델 호출 없음)
 * ------------------------------------------------------------------
 * 매칭 카드의 [적용] · 불릿 대안 카드의 [고른 것 적용] 이 씁니다. 바꾸는 일은 `locate.ts` 의 순수 함수가 하고,
 * 여기서는 저장소에 넣고 "에이전트가 쓴 칸" 표시(provenance)를 맞춥니다. 고른 문장은 모델이 쓴 것이므로
 * 그 항목의 불릿 칸에 AI 표시가 붙어야 패널과 내보내기 메타데이터가 사실과 맞습니다.
 */

import { appendBullets, bulletAt, replaceBullet } from '@/lib/resume/locate';
import { entryPath } from '@/lib/resume/provenance';
import { getAiPathsSnapshot, setAiPaths } from '@/lib/resume/provenance-store';
import type { ResumeDocument } from '@/lib/resume/schema';
import { getSnapshot, updateResume } from '@/lib/resume/store';
import type { BulletSection, BulletTarget } from '@/lib/types';

function bulletsPath(where: { section: BulletSection; id: string }): string {
  return entryPath(where.section, where.id, 'bullets');
}

/** 그 항목의 불릿 칸을 AI 표시에 더합니다. 이미 있었는지 돌려줘 되돌리기 때 지울지 정합니다 */
function markAi(where: { section: BulletSection; id: string }): boolean {
  const path = bulletsPath(where);
  const stored = getAiPathsSnapshot();
  if (stored.includes(path)) return true;
  setAiPaths([...stored, path]);
  return false;
}

export interface ApplyResult {
  ok: boolean;
  /** 적용 전에 이미 AI 표시가 있었는가 (되돌릴 때 표시를 지울지) */
  wasAi: boolean;
}

/**
 * 한 줄 바꾸기. `expected` 가 지금 그 줄과 다르면(제안을 받은 뒤 사용자가 고쳤으면) 바꾸지 않습니다.
 * 판정은 지금 저장소 값으로 합니다: 화면이 들고 있는 doc 은 한 박자 늦을 수 있습니다.
 */
export function applyBulletReplace(target: BulletTarget, text: string, expected: string): ApplyResult {
  const before = getSnapshot();
  const after = replaceBullet(before, target, text, expected);
  if (after === before) return { ok: false, wasAi: false };
  updateResume(() => after);
  return { ok: true, wasAi: markAi(target) };
}

/** 적용을 되돌립니다. 그 줄이 아직 적용한 문장일 때만 */
export function undoBulletReplace(target: BulletTarget, original: string, applied: string, wasAi: boolean): boolean {
  const before = getSnapshot();
  const after = replaceBullet(before, target, original, applied);
  if (after === before) return false;
  updateResume(() => after);
  if (!wasAi) setAiPaths(getAiPathsSnapshot().filter((p) => p !== bulletsPath(target)));
  return true;
}

/**
 * 지금 그 줄이 그 문장인가 (적용 버튼을 보일지).
 * 비교는 `locate.ts` 의 정규화(앞 기호 · 공백 · 끝 마침표 · 대소문자)와 같아야 하므로, 그 규칙을 여기 다시 쓰지 않고
 * `replaceBullet` 의 `expected` 판정을 빌립니다(같은 문장일 때만 새 문서가 나옵니다).
 */
export function bulletIs(doc: ResumeDocument, target: BulletTarget, text: string): boolean {
  const current = bulletAt(doc, target);
  if (current == null) return false;
  return replaceBullet(doc, target, `${current} `, text) !== doc;
}

/** 한 항목 안에서 원문과 같은 줄의 위치. 다른 항목에 같은 문장이 있어도 이 항목만 봅니다 */
export function indexInEntry(doc: ResumeDocument, where: { section: BulletSection; id: string }, text: string): number {
  const entry = doc[where.section].find((e) => e.id === where.id);
  if (!entry) return -1;
  for (let index = 0; index < entry.bullets.length; index++) {
    if (bulletIs(doc, { ...where, index }, text)) return index;
  }
  return -1;
}

/**
 * 불릿 대안 카드의 선택을 한 번에 반영. 바꾼 줄 수를 돌려줍니다.
 * improve: `[원문, 고른 대안]` 쌍마다 그 항목 안의 같은 줄을 찾아 바꿉니다.
 * draft: 고른 문장을 항목 끝에 더합니다(이미 있는 문장은 건너뜀).
 */
export function applyBulletChoices(
  where: { section: BulletSection; id: string },
  replacements: ReadonlyArray<{ original: string; text: string }>,
  additions: readonly string[],
): number {
  let changed = 0;
  updateResume((prev) => {
    let doc = prev;
    for (const r of replacements) {
      const index = indexInEntry(doc, where, r.original);
      if (index < 0) continue;
      const next = replaceBullet(doc, { ...where, index }, r.text, r.original);
      if (next !== doc) {
        doc = next;
        changed++;
      }
    }
    if (additions.length) {
      const before = doc[where.section].find((e) => e.id === where.id)?.bullets.length ?? 0;
      const next = appendBullets(doc, where, additions);
      const after = next[where.section].find((e) => e.id === where.id)?.bullets.length ?? 0;
      changed += Math.max(0, after - before);
      doc = next;
    }
    return doc;
  });
  if (changed > 0) markAi(where);
  return changed;
}
