/**
 * 불릿 한 줄 찾기 · 바꾸기 · 더하기
 * ------------------------------------------------------------------
 * 매칭 카드의 수정 제안과 불릿 대안 카드는 "이 문장을 저 문장으로" 라는 결정을 사용자에게
 * 맡깁니다. 고른 뒤 이력서에 반영하는 일은 모델을 다시 부를 까닭이 없으므로 코드로 합니다.
 * 서버(제안에 위치를 붙임)와 화면(적용 버튼)이 같이 쓰는 순수 모듈입니다.
 */

import type { BulletSection, BulletTarget } from '@/lib/types';
import { coerceResume, type ResumeDocument } from './schema';

/** 비교용 정규화: 앞뒤 공백과 불릿 기호, 끝 마침표를 걷고 공백을 한 칸으로 */
function norm(text: string): string {
  return text
    .replace(/^[\s•·*-]+/, '')
    .replace(/\s+/g, ' ')
    .replace(/[.\s]+$/, '')
    .trim()
    .toLowerCase();
}

const BULLET_SECTIONS: readonly BulletSection[] = ['experience', 'projects'];

/**
 * 이력서에서 `text` 와 같은 불릿을 찾는다. 공백 · 대소문자 · 끝 마침표 차이는 무시합니다.
 * 같은 문장이 여러 곳에 있으면 첫 번째입니다. 모델이 원문을 조금 바꿔 인용하면 못 찾고 null 을
 * 돌려주는데, 그때는 화면이 적용 버튼을 숨기고 사용자가 직접 고칩니다(엉뚱한 줄을 바꾸는 것보다 낫습니다).
 */
export function locateBullet(doc: ResumeDocument, text: string): BulletTarget | null {
  const wanted = norm(text);
  if (!wanted) return null;
  for (const section of BULLET_SECTIONS) {
    for (const entry of doc[section]) {
      const index = entry.bullets.findIndex((b) => norm(b) === wanted);
      if (index >= 0) return { section, id: entry.id, index };
    }
  }
  return null;
}

/** 그 위치의 불릿 원문. 항목이나 줄이 없으면 null */
export function bulletAt(doc: ResumeDocument, target: BulletTarget): string | null {
  const entry = doc[target.section].find((e) => e.id === target.id);
  return entry?.bullets[target.index] ?? null;
}

/**
 * 한 줄을 바꾼 새 문서. 항목이나 줄이 없으면 원본을 그대로 돌려줍니다.
 * `expected` 를 주면 그 줄이 아직 그 문장일 때만 바꿉니다(제안을 받은 뒤 사용자가 그 줄을
 * 직접 고쳤다면 덮어쓰지 않습니다).
 */
export function replaceBullet(
  doc: ResumeDocument,
  target: BulletTarget,
  text: string,
  expected?: string,
): ResumeDocument {
  const next = text.trim();
  if (!next) return doc;
  const current = bulletAt(doc, target);
  if (current == null) return doc;
  if (expected != null && norm(current) !== norm(expected)) return doc;

  return coerceResume({
    ...doc,
    [target.section]: doc[target.section].map((entry) =>
      entry.id === target.id
        ? { ...entry, bullets: entry.bullets.map((b, i) => (i === target.index ? next : b)) }
        : entry,
    ),
  });
}

/** 항목 끝에 불릿을 더한 새 문서. 이미 있는 문장과 빈 문장은 건너뛰고, 상한은 스키마가 자릅니다 */
export function appendBullets(
  doc: ResumeDocument,
  where: { section: BulletSection; id: string },
  texts: readonly string[],
): ResumeDocument {
  const entry = doc[where.section].find((e) => e.id === where.id);
  if (!entry) return doc;

  const seen = new Set(entry.bullets.map(norm));
  const added: string[] = [];
  for (const raw of texts) {
    const t = raw.trim();
    const key = norm(t);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    added.push(t);
  }
  if (added.length === 0) return doc;

  return coerceResume({
    ...doc,
    [where.section]: doc[where.section].map((e) =>
      e.id === where.id ? { ...e, bullets: [...e.bullets, ...added] } : e,
    ),
  });
}

/** 카드 제목에 쓰는 항목 이름. 못 찾으면 빈 문자열 */
export function entryLabel(doc: ResumeDocument, where: { section: BulletSection; id: string }): string {
  if (where.section === 'experience') {
    const e = doc.experience.find((x) => x.id === where.id);
    return e ? [e.title, e.company].filter(Boolean).join(', ') : '';
  }
  const p = doc.projects.find((x) => x.id === where.id);
  return p ? p.name : '';
}
