import { describe, expect, it } from 'vitest';
import { coerceResume, emptyResume } from '@/lib/resume/schema';
import { jakeCss } from './jake-css';
import { toJakePrintHtml, type JakePrintOptions } from './print-jake';
import { formatDateRange } from './shared';

const NOW = new Date('2026-11-30T12:00:00Z');
// 줄표 검사용 패턴. 소스에 줄표 글자를 쓰지 않으려고 코드 포인트로 만듭니다
const DASH = new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`, 'g');

const HOSTILE = `<script>alert(1)</script> "q" 'a' & <img src=x onerror=alert(1)>`;

const sample = coerceResume({
  basics: {
    name: 'Jordan Lee',
    email: 'jordan@example.com',
    github: 'github.com/jordan',
    summary: 'Backend engineer. Built data pipelines.',
  },
  education: [{ school: 'Pacific University', degree: 'B.S.', major: 'CS', endDate: '2024-05' }],
  experience: [
    {
      company: 'Example Labs',
      title: 'Software Engineer Intern',
      startDate: '2024-06',
      endDate: '2024-09',
      bullets: ['Built an efficient workflow for office staff'],
    },
  ],
  skills: { languages: ['Go', 'TypeScript'] },
});

const bodyOf = (html: string) => html.slice(html.indexOf('<body>'));

describe('toJakePrintHtml', () => {
  it('사용자 글자는 글자와 속성값 모두 이스케이프합니다', () => {
    const doc = coerceResume({
      basics: { name: HOSTILE, summary: HOSTILE, website: `example.com/?q="><script>` },
      experience: [{ company: HOSTILE, title: HOSTILE, bullets: [HOSTILE] }],
      skills: { languages: [HOSTILE] },
    });
    const html = toJakePrintHtml(doc, { now: NOW });
    expect(html).not.toMatch(/<script|<img|onerror=alert\(1\)>/i);
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(bodyOf(html)).toContain('&amp;');
    // 제목 칸(<title>)도 이스케이프됩니다
    expect(html).not.toMatch(/<title>[^<]*<script/);
    // 속성값 밖으로 나가지 못합니다: href 는 한 따옴표 안에서 끝납니다
    for (const m of html.matchAll(/href="([^"]*)"/g)) expect(m[1]).not.toMatch(/[<>"]/);
  });

  it('javascript: 링크는 href 로 나가지 않습니다', () => {
    const doc = coerceResume({
      basics: { name: 'A B', github: 'javascript:alert(1)', linkedin: 'JAVASCRIPT:alert(2)' },
      projects: [{ name: 'Evil', url: 'javascript:alert(3)', bullets: ['x'] }],
    });
    const html = toJakePrintHtml(doc, { now: NOW });
    expect(html).not.toMatch(/href="\s*javascript:/i);
    expect(html.match(/<a /g)).toBeNull();
  });

  it('빈 문서도 완결된 문서를 내고 섹션은 없습니다', () => {
    const html = toJakePrintHtml(emptyResume(), { now: NOW });
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<body><div class="jake jake--normal"></div></body>');
    expect(html).not.toContain('<section');
  });

  it('잘못된 옵션은 기본값으로 돌립니다', () => {
    const bad = { density: 'huge;}</style><script>', aiAssisted: 'yes', now: new Date('nope') } as unknown as JakePrintOptions;
    const html = toJakePrintHtml(sample, bad);
    expect(html).toContain('class="jake jake--normal"');
    expect(html).not.toContain('huge');
    expect(html).not.toContain('name="generator"');
    expect(() => toJakePrintHtml(sample, null as unknown as JakePrintOptions)).not.toThrow();
  });

  it('compact 는 9pt 글꼴과 compact 틀을 씁니다', () => {
    const html = toJakePrintHtml(sample, { now: NOW, density: 'compact' });
    expect(html).toContain('class="jake jake--compact"');
    expect(html).toContain('/fonts/lm/lmroman9-regular.otf');
    expect(html).toContain(jakeCss('compact'));
  });

  it('AI 표시는 문서에 한 번만(meta generator 와 종이 틀 속성)', () => {
    const html = toJakePrintHtml(sample, { now: NOW, aiAssisted: true });
    expect(html.match(/<meta name="generator" content="My Offer Agent">/g)).toHaveLength(1);
    expect(html.match(/data-ai-generated=/g)).toHaveLength(1);
    expect(toJakePrintHtml(sample, { now: NOW })).not.toContain('data-ai-generated');
  });

  it('글꼴은 같은 출처의 원본 OTF 를 미리 받고 @page 는 Letter 에 여백 0 입니다', () => {
    const html = toJakePrintHtml(sample, { now: NOW });
    expect(html).toMatch(/<link rel="preload" href="\/fonts\/lm\/lmroman10-regular\.otf" as="font"/);
    expect(html).toContain('@page{size:letter;margin:0}');
    expect(html).not.toMatch(/https?:\/\/[^"]*fonts/);
  });

  // 옛 print-html.ts 의 ATS 약속을 이어 봅니다: 표 · 머리말 요소가 없고 섹션 제목은 표준 영문 이름
  it('ATS 가 읽기 쉬운 구조입니다(레이아웃 표 · header · footer 없음, 표준 섹션 이름)', () => {
    const html = toJakePrintHtml(sample, { now: NOW });
    expect(html).not.toMatch(/<table|<header|<footer/);
    expect(html).toContain('<h2 class="jake-h">Education</h2>');
    expect(html).toContain('<h2 class="jake-h">Experience</h2>');
  });

  it('한글이 있으면 lang 이 ko 입니다', () => {
    expect(toJakePrintHtml(coerceResume({ basics: { name: '이서준' } }), { now: NOW })).toContain('<html lang="ko">');
    expect(toJakePrintHtml(sample, { now: NOW })).toContain('<html lang="en">');
  });

  it('줄표 글자는 사용자 입력과 formatDateRange 결과에서만 나옵니다', () => {
    const noDates = coerceResume({ ...sample, education: [], experience: [{ ...sample.experience[0], startDate: '', endDate: '' }] });
    expect(toJakePrintHtml(noDates, { now: NOW }).match(DASH)).toBeNull();

    const html = toJakePrintHtml(sample, { now: NOW });
    const range = formatDateRange('2024-06', '2024-09', false);
    expect(bodyOf(html)).toContain(range);
    expect(html.match(DASH)).toHaveLength(range.match(DASH)?.length ?? 0);
  });

  it('합자 없이 낱자로 찍습니다(efficient 가 그대로)', () => {
    const html = toJakePrintHtml(sample, { now: NOW });
    expect(html).toContain('efficient');
    expect(html).toMatch(/font-variant-ligatures:\s*none/);
    expect(html).not.toMatch(/[\uFB00-\uFB06]/);
  });
});
