import { beforeEach, describe, expect, it, vi } from 'vitest';

/* 파이프라인의 코드 마무리(날조 검사 · 위치 · 충전율 · 평문 정리)를 고정합니다.
 * 모델 호출은 모두 모의입니다(실제 호출 없음). */

vi.mock('server-only', () => ({}));
vi.mock('../openai-client', () => ({
  callJson: vi.fn(),
  callText: vi.fn(),
  callTextStream: vi.fn(),
}));

import { callJson, callTextStream } from '../openai-client';
import { createContext } from '../context';
import { matchPosting } from './match';
import { writeCoverLetter } from './cover-letter';
import { draftEntryBullets, improveEntryBullets } from './bullets';
import { coerceResume } from '@/lib/resume/schema';
import type { LlmConfig } from '../llm-config';
import type { ResolvedPosting } from '@/lib/types';

const fakeLlm: LlmConfig = {
  provider: 'openai',
  baseURL: 'https://example.invalid/v1',
  apiKey: 'sk-test-not-a-real-key',
  keySource: 'user',
  apiKeyEnv: 'OPENAI_API_KEY',
  models: { standard: 'test-model', fast: 'test-model' },
  agentLoop: true,
};

const resume = () =>
  coerceResume({
    basics: { name: 'Kim' },
    targetRole: 'Backend Engineer',
    experience: [
      {
        id: 'e1',
        company: 'Acme',
        title: 'Intern',
        bullets: ['Built the backend API', 'Reduced build time by 30%', 'Wrote tests'],
      },
    ],
    projects: [{ id: 'p1', name: 'Ledger', bullets: [] }],
  });

const posting: ResolvedPosting = {
  company: 'Northwind',
  title: 'Software Engineer, New Grad',
  location: 'Seattle, WA',
  url: 'https://careers.northwind.com/jobs/1',
  datePosted: '2026-11-20',
  validThrough: '',
  freshness: 'fresh',
  source: 'jsonld',
  text: 'Requirements: Go, SQL, 5+ years with distributed systems. Nice to have: Kafka.',
};

beforeEach(() => {
  vi.mocked(callJson).mockReset();
  vi.mocked(callTextStream).mockReset();
});

describe('matchPosting', () => {
  it('점수 자르기 · 충전율 재계산 · 날조 되돌리기 · 위치 · 공고 값 우선', async () => {
    vi.mocked(callJson).mockResolvedValueOnce({
      company: 'Northwind Inc',
      role: 'SWE',
      matchScore: 130,
      keywordGap: { matched: ['Go'], missing: ['Kafka'] },
      skillMatch: {
        required: { met: ['Go'], unmet: ['SQL', 'Distributed systems'], percentage: 90 },
        preferred: { met: [], unmet: ['Kafka'], percentage: 40 },
      },
      resumeEdits: [
        { section: 'Experience', original: 'Built the backend API', suggested: 'Built the backend API serving 9000 users', reason: 'r1' },
        { section: 'Experience', original: 'Wrote tests', suggested: 'Wrote Go unit tests for the API', reason: 'r2' },
        { section: 'Experience', original: 'Reduced build time by 30%', suggested: 'Reduced build time by 30%', reason: 'r3' },
      ],
      summary: '  Solid fit on Go; SQL is the gap.  ',
    });
    const ctx = createContext({ resume: resume(), locale: 'ko', llm: fakeLlm });

    const m = await matchPosting(ctx, posting);

    expect(m.matchScore).toBe(100);
    expect(m.skillMatch.required.percentage).toBe(33);
    expect(m.skillMatch.preferred.percentage).toBe(0);
    expect(m.company).toBe('Northwind');
    expect(m.role).toBe('Software Engineer, New Grad');
    expect(m.summary).toBe('Solid fit on Go; SQL is the gap.');
    expect(m.posting).toMatchObject({ company: 'Northwind', source: 'jsonld', freshness: 'fresh' });
    expect(m.posting).not.toHaveProperty('text');

    const [fabricated, located, unchanged] = m.resumeEdits;
    expect(fabricated.suggested).toBe('Built the backend API');
    expect(fabricated.reason).toContain('원본 유지');
    expect(fabricated.target).toBeUndefined();
    expect(located.target).toEqual({ section: 'experience', id: 'e1', index: 2 });
    expect(unchanged.target).toBeUndefined();
    expect(ctx.emitted.match).toBe(m);

    const [, , payload, opts] = vi.mocked(callJson).mock.calls[0];
    expect(payload).toContain('<<<POSTING_START>>>');
    expect(payload).toContain('<<<RESUME_START>>>');
    expect(opts).toMatchObject({ llm: fakeLlm });
  });

  it('공고에 회사 · 직함이 없으면 모델이 읽은 값을 쓴다', async () => {
    vi.mocked(callJson).mockResolvedValueOnce({
      company: 'Northwind Inc',
      role: 'SWE',
      matchScore: 50,
      keywordGap: { matched: [], missing: [] },
      skillMatch: { required: { met: [], unmet: [], percentage: 0 }, preferred: { met: [], unmet: [], percentage: 0 } },
      resumeEdits: [],
      summary: '',
    });
    const ctx = createContext({ resume: resume(), llm: fakeLlm });
    const m = await matchPosting(ctx, { ...posting, company: '', title: '', source: 'pasted' });
    expect(m).toMatchObject({ company: 'Northwind Inc', role: 'SWE' });
    expect(m).not.toHaveProperty('summary');
  });
});

describe('writeCoverLetter', () => {
  it('조각을 넘기고, 마크다운을 걷고, 출처에 없는 수치를 경고한다', async () => {
    vi.mocked(callTextStream).mockImplementationOnce(async (_s, _u, _o, onDelta) => {
      const parts = ['**Dear Hiring Manager,**\n\n', '## Why Northwind\nI reduced build time by 30% ', 'and served 9000 users.\n\n\n\nSincerely,\nKim  '];
      for (const p of parts) onDelta(p);
      return parts.join('');
    });
    const ctx = createContext({ resume: resume(), llm: fakeLlm });
    const deltas: string[] = [];

    const letter = await writeCoverLetter(ctx, { posting, tone: 'warm', length: 'short' }, (t) => deltas.push(t));

    expect(deltas).toHaveLength(3);
    expect(letter.body).toBe('Dear Hiring Manager,\n\nWhy Northwind\nI reduced build time by 30% and served 9000 users.\n\nSincerely,\nKim');
    expect(letter.warnings).toEqual(['9000']);
    expect(letter).toMatchObject({ company: 'Northwind', role: 'Software Engineer, New Grad', tone: 'warm', length: 'short' });
    expect(letter.wordCount).toBe(17);
    expect(letter.posting).not.toHaveProperty('text');
    expect(ctx.emitted.coverLetter).toBe(letter);

    const [system, payload, opts] = vi.mocked(callTextStream).mock.calls[0];
    expect(system).toContain('150-220 words');
    expect(system).not.toMatch(new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']'));
    expect(payload).toContain('<<<POSTING_START>>>');
    expect(opts).toMatchObject({ llm: fakeLlm });
  });
});

describe('improveEntryBullets', () => {
  it('불릿마다 자리를 지키고, 날조 · 원문과 같은 대안 · 같은 성격의 둘째는 버린다', async () => {
    vi.mocked(callJson).mockResolvedValueOnce({
      items: [
        // 순서를 바꿔 돌려줘도 원문으로 짝을 찾습니다
        {
          original: 'Wrote tests',
          options: [
            { style: 'impact', text: 'Wrote tests.', why: 'same' },
            { style: 'concise', text: 'Wrote API unit tests', why: 'w' },
            { style: 'concise', text: 'Tested the API', why: 'second concise' },
          ],
        },
        {
          original: 'built the backend api',
          options: [
            { style: 'impact', text: 'Cut API latency 40% by rebuilding the backend', why: 'x' },
            { style: 'concise', text: 'Built backend API', why: 'y' },
          ],
        },
        { original: 'Reduced build time by 30%', options: [{ style: 'impact', text: 'Cut build time 30% by caching CI layers', why: 'z' }] },
      ],
    });
    const ctx = createContext({ resume: resume(), llm: fakeLlm });

    const s = await improveEntryBullets(ctx, { section: 'experience', id: 'e1' });

    expect(s).toMatchObject({ mode: 'improve', section: 'experience', id: 'e1' });
    expect(s.entryLabel).toContain('Acme');
    expect(s.items.map((i) => i.original)).toEqual(['Built the backend API', 'Reduced build time by 30%', 'Wrote tests']);
    expect(s.items[0].options).toEqual([{ text: 'Built backend API', style: 'concise', why: 'y' }]);
    expect(s.items[1].options.map((o) => o.style)).toEqual(['impact']);
    expect(s.items[2].options).toEqual([{ text: 'Wrote API unit tests', style: 'concise', why: 'w' }]);
    expect(ctx.emitted.bullets).toBe(s);

    const payload = String(vi.mocked(callJson).mock.calls[0][2]);
    expect(payload).toContain('"bullets":["Built the backend API","Reduced build time by 30%","Wrote tests"]');
  });

  it('불릿이 없으면 모델을 부르지 않고, 없는 항목은 ENTRY_NOT_FOUND', async () => {
    const ctx = createContext({ resume: resume(), llm: fakeLlm });
    const s = await improveEntryBullets(ctx, { section: 'projects', id: 'p1' });
    expect(s.items).toEqual([]);
    await expect(improveEntryBullets(ctx, { section: 'experience', id: 'nope' })).rejects.toMatchObject({ code: 'ENTRY_NOT_FOUND' });
    await expect(draftEntryBullets(ctx, { section: 'projects', id: 'e1', notes: 'x' })).rejects.toMatchObject({
      code: 'ENTRY_NOT_FOUND',
    });
    expect(callJson).not.toHaveBeenCalled();
  });
});

describe('draftEntryBullets', () => {
  it('메모 · 항목에 있는 수치만 남기고, 기존 불릿과 같은 것은 빼고, 최대 5개', async () => {
    vi.mocked(callJson).mockResolvedValueOnce({
      bullets: [
        { text: 'Built a payment API used by 1200 users', why: '메모의 사용자 수' },
        { text: 'Grew revenue 25%', why: '' },
        { text: 'Built the backend API.', why: 'dup' },
        { text: 'Designed the payment flow', why: '' },
        { text: 'Wrote integration tests for refunds', why: '' },
        { text: 'Documented the API for partners', why: '' },
        { text: 'Deployed the service on Cloudflare Workers', why: '' },
        { text: 'Reviewed pull requests weekly', why: '' },
      ],
    });
    const ctx = createContext({ resume: resume(), llm: fakeLlm });

    const s = await draftEntryBullets(ctx, { section: 'experience', id: 'e1', notes: '결제 API 만듦. 사용자 1200명. 빌드 30% 줄임' });

    expect(s.mode).toBe('draft');
    expect(s.items).toHaveLength(5);
    expect(s.items.every((i) => i.original === '' && i.options.length === 1 && i.options[0].style === 'draft')).toBe(true);
    const texts = s.items.map((i) => i.options[0].text);
    expect(texts[0]).toBe('Built a payment API used by 1200 users');
    expect(texts).not.toContain('Grew revenue 25%');
    expect(texts).not.toContain('Built the backend API.');

    const payload = String(vi.mocked(callJson).mock.calls[0][2]);
    expect(payload).toContain('<<<NOTES_START>>>');
  });
});
