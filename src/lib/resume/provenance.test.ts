import { describe, expect, it } from 'vitest';
import { coerceResume, threeWayMerge, upsertListItem, removeListItem, emptyResume } from './schema';
import {
  activeAiPaths,
  agentWrittenPaths,
  entryPath,
  flattenFields,
  hasAiUnder,
  isPathList,
  MAX_AI_PATHS,
  nextAiPaths,
} from './provenance';

/** 사용자가 직접 쓴 이력서 */
const base = coerceResume({
  basics: { name: 'Jiwoo Park', email: 'jiwoo@example.com' },
  experience: [{ id: 'exp1', company: 'Acme', title: 'Intern', bullets: ['Worked on the API'] }],
  skills: { languages: ['Python'] },
});

describe('provenance: 에이전트가 쓴 칸 찾기', () => {
  it('서버가 바꾼 칸만 잡고 그대로 둔 칸은 잡지 않는다', () => {
    const server = coerceResume({
      ...base,
      basics: { ...base.basics, summary: 'Backend-focused CS student' },
      experience: [{ ...base.experience[0], bullets: ['Built a REST API serving 2k daily users'] }],
    });
    const merged = threeWayMerge(base, base, server);
    expect(agentWrittenPaths(base, server, merged).sort()).toEqual(
      ['basics.summary', 'experience.exp1.bullets'].sort(),
    );
  });

  it('에이전트가 새로 만든 항목은 채워진 칸이 모두 잡힌다', () => {
    const server = upsertListItem(base, 'projects', { id: 'p1', name: 'Resume bot', tech: ['TypeScript'] });
    const merged = threeWayMerge(base, base, server);
    expect(agentWrittenPaths(base, server, merged).sort()).toEqual(['projects.p1.name', 'projects.p1.tech']);
  });

  it('응답을 기다리는 동안 사용자가 같은 칸을 고쳤으면(사용자 값이 이김) 잡지 않는다', () => {
    const server = coerceResume({ ...base, basics: { ...base.basics, email: 'agent@example.com' } });
    const ours = coerceResume({ ...base, basics: { ...base.basics, email: 'mine@example.com' } });
    const merged = threeWayMerge(base, ours, server);
    expect(merged.basics.email).toBe('mine@example.com');
    expect(agentWrittenPaths(base, server, merged)).toEqual([]);
  });

  it('id · current 처럼 내용이 아닌 칸은 경로에 넣지 않는다', () => {
    const keys = [...flattenFields(base).keys()];
    expect(keys).not.toContain('experience.exp1.id');
    expect(keys).not.toContain('experience.exp1.current');
    expect(keys).toContain('experience.exp1.company');
  });
});

describe('provenance: 저장값 다루기', () => {
  const server = coerceResume({
    ...base,
    basics: { ...base.basics, summary: 'Backend-focused CS student' },
    experience: [{ ...base.experience[0], bullets: ['Built a REST API serving 2k daily users'] }],
  });
  const merged = threeWayMerge(base, base, server);
  const stored = nextAiPaths([], base, server, merged);

  it('사용자가 나중에 고쳐도 표시는 남는다(AI 도움을 받은 칸)', () => {
    const edited = upsertListItem(merged, 'experience', { id: 'exp1', bullets: ['Built a REST API'] });
    expect(activeAiPaths(stored, edited).has('experience.exp1.bullets')).toBe(true);
  });

  it('칸을 비우거나 항목을 지우면 표시도 사라진다', () => {
    const cleared = coerceResume({ ...merged, basics: { ...merged.basics, summary: '' } });
    expect(activeAiPaths(stored, cleared).has('basics.summary')).toBe(false);
    const removed = removeListItem(merged, 'experience', 'exp1');
    const active = activeAiPaths(stored, removed);
    expect(hasAiUnder(active, entryPath('experience', 'exp1'))).toBe(false);
  });

  it('다음 쓰기는 이전 표시를 지키고 사라진 경로는 버린다', () => {
    const later = upsertListItem(merged, 'experience', { id: 'exp1', title: 'Software Engineer Intern' });
    const next = nextAiPaths([...stored, 'education.gone.school'], merged, later, later);
    expect(next).toContain('basics.summary');
    expect(next).toContain('experience.exp1.title');
    expect(next).not.toContain('education.gone.school');
  });

  it('항목 · 묶음 단위로 물을 수 있다', () => {
    const active = activeAiPaths(stored, merged);
    expect(hasAiUnder(active, 'basics.')).toBe(true);
    expect(hasAiUnder(active, 'skills.')).toBe(false);
    expect(hasAiUnder(active, entryPath('experience', 'exp1'))).toBe(true);
  });

  it('빈 이력서 · 사람만 쓴 이력서에는 표시가 없다', () => {
    expect(activeAiPaths([], base).size).toBe(0);
    expect(nextAiPaths([], emptyResume(), emptyResume(), emptyResume())).toEqual([]);
  });

  it('저장소에서 읽은 값의 모양을 확인한다', () => {
    expect(isPathList(['basics.name'])).toBe(true);
    expect(isPathList('basics.name')).toBe(false);
    expect(isPathList([1])).toBe(false);
    expect(isPathList(Array.from({ length: MAX_AI_PATHS + 1 }, (_, i) => `p${i}`))).toBe(false);
  });
});
