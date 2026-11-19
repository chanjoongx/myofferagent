import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { coerceResume } from './schema';
import { docxAiProperties, toResumeJson, withMarkdownAiNote } from './ai-metadata';
import { toDocxBlob } from './render/docx';
import { toMarkdown } from './render/markdown';
import { DIGITAL_SOURCE_TYPE } from '@/lib/ai-label';

const doc = coerceResume({
  basics: { name: 'Jiwoo Park', email: 'jiwoo@example.com', summary: 'Backend-focused CS student' },
  education: [{ id: 'edu1', school: 'Seoul National University', degree: 'B.S.' }],
  experience: [{ id: 'exp1', company: 'Acme', title: 'Intern', bullets: ['Built a REST API serving 2k daily users'] }],
  targetRole: 'Software Engineer Intern',
});

/** 이 앱에서 "다시 불러오기"는 `coerceResume(JSON.parse(...))` 입니다(localStorage · 요청 본문과 같은 길) */
const reload = (json: string) => coerceResume(JSON.parse(json));

describe('JSON 내보내기의 AI 메타데이터', () => {
  it('에이전트가 쓴 칸이 있으면 aiGenerated · digitalSourceType · generator · aiFields 를 싣는다', () => {
    const parsed = JSON.parse(toResumeJson(doc, ['experience.exp1.bullets', 'basics.summary']));
    expect(parsed).toMatchObject({
      generator: 'My Offer Agent',
      aiGenerated: true,
      digitalSourceType: DIGITAL_SOURCE_TYPE.composite,
      aiFields: ['basics.summary', 'experience.exp1.bullets'],
    });
  });

  it('사람만 쓴 이력서는 aiGenerated: false 이고 출처 유형을 넣지 않는다', () => {
    const parsed = JSON.parse(toResumeJson(doc, []));
    expect(parsed.aiGenerated).toBe(false);
    expect(parsed).not.toHaveProperty('digitalSourceType');
    expect(parsed).not.toHaveProperty('aiFields');
  });

  it('새 필드가 있어도 같은 이력서로 다시 읽힌다(모르는 키는 버림)', () => {
    expect(reload(toResumeJson(doc, ['basics.summary']))).toEqual(doc);
    expect(reload(toResumeJson(doc, []))).toEqual(doc);
  });

  it('새 필드가 없는 예전 내보내기도 그대로 읽힌다', () => {
    expect(reload(JSON.stringify(doc, null, 2))).toEqual(doc);
  });
});

describe('Markdown 내보내기의 AI 표시', () => {
  it('끝에 HTML 주석 한 줄을 붙이고 본문은 그대로 둔다', () => {
    const md = toMarkdown(doc);
    const marked = withMarkdownAiNote(md, true);
    expect(marked.startsWith(md.trimEnd())).toBe(true);
    const tail = marked.trimEnd().split('\n').at(-1) ?? '';
    expect(tail).toMatch(/^<!-- AI-assisted: .* -->$/);
    expect(tail).toContain(DIGITAL_SOURCE_TYPE.composite);
  });

  it('사람만 쓴 이력서에는 붙이지 않는다', () => {
    const md = toMarkdown(doc);
    expect(withMarkdownAiNote(md, false)).toBe(md);
  });
});

describe('DOCX 내보내기의 AI 메타데이터', () => {
  it('속성 객체: AI 이면 설명과 사용자 지정 속성 셋', () => {
    expect(docxAiProperties(true).customProperties.map((p) => p.name)).toEqual([
      'Generator',
      'AIGenerated',
      'DigitalSourceType',
    ]);
    expect(docxAiProperties(false)).not.toHaveProperty('description');
  });

  it('실제 .docx 의 docProps 에 들어가고 문서는 그대로 열린다', async () => {
    const blob = await toDocxBlob(doc, { aiAssisted: true });
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const custom = (await zip.file('docProps/custom.xml')?.async('string')) ?? '';
    const core = (await zip.file('docProps/core.xml')?.async('string')) ?? '';
    const body = (await zip.file('word/document.xml')?.async('string')) ?? '';
    expect(custom).toContain('DigitalSourceType');
    expect(custom).toContain(DIGITAL_SOURCE_TYPE.composite);
    expect(custom).toMatch(/AIGenerated[\s\S]*true/);
    expect(core).toContain('AI-assisted');
    expect(body).toContain('Seoul National University');
  });

  it('사람만 쓴 이력서는 AIGenerated false 이고 출처 유형이 없다', async () => {
    const blob = await toDocxBlob(doc);
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const custom = (await zip.file('docProps/custom.xml')?.async('string')) ?? '';
    expect(custom).toMatch(/AIGenerated[\s\S]*false/);
    expect(custom).not.toContain('DigitalSourceType');
  });
});
