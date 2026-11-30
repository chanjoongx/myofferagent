import { describe, it, expect } from 'vitest';
import { coerceResume, LIMITS } from './schema';
import { appendBullets, bulletAt, entryLabel, locateBullet, replaceBullet } from './locate';

const doc = coerceResume({
  experience: [
    {
      id: 'exp1',
      company: 'Northwind Labs',
      title: 'Software Engineer Intern',
      bullets: ['Cut API p95 latency 38% by caching hot queries', 'Worked on the billing service.'],
    },
  ],
  projects: [{ id: 'prj1', name: 'Course Planner', bullets: ['Built a React scheduler used by 400 students'] }],
});

describe('locateBullet', () => {
  it('공백 · 대소문자 · 끝 마침표 · 불릿 기호 차이를 무시하고 찾는다', () => {
    expect(locateBullet(doc, '  • worked on  the billing service ')).toEqual({
      section: 'experience',
      id: 'exp1',
      index: 1,
    });
  });

  it('프로젝트 불릿도 찾는다', () => {
    expect(locateBullet(doc, 'Built a React scheduler used by 400 students')).toEqual({
      section: 'projects',
      id: 'prj1',
      index: 0,
    });
  });

  it('조금이라도 다른 문장은 못 찾는다 (엉뚱한 줄을 바꾸지 않기 위해)', () => {
    expect(locateBullet(doc, 'Worked on the billing API')).toBeNull();
    expect(locateBullet(doc, '')).toBeNull();
    expect(locateBullet(doc, ' . ')).toBeNull();
  });
});

describe('replaceBullet', () => {
  const target = { section: 'experience' as const, id: 'exp1', index: 1 };

  it('그 줄만 바꾸고 원본은 건드리지 않는다', () => {
    const next = replaceBullet(doc, target, 'Rebuilt the billing service retry path');
    expect(next.experience[0].bullets).toEqual([
      'Cut API p95 latency 38% by caching hot queries',
      'Rebuilt the billing service retry path',
    ]);
    expect(doc.experience[0].bullets[1]).toBe('Worked on the billing service.');
  });

  it('expected 와 지금 문장이 다르면 덮어쓰지 않는다', () => {
    const edited = replaceBullet(doc, target, 'Owned the billing service');
    const again = replaceBullet(edited, target, 'Something else', 'Worked on the billing service.');
    expect(again).toBe(edited);
  });

  it('없는 항목 · 없는 줄 · 빈 문장은 원본을 그대로 돌려준다', () => {
    expect(replaceBullet(doc, { ...target, id: 'nope' }, 'x')).toBe(doc);
    expect(replaceBullet(doc, { ...target, index: 9 }, 'x')).toBe(doc);
    expect(replaceBullet(doc, target, '   ')).toBe(doc);
  });
});

describe('appendBullets', () => {
  it('새 문장만 더하고 이미 있는 문장과 빈 문장은 건너뛴다', () => {
    const next = appendBullets(doc, { section: 'projects', id: 'prj1' }, [
      'built a react scheduler used by 400 students.',
      '',
      'Added offline support with a service worker',
    ]);
    expect(next.projects[0].bullets).toEqual([
      'Built a React scheduler used by 400 students',
      'Added offline support with a service worker',
    ]);
  });

  it('더할 것이 없거나 항목이 없으면 원본을 그대로 돌려준다', () => {
    expect(appendBullets(doc, { section: 'projects', id: 'prj1' }, ['  '])).toBe(doc);
    expect(appendBullets(doc, { section: 'projects', id: 'nope' }, ['x'])).toBe(doc);
  });

  it('불릿 상한을 넘기면 스키마가 자른다', () => {
    const many = Array.from({ length: LIMITS.maxBullets + 5 }, (_, i) => `Shipped feature number ${i}`);
    const next = appendBullets(doc, { section: 'projects', id: 'prj1' }, many);
    expect(next.projects[0].bullets.length).toBe(LIMITS.maxBullets);
  });
});

describe('bulletAt · entryLabel', () => {
  it('위치의 원문과 항목 이름을 돌려준다', () => {
    expect(bulletAt(doc, { section: 'experience', id: 'exp1', index: 0 })).toBe(
      'Cut API p95 latency 38% by caching hot queries',
    );
    expect(bulletAt(doc, { section: 'experience', id: 'exp1', index: 5 })).toBeNull();
    expect(entryLabel(doc, { section: 'experience', id: 'exp1' })).toBe('Software Engineer Intern, Northwind Labs');
    expect(entryLabel(doc, { section: 'projects', id: 'prj1' })).toBe('Course Planner');
    expect(entryLabel(doc, { section: 'projects', id: 'nope' })).toBe('');
  });
});
