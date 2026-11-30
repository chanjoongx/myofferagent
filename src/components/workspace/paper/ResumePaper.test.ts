import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { coerceResume } from '@/lib/resume/schema';
import { toJakePrintHtml } from '@/lib/resume/render/print-jake';
import ResumePaper, { type ResumePaperProps } from './ResumePaper';

const NOW = new Date('2026-11-30T12:00:00Z');
const HOSTILE = `<script>alert(1)</script> "q" 'a' & <img src=x onerror=alert(1)>`;

const doc = coerceResume({
  basics: { name: 'Jordan Lee', email: 'jordan@example.com', github: 'github.com/jordan', summary: "It's done. Ran on-call." },
  education: [{ school: 'Pacific University', degree: 'B.S.', major: 'CS', endDate: '2024-05' }],
  experience: [
    { company: 'Example Labs', title: 'Intern', startDate: '2024-06', endDate: '2024-09', bullets: ['Built (fast) tools'] },
  ],
  projects: [{ name: 'Offerboard', url: 'javascript:alert(1)', tech: ['Go'], bullets: ['Shipped it'] }],
  skills: { languages: ['Go'], tools: ['Git'] },
});

const render = (props: Partial<ResumePaperProps> = {}) =>
  renderToStaticMarkup(createElement(ResumePaper, { doc, density: 'normal', now: NOW, ...props }));

/** 태그와 <style> 을 뺀 글자(엔티티는 풀어서) */
function visibleText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

describe('ResumePaper', () => {
  it('인쇄 문서와 같은 글자를 같은 순서로 그립니다', () => {
    const print = toJakePrintHtml(doc, { now: NOW });
    const printBody = print.slice(print.indexOf('<body>'), print.indexOf('</body>'));
    expect(visibleText(render())).toBe(visibleText(printBody));
  });

  it('인쇄 문서와 같은 class 나무를 씁니다(줄바꿈이 같으려면 구조가 같아야 함)', () => {
    const classes = (html: string) => [...html.matchAll(/class="([^"]*)"/g)].map((m) => m[1]);
    const print = toJakePrintHtml(doc, { now: NOW });
    expect(classes(render())).toEqual(classes(print.slice(print.indexOf('<body>'))));
  });

  it('사용자 글자는 React 가 이스케이프합니다', () => {
    const hostile = coerceResume({
      basics: { name: HOSTILE, summary: HOSTILE },
      experience: [{ company: HOSTILE, title: HOSTILE, bullets: [HOSTILE] }],
    });
    const html = renderToStaticMarkup(createElement(ResumePaper, { doc: hostile, density: 'compact', now: NOW }));
    expect(html).not.toMatch(/<script|<img/i);
    expect(html).toContain('&lt;script&gt;');
  });

  it('고를 수 없는 종이에서는 안전한 링크만 새 탭으로 엽니다', () => {
    const html = render();
    expect(html).not.toMatch(/href="\s*javascript:/i);
    expect(html).toContain('href="https://github.com/jordan"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain('role="button"');
  });

  it('고를 수 있는 종이는 링크를 글자로 그리고 항목마다 버튼 역할을 붙입니다', () => {
    const html = render({ onSelect: () => {} });
    expect(html).not.toContain('<a ');
    // 머리 · 요약 · 교육 1 · 경험 1 · 프로젝트 1 · 기술 줄 2
    expect(html.match(/role="button"/g)).toHaveLength(7);
    expect(html.match(/tabindex="0"/g)).toHaveLength(7);
  });

  it('에이전트가 쓴 칸에서 나온 요소에만 AI 표시 속성을 붙입니다', () => {
    const html = render({ aiFields: new Set([`experience.${doc.experience[0].id}.bullets`]) });
    expect(html.match(/data-ai-generated/g)).toHaveLength(1);
    expect(html).toMatch(/<li class="jake-li" data-ai-generated[^>]*>Built/);
  });
});
