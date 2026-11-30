import { describe, it, expect } from 'vitest';
import { coerceResume } from '@/lib/resume/schema';
import { MAX_HISTORY_MESSAGES, type ATSAnalysis, type JobSearchResult, type StructuredData } from '@/lib/types';
import { CARD_DIGEST_LIMIT, CARDS_MARKER, describeTaskForModel, digestStructured, toWireHistory, withDigest } from './digest';
import type { TimelineMessage } from './types';

const sec = (score: number, maxScore: number, extra: Record<string, unknown> = {}) => ({ score, maxScore, feedback: '', ...extra });

const ats = {
  overallScore: 72,
  sections: {
    formatCompatibility: sec(18, 20),
    keywordOptimization: sec(15, 25, { found: ['React'], missing: ['Kubernetes', 'Go'] }),
    achievementQuality: sec(12, 20, { weakBullets: ['Worked on the billing service.'] }),
    structuralCompleteness: sec(13, 15),
    readability: sec(8, 10),
    grammar: sec(6, 10),
  },
  topStrengths: [],
  criticalImprovements: [],
  target: { kind: 'posting', company: 'Stripe', title: 'Software Engineer New Grad' },
} as unknown as ATSAnalysis;

const job = (i: number): JobSearchResult =>
  ({
    company: `Company ${i}`,
    position: 'Software Engineer',
    location: 'Seattle, WA',
    type: 'onsite',
    sponsorship: 'sponsors',
    requirements: [],
    estimatedMatch: 70,
    url: `https://jobs.example.com/${i}/${'x'.repeat(40)}`,
  }) as unknown as JobSearchResult;

describe('digestStructured', () => {
  it('ATS 카드는 점수 · 기준 · 빠진 키워드 · 약한 불릿 수를 영어 한 단락으로', () => {
    const d = digestStructured([{ type: 'ats_analysis', data: ats }]);
    expect(d).toContain('ATS check: 72/100 against posting Stripe, Software Engineer New Grad.');
    expect(d).toContain('keywords 15/25');
    expect(d).toContain('Missing keywords: Kubernetes, Go.');
    expect(d).toContain('Weak bullets: 1.');
  });

  it('공고 목록이 길면 줄 단위로 끊고 남은 개수를 적는다 (반쯤 잘린 주소 없음)', () => {
    const d = digestStructured([{ type: 'job_results', data: Array.from({ length: 30 }, (_, i) => job(i + 1)) }]);
    expect(d.length).toBeLessThanOrEqual(CARD_DIGEST_LIMIT);
    expect(d).toMatch(/\(\+\d+ more\)$/);
    for (const line of d.split('\n').slice(1, -1)) expect(line).toMatch(/x{40}$/);
  });

  it('커버레터 본문은 싣지 않는다', () => {
    const d = digestStructured([
      {
        type: 'cover_letter',
        data: { company: 'Stripe', role: 'SWE', body: 'SECRET BODY', tone: 'warm', length: 'short', wordCount: 180, warnings: ['38%'] },
      } as unknown as StructuredData,
    ]);
    expect(d).toContain('Cover letter for Stripe, SWE: 180 words, tone warm, length short, 1 unsupported figures flagged.');
    expect(d).not.toContain('SECRET BODY');
  });

  it('모양이 깨진 카드에도 던지지 않는다', () => {
    const broken = [
      null,
      { type: 'ats_analysis', data: { overallScore: 'high', sections: null } },
      { type: 'match_analysis', data: {} },
      { type: 'unknown', data: 1 },
    ] as unknown as StructuredData[];
    expect(() => digestStructured(broken)).not.toThrow();
    expect(digestStructured(broken)).toContain('ATS check: ?/100.');
  });
});

describe('withDigest', () => {
  it('본문 뒤에 표지와 요약을 붙인다', () => {
    expect(withDigest('Done.', [{ type: 'ats_analysis', data: ats }]).startsWith(`Done.\n\n${CARDS_MARKER}\nATS check`)).toBe(true);
  });

  it('카드가 없으면 본문 그대로', () => {
    expect(withDigest('Hello', undefined)).toBe('Hello');
  });
});

describe('describeTaskForModel', () => {
  const doc = coerceResume({ experience: [{ id: 'exp1', company: 'Northwind Labs', title: 'SWE Intern', bullets: ['a'] }] });

  it('공고 작업은 회사 · 직함, 없으면 주소, 없으면 붙여넣은 글', () => {
    expect(describeTaskForModel({ kind: 'match', posting: { company: 'Stripe', role: 'SWE', url: 'https://x.dev/1' } })).toBe(
      '[Action] Match analysis against posting: Stripe, SWE',
    );
    expect(describeTaskForModel({ kind: 'ats_check', posting: { url: 'https://x.dev/1' } })).toBe(
      '[Action] ATS check against posting: https://x.dev/1',
    );
    expect(describeTaskForModel({ kind: 'cover_letter', posting: { text: 'long text' }, tone: 'formal', length: 'short' })).toBe(
      '[Action] Cover letter (formal, short) for posting: pasted posting text',
    );
    expect(describeTaskForModel({ kind: 'ats_check' })).toBe('[Action] ATS check against my target role');
  });

  it('검색 조건을 그대로 옮긴다', () => {
    expect(
      describeTaskForModel({
        kind: 'job_search',
        filters: { role: 'Frontend Engineer', level: 'new_grad', locations: ['Seattle, WA'], workMode: 'hybrid', needsSponsorship: true, keywords: 'React' },
      }),
    ).toBe('[Action] Job search: Frontend Engineer, new grad, locations Seattle, WA, work mode hybrid, needs visa sponsorship, keywords React');
  });

  it('불릿 작업은 항목 이름으로', () => {
    expect(describeTaskForModel({ kind: 'improve_bullets', section: 'experience', id: 'exp1' }, doc)).toContain('Northwind Labs');
  });
});

describe('toWireHistory', () => {
  it('시스템 안내를 빼고, 작업 알약은 한 줄로, 답에는 카드 요약을 붙인다', () => {
    const messages: TimelineMessage[] = [
      { id: 'm1', role: 'user', content: '이 공고 기준', task: { kind: 'ats_check', posting: { company: 'Stripe', role: 'SWE' } } },
      { id: 'm2', role: 'system', content: 'Switched to Resume Analyzer' },
      { id: 'm3', role: 'assistant', content: '점검을 마쳤습니다.', structuredData: [{ type: 'ats_analysis', data: ats }] },
      { id: 'm4', role: 'assistant', content: '' },
      { id: 'm5', role: 'user', content: '고마워요' },
    ];
    const wire = toWireHistory(messages);
    expect(wire.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(wire[0].content).toBe('[Action] ATS check against posting: Stripe, SWE');
    expect(wire[1].content).toContain(CARDS_MARKER);
    expect(wire[1].content).toContain('ATS check: 72/100');
    expect(wire[2].content).toBe('고마워요');
  });

  it('마지막 MAX_HISTORY_MESSAGES 개만 보낸다', () => {
    const many: TimelineMessage[] = Array.from({ length: MAX_HISTORY_MESSAGES + 10 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 ? 'assistant' : 'user',
      content: `msg ${i}`,
    }));
    const wire = toWireHistory(many);
    expect(wire).toHaveLength(MAX_HISTORY_MESSAGES);
    expect(wire.at(-1)?.content).toBe(`msg ${MAX_HISTORY_MESSAGES + 9}`);
  });
});
