/**
 * Jake's Resume 종이의 CSS (화면 미리보기와 인쇄 문서가 함께 씀)
 * ------------------------------------------------------------------
 * 목표는 LaTeX(`toLatex`) 컴파일 결과와 **줄바꿈 · 세로 길이**가 같은 것입니다. 그래야 앱이 이 HTML 로
 * "한 장에 들어가는지"를 재도 LaTeX 판과 같은 답이 나옵니다(서버에서 LaTeX 를 돌릴 수 없습니다: Cloudflare Workers).
 *
 * 그래서 치수는 전부 pt · in 이고, 값은 `toLatex` 결과를 tectonic(XeTeX)으로 컴파일한 PDF 에서 잰 것입니다.
 *  - 단위: TeX 의 pt 는 1/72.27in, CSS 의 pt 는 1/72in 입니다. 아래 표는 CSS pt(= PDF bp)로 적었습니다.
 *  - 글꼴: Latin Modern 원본 OTF(`public/fonts/lm/`). LaTeX 는 크기마다 광학 크기가 다른 파일을 씁니다
 *    (10 ~ 11pt 는 lmroman10, 9pt 는 lmroman9, \Huge 굵은 이름은 lmroman12, 섹션 제목은 lmromancaps10).
 *    같은 파일을 같은 크기에 써야 글자 폭이 같아 줄바꿈이 맞습니다.
 *  - 세로: TeX 는 기준선 사이 거리로 쌓고 CSS 는 줄 상자로 쌓습니다. 모든 면의 ascent · descent 를
 *    0.806 · 0.194 로 덮어써(@font-face override) 줄 상자 안 기준선 자리를 계산할 수 있게 하고,
 *    "TeX 기준선 거리 - 앞 블록의 기준선 아래 몫 - 뒤 블록의 기준선 위 몫" 을 margin-top 으로 씁니다.
 *    margin 은 위쪽에만 두어 형제끼리 접히지 않게 하고, 담는 블록은 flow-root 라 자식 margin 이 새지 않습니다.
 *  - 가로 줄바꿈: TeX 는 \raggedright 에서도 줄이 조금 넘치면 낱말 사이를 공짜로 줄여 한 줄에 넣습니다
 *    (나쁨 0 인 범위: 줄이는 양이 낱말 사이 줄임 폭 합의 17% 미만). 브라우저는 자연 폭으로만 줄을 채우므로
 *    word-spacing 을 그만큼 음수로 두어 같은 기준으로 끊습니다. 문장 부호 뒤 공백은 TeX 의 space factor 대로
 *    넓히거나 덜 줄입니다(.jake-s3000 등, jake-model.ts 의 spaceRuns).
 *  - 불릿 끝: 원본 `\resumeItem` 은 글 뒤에 공백과 \vspace 를 남겨, 마지막 줄이 거의 차면 TeX 가 빈 줄을
 *    하나 더 만듭니다. 이 앱의 LaTeX 판(latex.ts)은 그 공백을 없앴으므로 여기서도 글 끝에 아무것도 두지
 *    않습니다(예전에는 빈 inline-block 으로 그 빈 줄까지 흉내 냈습니다).
 *  - 표 행(학교 · 직함 줄)은 TeX 의 tabular 처럼 줄을 바꾸지 않습니다. 너무 길면 LaTeX 판처럼 오른쪽으로 넘칩니다.
 *
 * 색은 검정 · 흰색으로 고정합니다. 다크 모드와 상관없는 "종이" 입니다.
 * 이 문자열에는 사용자 입력이 들어가지 않습니다(밀도 값에서만 만듦). 그래서 `<style>` 에 그대로 넣어도 됩니다.
 */

import type { JakeDensity, JakeGap } from './jake-model';

/** TeX pt → CSS pt */
const TEX = 72 / 72.27;

/** @font-face 가 덮어쓰는 ascent(em). descent 는 1 - ASC */
const ASC = 0.806;

/**
 * 줄 상자 위 끝에서 기준선까지(pt). Chromium 은 글꼴 ascent · descent 를 정수 px 로 반올림하고, 줄 간격의
 * 남는 몫(half-leading)은 위쪽에 정수 px 로 내림해 줍니다(LayoutNG `AddLeading`). 그 규칙대로 계산해야
 * 기준선 사이 거리가 TeX 와 맞습니다. 다른 엔진은 반올림 규칙이 달라 블록마다 1pt 안쪽으로 어긋날 수
 * 있지만, 오차는 블록 종류마다 일정해 아래로 쌓이지 않습니다(margin 이 앞뒤 오차를 서로 지움).
 */
function baselineInBox(size: number, lineHeight: number): number {
  const px = 4 / 3;
  const s = size * px;
  const a = Math.round(ASC * s);
  const d = Math.round((1 - ASC) * s);
  return (a + Math.floor((lineHeight * px - a - d) / 2)) / px;
}

type Face = 'lm10' | 'lm9' | 'caps' | 'name';
interface Font {
  face: Face;
  size: number;
  lead: number;
}

interface Metrics {
  /** 본문 작은 글씨(\small)와 보통 크기(\normalsize)의 글꼴 · 크기 · 줄 간격 */
  small: Font;
  norm: Font;
  /** 불릿 글이 시작하는 자리(바깥 목록 왼쪽에서). 원본 2단 목록의 2.2em(문서 기본 크기) */
  bulletIndent: number;
  /** 불릿 점: 지름, 중심(글 시작점과 기준선에서 잰 거리) */
  dot: { d: number; dx: number; dy: number };
  /** 작은 글씨의 공백 폭(pt). 줄임 폭과 문장 끝에 더하는 폭은 그 1/3 입니다(XeTeX 의 Latin Modern) */
  space: number;
  /** TeX 기준선 사이 거리(bp). top-* 는 글자 영역 위에서 첫 기준선까지 */
  gaps: Record<JakeGap, number>;
  /** 위 표에 없는 두 거리: 불릿과 불릿, 표 1행과 2행 */
  bulletBullet: number;
  majorMinor: number;
  /** 연락처 마지막 줄에 깊은 밑줄이 있을 때 다음 섹션 제목이 더 내려가는 양 */
  deepExtra: number;
}

/* 측정값: `toLatex` 의 11pt(normal) · 10pt(compact) 결과를 tectonic 0.16.9 로 컴파일한 PDF 를 pdfjs 로 읽은
 * 기준선 위치(2026-11-30, 문서 17개). 같은 종류의 간격은 문서마다 0.01pt 안으로 같았고, 글자 높이에 따라
 * 달라지는 것(-tall · -d)은 따로 적었습니다. minor-bullet 은 첫 줄의 가장 높은 글자에 따라 0 ~ 0.22pt
 * 오르내려 가운데 값을 씁니다. 첫 기준선(top-name)은 이름 글자에 따라 ±0.2pt 움직입니다. */
const NORMAL: Metrics = {
  small: { face: 'lm10', size: 10 * TEX, lead: 12 * TEX },
  norm: { face: 'lm10', size: 10.95 * TEX, lead: 13.6 * TEX },
  bulletIndent: 2.2 * 10.95 * TEX,
  dot: { d: 2.7, dx: -7.362, dy: -2.795 },
  space: 3.33 * TEX,
  bulletBullet: 13.948,
  majorMinor: 13.549,
  deepExtra: 1.295,
  gaps: {
    'top-name': 17.202,
    'top-summary': 10.959,
    'top-heading': 10.959,
    'name-contact': 12.951,
    'name-contact-d': 14.422,
    'name-summary': 23.911,
    'name-heading': 26.419,
    'contact-summary': 23.91,
    'contact-heading': 26.419,
    'summary-heading': 26.419,
    'heading-major': 17.908,
    'heading-project': 19.9,
    'heading-skill': 17.439,
    'heading-skill-tall': 17.888,
    'minor-bullet': 14.077,
    'minor-bullet-tall': 14.526,
    'project-bullet': 13.965,
    'minor-major': 18.61,
    'bullet-major': 18.032,
    'bullet-project': 20.007,
    'project-project': 15.542,
    'minor-heading': 20.322,
    'project-heading': 19.463,
    'bullet-heading': 23.928,
  },
};

const COMPACT: Metrics = {
  small: { face: 'lm9', size: 9 * TEX, lead: 11 * TEX },
  norm: { face: 'lm10', size: 10 * TEX, lead: 12 * TEX },
  bulletIndent: 2.2 * 10 * TEX,
  dot: { d: 2.45, dx: -6.782, dy: -2.56 },
  space: 3.087 * TEX,
  bulletBullet: 12.951,
  majorMinor: 11.955,
  deepExtra: 1.046,
  gaps: {
    'top-name': 17.202,
    'top-summary': 9.963,
    'top-heading': 9.963,
    'name-contact': 11.955,
    'name-contact-d': 13.675,
    'name-summary': 20.922,
    'name-heading': 24.992,
    'contact-summary': 20.922,
    'contact-heading': 24.991,
    'summary-heading': 24.991,
    'heading-major': 15.854,
    'heading-project': 17.846,
    'heading-skill': 15.799,
    'heading-skill-tall': 16.202,
    'minor-bullet': 11.9,
    'minor-bullet-tall': 12.304,
    'project-bullet': 12.055,
    'minor-major': 15.542,
    'bullet-major': 14.944,
    'bullet-project': 16.837,
    'project-project': 12.951,
    'minor-heading': 18.416,
    'project-heading': 18.117,
    'bullet-heading': 22.002,
  },
};

const METRICS: Record<JakeDensity, Metrics> = { normal: NORMAL, compact: COMPACT };

/** 종이와 글자 영역(원본: 여백 0.5in, 글자 영역 7.5in × 10in) */
export const JAKE_PAGE = {
  widthIn: 8.5,
  heightIn: 11,
  marginPt: 36,
  textWidthPt: 540,
  textHeightPt: 720,
} as const;

const density = (d: unknown): JakeDensity => (d === 'compact' ? 'compact' : 'normal');

/**
 * 마지막 줄의 기준선 아래 몫(pt). TeX 는 마지막 기준선이 글자 영역 안이면 한 쪽에 넣으므로,
 * 내용 높이에서 이만큼 빼고 글자 영역 높이와 견줍니다(`use-page-fit.ts`). 인쇄의 아래 여백도 이만큼 줄입니다.
 */
export function jakeTailPt(d: JakeDensity): number {
  const s = METRICS[density(d)].small;
  return s.lead - baselineInBox(s.size, s.lead);
}

const FONT_DIR = '/fonts/lm/';
const FONT_FILES = {
  lm10: ['lmroman10-regular.otf', 'lmroman10-bold.otf', 'lmroman10-italic.otf'].map((f) => FONT_DIR + f),
  lm9: ['lmroman9-regular.otf', 'lmroman9-bold.otf', 'lmroman9-italic.otf'].map((f) => FONT_DIR + f),
  caps: FONT_DIR + 'lmromancaps10-regular.otf',
  name: FONT_DIR + 'lmroman12-bold.otf',
};

/** 이 밀도가 쓰는 글꼴 파일(인쇄 문서의 preload 용) */
export function jakeFontUrls(d: JakeDensity): string[] {
  return [FONT_FILES.name, FONT_FILES.caps, ...FONT_FILES.lm10, ...(density(d) === 'compact' ? FONT_FILES.lm9 : [])];
}

/** 글꼴이 다 떴는지 `document.fonts.load` · `check` 로 볼 때 쓰는 값들(굵기 · 기울임까지) */
export function jakeFontChecks(d: JakeDensity): string[] {
  const out = ["700 24pt 'JakeLM12'", "12pt 'JakeLMCaps'", "10pt 'JakeLM10'", "700 10pt 'JakeLM10'", "italic 10pt 'JakeLM10'"];
  if (density(d) === 'compact') out.push("9pt 'JakeLM9'", "700 9pt 'JakeLM9'", "italic 9pt 'JakeLM9'");
  return out;
}

/* 한글 등 Latin Modern 에 없는 글자는 시스템 글꼴로(옛 print-html.ts 와 같은 줄). 지정하지 않으면 OS 기본
 * 글꼴로 떨어져 기기마다 줄바꿈이 달라집니다 */
const FALLBACK = `'Malgun Gothic', 'Apple SD Gothic Neo', serif`;
const FAMILY: Record<Face, string> = {
  lm10: `'JakeLM10', ${FALLBACK}`,
  lm9: `'JakeLM9', ${FALLBACK}`,
  caps: `'JakeLMCaps', ${FALLBACK}`,
  name: `'JakeLM12', ${FALLBACK}`,
};

function fontFaces(): string {
  // 모든 면의 세로 치수를 같게 덮어씁니다. 원본 hhea 값은 면마다 달라 한 줄에 굵은 글자와 보통 글자가
  // 섞이면 줄 상자가 조금씩 커집니다
  const face = (family: string, url: string, weight: number, style: string) =>
    `@font-face{font-family:'${family}';src:url('${url}') format('opentype');font-weight:${weight};` +
    `font-style:${style};font-display:block;ascent-override:${ASC * 100}%;` +
    `descent-override:${Math.round((1 - ASC) * 1000) / 10}%;line-gap-override:0%}`;
  const [r10, b10, i10] = FONT_FILES.lm10;
  const [r9, b9, i9] = FONT_FILES.lm9;
  return [
    face('JakeLM10', r10, 400, 'normal'),
    face('JakeLM10', b10, 700, 'normal'),
    face('JakeLM10', i10, 400, 'italic'),
    face('JakeLM9', r9, 400, 'normal'),
    face('JakeLM9', b9, 700, 'normal'),
    face('JakeLM9', i9, 400, 'italic'),
    face('JakeLMCaps', FONT_FILES.caps, 400, 'normal'),
    face('JakeLM12', FONT_FILES.name, 700, 'normal'),
  ].join('\n');
}

/** 숫자를 CSS pt 로(소수 셋째 자리) */
const pt = (n: number) => `${Math.round(n * 1000) / 1000}pt`;

type Kind = 'top' | 'name' | 'contact' | 'summary' | 'heading' | 'major' | 'minor' | 'project' | 'bullet' | 'skill';

export function jakeCss(dIn: JakeDensity): string {
  const d = density(dIn);
  const m = METRICS[d];
  const root = `.jake.jake--${d}`;
  const nameSize = 24.88 * TEX;
  const headSize = 12 * TEX;
  // 이름 · 섹션 제목은 한 줄짜리라 줄 상자 높이를 반올림된 글꼴 높이(33px · 16px)에 딱 맞춥니다.
  // half-leading 이 0 근처면 내림이 0 과 -1 사이를 오가 기준선이 1px 튀기 때문입니다
  const nameLead = 24.75;
  const headLead = 12;
  const rule = 0.4 * TEX;
  // 섹션 제목의 선: titlesec 의 \titlerule 은 \large 버팀(0.3 x 14pt) 바로 아래에 붙습니다.
  // border 로 그리면 Chromium 이 1px 미만 테두리를 1px 로 올려 제목마다 0.35pt 씩 아래가 밀려서, 상자
  // 높이는 padding 으로 잡고 선은 ::after 배경으로 그립니다
  const ruleOffset = 4.2 * TEX;

  // 블록 종류별 글자 크기(S)와 줄 상자 높이(L)
  const box: Record<Exclude<Kind, 'top'>, { S: number; L: number }> = {
    name: { S: nameSize, L: nameLead },
    contact: { S: m.small.size, L: m.small.lead },
    summary: { S: m.small.size, L: m.small.lead },
    heading: { S: headSize, L: headLead },
    major: { S: m.norm.size, L: m.norm.lead },
    minor: { S: m.small.size, L: m.small.lead },
    project: { S: m.norm.size, L: m.norm.lead },
    bullet: { S: m.small.size, L: m.small.lead },
    skill: { S: m.small.size, L: m.small.lead },
  };
  const above = (k: Kind) => (k === 'top' ? 0 : baselineInBox(box[k].S, box[k].L));
  const lineBelow = (k: Exclude<Kind, 'top'>) => box[k].L - baselineInBox(box[k].S, box[k].L);
  // 섹션 제목은 아래에 선이 붙어 상자 아래 끝이 선 아랫면입니다
  const below = (k: Kind) => (k === 'top' ? 0 : k === 'heading' ? ruleOffset + rule : lineBelow(k));
  const between = (dist: number, prev: Kind, next: Kind) => dist - below(prev) - above(next);

  const gapRules = (Object.entries(m.gaps) as Array<[JakeGap, number]>)
    .map(([key, dist]) => {
      const [prev, next] = key.split('-') as [Kind, Kind];
      return `${root} .jg-${key}{margin-top:${pt(between(dist, prev, next))}}`;
    })
    .join('\n');
  const deep = `${root} .jg-contact-heading.jg-deep{margin-top:${pt(between(m.gaps['contact-heading'] + m.deepExtra, 'contact', 'heading'))}}`;

  // 나쁨 0 으로 줄일 수 있는 폭(공백 하나당): 줄임 폭(공백/3)의 0.1717 배
  const ws = (-0.1717 * m.space) / 3;
  const font = (f: Font) => `font-family:${FAMILY[f.face]};font-size:${pt(f.size)};line-height:${pt(f.lead)}`;
  const indent = pt(0.15 * 72);
  // TeX 의 \underline: 글자 깊이 + 3 x 0.4pt 아래에 0.4pt 선. --jd 는 그 글자들의 가장 깊은 내림(em)
  const underlineGap = 1.2 * TEX;

  return `${fontFaces()}
${root}{box-sizing:border-box;position:relative;width:${JAKE_PAGE.widthIn}in;min-height:${JAKE_PAGE.heightIn}in;
padding:${pt(JAKE_PAGE.marginPt)} ${pt(JAKE_PAGE.marginPt)} ${pt(JAKE_PAGE.marginPt - jakeTailPt(d))};
background:#fff;color:#000;text-align:left;${font(m.small)};font-weight:400;font-style:normal;
font-variant-ligatures:none;font-feature-settings:'liga' 0,'clig' 0;font-kerning:normal;
letter-spacing:0;word-spacing:${pt(ws)};text-transform:none;text-indent:0;white-space:normal;
-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-print-color-adjust:exact;print-color-adjust:exact}
${root} *{box-sizing:border-box;margin:0;padding:0;border:0;font:inherit;color:inherit;letter-spacing:inherit;
word-spacing:inherit;font-variant-ligatures:inherit;font-feature-settings:inherit;text-decoration:none;background:none}
${root} .jake-head,${root} .jake-sec,${root} .jake-entry,${root} .jake-list,${root} .jake-skills{display:flow-root}
${root} .jake-name{font-family:${FAMILY.name};font-weight:700;font-size:${pt(nameSize)};line-height:${pt(nameLead)};text-align:center;overflow-wrap:anywhere}
${root} .jake-contact{text-align:center;overflow-wrap:anywhere}
${root} .jake-k{white-space:nowrap}
${root} .jake-u{text-decoration:underline;text-decoration-thickness:${pt(rule)};text-underline-offset:calc(var(--jd,0) * 1em + ${pt(underlineGap)});text-decoration-skip-ink:none}
${root} .jake-h{font-family:${FAMILY.caps};font-weight:400;font-size:${pt(headSize)};line-height:${pt(headLead)};
position:relative;padding-bottom:${pt(ruleOffset + rule - lineBelow('heading'))};break-after:avoid;page-break-after:avoid}
${root} .jake-h::after{content:'';position:absolute;left:0;right:0;bottom:0;height:${pt(rule)};background:#000}
${root} .jake-list,${root} .jake-skills{padding-left:${indent}}
${root} .jake-rows{break-inside:avoid;page-break-inside:avoid;break-after:avoid;page-break-after:avoid}
${root} .jake-row{display:flex;justify-content:space-between;align-items:baseline;width:${pt(0.97 * JAKE_PAGE.textWidthPt)};white-space:nowrap}
${root} .jake-l{flex:0 0 auto}
${root} .jake-r{flex:0 0 auto;margin-left:auto;text-align:right}
${root} .jake-row--major{${font(m.norm)};min-height:${pt(m.norm.lead)}}
${root} .jake-row--major .jake-l{font-weight:700}
${root} .jake-row--minor{${font(m.small)};font-style:italic;min-height:${pt(m.small.lead)};margin-top:${pt(between(m.majorMinor, 'major', 'minor'))}}
${root} .jake-row--project{${font(m.norm)};min-height:${pt(m.norm.lead)}}
${root} .jake-row--project .jake-l>*{font-family:${FAMILY[m.small.face]};font-size:${pt(m.small.size)};line-height:0}
${root} .jake-b{font-weight:700}
${root} .jake-i{font-style:italic}
${root} .jake-ul{list-style:none;padding-left:${pt(m.bulletIndent)};${font(m.small)}}
${root} .jake-li{position:relative;overflow-wrap:anywhere;break-inside:avoid;page-break-inside:avoid}
${root} .jake-li+.jake-li{margin-top:${pt(between(m.bulletBullet, 'bullet', 'bullet'))}}
${root} .jake-li::before{content:'';position:absolute;left:${pt(m.dot.dx - m.dot.d / 2)};top:${pt(above('bullet') + m.dot.dy - m.dot.d / 2)};
width:${pt(m.dot.d)};height:${pt(m.dot.d)};border-radius:50%;background:#000}
${root} .jake-summary{${font(m.small)};overflow-wrap:anywhere}
${root} .jake-skills{${font(m.small)}}
${root} .jake-skill{overflow-wrap:anywhere}
${root} .jake-s3000{word-spacing:${pt(m.space / 3 + ws / 3)}}
${root} .jake-s2000{word-spacing:${pt(m.space / 3 + ws / 2)}}
${root} .jake-s1500{word-spacing:${pt(ws / 1.5)}}
${root} .jake-s1250{word-spacing:${pt(ws / 1.25)}}
${root} a{color:#000}
${root} [role='button']{cursor:pointer;border-radius:2pt}
${root} [role='button']:hover{outline:0.75pt dashed rgba(0,0,0,0.35);outline-offset:1.5pt}
${root} [role='button']:focus-visible{outline:1.5pt solid #1d4ed8;outline-offset:1.5pt}
${gapRules}
${deep}`;
}
