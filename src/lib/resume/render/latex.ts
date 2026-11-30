/**
 * ResumeDocument → LaTeX (Jake's Resume 양식)
 * ------------------------------------------------------------------
 * **순수 함수입니다.** 브라우저 · workerd · node 어디서든 돌고 LLM 을 부르지 않습니다.
 *
 * 미국 CS 학생이 가장 많이 쓰는 한 장짜리 양식(Jake Gutierrez, MIT)의 매크로를 그대로 씁니다.
 * 사용자는 받은 .tex 를 그대로 쓰거나 Overleaf 로 열어(`overleaf.ts`) PDF 를 받습니다.
 *
 * 가장 중요한 일은 이스케이프입니다. 이력서 칸은 모두 사용자 · 모델 입력이라 `\input{...}` 같은 값이
 * 명령으로 해석되면 컴파일하는 쪽(사용자 컴퓨터 · Overleaf)의 파일을 읽는 통로가 되고, `%` 하나만
 * 남아도 그 줄의 나머지가 주석이 되어 컴파일이 깨집니다. 그래서 모든 값은 `clean`(유니코드 정리) 뒤
 * `escapeChars`(한 번의 치환)를 거친 뒤에만 소스에 들어갑니다. URL 은 `latexUrl` 로 따로 다룹니다.
 *
 * 엔진은 한 파일로 두 갈래입니다(`iftex`).
 *  - pdfLaTeX: 원본처럼 glyphtounicode. 여기에 T1 · lmodern · textcomp 를 더합니다. 원본의 OT1 은
 *    `\textquotedbl` 이 없어 오류가 나고, `ą`(ogonek) 같은 글자도 오류이고, 악센트 글자를 글자와
 *    악센트 둘로 찍어 ATS 가 "José" 를 못 읽습니다. lmodern 은 원본(Computer Modern)과 같은 모양입니다.
 *  - XeLaTeX · LuaLaTeX: fontspec 으로 Latin Modern 을 다시 부르고 fi · fl · ff 합자를 끕니다. Unicode
 *    엔진은 합자를 U+FB01 같은 한 글자로 추출해 ATS 가 "efficient" 를 못 읽습니다(pdfTeX 는
 *    glyphtounicode 가 풀어 줌). `\defaultfontfeatures` 만으로는 안 먹습니다. 기본 Latin Modern 은
 *    fontspec 이 아니라 커널의 `tulmr.fd` 로 불려서 그 설정이 닿지 않고, 커널의 글꼴 기능 문자열
 *    (`\UnicodeFontTeXLigatures`)을 고쳐도 늦습니다(2026-11-30 tectonic 0.16.9 실측). 그래서
 *    `\setmainfont` 로 같은 글꼴 파일을 `tulmr.fd` 와 같은 광학 크기로 다시 부릅니다. small caps 는 보통
 *    굵기에만 걸어, 이름 줄(`\textbf{\scshape}`)은 원본 pdfLaTeX 처럼 굵은 보통 글자로 대체됩니다.
 *
 * 글자를 고르는 규칙(`classify`):
 *  - 한글 · 한자 · 가나가 있으면 kotex 를 더하고 xelatex 를 돌려줍니다.
 *  - pdfLaTeX 가 못 찍는 **글자**(라틴 확장 B · 베트남어 · 키릴 등)가 있으면 지우지 않고 xelatex 로
 *    돌립니다. 이름의 글자를 지우는 것보다 엔진을 바꾸는 편이 낫습니다. 다만 엔진만 바뀌고 글꼴은 그대로라,
 *    Latin Modern · UnBatang 에 없는 문자 체계(키릴 · 간체 한자 · 아랍 글자 등)는 컴파일은 되지만 글자가
 *    찍히지 않습니다(로그에 Missing character). 화면 경고가 아직 없습니다(TECHNICAL.md §14).
 *  - 글자가 아닌 기호 중 못 찍는 것(이모지 등)은 엔진과 상관없이 지웁니다. 지우면 뜻이 바뀌는 통화 기호와
 *    첨자 숫자는 지우지 않고 옮깁니다(`SYMBOLS` · `scriptDigit`).
 */

import { DIGITAL_SOURCE_TYPE, GENERATOR } from '@/lib/ai-label';
import type { ResumeDocument } from '../schema';
import { displayUrl, formatEducationDate, normalizeDate, sectionOrder } from './shared';

export interface LatexOptions {
  /** normal: 원본 그대로 11pt · compact: 글자만 10pt(여백은 normal 과 같음, HTML 판이 이 값에 맞춤) */
  density?: 'normal' | 'compact';
  /** 에이전트가 쓴 칸이 있으면 true. 주석 한 줄과 PDF 정보 사전에 표시를 넣습니다 */
  aiAssisted?: boolean;
  /** sectionOrder · 졸업 예정 판단용 (테스트 고정) */
  now?: Date;
}

export interface LatexOutput {
  tex: string;
  /** 한글 등 pdfLaTeX 로 안 되는 글자가 있으면 xelatex */
  engine: 'pdflatex' | 'xelatex';
}

type Engine = LatexOutput['engine'];

/** 문서 전체를 보고 정한 조판 조건 */
interface Script {
  engine: Engine;
  /** 한글 · 한자 · 가나가 있어 kotex 를 부름 */
  cjk: boolean;
}

/* ────────────────────────────────────────────
   1. 유니코드 정리 (엔진과 상관없이 공통)
   ──────────────────────────────────────────── */

/* 줄바꿈 · 탭 · 특수 공백은 모두 공백 하나로. 값 안의 빈 줄은 LaTeX 에서 `\par` 이라 표(tabular*)와
 * `\resumeItem` 안에 들어가면 컴파일이 깨집니다. */
const BREAKS_AND_SPACES = /[\s\u0085\u180E\u2028\u2029]/gu;

/* 보이지 않는 글자: 제어 문자, 소프트 하이픈, 너비 없는 글자, 방향 제어(표시 순서 조작), 이음 글자(ZWJ),
 * 변형 선택자, 태그 문자, 한글 채움 문자, 짝 없는 서로게이트. 스키마도 일부를 걷지만 이 함수는
 * 스키마를 거치지 않은 값도 받을 수 있어 다시 걷습니다. */
const INVISIBLE =
  /[\x00-\x1F\x7F-\x9F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFF\u{E0000}-\u{E0FFF}]|[\uD800-\uDFFF]/gu;

/* 사용자 영역 글자. Word 에서 뽑은 PDF 는 불릿을 U+F0B7 같은 이 영역 글자로 남깁니다. 공백으로 바꿔
 * 앞뒤 낱말이 붙지 않게 합니다. */
const PRIVATE_USE = /[\uE000-\uF8FF\u{F0000}-\u{FFFFD}\u{100000}-\u{10FFFD}]/gu;

/* 전각 ASCII(！ ～ ｚ)는 반각으로. 한글 문서에서 섞여 들어오는 괄호 · 쉼표가 대부분입니다. */
const FULLWIDTH_ASCII = /[\uFF01-\uFF5E]/g;

/* 둥근 따옴표는 직선으로, 줄표는 TeX 관례(`--` · `---`)로, 합자 글자는 낱자로, 불릿 기호는 공백으로.
 * 줄표 문자(U+2013 · U+2014)를 소스에 넣지 않기 위해서이기도 합니다. 합자 글자는 이력서 PDF 를
 * 가져올 때 자주 섞여 들어옵니다("eﬃcient"). */
const TYPOGRAPHY: Record<string, string> = {
  '\u2018': "'", '\u2019': "'", '\u201A': "'", '\u201B': "'", '\u2032': "'", '\u02BC': "'", '\u00B4': "'",
  '\u201C': '"', '\u201D': '"', '\u201E': '"', '\u201F': '"', '\u2033': '"',
  '\u2010': '-', '\u2011': '-', '\u2212': '-', '\uFE63': '-',
  '\u2012': '--', '\u2013': '--',
  '\u2014': '---', '\u2015': '---', '\u2E3A': '---', '\u2E3B': '---', '\uFE58': '---',
  '\u2026': '...',
  '\u2044': '/', '\u2215': '/',
  '\u301C': '~', '\u3030': '~',
  '\uFB00': 'ff', '\uFB01': 'fi', '\uFB02': 'fl', '\uFB03': 'ffi', '\uFB04': 'ffl', '\uFB05': 'st', '\uFB06': 'st',
  '\u2022': ' ', '\u2023': ' ', '\u2027': ' ', '\u2043': ' ', '\u2219': ' ', '\u2756': ' ',
  '\u25A0': ' ', '\u25A1': ' ', '\u25AA': ' ', '\u25AB': ' ', '\u25B6': ' ', '\u25BA': ' ',
  '\u25C6': ' ', '\u25C7': ' ', '\u25CB': ' ', '\u25CF': ' ', '\u25E6': ' ', '\u27A2': ' ', '\u27A4': ' ',
};
const TYPOGRAPHY_RE = new RegExp(`[${Object.keys(TYPOGRAPHY).join('')}]`, 'gu');

/** 값을 조판하기 전에 정리한다. 결과는 한 줄이고 앞뒤 공백이 없습니다. */
function clean(value: string): string {
  return value
    .normalize('NFC')
    .replace(BREAKS_AND_SPACES, ' ')
    .replace(INVISIBLE, '')
    .replace(PRIVATE_USE, ' ')
    .replace(FULLWIDTH_ASCII, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(TYPOGRAPHY_RE, (ch) => TYPOGRAPHY[ch])
    .replace(/ {2,}/g, ' ')
    .trim();
}

/* ────────────────────────────────────────────
   2. 글자 분류
   ──────────────────────────────────────────── */

/* 두 엔진 모두에서 같은 명령으로 찍는 기호. 화살표 · 부등호 · 그리스 글자는 수식 글꼴에 늘 있어
 * Latin Modern 에 글리프가 없어도 찍힙니다(추출하면 원래 글자로 나옴). 앞은 본문용, 뒤의 true 는 수식이라
 * PDF 정보 사전(제목 · 작성자)에는 넣지 않는다는 표시입니다. */
const SYMBOLS: Record<string, readonly [tex: string, math?: true]> = {
  '\u2122': ['\\texttrademark{}'],
  '\u20AC': ['\\texteuro{}'],
  '\u2020': ['\\textdagger{}'],
  '\u2021': ['\\textdaggerdbl{}'],
  '\u2030': ['\\textperthousand{}'],
  '\u2103': ['\\textcelsius{}'],
  '\u2116': ['No.'],
  /* 통화 기호. 지우면 "Raised 500M" 처럼 금액의 단위가 사라집니다. 원 · 동은 textcomp 에 있고(Latin Modern
   * 에 글리프가 있음), 나머지는 두 엔진 어디에도 글리프가 없어 ISO 통화 코드로 풉니다. */
  '\u20A9': ['\\textwon{}'],
  '\u20AB': ['\\textdong{}'],
  '\u20B9': ['INR '],
  '\u20B1': ['PHP '],
  '\u20A6': ['NGN '],
  '\u20BD': ['RUB '],
  '\u20BA': ['TRY '],
  '\u20AA': ['ILS '],
  '\u0E3F': ['THB '],
  '\u2190': ['$\\leftarrow$', true],
  '\u2191': ['$\\uparrow$', true],
  '\u2192': ['$\\rightarrow$', true],
  '\u2193': ['$\\downarrow$', true],
  '\u2194': ['$\\leftrightarrow$', true],
  '\u2195': ['$\\updownarrow$', true],
  '\u21D0': ['$\\Leftarrow$', true],
  '\u21D2': ['$\\Rightarrow$', true],
  '\u21D4': ['$\\Leftrightarrow$', true],
  '\u27F6': ['$\\longrightarrow$', true],
  '\u2794': ['$\\rightarrow$', true],
  '\u279C': ['$\\rightarrow$', true],
  '\u279D': ['$\\rightarrow$', true],
  '\u279E': ['$\\rightarrow$', true],
  '\u27A1': ['$\\rightarrow$', true],
  '\u2B05': ['$\\leftarrow$', true],
  '\u2B06': ['$\\uparrow$', true],
  '\u2B07': ['$\\downarrow$', true],
  '\u2202': ['$\\partial$', true],
  '\u2206': ['$\\Delta$', true],
  '\u2208': ['$\\in$', true],
  '\u220F': ['$\\prod$', true],
  '\u2211': ['$\\sum$', true],
  '\u2218': ['$\\circ$', true],
  '\u221A': ['$\\surd$', true],
  '\u221E': ['$\\infty$', true],
  '\u223C': ['$\\sim$', true],
  '\u2248': ['$\\approx$', true],
  '\u2260': ['$\\neq$', true],
  '\u2261': ['$\\equiv$', true],
  '\u2264': ['$\\leq$', true],
  '\u2265': ['$\\geq$', true],
  '\u226A': ['$\\ll$', true],
  '\u226B': ['$\\gg$', true],
  '\u22C5': ['$\\cdot$', true],
  '\u2605': ['$\\star$', true],
  '\u2606': ['$\\star$', true],
};

/* 그리스 글자: Latin Modern 에는 없고 수식 글꼴에는 있습니다. 라틴 글자와 모양이 같은 대문자는 라틴으로. */
const GREEK_LOWER = [
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta', 'iota', 'kappa', 'lambda', 'mu',
  'nu', 'xi', 'o', 'pi', 'rho', 'varsigma', 'sigma', 'tau', 'upsilon', 'phi', 'chi', 'psi', 'omega',
];
for (const [i, name] of GREEK_LOWER.entries()) {
  SYMBOLS[String.fromCharCode(0x03b1 + i)] = name === 'o' ? ['o'] : [`$\\${name}$`, true];
}
const GREEK_UPPER = 'A B Gamma Delta E Z H Theta I K Lambda M N Xi O Pi P - Sigma T Upsilon Phi X Psi Omega'.split(' ');
for (const [i, name] of GREEK_UPPER.entries()) {
  if (name === '-') continue; // U+03A2 는 비어 있는 자리
  SYMBOLS[String.fromCharCode(0x0391 + i)] = name.length === 1 ? [name] : [`$\\${name}$`, true];
}

/* pdfLaTeX(T1 + textcomp + utf8)가 찍는 라틴 확장 A 중 빠진 것. 이 글자들은 xelatex 로 넘깁니다. */
const PDF_UNSAFE_LATIN_A = new Set([0x126, 0x127, 0x138, 0x13f, 0x140, 0x149, 0x166, 0x167, 0x17f]);

/** pdfLaTeX 가 그대로 찍는 ASCII 밖 글자: 라틴 1 보충과 라틴 확장 A */
function pdfSafe(cp: number): boolean {
  return (cp >= 0xa1 && cp <= 0xff && cp !== 0xad) || (cp >= 0x100 && cp <= 0x17f && !PDF_UNSAFE_LATIN_A.has(cp));
}

const LETTER = /[\p{L}\p{M}]/u;
const CJK = /[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Bopomofo}]/u;
/* kotex 를 부를 때만 남기는 기호: CJK 구두점(「」 · 。), ㈜ 같은 둘러싼 글자, ① 같은 원 숫자, ※. 한글 글꼴에 있습니다 */
const CJK_SYMBOL = /[\u203B\u2460-\u24FF\u3000-\u303F\u3200-\u33FF\uFF00-\uFFEF]/u;
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{1F1E6}-\u{1F1FF}\u20E3]/u;

/** 문서 전체 글자를 보고 엔진과 kotex 여부를 정한다 */
function classify(values: Iterable<string>): Script {
  let engine: Engine = 'pdflatex';
  let cjk = false;
  for (const value of values) {
    for (const ch of clean(value)) {
      const cp = ch.codePointAt(0)!;
      if (cp < 0x80 || pdfSafe(cp) || SYMBOLS[ch]) continue;
      if (CJK.test(ch)) cjk = true;
      if (LETTER.test(ch)) engine = 'xelatex';
    }
  }
  return { engine, cjk };
}

/* ────────────────────────────────────────────
   3. 이스케이프
   ──────────────────────────────────────────── */

/* 본문의 ASCII 특수문자. `<` `>` `|` `"` 는 명령이 아니지만 OT1 에서는 다른 글자(¡ · ¿ · 긴 줄표 · 닫는 따옴표)로 찍히고
 * XeTeX 의 TeX 합자는 `"` 를 ” 로 바꿉니다. 백틱은 `` ` `` 와 `!`` 합자(“ ¡)를 막으려고 바꿉니다. */
const ASCII_ESCAPES: Record<string, string> = {
  '\\': '\\textbackslash{}',
  '{': '\\{',
  '}': '\\}',
  $: '\\$',
  '&': '\\&',
  '%': '\\%',
  '#': '\\#',
  _: '\\_',
  '~': '\\textasciitilde{}',
  '^': '\\textasciicircum{}',
  '<': '\\textless{}',
  '>': '\\textgreater{}',
  '|': '\\textbar{}',
  '"': '\\textquotedbl{}',
  '`': '\\textasciigrave{}',
};

/* 한 번의 치환으로 처리합니다. 순차 치환(`\` 먼저, 그다음 `{`)을 하면 방금 넣은 `\textbackslash{}` 의
 * 중괄호가 다시 이스케이프됩니다. */
const ESCAPE_RE = /[\\{}$&%#_~^<>|"`]|[^\x20-\x7E]/gu;

/**
 * 아래 · 위 첨자 숫자(H₂O 의 2, 10⁴ 의 4). 지우면 "HO" · "10" 이 되어 뜻이 바뀝니다. 본문에는 첨자 명령으로,
 * PDF 문자열(제목 · 작성자)에는 숫자만 넣습니다. ¹ ² ³ 은 라틴 1 이라 그대로 찍힙니다.
 */
function scriptDigit(cp: number, pdfString: boolean): string | null {
  if (cp >= 0x2080 && cp <= 0x2089) {
    const d = String(cp - 0x2080);
    return pdfString ? d : `\\textsubscript{${d}}`;
  }
  if (cp === 0x2070 || (cp >= 0x2074 && cp <= 0x2079)) {
    const d = String(cp - 0x2070);
    return pdfString ? d : `\\textsuperscript{${d}}`;
  }
  return null;
}

function escapeChars(value: string, script: Script, pdfString: boolean): string {
  return value.replace(ESCAPE_RE, (ch) => {
    const ascii = ASCII_ESCAPES[ch];
    if (ascii) return ascii;
    const symbol = SYMBOLS[ch];
    // 수식 명령은 PDF 문자열(hyperref 의 pdftitle 등)에 넣으면 경고와 함께 지워지므로 미리 뺍니다
    if (symbol) return pdfString && symbol[1] ? '' : symbol[0];
    const cp = ch.codePointAt(0)!;
    if (pdfSafe(cp)) return ch;
    const digit = scriptDigit(cp, pdfString);
    if (digit) return digit;
    if (EMOJI.test(ch)) return '';
    // classify 가 이런 글자를 보면 xelatex 를 고르므로 pdflatex 갈래에는 오지 않습니다
    if (LETTER.test(ch)) return script.engine === 'xelatex' ? ch : '';
    if (script.cjk && CJK_SYMBOL.test(ch)) return ch;
    return '';
  });
}

/** 사용자 값 → 본문에 넣을 LaTeX. 비면 빈 문자열 */
function texText(value: string, script: Script, pdfString = false): string {
  return escapeChars(clean(value), script, pdfString).replace(/ {2,}/g, ' ').trim();
}

/**
 * 사용자 값을 LaTeX 본문용으로 이스케이프한다(테스트 · 다른 렌더러용).
 * 엔진을 모르면 문서 하나짜리로 보고 이 값만으로 정합니다.
 */
export function escapeLatex(value: string, script: Partial<Script> = {}): string {
  const auto = classify([value]);
  return texText(value, { engine: script.engine ?? auto.engine, cjk: script.cjk ?? auto.cjk });
}

/* ────────────────────────────────────────────
   4. URL
   ──────────────────────────────────────────── */

/** 안전한 링크 대상만 통과. http(s) · mailto 말고는(javascript: 등) null. `jake-model.ts` 의 safeHref 와 같은 규칙 */
function safeHref(url: string): string | null {
  const candidate = /^(https?:|mailto:)/i.test(url) ? url : `https://${url}`;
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

/* `\href` 의 첫 인자. 이 양식은 링크를 `\resumeProjectHeading{...}` 같은 매크로 인자 안에 넣으므로
 * hyperref 가 catcode 를 바꿔 읽어 주는 혜택이 없습니다(인자를 읽는 순간 토큰이 정해짐). 그래서
 *  - `%` `#` `&` `_` `~` 는 hyperref 가 URL 안에서 원래 글자로 되돌리는 `\%` `\#` `\&` `\_` `\~` 로
 *    (hyperref.sty `\hyper@normalise`, 2026-11-30 tectonic 번들에서 확인)
 *  - 그 밖에 URL 문자가 아닌 것과 `\` `{` `}` `$` `(` `)` 는 퍼센트 인코딩으로. 괄호는 PDF 문자열의
 *    괄호 짝을 깨지 않으려고 인코딩합니다(의미는 같음).
 * `new URL().href` 를 거친 값이라 ASCII 만 남지만, 남은 글자도 UTF-8 바이트로 인코딩합니다. */
const URL_KEEP = /[A-Za-z0-9\-.:/?@!'*+,;=[\]]/;
const URL_TEX: Record<string, string> = { '%': '\\%', '#': '\\#', '&': '\\&', _: '\\_', '~': '\\~' };

export function latexUrl(href: string): string {
  let out = '';
  for (const ch of href) {
    if (URL_KEEP.test(ch)) out += ch;
    else if (URL_TEX[ch]) out += URL_TEX[ch];
    else {
      for (const byte of new TextEncoder().encode(ch)) {
        out += `\\%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
      }
    }
  }
  return out;
}

/* ────────────────────────────────────────────
   5. 조판
   ──────────────────────────────────────────── */

/** 기간: 원본처럼 ` -- ` 로 잇습니다(ASCII 하이픈 둘, TeX 가 줄표로 찍음) */
function dateRange(start: string, end: string, current: boolean, t: (s: string) => string): string {
  const from = t(normalizeDate(start));
  const to = current ? 'Present' : t(normalizeDate(end));
  if (from && to) return `${from} -- ${to}`;
  return from || to;
}

function itemList(lines: string[], indent: string): string[] {
  // 빈 itemize 는 "Something's wrong--perhaps a missing \item" 오류라 불릿이 없으면 열지 않습니다
  if (lines.length === 0) return [];
  return [
    `${indent}\\resumeItemListStart`,
    ...lines.map((line) => `${indent}  \\resumeItem{${line}}`),
    `${indent}\\resumeItemListEnd`,
  ];
}

function preamble(script: Script, density: 'normal' | 'compact', aiAssisted: boolean, name: string, t: (s: string) => string): string[] {
  const pdfName = texText(name, script, true);
  const info = aiAssisted
    ? [
        '  pdfinfo={',
        `    Generator={${t(GENERATOR)}},`,
        '    AIGenerated={true},',
        `    DigitalSourceType={${DIGITAL_SOURCE_TYPE.composite}}`,
        '  },',
      ]
    : [];

  return [
    '%-------------------------',
    '% Resume in Latex',
    '% Author : Jake Gutierrez',
    '% Based off of: https://github.com/sb2nov/resume',
    '% License : MIT',
    '%------------------------',
    `% Generated by ${GENERATOR}`,
    ...(aiAssisted
      ? [`% AI-assisted: some fields were written by ${GENERATOR}. digitalSourceType: ${DIGITAL_SOURCE_TYPE.composite}`]
      : []),
    script.engine === 'xelatex'
      ? '% Compile with XeLaTeX (this resume has characters pdfLaTeX cannot typeset).'
      : '% Compiles with pdfLaTeX or XeLaTeX.',
    '',
    `\\documentclass[letterpaper,${density === 'compact' ? '10pt' : '11pt'}]{article}`,
    '',
    '\\usepackage{iftex}',
    '',
    '%----------ENGINE----------',
    '% pdfLaTeX: glyphtounicode keeps the PDF machine readable/ATS parsable (as in the original);',
    '% T1 + Latin Modern print accented names and <>|" as typed.',
    '% XeLaTeX/LuaLaTeX: the same Latin Modern through fontspec, with fi/fl/ff ligatures off so',
    '% ATS parsers read "efficient" instead of a single ligature character.',
    '\\ifPDFTeX',
    '  \\input{glyphtounicode}',
    '  \\pdfgentounicode=1',
    '  \\usepackage[T1]{fontenc}',
    '  \\usepackage{lmodern}',
    '  \\usepackage{textcomp}',
    '\\else',
    '  \\usepackage{fontspec}',
    '  \\defaultfontfeatures{Ligatures={TeX,CommonOff}}',
    '  \\setmainfont{lmroman10-regular}[',
    '    Extension = .otf,',
    '    UprightFeatures = {',
    '      SizeFeatures = {',
    '        {Size = -9.5, Font = lmroman9-regular},',
    '        {Size = 9.5-11, Font = lmroman10-regular},',
    '        {Size = 11-15, Font = lmroman12-regular},',
    '        {Size = 15-, Font = lmroman17-regular}},',
    '      SmallCapsFont = lmromancaps10-regular,',
    '      SmallCapsFeatures = {SizeFeatures = {{Font = lmromancaps10-regular}}}},',
    '    BoldFont = lmroman10-bold,',
    '    BoldFeatures = {',
    '      SizeFeatures = {',
    '        {Size = -9.5, Font = lmroman9-bold},',
    '        {Size = 9.5-11, Font = lmroman10-bold},',
    '        {Size = 11-, Font = lmroman12-bold}}},',
    '    ItalicFont = lmroman10-italic,',
    '    ItalicFeatures = {',
    '      SizeFeatures = {',
    '        {Size = -9.5, Font = lmroman9-italic},',
    '        {Size = 9.5-11, Font = lmroman10-italic},',
    '        {Size = 11-, Font = lmroman12-italic}}},',
    '    BoldItalicFont = lmroman10-bolditalic]',
    '\\fi',
    ...(script.cjk ? ['\\usepackage{kotex}'] : []),
    '',
    '\\usepackage{latexsym}',
    '\\usepackage[empty]{fullpage}',
    '\\usepackage{titlesec}',
    '\\usepackage{marvosym}',
    '\\usepackage[usenames,dvipsnames]{color}',
    '\\usepackage{verbatim}',
    '\\usepackage{enumitem}',
    '\\usepackage[hidelinks]{hyperref}',
    '\\usepackage{fancyhdr}',
    '\\usepackage[english]{babel}',
    '\\usepackage{tabularx}',
    '',
    '\\pagestyle{fancy}',
    '\\fancyhf{} % clear all header and footer fields',
    '\\fancyfoot{}',
    '\\renewcommand{\\headrulewidth}{0pt}',
    '\\renewcommand{\\footrulewidth}{0pt}',
    '',
    '% Adjust margins',
    '\\addtolength{\\oddsidemargin}{-0.5in}',
    '\\addtolength{\\evensidemargin}{-0.5in}',
    '\\addtolength{\\textwidth}{1in}',
    '\\addtolength{\\topmargin}{-.5in}',
    '\\addtolength{\\textheight}{1.0in}',
    '',
    '\\urlstyle{same}',
    '',
    '\\raggedbottom',
    '\\raggedright',
    '\\setlength{\\tabcolsep}{0in}',
    '',
    '% Sections formatting',
    '\\titleformat{\\section}{',
    '  \\vspace{-4pt}\\scshape\\raggedright\\large',
    '}{}{0em}{}[\\color{black}\\titlerule \\vspace{-5pt}]',
    '',
    '%-------------------------',
    '% Custom commands',
    /* 원본은 `{#1 \vspace{-2pt}}` 로 글 뒤에 공백을 둡니다. 그 공백 때문에 불릿의 마지막 줄이 거의 차면
     * TeX 가 공백에서 줄을 끊어 빈 줄을 하나 더 만듭니다(2026-11-30 tectonic 컴파일로 확인: 한 줄을 꽉
     * 채운 불릿 아래에 빈 줄). 공백을 없애면 글과 \vspace 사이에 끊을 곳이 없어 빈 줄이 생기지 않습니다.
     * HTML 판(jake-css.ts)도 같은 규칙입니다. */
    '\\newcommand{\\resumeItem}[1]{',
    '  \\item\\small{',
    '    {#1\\vspace{-2pt}}',
    '  }',
    '}',
    '',
    '\\newcommand{\\resumeSubheading}[4]{',
    '  \\vspace{-2pt}\\item',
    '    \\begin{tabular*}{0.97\\textwidth}[t]{l@{\\extracolsep{\\fill}}r}',
    '      \\textbf{#1} & #2 \\\\',
    '      \\textit{\\small#3} & \\textit{\\small #4} \\\\',
    '    \\end{tabular*}\\vspace{-7pt}',
    '}',
    '',
    '\\newcommand{\\resumeSubSubheading}[2]{',
    '    \\item',
    '    \\begin{tabular*}{0.97\\textwidth}{l@{\\extracolsep{\\fill}}r}',
    '      \\textit{\\small#1} & \\textit{\\small #2} \\\\',
    '    \\end{tabular*}\\vspace{-7pt}',
    '}',
    '',
    '\\newcommand{\\resumeProjectHeading}[2]{',
    '    \\item',
    '    \\begin{tabular*}{0.97\\textwidth}{l@{\\extracolsep{\\fill}}r}',
    '      \\small#1 & #2 \\\\',
    '    \\end{tabular*}\\vspace{-7pt}',
    '}',
    '',
    '\\newcommand{\\resumeSubItem}[1]{\\resumeItem{#1}\\vspace{-4pt}}',
    '',
    '\\renewcommand\\labelitemii{$\\vcenter{\\hbox{\\tiny$\\bullet$}}$}',
    '',
    '\\newcommand{\\resumeSubHeadingListStart}{\\begin{itemize}[leftmargin=0.15in, label={}]}',
    '\\newcommand{\\resumeSubHeadingListEnd}{\\end{itemize}}',
    '\\newcommand{\\resumeItemListStart}{\\begin{itemize}}',
    '\\newcommand{\\resumeItemListEnd}{\\end{itemize}\\vspace{-5pt}}',
    '',
    '%----------PDF METADATA----------',
    '\\hypersetup{',
    ...info,
    `  pdftitle={${pdfName || 'Resume'}}${pdfName ? ',' : ''}`,
    ...(pdfName ? [`  pdfauthor={${pdfName}}`] : []),
    '}',
    '',
  ];
}

function heading(doc: ResumeDocument, t: (s: string) => string): string[] {
  const name = t(doc.basics.name);
  if (!name) return [];

  /* 연락처 줄은 항목 사이(`$|$`)에서만 줄이 바뀌어야 "Austin, / TX" 처럼 갈라지지 않습니다. 밑줄 링크는
   * 원래 한 덩어리이고, 일반 글자는 짧을 때만 `\mbox` 로 묶습니다(긴 값을 묶으면 쪽 밖으로 나감). */
  const plain = (text: string): string => (text && text.length <= 40 ? `\\mbox{${text}}` : text);
  const link = (label: string, url: string): string => {
    const text = t(label);
    if (!text) return '';
    const href = url ? safeHref(url) : null;
    return href ? `\\href{${latexUrl(href)}}{\\underline{${text}}}` : plain(text);
  };

  const { phone, email, linkedin, github, website, location } = doc.basics;
  const items = [
    plain(t(phone)),
    link(email, email ? `mailto:${clean(email)}` : ''),
    link(displayUrl(clean(linkedin)), clean(linkedin)),
    link(displayUrl(clean(github)), clean(github)),
    link(displayUrl(clean(website)), clean(website)),
    plain(t(location)),
  ].filter(Boolean);

  return [
    '%----------HEADING----------',
    '\\begin{center}',
    `    \\textbf{\\Huge \\scshape ${name}}${items.length > 0 ? ' \\\\ \\vspace{1pt}' : ''}`,
    ...(items.length > 0 ? [`    \\small ${items.join(' $|$\n    ')}`] : []),
    '\\end{center}',
    '',
  ];
}

export function toLatex(doc: ResumeDocument, options: LatexOptions = {}): LatexOutput {
  const now = options.now ?? new Date();
  const density = options.density ?? 'normal';
  const aiAssisted = options.aiAssisted ?? false;

  const b = doc.basics;
  const script = classify([
    b.name, b.email, b.phone, b.location, b.linkedin, b.github, b.website, b.summary,
    ...doc.education.flatMap((e) => [e.school, e.degree, e.major, e.gpa, e.location, e.startDate, e.endDate, ...e.highlights]),
    ...doc.experience.flatMap((x) => [x.company, x.title, x.location, x.startDate, x.endDate, ...x.bullets]),
    ...doc.projects.flatMap((p) => [p.name, p.role, p.url, p.startDate, p.endDate, ...p.tech, ...p.bullets]),
    ...doc.skills.languages, ...doc.skills.frameworks, ...doc.skills.tools, ...doc.skills.other,
  ]);
  const t = (s: string) => texText(s, script);
  const bullets = (list: string[]) => list.map(t).filter(Boolean);

  const body: string[] = [...heading(doc, t)];

  for (const section of sectionOrder(doc, now)) {
    switch (section) {
      case 'summary': {
        // 원본에 없는 섹션이라 제목 없이 머리 아래 작은 단락으로만 냅니다
        const summary = t(b.summary);
        if (summary) body.push('%-----------SUMMARY-----------', `{\\small ${summary}\\par}`, '');
        break;
      }

      case 'education': {
        const entries = doc.education.flatMap((e) => {
          const degree = [t(e.degree), t(e.major)].filter(Boolean).join(', ');
          const gpaRaw = t(e.gpa);
          const gpa = gpaRaw && !/gpa/i.test(gpaRaw) ? `GPA: ${gpaRaw}` : gpaRaw;
          const line = degree && gpa ? `${degree} (${gpa})` : degree || gpa;
          const school = t(e.school);
          const location = t(e.location);
          const dates = t(formatEducationDate(e.startDate, e.endDate, now));
          const items = bullets(e.highlights);
          if (!school && !location && !line && !dates && items.length === 0) return [];
          return [
            '    \\resumeSubheading',
            `      {${school}}{${location}}`,
            `      {${line}}{${dates}}`,
            ...itemList(items, '      '),
          ];
        });
        if (entries.length > 0) {
          body.push('%-----------EDUCATION-----------', '\\section{Education}', '  \\resumeSubHeadingListStart',
            ...entries, '  \\resumeSubHeadingListEnd', '');
        }
        break;
      }

      case 'experience': {
        const entries = doc.experience.flatMap((x) => {
          const title = t(x.title);
          const company = t(x.company);
          const location = t(x.location);
          const dates = dateRange(x.startDate, x.endDate, x.current, t);
          const items = bullets(x.bullets);
          if (!title && !company && !location && !dates && items.length === 0) return [];
          return [
            '    \\resumeSubheading',
            `      {${title}}{${dates}}`,
            `      {${company}}{${location}}`,
            ...itemList(items, '      '),
          ];
        });
        if (entries.length > 0) {
          body.push('%-----------EXPERIENCE-----------', '\\section{Experience}', '  \\resumeSubHeadingListStart',
            ...entries, '  \\resumeSubHeadingListEnd', '');
        }
        break;
      }

      case 'projects': {
        const entries = doc.projects.flatMap((p) => {
          const name = t(p.name);
          const href = name && p.url ? safeHref(clean(p.url)) : null;
          let title = name ? (href ? `\\href{${latexUrl(href)}}{\\textbf{${name}}}` : `\\textbf{${name}}`) : '';
          const role = t(p.role);
          if (role) title = title ? `${title}, ${role}` : role;
          const tech = bullets(p.tech).join(', ');
          if (tech) title = title ? `${title} $|$ \\emph{${tech}}` : `\\emph{${tech}}`;
          const dates = dateRange(p.startDate, p.endDate, false, t);
          const items = bullets(p.bullets);
          if (!title && !dates && items.length === 0) return [];
          return [
            '      \\resumeProjectHeading',
            `          {${title}}{${dates}}`,
            ...itemList(items, '          '),
          ];
        });
        if (entries.length > 0) {
          body.push('%-----------PROJECTS-----------', '\\section{Projects}', '    \\resumeSubHeadingListStart',
            ...entries, '    \\resumeSubHeadingListEnd', '');
        }
        break;
      }

      case 'skills': {
        const rows = (
          [
            ['Languages', doc.skills.languages],
            ['Frameworks', doc.skills.frameworks],
            ['Developer Tools', doc.skills.tools],
            ['Other', doc.skills.other],
          ] as const
        )
          .map(([label, values]) => [label, bullets([...values]).join(', ')] as const)
          .filter(([, values]) => values.length > 0)
          .map(([label, values]) => `     \\textbf{${label}}{: ${values}}`);
        if (rows.length > 0) {
          body.push('%-----------PROGRAMMING SKILLS-----------', '\\section{Technical Skills}',
            ' \\begin{itemize}[leftmargin=0.15in, label={}]', '    \\small{\\item{',
            rows.join(' \\\\\n'), '    }}', ' \\end{itemize}', '');
        }
        break;
      }
    }
  }

  // 아무것도 없으면 쪽이 나오지 않아 일부 컴파일러가 오류로 끝냅니다. 빈 쪽 하나를 냅니다
  if (body.length === 0) body.push('\\null', '');

  const tex = [
    ...preamble(script, density, aiAssisted, b.name, t),
    '%-------------------------------------------',
    '%%%%%%  RESUME STARTS HERE  %%%%%%%%%%%%%%%%%%%%%%%%%%%%',
    '',
    '\\begin{document}',
    '',
    ...body,
    '%-------------------------------------------',
    '\\end{document}',
    '',
  ].join('\n');

  return { tex, engine: script.engine };
}
