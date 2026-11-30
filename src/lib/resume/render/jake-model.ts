/**
 * ResumeDocument → Jake's Resume 모양의 중간 모델
 * ------------------------------------------------------------------
 * 미국 CS 학생이 가장 많이 쓰는 한 장짜리 LaTeX 양식(Jake Gutierrez, MIT)을 HTML 로 옮길 때,
 * 화면 미리보기(React, `ResumePaper`)와 인쇄 문서(문자열, `print-jake.ts`)가 **같은 구조**를 쓰도록
 * 매핑을 값으로 만들어 둡니다. 둘이 따로 매핑하면 한쪽만 고쳐져 화면과 PDF 가 어긋납니다.
 *
 * 매핑은 LaTeX 생성기(`latex.ts` 의 `toLatex`)와 같은 규칙입니다. 그쪽을 고치면 여기도 고칩니다.
 *  - 머리: 이름이 있을 때만. 이름 아래 한 줄에 전화 · 이메일 · LinkedIn · GitHub · 웹사이트 · 지역(빈 값은 건너뜀)
 *  - Summary: 섹션 제목 없이 머리 아래 작은 글씨 단락
 *  - Education: 1행 학교 / 지역, 2행 학위, 전공 (GPA) / 기간 + highlights 불릿
 *  - Experience: 1행 직함 / 기간, 2행 회사 / 지역 + 불릿
 *  - Projects: 한 행 이름(링크), 역할 | 기술 / 기간 + 불릿
 *  - Technical Skills: 값이 있는 줄만 "라벨: 값"
 *  - 칸이 전부 빈 항목과 항목이 없는 섹션은 내지 않습니다
 *
 * 글자는 원문 그대로 담습니다(이스케이프는 그리는 쪽 몫). 여기서는 유니코드만 `toLatex` 와 같게 정리합니다.
 * 두 판이 같은 글자를 찍어야 줄바꿈이 같아지기 때문입니다.
 * 링크 주소는 `safeHref` 를 통과한 것만 담고, 통과하지 못한 값은 글자로만 남깁니다.
 *
 * `gap` 은 블록 위 간격의 이름입니다(`jake-css.ts` 가 값을 정함). LaTeX 의 세로 간격은 앞뒤에 무엇이
 * 오는지에 따라 달라서(목록 끝의 \vspace, 표의 버팀 높이, 줄 사이 \lineskip) 어느 쪽에서 왔는지를
 * 모델이 알려 줘야 CSS 가 같은 거리를 낼 수 있습니다.
 */

import type { ResumeDocument } from '../schema';
import { displayUrl, formatDateRange, formatEducationDate, sectionOrder } from './shared';

export type JakeDensity = 'normal' | 'compact';

/** 종이 위 항목을 눌렀을 때 편집 화면이 찾아갈 곳 */
export type PaperSection = 'basics' | 'education' | 'experience' | 'projects' | 'skills';

/** 블록 위 간격의 이름: `앞-뒤`(뒤에 붙는 -d · -tall 은 글자 높이에 따른 변형) */
export type JakeGap =
  | 'top-name' | 'top-summary' | 'top-heading'
  | 'name-contact' | 'name-contact-d' | 'name-summary' | 'name-heading'
  | 'contact-summary' | 'contact-heading' | 'summary-heading'
  | 'heading-major' | 'heading-project' | 'heading-skill' | 'heading-skill-tall'
  | 'minor-bullet' | 'minor-bullet-tall' | 'project-bullet'
  | 'minor-major' | 'bullet-major' | 'bullet-project' | 'project-project'
  | 'minor-heading' | 'project-heading' | 'bullet-heading';

/** 글자 조각. `paths` 는 이 조각을 만든 칸의 경로(`provenance.ts` 모양)라 AI 표시에 씁니다 */
export interface JakeSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  /** 밑줄 링크(머리의 연락처). 프로젝트 이름 링크는 원본처럼 밑줄 없이 겁니다 */
  underline?: boolean;
  /** 밑줄 친 글자의 가장 깊은 내림(em). TeX 의 \underline 은 글자 깊이만큼 밑줄을 내립니다 */
  depth?: number;
  /** 이 조각 안에서는 줄을 바꾸지 않음(`toLatex` 의 \mbox · \underline 상자) */
  keep?: boolean;
  /** `safeHref` 를 통과한 주소. 없으면 링크가 아닙니다 */
  href?: string;
  paths?: string[];
}

/**
 * 표 한 행(LaTeX `tabular*` 의 한 줄). 왼쪽은 이어 쓰는 조각들, 오른쪽은 오른쪽 끝 정렬.
 *  - major: 원본 `\resumeSubheading` 1행(보통 크기, 왼쪽 굵게)
 *  - minor: 같은 매크로 2행(작은 기울임)
 *  - project: `\resumeProjectHeading`(왼쪽 작은 글씨, 오른쪽 기간은 보통 크기)
 */
export interface JakeRow {
  kind: 'major' | 'minor' | 'project';
  left: JakeSpan[];
  right: JakeSpan[];
}

export interface JakeBullet {
  text: string;
  path: string;
}

export interface JakeEntry {
  section: 'education' | 'experience' | 'projects';
  id: string;
  /** 첫 행 위 간격 */
  gap: JakeGap;
  rows: JakeRow[];
  bullets: JakeBullet[];
  /** 불릿 목록 위 간격(불릿이 없으면 쓰지 않음) */
  bulletsGap: JakeGap;
}

export interface JakeSkillLine {
  label: string;
  value: string;
  path: string;
}

export type JakeSection =
  | { key: 'education' | 'experience' | 'projects'; title: string; gap: JakeGap; entries: JakeEntry[] }
  | { key: 'skills'; title: string; gap: JakeGap; lines: JakeSkillLine[]; linesGap: JakeGap };

export interface JakeModel {
  /**
   * 이름과 연락처. 이름이 비면 null(`toLatex` 도 이름이 없으면 머리를 통째로 뺍니다).
   * `deepTail` 은 연락처 마지막 줄에 깊은 밑줄이 있는지(밀도마다 줄 나뉨이 달라 따로). 참이면 바로 뒤
   * 섹션 제목 간격에 `jg-deep` 을 더합니다.
   */
  head: {
    name: string;
    nameGap: JakeGap;
    contacts: JakeSpan[];
    contactGap: JakeGap;
    deepTail: Record<JakeDensity, boolean>;
  } | null;
  summary: { text: string; gap: JakeGap } | null;
  sections: JakeSection[];
}

/** 원본 양식의 섹션 제목. 기술 섹션만 기존 렌더러(`Skills`)와 달리 원본대로 둡니다 */
export const JAKE_TITLES = {
  education: 'Education',
  experience: 'Experience',
  projects: 'Projects',
  skills: 'Technical Skills',
} as const;

/* ── 유니코드 정리 (`latex.ts` 의 clean 과 같은 순서 · 같은 규칙) ──
 * 줄바꿈 · 탭 · 특수 공백은 공백 하나로(원본 양식의 칸은 한 줄짜리), 보이지 않는 글자(제어 문자, 소프트
 * 하이픈, 너비 없는 글자, 방향 제어, 변형 선택자, 짝 없는 서로게이트)는 지우고, 사용자 영역 글자(Word 의
 * 불릿)는 공백으로, 전각 ASCII 는 반각으로 바꿉니다. 소프트 하이픈을 남기면 HTML 만 그 자리에서 낱말을
 * 끊어 두 판의 줄바꿈이 갈립니다. */
const BREAKS_AND_SPACES = /[\s\u0085\u180E\u2028\u2029]/gu;
const INVISIBLE = /[\x00-\x1F\x7F-\x9F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFF\u{E0000}-\u{E0FFF}]|[\uD800-\uDFFF]/gu;
const PRIVATE_USE = /[\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/gu;
const FULLWIDTH_ASCII = /[\uFF01-\uFF5E]/g;
/* 그림 글자(이모지). `toLatex` 는 엔진과 상관없이 지웁니다 */
const EMOJI = /[\u{1F000}-\u{1FAFF}\u20E3]/gu;

/* 둥근 따옴표는 직선으로, 말줄임표는 마침표 셋으로, 합자 글자는 낱자로, 불릿 기호는 공백으로(`toLatex` 와
 * 같은 표). 줄표는 TeX 가 `--` · `---` 를 줄표로 찍으므로 같은 글자를 그대로 둡니다. 소스에 줄표를 직접
 * 쓰지 않으려고 코드 포인트로 적습니다. */
const EN_DASH = String.fromCharCode(0x2013);
const EM_DASH = String.fromCharCode(0x2014);
const TYPOGRAPHY = new Map<number, string>([
  ...[0x2018, 0x2019, 0x201a, 0x201b, 0x2032, 0x02bc, 0x00b4].map((cp): [number, string] => [cp, "'"]),
  ...[0x201c, 0x201d, 0x201e, 0x201f, 0x2033].map((cp): [number, string] => [cp, '"']),
  ...[0x2010, 0x2011, 0x2212, 0xfe63].map((cp): [number, string] => [cp, '-']),
  [0x2012, EN_DASH],
  ...[0x2015, 0x2e3a, 0x2e3b, 0xfe58].map((cp): [number, string] => [cp, EM_DASH]),
  [0x2026, '...'],
  [0x2044, '/'],
  [0x2215, '/'],
  [0x301c, '~'],
  [0x3030, '~'],
  [0xfb00, 'ff'],
  [0xfb01, 'fi'],
  [0xfb02, 'fl'],
  [0xfb03, 'ffi'],
  [0xfb04, 'ffl'],
  [0xfb05, 'st'],
  [0xfb06, 'st'],
  ...[
    0x2022, 0x2023, 0x2027, 0x2043, 0x2219, 0x2756, 0x25a0, 0x25a1, 0x25aa, 0x25ab, 0x25b6, 0x25ba, 0x25c6,
    0x25c7, 0x25cb, 0x25cf, 0x25e6, 0x27a2, 0x27a4,
  ].map((cp): [number, string] => [cp, ' ']),
]);
const TYPOGRAPHY_RE = new RegExp(
  `[${[...TYPOGRAPHY.keys()].map((cp) => `\\u${cp.toString(16).padStart(4, '0')}`).join('')}]`,
  'g',
);

export function cleanText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFC')
    .replace(BREAKS_AND_SPACES, ' ')
    .replace(INVISIBLE, '')
    .replace(PRIVATE_USE, ' ')
    .replace(FULLWIDTH_ASCII, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(TYPOGRAPHY_RE, (ch) => TYPOGRAPHY.get(ch.charCodeAt(0)) ?? ch)
    .replace(EMOJI, '')
    .replace(/ {2,}/g, ' ')
    .trim();
}

/**
 * 안전한 링크 주소만 통과시킵니다(`latex.ts` 의 `safeHref` 와 같은 규칙).
 * 스킴이 없으면 https 로 보고, http · https · mailto 밖(`javascript:` 등)은 null.
 */
export function safeHref(url: string): string | null {
  const raw = url.trim();
  if (!raw) return null;
  const candidate = /^(https?:|mailto:)/i.test(raw) ? raw : `https://${raw}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:') {
      return parsed.href;
    }
  } catch {
    /* 잘못된 URL */
  }
  return null;
}

/* ── 문장 부호 뒤 공백(space factor) ──
 * TeX 는 공백 앞 글자에 따라 공백을 다르게 다룹니다(\nonfrenchspacing).
 *  - 마침표 · 물음표 · 느낌표 뒤(3000), 쌍점 뒤(2000): 공백이 글꼴의 extra space 만큼 넓고, 줄일 수 있는 폭은
 *    1000/sf 배로 작아집니다.
 *  - 쌍반점 뒤(1500) · 쉼표 뒤(1250): 넓이는 같고 줄일 수 있는 폭만 작아집니다.
 *  - 대문자 바로 뒤의 부호("U.S. Army")는 보통 공백이고, 닫는 괄호 · 따옴표는 건너뛰고 봅니다.
 * 줄을 공짜로 줄이는 한도가 이 폭들의 합이라, 여러 줄 단락에서는 이 차이로 줄바꿈이 갈립니다. 그래서 공백
 * 자리마다 sf 를 매겨 두고 그리는 쪽이 그 공백만 넓히거나 덜 줄입니다(`jake-css.ts` 의 .jake-s*). */
const SPACE_FACTOR: Record<string, number> = { '.': 3000, '?': 3000, '!': 3000, ':': 2000, ';': 1500, ',': 1250 };
// LaTeX 에서 sfcode 가 0 인 글자. `"` 는 \textquotedbl 로 찍혀 보통 글자처럼 다룹니다
const SF_TRANSPARENT = /[')\]]/;

export interface SpaceRun {
  text: string;
  /** 이 조각 뒤 공백의 space factor. 마지막 조각은 0(뒤에 공백 없음) */
  sf: number;
}

/** 공백마다 나눈 조각과 그 공백의 space factor */
export function spaceRuns(text: string): SpaceRun[] {
  const out: SpaceRun[] = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== ' ') continue;
    let j = i - 1;
    while (j >= 0 && SF_TRANSPARENT.test(text[j])) j--;
    let sf = j >= 0 ? (SPACE_FACTOR[text[j]] ?? 1000) : 1000;
    let k = j - 1;
    while (k >= 0 && SF_TRANSPARENT.test(text[k])) k--;
    if (sf > 1000 && k >= 0 && /[A-Z]/.test(text[k])) sf = 1000;
    out.push({ text: text.slice(start, i), sf });
    start = i + 1;
  }
  out.push({ text: text.slice(start), sf: 0 });
  return out;
}

/* ── TeX 합자로 바뀌는 글자 ──
 * latex.ts 의 XeLaTeX 갈래는 `Ligatures=TeX` 라 `'` 를 ’ 로, `''` 를 ” 로, `--` · `---` 를 짧은 · 긴 줄표로
 * 찍습니다(둥근 작은따옴표도 clean 단계에서 `'` 로 바뀌어 들어갑니다). 화면 판도 같은 글자를
 * 찍어야 PDF 와 모양 · 추출 글자가 같습니다. `"` 와 백틱은 latex.ts 가 직선 글자로 고정하므로 그대로 둡니다.
 * 줄표 문자를 소스에 쓰지 않으려고 코드 포인트로 만듭니다. */
const TEX_GLYPH: Record<string, string> = {
  '---': String.fromCharCode(0x2014),
  '--': String.fromCharCode(0x2013),
  "''": String.fromCharCode(0x201d),
  "'": String.fromCharCode(0x2019),
};

export function texGlyphs(text: string): string {
  return text.replace(/---|--|''|'/g, (m) => TEX_GLYPH[m]);
}

/* ── 글자 깊이 ──
 * Latin Modern 10 의 ASCII 글자 깊이(em, tectonic 에서 \dp 로 잰 값. 9pt 판도 em 으로는 같음).
 * 밑줄 위치와 연락처 줄 아래 간격이 이 값을 따릅니다. 깊은 것부터 적어 처음 맞는 값이 최댓값입니다. */
const DEPTHS: Array<[RegExp, number]> = [
  [/[()[\]{}|/\\]/, 0.25],
  [/g/, 0.206],
  [/[jy]/, 0.205],
  [/[#pqQ]/, 0.194],
  [/[,;]/, 0.193],
  [/_/, 0.138],
  [/\+/, 0.083],
  [/[$%]/, 0.056],
  [/[<>]/, 0.04],
  [/[0356789CGJORSUVW&]/, 0.022],
  [/[a-eostuvw@]/, 0.011],
];

export function inkDepth(text: string): number {
  for (const [re, d] of DEPTHS) if (re.test(text)) return d;
  return 0;
}

/* ── 줄 높이에 따라 달라지는 간격 ──
 * 표 행 바로 뒤의 첫 불릿과 섹션 선 바로 뒤의 기술 줄은 TeX 가 그 줄 글자의 실제 높이로 자리를 잡습니다.
 * 괄호 · 빗금 · 퍼센트처럼 키 큰 글자가 첫 줄에 있으면 0.5pt 쯤 내려갑니다. 첫 줄은 90자 안쪽으로 봅니다. */
const TALL = /[()[\]{}|/%$]/;
const firstLineTall = (text: string) => TALL.test(text.slice(0, 90));
/** 이름 줄에 내림 글자가 있으면 TeX 가 다음 줄과의 사이를 \lineskip 으로 벌립니다 */
const NAME_DESCENDS = /[gjpqyQ,;()[\]{}|/]/;

function span(text: string, opts: Omit<JakeSpan, 'text'> = {}): JakeSpan[] {
  return text ? [{ text, ...opts }] : [];
}

/* 연락처 줄은 항목 사이(` | `)에서만 줄이 바뀌어야 "Austin, / TX" 처럼 갈라지지 않습니다. 밑줄 링크는
 * 한 덩어리이고, 일반 글자는 40자 이하일 때만 묶습니다(`toLatex` 의 \mbox 와 같은 기준). */
function plainContact(text: string, path: string): JakeSpan[] {
  return span(text, { paths: [path], ...(text.length <= 40 ? { keep: true } : {}) });
}

function linkContact(label: string, url: string, path: string): JakeSpan[] {
  if (!label) return [];
  const href = url ? safeHref(url) : null;
  return href
    ? [{ text: label, href, underline: true, depth: inkDepth(label), keep: true, paths: [path] }]
    : plainContact(label, path);
}

function contactsOf(doc: ResumeDocument): JakeSpan[] {
  const b = doc.basics;
  const email = cleanText(b.email);
  const linkedin = cleanText(b.linkedin);
  const github = cleanText(b.github);
  const website = cleanText(b.website);
  return [
    ...plainContact(cleanText(b.phone), 'basics.phone'),
    ...linkContact(email, email ? `mailto:${email}` : '', 'basics.email'),
    ...linkContact(cleanText(displayUrl(linkedin)), linkedin, 'basics.linkedin'),
    ...linkContact(cleanText(displayUrl(github)), github, 'basics.github'),
    ...linkContact(cleanText(displayUrl(website)), website, 'basics.website'),
    ...plainContact(cleanText(b.location), 'basics.location'),
  ];
}

/** 학위, 전공 (GPA: x). GPA 값에 이미 "GPA" 가 있으면 붙이지 않고, 앞이 비면 괄호 없이 */
function degreeLine(degree: string, major: string, gpaRaw: string): string {
  const main = [degree, major].filter(Boolean).join(', ');
  const gpa = gpaRaw && !/gpa/i.test(gpaRaw) ? `GPA: ${gpaRaw}` : gpaRaw;
  return main && gpa ? `${main} (${gpa})` : main || gpa;
}

function bullets(list: readonly string[], path: string): JakeBullet[] {
  return list.map(cleanText).filter(Boolean).map((text) => ({ text, path }));
}

const hasText = (rows: JakeRow[]) => rows.some((r) => r.left.length > 0 || r.right.length > 0);

/* ── 연락처 줄의 마지막 줄 ──
 * 빗금 · 괄호처럼 깊은 글자에 밑줄을 치면 그 줄 아래가 깊어져, 그 줄이 연락처의 **마지막 줄**일 때만
 * 다음 섹션 제목이 1.3pt 남짓 내려갑니다(TeX 의 \lineskip. g · p 같은 내림 글자로는 생기지 않음을
 * tectonic 으로 확인). 연락처가 두 줄로 넘어가면 어느 항목이 마지막 줄에 서는지를 알아야 해서, TeX 로 잰
 * Latin Modern 글자 폭으로 줄을 나눠 봅니다. 폭은 ASCII 33 ~ 126 의 1/1000 em(10pt 판은 lmroman10,
 * 9pt 판은 lmroman9). ASCII 밖 글자는 0.5em 으로 봅니다. */
const WIDTHS: Record<JakeDensity, number[]> = {
  normal: (
    '278,374,833,500,833,778,278,389,389,500,778,278,333,278,500,500,500,500,500,500,500,500,500,500,500,278,278,' +
    '778,778,778,472,778,750,708,722,764,681,653,785,750,361,514,778,625,917,750,778,681,778,736,556,722,750,750,' +
    '1028,750,750,611,278,500,278,556,750,500,500,556,444,556,444,306,500,556,278,306,528,278,833,556,500,556,528,' +
    '392,394,389,556,528,722,528,528,444,500,278,500,556'
  )
    .split(',')
    .map(Number),
  compact: (
    '286,388,856,514,856,799,286,400,400,514,799,286,343,286,514,514,514,514,514,514,514,514,514,514,514,286,286,' +
    '799,799,799,485,799,771,728,742,785,699,671,807,771,371,528,799,642,942,771,799,699,799,756,571,742,771,771,' +
    '1056,771,771,628,286,514,286,556,771,514,514,571,457,571,457,314,514,571,286,314,542,286,856,571,514,571,542,' +
    '402,405,400,571,542,742,542,542,457,514,286,514,556'
  )
    .split(',')
    .map(Number),
};
/** 작은 글씨(연락처)의 크기와 공백 폭 · 줄임 폭(TeX pt). 글자 영역 폭은 7.5in = 542.025pt */
const CONTACT_FONT: Record<JakeDensity, { size: number; space: number; shrink: number }> = {
  normal: { size: 10, space: 3.33, shrink: 1.11 },
  compact: { size: 9, space: 3.087, shrink: 1.029 },
};
const TEXT_WIDTH_TEX = 542.025;

function textWidthTex(text: string, d: JakeDensity): number {
  const { size, space } = CONTACT_FONT[d];
  let em = 0;
  let spaces = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp === 32) spaces++;
    else em += cp >= 33 && cp <= 126 ? WIDTHS[d][cp - 33] / 1000 : 0.5;
  }
  return em * size + spaces * space;
}

/** 연락처를 ` | ` 자리에서만 나눠 앞줄부터 채웠을 때 마지막 줄의 항목들 */
function lastContactLine(contacts: JakeSpan[], d: JakeDensity): JakeSpan[] {
  const { size, space, shrink } = CONTACT_FONT[d];
  const sep = 2 * space + 0.278 * size; // 공백 + $|$ + 공백
  let line: JakeSpan[] = [];
  let width = 0;
  let gaps = 0;
  for (const c of contacts) {
    const w = textWidthTex(c.text, d);
    // TeX 는 줄을 하나 아낄 수 있으면 낱말 사이를 공짜로(나쁨 0) 줄입니다: 줄임 폭의 17% 까지
    if (line.length > 0 && width + sep + w - 0.17 * shrink * (gaps + 2) > TEXT_WIDTH_TEX) {
      line = [];
      width = 0;
      gaps = 0;
    }
    if (line.length > 0) {
      width += sep;
      gaps += 2;
    }
    line.push(c);
    width += w;
  }
  return line;
}

const deepUnderline = (c: JakeSpan) => c.underline === true && (c.depth ?? 0) >= 0.24;

/** 섹션 사이 간격의 앞쪽 이름: 바로 앞이 무엇으로 끝났는가 */
type Tail = 'top' | 'name' | 'contact' | 'summary' | 'bullet' | 'minor' | 'project';

function headingGap(tail: Tail): JakeGap {
  return `${tail}-heading`;
}

function entryTail(e: JakeEntry): Tail {
  if (e.bullets.length > 0) return 'bullet';
  return e.section === 'projects' ? 'project' : 'minor';
}

/** 항목 목록에 간격 이름을 채웁니다(앞 항목이 불릿으로 끝났는지, 행으로 끝났는지) */
function withGaps(entries: Array<Omit<JakeEntry, 'gap' | 'bulletsGap'>>): JakeEntry[] {
  const out: JakeEntry[] = [];
  for (const e of entries) {
    const project = e.section === 'projects';
    const prev = out[out.length - 1];
    let gap: JakeGap;
    if (!prev) gap = project ? 'heading-project' : 'heading-major';
    else if (prev.bullets.length > 0) gap = project ? 'bullet-project' : 'bullet-major';
    else gap = project ? 'project-project' : 'minor-major';
    const bulletsGap: JakeGap = project
      ? 'project-bullet'
      : e.bullets.length > 0 && firstLineTall(e.bullets[0].text)
        ? 'minor-bullet-tall'
        : 'minor-bullet';
    out.push({ ...e, gap, bulletsGap });
  }
  return out;
}

type RawEntry = Omit<JakeEntry, 'gap' | 'bulletsGap'>;

export function jakeModel(doc: ResumeDocument, now: Date = new Date()): JakeModel {
  const name = cleanText(doc.basics.name);
  const contacts = name ? contactsOf(doc) : [];
  const head: JakeModel['head'] = name
    ? {
        name,
        nameGap: 'top-name',
        contacts,
        contactGap: NAME_DESCENDS.test(name) ? 'name-contact-d' : 'name-contact',
        deepTail: {
          normal: lastContactLine(contacts, 'normal').some(deepUnderline),
          compact: lastContactLine(contacts, 'compact').some(deepUnderline),
        },
      }
    : null;

  let tail: Tail = !head ? 'top' : contacts.length === 0 ? 'name' : 'contact';

  const summaryText = cleanText(doc.basics.summary);
  let summary: JakeModel['summary'] = null;
  if (summaryText) {
    const gap: JakeGap = tail === 'top' ? 'top-summary' : tail === 'name' ? 'name-summary' : 'contact-summary';
    summary = { text: summaryText, gap };
    tail = 'summary';
  }

  const sections: JakeSection[] = [];
  const pushEntries = (key: 'education' | 'experience' | 'projects', raw: RawEntry[]) => {
    const kept = raw.filter((e) => hasText(e.rows) || e.bullets.length > 0);
    if (kept.length === 0) return;
    const entries = withGaps(kept);
    sections.push({ key, title: JAKE_TITLES[key], gap: headingGap(tail), entries });
    tail = entryTail(entries[entries.length - 1]);
  };

  for (const key of sectionOrder(doc, now)) {
    switch (key) {
      case 'summary':
        break; // 머리 아래 단락이라 섹션 목록에 넣지 않습니다

      case 'education':
        pushEntries(
          key,
          doc.education.map((e): RawEntry => {
            const p = (f: string) => `education.${e.id}.${f}`;
            return {
              section: key,
              id: e.id,
              rows: [
                {
                  kind: 'major',
                  left: span(cleanText(e.school), { bold: true, paths: [p('school')] }),
                  right: span(cleanText(e.location), { paths: [p('location')] }),
                },
                {
                  kind: 'minor',
                  left: span(degreeLine(cleanText(e.degree), cleanText(e.major), cleanText(e.gpa)), {
                    italic: true,
                    paths: [p('degree'), p('major'), p('gpa')],
                  }),
                  right: span(cleanText(formatEducationDate(e.startDate, e.endDate, now)), {
                    italic: true,
                    paths: [p('startDate'), p('endDate')],
                  }),
                },
              ],
              bullets: bullets(e.highlights, p('highlights')),
            };
          }),
        );
        break;

      case 'experience':
        pushEntries(
          key,
          doc.experience.map((x): RawEntry => {
            const p = (f: string) => `experience.${x.id}.${f}`;
            return {
              section: key,
              id: x.id,
              rows: [
                {
                  kind: 'major',
                  left: span(cleanText(x.title), { bold: true, paths: [p('title')] }),
                  right: span(cleanText(formatDateRange(x.startDate, x.endDate, x.current)), {
                    paths: [p('startDate'), p('endDate')],
                  }),
                },
                {
                  kind: 'minor',
                  left: span(cleanText(x.company), { italic: true, paths: [p('company')] }),
                  right: span(cleanText(x.location), { italic: true, paths: [p('location')] }),
                },
              ],
              bullets: bullets(x.bullets, p('bullets')),
            };
          }),
        );
        break;

      case 'projects':
        pushEntries(
          key,
          doc.projects.map((pr): RawEntry => {
            const p = (f: string) => `projects.${pr.id}.${f}`;
            const pname = cleanText(pr.name);
            const href = pname ? safeHref(cleanText(pr.url)) : null;
            const role = cleanText(pr.role);
            const tech = pr.tech.map(cleanText).filter(Boolean).join(', ');
            const left: JakeSpan[] = [
              ...span(pname, { bold: true, paths: [p('name'), p('url')], ...(href ? { href } : {}) }),
              ...(role ? span(pname ? `, ${role}` : role, { paths: [p('role')] }) : []),
              ...(tech && (pname || role) ? span(' | ') : []),
              ...span(tech, { italic: true, paths: [p('tech')] }),
            ];
            return {
              section: key,
              id: pr.id,
              rows: [
                {
                  kind: 'project',
                  left,
                  right: span(cleanText(formatDateRange(pr.startDate, pr.endDate, false)), {
                    paths: [p('startDate'), p('endDate')],
                  }),
                },
              ],
              bullets: bullets(pr.bullets, p('bullets')),
            };
          }),
        );
        break;

      case 'skills': {
        const s = doc.skills;
        const rows: Array<[string, readonly string[], string]> = [
          ['Languages', s.languages, 'skills.languages'],
          ['Frameworks', s.frameworks, 'skills.frameworks'],
          ['Developer Tools', s.tools, 'skills.tools'],
          ['Other', s.other, 'skills.other'],
        ];
        const lines = rows
          .map(([label, list, path]) => ({ label, value: list.map(cleanText).filter(Boolean).join(', '), path }))
          .filter((l) => l.value.length > 0);
        if (lines.length === 0) break;
        const first = `${lines[0].label}: ${lines[0].value}`;
        sections.push({
          key,
          title: JAKE_TITLES.skills,
          gap: headingGap(tail),
          lines,
          linesGap: TALL.test(first.slice(0, 95)) ? 'heading-skill-tall' : 'heading-skill',
        });
        tail = 'bullet'; // 기술 섹션은 늘 마지막이라(sectionOrder) 뒤에 오는 것이 없습니다
        break;
      }
    }
  }

  return { head, summary, sections };
}

/** AI 표시를 붙일지: 조각을 만든 칸 가운데 하나라도 에이전트가 썼으면 */
export function touchedByAi(ai: ReadonlySet<string> | undefined, paths: readonly string[] | undefined): boolean {
  if (!ai || ai.size === 0 || !paths) return false;
  return paths.some((p) => ai.has(p));
}
