/**
 * ResumeDocument → Jake's Resume 모양의 인쇄용 HTML (브라우저 "PDF 로 저장" 의 원본)
 * ------------------------------------------------------------------
 * 앱 안의 PDF 는 이 문서 하나로 만듭니다(2026-11-30 옛 `print-html.ts` 를 대신함). 그 파일의 약속을 이어 지킵니다.
 *  - 모든 사용자 입력은 `esc()` 로 이스케이프합니다. 이 문서는 iframe `srcdoc` 에 들어가므로 빠뜨리면 곧 XSS 입니다.
 *    글자와 속성값이 들어가는 자리는 `serialize` 한 곳뿐이라 거기서만 이스케이프합니다.
 *  - 링크는 `safeHref`(jake-model.ts, latex.ts 와 같은 규칙)를 통과한 주소만 겁니다.
 *  - 옵션 값은 런타임에 다시 검사합니다. 타입은 지워지고, 값이 <style> 과 속성에 들어갑니다.
 *  - <title> 은 `resumeFileName` 이라 Chrome 이 PDF 파일 이름으로 씁니다.
 *  - @page 여백은 0 이고 여백은 종이 안쪽 padding 으로 잡습니다. Chrome 은 @page 여백이 약 8mm 를 넘으면
 *    URL · 날짜 · 쪽 번호 머리말을 끼워 넣어 그대로 PDF 에 찍힙니다. 두 쪽째에도 같은 여백이 생기도록
 *    box-decoration-break: clone.
 *  - AI 표시: <meta name="generator"> 와 종이 틀 한 곳의 `data-ai-generated` · `data-digital-source-type`(composite)
 *    만 넣습니다(브라우저 인쇄 PDF 에는 메타데이터를 넣을 수 없어 HTML 에만 남습니다).
 *
 * 화면 미리보기(`ResumePaper`)와 같은 모델 · 같은 요소 나무(`jake-tree.ts`) · 같은 CSS 라 줄바꿈이 같습니다.
 */

import { aiAttrs, GENERATOR } from '@/lib/ai-label';
import type { ResumeDocument } from '../schema';
import { jakeCss, jakeFontUrls } from './jake-css';
import { jakeModel, type JakeDensity } from './jake-model';
import { jakeRootClass, jakeTree, type JakeChild } from './jake-tree';
import { resumeFileName } from './shared';

export interface JakePrintOptions {
  density?: JakeDensity;
  /** 에이전트가 쓴 칸이 있으면 true. <meta name="generator"> 와 종이 틀에 AI 표시 속성을 한 번 넣습니다 */
  aiAssisted?: boolean;
  /** 섹션 순서 · 졸업 예정 판단의 기준일(테스트 고정용) */
  now?: Date;
}

/** HTML 이스케이프: 글자와 속성값 모두에 씁니다 */
export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TAGS = new Set(['div', 'span', 'a', 'section', 'h2', 'ul', 'li', 'p']);

function serialize(node: JakeChild): string {
  if (typeof node === 'string') return esc(node);
  // 태그 이름은 나무가 정한 고정값이지만, 문자열로 나가는 자리라 한 번 더 막아 둡니다
  const tag = TAGS.has(node.tag) ? node.tag : 'span';
  let attrs = '';
  if (node.cls) attrs += ` class="${esc(node.cls)}"`;
  if (node.href) attrs += ` href="${esc(node.href)}"`;
  if (typeof node.jd === 'number' && Number.isFinite(node.jd)) attrs += ` style="--jd:${node.jd.toFixed(3)}"`;
  return `<${tag}${attrs}>${node.kids.map(serialize).join('')}</${tag}>`;
}

/** 한글이 있으면 문서 언어를 ko 로(줄바꿈 규칙이 달라집니다) */
export function jakeLang(doc: ResumeDocument): 'ko' | 'en' {
  const sample = [
    doc.basics.name,
    doc.basics.summary,
    ...doc.experience.flatMap((x) => [x.company, x.title, ...x.bullets]),
    ...doc.projects.flatMap((p) => [p.name, ...p.bullets]),
    ...doc.education.flatMap((e) => [e.school, ...e.highlights]),
  ].join(' ');
  return /[ㄱ-힣]/.test(sample) ? 'ko' : 'en';
}

export function toJakePrintHtml(doc: ResumeDocument, options: JakePrintOptions = {}): string {
  // 옵션은 <style> · 속성에 들어가므로 정해진 값만 받습니다(타입은 런타임에 지워짐)
  const opts = (options ?? {}) as Partial<Record<keyof JakePrintOptions, unknown>>;
  const density: JakeDensity = opts.density === 'compact' ? 'compact' : 'normal';
  const aiAssisted = opts.aiAssisted === true;
  const now = opts.now instanceof Date && Number.isFinite(opts.now.getTime()) ? opts.now : new Date();

  const model = jakeModel(doc, now);
  const title = resumeFileName(doc, '').replace(/\.$/, '');
  const ai = aiAssisted
    ? Object.entries(aiAttrs('composite'))
        .map(([k, v]) => ` ${k}="${esc(v)}"`)
        .join('')
    : '';
  // 글꼴을 문서를 읽자마자 받기 시작합니다. 인쇄 직전에 받기 시작하면 첫 인쇄가 대체 글꼴로 나올 수 있습니다
  const preload = jakeFontUrls(density)
    .map((u) => `<link rel="preload" href="${esc(u)}" as="font" type="font/otf" crossorigin>`)
    .join('\n');
  const root = `.jake.jake--${density}`;
  const print = `@page{size:letter;margin:0}
html,body{margin:0;padding:0;background:#fff}
${root}{min-height:0;-webkit-box-decoration-break:clone;box-decoration-break:clone}`;
  const body = jakeTree(model, density).map(serialize).join('');

  return `<!DOCTYPE html>
<html lang="${jakeLang(doc)}">
<head>
<meta charset="utf-8">
<title>${esc(title)}</title>
${aiAssisted ? `<meta name="generator" content="${esc(GENERATOR)}">\n` : ''}${preload}
<style>${jakeCss(density)}
${print}</style>
</head>
<body><div class="${jakeRootClass(density)}"${ai}>${body}</div></body>
</html>`;
}
