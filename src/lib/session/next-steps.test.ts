import { describe, it, expect } from 'vitest';
import { coerceResume, emptyResume } from '@/lib/resume/schema';
import type { ATSAnalysis, CoverLetter, JobSearchFilters, MatchAnalysis, ResolvedPosting, StructuredData } from '@/lib/types';
import { currentStage, journeyStats, nextSteps, postingInputFrom, primaryCard, stageDone } from './next-steps';
import type { TimelineMessage } from './types';

const doc = coerceResume({
  basics: { name: 'Jamie Park', email: 'jamie@example.com' },
  targetRole: 'Software Engineer',
  experience: [
    {
      id: 'exp1',
      company: 'Northwind Labs',
      title: 'Software Engineer Intern',
      bullets: ['Cut API p95 latency 38% by caching hot queries', 'Worked on the billing service.'],
    },
  ],
});

const ats = (weakBullets: string[] = []) =>
  ({
    overallScore: 64,
    sections: {
      formatCompatibility: { score: 18, maxScore: 20 },
      keywordOptimization: { score: 12, maxScore: 25, missing: [] },
      achievementQuality: { score: 10, maxScore: 20, weakBullets },
      structuralCompleteness: { score: 12, maxScore: 15 },
      readability: { score: 8, maxScore: 10 },
      grammar: { score: 4, maxScore: 10 },
    },
    topStrengths: [],
    criticalImprovements: [],
  }) as unknown as ATSAnalysis;

const posting: ResolvedPosting = {
  company: 'Stripe',
  title: 'Software Engineer, New Grad',
  location: 'Seattle, WA',
  url: 'https://boards.greenhouse.io/stripe/jobs/1',
  datePosted: '2026-11-20',
  validThrough: null,
  freshness: 'fresh',
  source: 'greenhouse',
  text: 'We are hiring new grad engineers to build payments infrastructure.',
} as unknown as ResolvedPosting;

const match = { matchScore: 78, company: 'Stripe', role: 'SWE', resumeEdits: [] } as unknown as MatchAnalysis;

const letter = (tone: CoverLetter['tone'], length: CoverLetter['length']) =>
  ({ company: 'Stripe', role: 'SWE', body: 'Dear team', tone, length, wordCount: 200, warnings: [] }) as unknown as CoverLetter;

const answer = (cards: StructuredData[], extra: Partial<TimelineMessage> = {}): TimelineMessage => ({
  id: 'a1',
  role: 'assistant',
  content: 'done',
  structuredData: cards,
  ...extra,
});

const ids = (steps: ReturnType<typeof nextSteps>) => steps.map((s) => s.id);
const base = { doc, aiLocked: false, lastSearch: null };

describe('nextSteps', () => {
  it('ATS 뒤: 찾은 첫 약한 불릿 다듬기 · 공고 찾기(양식) · 공고에 맞추기(양식)', () => {
    const steps = nextSteps({ ...base, last: answer([{ type: 'ats_analysis', data: ats(['not in resume', 'worked on the billing service']) }]) });
    expect(ids(steps)).toEqual(['improveWeak', 'findJobs', 'tailor']);
    expect(steps[0].action).toEqual({ type: 'task', task: { kind: 'improve_bullets', section: 'experience', id: 'exp1' } });
    expect(steps[1].action).toEqual({ type: 'search' });
    expect(steps[2].action).toEqual({ type: 'posting', mode: 'match' });
  });

  it('ATS 뒤: 약한 불릿을 이력서에서 못 찾으면 다듬기 칩을 내지 않는다', () => {
    const steps = nextSteps({ ...base, last: answer([{ type: 'ats_analysis', data: ats(['rewritten by the model']) }]) });
    expect(ids(steps)).toEqual(['findJobs', 'tailor']);
  });

  it('공고 목록 뒤: 직전 조건을 채운 검색 양식', () => {
    const lastSearch: JobSearchFilters = { role: 'SWE', level: 'new_grad', locations: [], workMode: 'any', needsSponsorship: true };
    const steps = nextSteps({ ...base, lastSearch, last: answer([{ type: 'job_results', data: [] }]) });
    expect(steps).toEqual([{ id: 'refineSearch', action: { type: 'search', filters: lastSearch }, locked: false }]);
  });

  it('매칭 뒤: 본문을 아는 공고로 커버레터 · 이 공고 기준 ATS', () => {
    const postingInput = postingInputFrom(posting);
    const steps = nextSteps({ ...base, last: answer([{ type: 'match_analysis', data: match }], { postingInput }) });
    expect(ids(steps)).toEqual(['writeLetter', 'atsPosting']);
    expect(steps[0].action).toEqual({ type: 'task', task: { kind: 'cover_letter', posting: postingInput, tone: 'concise', length: 'standard' } });
    expect(steps[1].action).toEqual({ type: 'task', task: { kind: 'ats_check', posting: postingInput } });
  });

  it('매칭 뒤: 공고를 모르면 양식으로', () => {
    const steps = nextSteps({ ...base, last: answer([{ type: 'match_analysis', data: match }]) });
    expect(steps.map((s) => s.action)).toEqual([
      { type: 'posting', mode: 'cover' },
      { type: 'posting', mode: 'ats' },
    ]);
  });

  it('커버레터 뒤: 지금 어조 · 길이와 다른 것만 (더 짧게 · 더 따뜻하게 · 더 격식 있게)', () => {
    const postingInput = postingInputFrom(posting);
    const concise = nextSteps({ ...base, last: answer([{ type: 'cover_letter', data: letter('concise', 'standard') }], { postingInput }) });
    expect(ids(concise)).toEqual(['shorter', 'warmer', 'formal']);
    const warmShort = nextSteps({ ...base, last: answer([{ type: 'cover_letter', data: letter('warm', 'short') }], { postingInput }) });
    expect(ids(warmShort)).toEqual(['formal']);
    expect(warmShort[0].action).toEqual({ type: 'task', task: { kind: 'cover_letter', posting: postingInput, tone: 'formal', length: 'short' } });
  });

  it('불릿 대안 뒤: ATS 다시 점검', () => {
    const steps = nextSteps({
      ...base,
      last: answer([{ type: 'bullet_suggestions', data: { mode: 'improve', section: 'experience', id: 'exp1', entryLabel: '', items: [] } }]),
    });
    expect(steps).toEqual([{ id: 'rescore', action: { type: 'task', task: { kind: 'ats_check' } }, locked: false }]);
  });

  it('AI 가 잠기면 칩은 남되 잠김 표시', () => {
    const steps = nextSteps({ ...base, aiLocked: true, last: answer([{ type: 'ats_analysis', data: ats() }]) });
    expect(steps.every((s) => s.locked)).toBe(true);
  });

  it('버튼 작업만 되는 키: 공고 검색으로 가는 칩은 내지 않고 작업 칩은 그대로', () => {
    const afterAts = nextSteps({
      ...base,
      tasksOnly: true,
      last: answer([{ type: 'ats_analysis', data: ats(['worked on the billing service']) }]),
    });
    expect(ids(afterAts)).toEqual(['improveWeak', 'tailor']);
    expect(afterAts.every((s) => !s.locked)).toBe(true);

    const lastSearch: JobSearchFilters = { role: 'SWE', level: 'new_grad', locations: [], workMode: 'any', needsSponsorship: true };
    expect(nextSteps({ ...base, lastSearch, tasksOnly: true, last: answer([{ type: 'job_results', data: [] }]) })).toEqual([]);

    // 작업으로 가는 칩(커버레터 · 공고 기준 ATS)은 남는다
    const afterMatch = nextSteps({ ...base, tasksOnly: true, last: answer([{ type: 'match_analysis', data: match }], { postingInput: { text: posting.text } }) });
    expect(ids(afterMatch)).toEqual(['writeLetter', 'atsPosting']);
  });

  it('OpenAI 키(tasksOnly 아님)에서는 공고 검색 칩이 그대로', () => {
    const steps = nextSteps({ ...base, tasksOnly: false, last: answer([{ type: 'ats_analysis', data: ats() }]) });
    expect(ids(steps)).toContain('findJobs');
  });

  it('스트리밍 · 오류 · 사용자 메시지 · 카드 없는 답에는 칩이 없다', () => {
    expect(nextSteps({ ...base, last: answer([{ type: 'ats_analysis', data: ats() }], { streaming: true }) })).toEqual([]);
    expect(nextSteps({ ...base, last: { id: 'e', role: 'system', content: 'x', isError: true } })).toEqual([]);
    expect(nextSteps({ ...base, last: { id: 'u', role: 'user', content: 'hi' } })).toEqual([]);
    expect(nextSteps({ ...base, last: answer([]) })).toEqual([]);
    expect(nextSteps({ ...base, last: null })).toEqual([]);
  });

  it('카드가 여럿이면 더 나아간 쪽(매칭 > 공고 목록 > ATS > 공고 요약)을 본다', () => {
    expect(primaryCard([{ type: 'posting', data: posting }, { type: 'match_analysis', data: match }])?.type).toBe('match_analysis');
    expect(primaryCard([{ type: 'ats_analysis', data: ats() }, { type: 'job_results', data: [] }])?.type).toBe('job_results');
  });
});

describe('journeyStats', () => {
  it('세션의 마지막 점수 · 받은 공고 수 · 커버레터를 센다', () => {
    const messages: TimelineMessage[] = [
      answer([{ type: 'ats_analysis', data: { ...ats(), overallScore: 55 } }]),
      answer([{ type: 'ats_analysis', data: ats() }]),
      answer([{ type: 'job_results', data: [{} as never, {} as never] }]),
      answer([{ type: 'match_analysis', data: match }]),
    ];
    const stats = journeyStats(messages, doc);
    expect(stats.atsScore).toBe(64);
    expect(stats.jobsCount).toBe(2);
    expect(stats.matchScore).toBe(78);
    expect(stats.letterReady).toBe(false);
    expect(stats.rulesScore).toBeGreaterThan(0);
    expect(stats.rulesScore).toBeLessThanOrEqual(65);
  });

  it('빈 세션 · 빈 이력서는 1단계', () => {
    const stats = journeyStats([], emptyResume());
    expect(stats).toMatchObject({ atsScore: null, jobsCount: 0, matchScore: null, letterReady: false });
    expect(stageDone(stats)).toEqual([false, false, false, false]);
    expect(currentStage(stats)).toBe(1);
  });
});

describe('postingInputFrom', () => {
  it('본문 · 회사 · 직함 · 주소 · 지역 · 게시일을 옮기고 빈 칸은 싣지 않는다', () => {
    expect(postingInputFrom(posting)).toEqual({
      text: posting.text,
      company: 'Stripe',
      role: 'Software Engineer, New Grad',
      url: 'https://boards.greenhouse.io/stripe/jobs/1',
      location: 'Seattle, WA',
      datePosted: '2026-11-20',
    });
    expect(postingInputFrom({ ...posting, location: '', datePosted: '', validThrough: '2026-12-31' })).toEqual({
      text: posting.text,
      company: 'Stripe',
      role: 'Software Engineer, New Grad',
      url: 'https://boards.greenhouse.io/stripe/jobs/1',
      validThrough: '2026-12-31',
    });
  });
});
