import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { coerceResume, emptyResume } from '../schema';
import { toLatex, escapeLatex, latexUrl } from './latex';
import { overleafForm, openInOverleaf, OVERLEAF_DOCS_URL } from './overleaf';
import { DIGITAL_SOURCE_TYPE, GENERATOR } from '@/lib/ai-label';

const NOW = new Date('2026-11-30T12:00:00Z');
const DASHES = /[\u2013\u2014]/;

/** TeX 처럼 읽어 중괄호 짝을 본다: `\x` 두 글자는 한 덩어리(`\{` `\}` `\\` 포함), `%` 부터 줄 끝은 주석 */
function braceBalanced(tex: string): boolean {
  let depth = 0;
  for (let i = 0; i < tex.length; i++) {
    const ch = tex[i];
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '%') {
      const nl = tex.indexOf('\n', i);
      if (nl < 0) break;
      i = nl;
      continue;
    }
    if (ch === '{') depth++;
    if (ch === '}' && --depth < 0) return false;
  }
  return depth === 0;
}

/** \begin{document} 와 \end{document} 사이 */
function body(tex: string): string {
  const start = tex.indexOf('\\begin{document}');
  const end = tex.lastIndexOf('\\end{document}');
  return tex.slice(start + '\\begin{document}'.length, end);
}

/** 본문에서 이 렌더러가 넣는 수식 조각과 주석 줄을 뺀 나머지 */
function userTextOf(tex: string): string {
  return body(tex)
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('%'))
    .join('\n')
    .replace(/\$\|\$/g, ' ')
    .replace(/\$\\[A-Za-z]+\$/g, ' ');
}

/** 이스케이프되지 않은 특수문자 (앞이 `\` 가 아닌 것) */
const RAW_SPECIAL = /(?<!\\)[%#&_$]|[~^<>|"`]/;

const full = coerceResume({
  basics: {
    name: 'Alex Rivera',
    email: 'alex.rivera@example.com',
    phone: '(555) 010-0199',
    location: 'Austin, TX',
    linkedin: 'https://www.linkedin.com/in/alex-rivera-example/',
    github: 'github.com/alexrivera-example',
    website: '',
  },
  education: [
    {
      school: 'Lone Star State University',
      degree: 'B.S.',
      major: 'Computer Science',
      gpa: '3.8/4.0',
      location: 'Austin, TX',
      startDate: '2023-08',
      endDate: 'May 2027',
      highlights: [],
    },
  ],
  experience: [
    {
      company: 'Example Labs',
      title: 'Software Engineer Intern',
      location: 'Remote',
      startDate: '2025-06',
      current: true,
      bullets: ['Cut p95 latency by 40% with a Redis cache', 'Wrote 120 tests'],
    },
    { company: 'Campus IT', title: 'Help Desk Assistant', startDate: '2024-01', endDate: '2024-12', bullets: [] },
  ],
  projects: [
    {
      name: 'Offerboard',
      role: 'Lead',
      url: 'https://github.com/alexrivera-example/offerboard',
      tech: ['React', 'Node.js'],
      startDate: '2025-01',
      endDate: '2025-04',
      bullets: ['Shipped a job tracker used by 300 students'],
    },
  ],
  skills: { languages: ['TypeScript', 'Python'], frameworks: [], tools: ['Git', 'Docker'], other: [] },
});

describe('toLatex: 구조', () => {
  it('빈 문서: 섹션 · 목록 없이도 쪽 하나가 나오는 유효한 문서', () => {
    const { tex, engine } = toLatex(emptyResume(), { now: NOW });
    expect(engine).toBe('pdflatex');
    expect(tex).toContain('\\documentclass[letterpaper,11pt]{article}');
    expect(body(tex)).not.toContain('\\section');
    expect(body(tex)).not.toContain('itemize');
    expect(body(tex)).not.toContain('\\begin{center}');
    expect(body(tex)).toContain('\\null');
    expect(braceBalanced(tex)).toBe(true);
    expect(tex.match(/\\end\{document\}/g)).toHaveLength(1);
  });

  it('섹션 하나뿐인 문서: 그 섹션만 내고 이름이 없으면 머리도 내지 않는다', () => {
    const doc = coerceResume({ skills: { languages: ['Go'], tools: ['Git'] } });
    const { tex } = toLatex(doc, { now: NOW });
    expect(body(tex).match(/\\section\{/g)).toHaveLength(1);
    expect(tex).toContain('\\section{Technical Skills}');
    expect(tex).toContain('\\textbf{Languages}{: Go} \\\\\n     \\textbf{Developer Tools}{: Git}');
    expect(tex).not.toContain('Frameworks}');
    expect(body(tex)).not.toContain('\\begin{center}');
    expect(braceBalanced(tex)).toBe(true);
  });

  it('가득 찬 문서: 원본 매크로로 매핑하고 빈 itemize 가 없다', () => {
    const { tex } = toLatex(full, { now: NOW });
    const b = body(tex);
    expect(braceBalanced(tex)).toBe(true);

    // 졸업 예정(2027)이라 Education 이 먼저
    expect(b.indexOf('\\section{Education}')).toBeLessThan(b.indexOf('\\section{Experience}'));
    expect(b.indexOf('\\section{Experience}')).toBeLessThan(b.indexOf('\\section{Projects}'));
    expect(b.indexOf('\\section{Projects}')).toBeLessThan(b.indexOf('\\section{Technical Skills}'));

    expect(b).toContain('\\textbf{\\Huge \\scshape Alex Rivera} \\\\ \\vspace{1pt}');
    // 전화 · 이메일 · LinkedIn · GitHub · 지역 순서, 링크는 밑줄
    expect(b).toContain(
      '\\small \\mbox{(555) 010-0199} $|$\n' +
        '    \\href{mailto:alex.rivera@example.com}{\\underline{alex.rivera@example.com}} $|$\n' +
        '    \\href{https://www.linkedin.com/in/alex-rivera-example/}{\\underline{linkedin.com/in/alex-rivera-example}} $|$\n' +
        '    \\href{https://github.com/alexrivera-example}{\\underline{github.com/alexrivera-example}} $|$\n' +
        '    \\mbox{Austin, TX}',
    );

    expect(b).toContain('{Lone Star State University}{Austin, TX}\n      {B.S., Computer Science (GPA: 3.8/4.0)}{Expected May 2027}');
    expect(b).toContain('{Software Engineer Intern}{Jun 2025 -- Present}\n      {Example Labs}{Remote}');
    expect(b).toContain('\\resumeItem{Cut p95 latency by 40\\% with a Redis cache}');
    expect(b).toContain(
      '{\\href{https://github.com/alexrivera-example/offerboard}{\\textbf{Offerboard}}, Lead $|$ \\emph{React, Node.js}}{Jan 2025 -- Apr 2025}',
    );

    // 불릿이 있는 항목(경력 1 · 프로젝트 1)만 목록을 연다
    expect(b.match(/\\resumeItemListStart/g)).toHaveLength(2);
    expect(b.match(/\\resumeItemListEnd/g)).toHaveLength(2);
    expect(b).not.toMatch(/\\resumeItemListStart\s*\\resumeItemListEnd/);
    expect(b).not.toMatch(/\\begin\{itemize\}[^\n]*\s*\\end\{itemize\}/);
    // 학력에 highlights 가 없으면 목록 없이 바로 다음 항목
    expect(b).toMatch(/\{Expected May 2027\}\n  \\resumeSubHeadingListEnd/);
  });

  it('맨 위 저작권 주석을 남기고 생성 표시를 한 줄 더한다', () => {
    const { tex } = toLatex(full, { now: NOW });
    expect(tex.startsWith('%-------------------------\n% Resume in Latex\n% Author : Jake Gutierrez\n')).toBe(true);
    expect(tex).toContain('% Based off of: https://github.com/sb2nov/resume\n% License : MIT\n');
    expect(tex).toContain(`% Generated by ${GENERATOR}\n`);
  });

  it('엔진 두 갈래를 iftex 로 한 파일에 둔다', () => {
    const { tex } = toLatex(full, { now: NOW });
    expect(tex).toMatch(
      /\\usepackage\{iftex\}[\s\S]*\\ifPDFTeX\n {2}\\input\{glyphtounicode\}\n {2}\\pdfgentounicode=1[\s\S]*\\else\n {2}\\usepackage\{fontspec\}\n {2}\\defaultfontfeatures\{Ligatures=\{TeX,CommonOff\}\}[\s\S]*\\fi\n/,
    );
    // \ifPDFTeX 하나에 \fi 하나 (setmainfont 옵션 안에 조건문이 없음)
    expect(tex.match(/\\if[A-Za-z]+/g)).toEqual(['\\ifPDFTeX']);
    expect(tex.match(/^\\fi$/gm)).toHaveLength(1);
  });

  it('이름이 비면 머리를 내지 않고, 연락처가 없으면 이름만 낸다', () => {
    const noName = coerceResume({ basics: { email: 'a@example.com' }, education: [{ school: 'U' }] });
    expect(body(toLatex(noName, { now: NOW }).tex)).not.toContain('\\begin{center}');

    const nameOnly = coerceResume({ basics: { name: 'Sam Park' }, education: [{ school: 'U' }] });
    const b = body(toLatex(nameOnly, { now: NOW }).tex);
    expect(b).toContain('\\begin{center}\n    \\textbf{\\Huge \\scshape Sam Park}\n\\end{center}');
  });

  it('Summary 는 섹션 제목 없이 머리 아래 작은 단락으로 낸다', () => {
    const doc = coerceResume({ basics: { name: 'Sam Park', summary: 'Backend-leaning new grad.' }, education: [{ school: 'U' }] });
    const b = body(toLatex(doc, { now: NOW }).tex);
    expect(b).toContain('\\end{center}\n\n%-----------SUMMARY-----------\n{\\small Backend-leaning new grad.\\par}');
    expect(b).not.toContain('\\section{Summary}');
  });

  it('내용이 하나도 없는 항목과 그런 항목만 있는 섹션은 내지 않는다', () => {
    const doc = coerceResume({ experience: [{ title: '  ', bullets: ['\u{1F680}'] }], education: [{ school: 'U' }] });
    const { tex } = toLatex(doc, { now: NOW });
    expect(tex).not.toContain('\\section{Experience}');
    expect(tex).toContain('\\section{Education}');
  });
});

describe('toLatex: 적대적 입력', () => {
  const HOSTILE =
    '\\input{/etc/passwd} \\end{document} $x^2$ 100% & more #1 a_b {c} ~d ^e "quoted" <script>alert(1)</script> ' +
    'line1\nline2\n\nline3 em\u2014dash en\u2013dash \u{1F680}\u{1F44D}\u{1F3FD}\u{1F1F0}\u{1F1F7} back\\slash `tick` |pipe|';
  const doc = coerceResume({
    basics: {
      name: HOSTILE.slice(0, 120),
      email: 'a_b%c@example.com',
      phone: HOSTILE.slice(0, 60),
      location: HOSTILE,
      linkedin: 'https://example.com/a%20b/c_d~e?x=1&y=2#frag',
      github: 'javascript:alert(1)',
      website: 'https://example.com/very/long/path/with%20space/(paren)/{brace}?q=a%20b&r=1#section-2',
      summary: HOSTILE,
    },
    education: [
      { school: HOSTILE, degree: HOSTILE, major: HOSTILE, gpa: HOSTILE, location: HOSTILE, startDate: HOSTILE, endDate: HOSTILE, highlights: [HOSTILE] },
    ],
    experience: [{ company: HOSTILE, title: HOSTILE, location: HOSTILE, startDate: HOSTILE, endDate: HOSTILE, bullets: [HOSTILE, HOSTILE] }],
    projects: [
      { name: HOSTILE, role: HOSTILE, url: 'https://ex.com/p?q=a%20b&r={c}#frag', tech: [HOSTILE.slice(0, 60)], startDate: HOSTILE, endDate: HOSTILE, bullets: [HOSTILE] },
      { name: 'Evil link', url: 'javascript:alert(1)', bullets: ['x'] },
    ],
    skills: { languages: [HOSTILE.slice(0, 60)], frameworks: [HOSTILE.slice(60, 120)], tools: ['C#', 'C++'], other: ['100%'] },
  });
  const { tex, engine } = toLatex(doc, { now: NOW, aiAssisted: true });

  it('어떤 칸의 값도 명령으로 해석되지 않는다', () => {
    expect(engine).toBe('pdflatex');
    expect(braceBalanced(tex)).toBe(true);
    expect(tex.match(/\\end\{document\}/g)).toHaveLength(1);
    expect(tex.match(/\\input\{/g)).toEqual(['\\input{']); // glyphtounicode 하나뿐
    expect(tex).not.toContain('\\input{/etc/passwd}');
    expect(tex).toContain('\\textbackslash{}input\\{/etc/passwd\\}');
    expect(tex).toContain('\\textbackslash{}end\\{document\\}');
  });

  it('본문에 이스케이프 안 된 특수문자가 남지 않는다', () => {
    const text = userTextOf(tex).replace(/\\href\{[^}]*\}/g, '\\href{}'); // URL 인자는 따로 검사
    expect(text).not.toMatch(RAW_SPECIAL);
    expect(text).toContain('\\$x\\textasciicircum{}2\\$');
    expect(text).toContain('100\\% \\& more \\#1 a\\_b \\{c\\} \\textasciitilde{}d \\textasciicircum{}e');
    expect(text).toContain('\\textquotedbl{}quoted\\textquotedbl{} \\textless{}script\\textgreater{}alert(1)\\textless{}/script\\textgreater{}');
    expect(text).toContain('\\textasciigrave{}tick\\textasciigrave{} \\textbar{}pipe\\textbar{}');
    expect(text).toContain('back\\textbackslash{}slash');
  });

  it('줄바꿈은 공백이 되어 빈 줄(\\par)이 생기지 않는다', () => {
    expect(tex).toContain('line1 line2 line3');
    for (const line of body(tex).split('\n').filter((l) => l.includes('\\resumeItem{'))) {
      expect(braceBalanced(line)).toBe(true);
    }
    // 본문의 빈 줄은 이 렌더러가 넣는 섹션 사이뿐: 빈 줄 바로 뒤는 주석 · 섹션 끝 · 문서 끝
    for (const m of body(tex).matchAll(/\n\n(.*)/g)) {
      expect(m[1]).toMatch(/^(%|\\end\{|$)/);
    }
  });

  it('줄표 문자는 TeX 관례로, 이모지는 지운다', () => {
    expect(tex).not.toMatch(DASHES);
    expect(tex).toContain('em---dash en--dash');
    expect(tex).not.toMatch(/\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]/u);
  });

  it('URL: 특수문자는 hyperref 가 되돌리는 꼴로, javascript: 는 링크로 만들지 않는다', () => {
    expect(tex).toContain('\\href{https://example.com/a\\%20b/c\\_d\\~e?x=1\\&y=2\\#frag}{\\underline{example.com/a\\%20b/c\\_d\\textasciitilde{}e?x=1\\&y=2\\#frag}}');
    expect(tex).toContain('\\href{https://ex.com/p?q=a\\%20b\\&r=\\%7Bc\\%7D\\#frag}{\\textbf{');
    expect(tex).toContain('\\href{https://example.com/very/long/path/with\\%20space/\\%28paren\\%29/\\%7Bbrace\\%7D?q=a\\%20b\\&r=1\\#section-2}');
    expect(tex).toContain('\\href{mailto:a\\_b\\%c@example.com}{\\underline{a\\_b\\%c@example.com}}');
    expect(tex).not.toMatch(/\\href\{javascript/i);
    expect(tex).toContain('$|$\n    \\mbox{javascript:alert(1)} $|$');
    expect(tex).toContain('{\\textbf{Evil link}}');
    for (const m of tex.matchAll(/\\href\{([^}]*)\}/g)) {
      // 인자 안에 `\` 뒤가 아닌 % # & _ ~ 와 중괄호 · 공백이 없다
      expect(m[1]).not.toMatch(/(?<!\\)[%#&_~]|[{}\s]/);
    }
  });

  it('PDF 정보 사전의 이름에도 수식 · 명령이 새지 않는다', () => {
    const title = tex.match(/pdftitle=\{(.*)\},\n/)?.[1] ?? '';
    expect(title).toContain('\\textbackslash{}input\\{/etc/passwd\\}');
    expect(title).not.toMatch(RAW_SPECIAL);
  });
});

describe('escapeLatex', () => {
  it('특수문자 열네 개를 한 번에 바꾼다 (치환 결과가 다시 바뀌지 않음)', () => {
    expect(escapeLatex('\\ { } $ & % # _ ~ ^ < > | " `')).toBe(
      '\\textbackslash{} \\{ \\} \\$ \\& \\% \\# \\_ \\textasciitilde{} \\textasciicircum{} \\textless{} \\textgreater{} \\textbar{} \\textquotedbl{} \\textasciigrave{}',
    );
    expect(escapeLatex('\\textbackslash{}')).toBe('\\textbackslash{}textbackslash\\{\\}');
  });

  it('둥근 따옴표 · 줄표 · 불릿 · 특수 공백 · 합자 글자를 정리한다', () => {
    expect(escapeLatex('\u201Csmart\u201D it\u2019s')).toBe("\\textquotedbl{}smart\\textquotedbl{} it's");
    expect(escapeLatex('2024\u20132025 \u2014 ok')).toBe('2024--2025 --- ok');
    expect(escapeLatex('\u2022 Led\u00A0team \u25AA fast')).toBe('Led team fast');
    expect(escapeLatex('e\uFB03cient \uFB01le')).toBe('efficient file');
    expect(escapeLatex('a\u200Bb\u202Ec\u00ADd')).toBe('abcd');
  });

  it('라틴 악센트는 살리고 pdflatex 로 남는다', () => {
    expect(escapeLatex('José Núñez Müller Łukasz Wąsowski')).toBe('José Núñez Müller Łukasz Wąsowski');
    const doc = coerceResume({ basics: { name: 'José Núñez' }, education: [{ school: 'Universität Zürich' }] });
    expect(toLatex(doc, { now: NOW }).engine).toBe('pdflatex');
  });

  it('pdfLaTeX 가 못 찍는 기호는 지우고, 수식 글꼴에 있는 기호는 수식으로 찍는다', () => {
    expect(escapeLatex('Fast \u{1F680} \u2728 \u2713 done', { engine: 'pdflatex' })).toBe('Fast done');
    expect(escapeLatex('latency \u2193 40% \u2192 p95 \u2264 50ms, \u03BB-calculus')).toBe(
      'latency $\\downarrow$ 40\\% $\\rightarrow$ p95 $\\leq$ 50ms, $\\lambda$-calculus',
    );
    expect(escapeLatex('\u00A9 2026 Acme\u2122 \u20AC5')).toBe('\u00A9 2026 Acme\\texttrademark{} \\texteuro{}5');
  });
});

describe('엔진 고르기', () => {
  it('한글이 있으면 xelatex + kotex', () => {
    const doc = coerceResume({ basics: { name: '이서준 Seojun Lee' }, experience: [{ title: '백엔드 인턴', bullets: ['응답 시간 40% 단축'] }] });
    const { tex, engine } = toLatex(doc, { now: NOW });
    expect(engine).toBe('xelatex');
    expect(tex).toContain('\\fi\n\\usepackage{kotex}\n');
    expect(tex).toContain('\\textbf{\\Huge \\scshape 이서준 Seojun Lee}');
    expect(tex).toContain('% Compile with XeLaTeX');
  });

  it('한글이 없으면 pdflatex 이고 kotex 를 부르지 않는다', () => {
    const { tex, engine } = toLatex(full, { now: NOW });
    expect(engine).toBe('pdflatex');
    expect(tex).not.toContain('kotex');
  });

  it('pdfLaTeX 가 못 찍는 라틴 글자(베트남어)는 지우지 않고 xelatex 로 돌린다', () => {
    const doc = coerceResume({ basics: { name: 'Nguyễn Văn An' }, education: [{ school: 'U' }] });
    const { tex, engine } = toLatex(doc, { now: NOW });
    expect(engine).toBe('xelatex');
    expect(tex).toContain('Nguyễn Văn An');
    expect(tex).not.toContain('kotex');
  });

  it('이모지만 있으면 엔진을 바꾸지 않고 지운다', () => {
    const doc = coerceResume({ basics: { name: 'Sam \u{1F600}' }, education: [{ school: 'U' }] });
    const { tex, engine } = toLatex(doc, { now: NOW });
    expect(engine).toBe('pdflatex');
    expect(tex).toContain('\\scshape Sam}');
  });
});

describe('AI 표시 · 밀도', () => {
  it('aiAssisted 면 주석 한 줄과 PDF 정보 사전에 DOCX 와 같은 이름 · 값을 넣는다', () => {
    const { tex } = toLatex(full, { now: NOW, aiAssisted: true });
    expect(tex).toContain(`% AI-assisted: some fields were written by ${GENERATOR}. digitalSourceType: ${DIGITAL_SOURCE_TYPE.composite}\n`);
    expect(tex).toContain(
      `  pdfinfo={\n    Generator={${GENERATOR}},\n    AIGenerated={true},\n    DigitalSourceType={${DIGITAL_SOURCE_TYPE.composite}}\n  },\n`,
    );
    expect(tex).toContain('  pdftitle={Alex Rivera},\n  pdfauthor={Alex Rivera}\n}');
  });

  it('aiAssisted 가 아니면 표시를 넣지 않고 제목 · 작성자만 채운다', () => {
    const { tex } = toLatex(full, { now: NOW });
    expect(tex).not.toContain('AI-assisted');
    expect(tex).not.toContain('pdfinfo');
    expect(tex).not.toContain('DigitalSourceType');
    expect(tex).toContain('\\hypersetup{\n  pdftitle={Alex Rivera},\n  pdfauthor={Alex Rivera}\n}');
    expect(toLatex(emptyResume(), { now: NOW }).tex).toContain('\\hypersetup{\n  pdftitle={Resume}\n}');
  });

  it('compact 는 글자 크기만 10pt 로 바꾸고 나머지는 같다', () => {
    const normal = toLatex(full, { now: NOW }).tex;
    const compact = toLatex(full, { now: NOW, density: 'compact' }).tex;
    expect(normal).toContain('\\documentclass[letterpaper,11pt]{article}');
    expect(compact).toContain('\\documentclass[letterpaper,10pt]{article}');
    expect(compact.replace('10pt]{article}', '11pt]{article}')).toBe(normal);
  });
});

describe('줄표 문자 없음', () => {
  it('출력과 소스 파일에 U+2013 · U+2014 가 없다', () => {
    const doc = coerceResume({ basics: { name: 'A\u2014B', summary: 'x\u2013y' }, education: [{ school: 'U', endDate: '2024 \u2013 2025' }] });
    expect(toLatex(doc, { now: NOW }).tex).not.toMatch(DASHES);
    for (const file of ['./latex.ts', './overleaf.ts', './latex.test.ts']) {
      const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
      expect(source, file).not.toMatch(DASHES);
    }
  });
});

describe('latexUrl', () => {
  it('% # & _ ~ 는 백슬래시로, 그 밖의 위험 글자는 퍼센트 인코딩으로', () => {
    expect(latexUrl('https://a.com/x_y~z?a=1&b=%20#f')).toBe('https://a.com/x\\_y\\~z?a=1\\&b=\\%20\\#f');
    expect(latexUrl('https://a.com/{}\\$()|^`"<> ')).toBe(
      'https://a.com/\\%7B\\%7D\\%5C\\%24\\%28\\%29\\%7C\\%5E\\%60\\%22\\%3C\\%3E\\%20',
    );
  });
});

describe('overleaf', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('공식 API 폼: encoded_snip 은 encodeURIComponent(tex), engine 은 그대로', () => {
    const output = toLatex(full, { now: NOW });
    const form = overleafForm(output);
    expect(form.action).toBe('https://www.overleaf.com/docs');
    expect(form.action).toBe(OVERLEAF_DOCS_URL);
    expect(Object.keys(form.fields).sort()).toEqual(['encoded_snip', 'engine']);
    expect(form.fields.engine).toBe('pdflatex');
    expect(form.fields.encoded_snip).toBe(encodeURIComponent(output.tex));
    expect(decodeURIComponent(form.fields.encoded_snip)).toBe(output.tex);
  });

  it('브라우저가 아니면 아무것도 하지 않는다', () => {
    expect(openInOverleaf(toLatex(full, { now: NOW }))).toBe(false);
  });

  it('새 탭으로 POST 하는 숨은 폼을 만들어 제출하고 지운다', () => {
    const events: string[] = [];
    type Fake = { tag: string; attrs: Record<string, string>; children: Fake[]; [k: string]: unknown };
    const make = (tag: string): Fake => {
      const el: Fake = {
        tag,
        attrs: {},
        children: [],
        style: {},
        setAttribute(name: string, value: string) {
          el.attrs[name] = value;
        },
        appendChild(child: Fake) {
          el.children.push(child);
        },
        submit() {
          events.push('submit');
        },
        remove() {
          events.push('remove');
        },
      };
      return el;
    };
    const appended: Fake[] = [];
    vi.stubGlobal('document', {
      createElement: make,
      body: { appendChild: (el: Fake) => appended.push(el) },
    });

    const output = toLatex(coerceResume({ basics: { name: '이서준' }, education: [{ school: 'U' }] }), { now: NOW });
    expect(openInOverleaf(output)).toBe(true);

    const form = appended[0];
    expect(form.tag).toBe('form');
    expect(form.method).toBe('POST');
    expect(form.action).toBe(OVERLEAF_DOCS_URL);
    expect(form.target).toBe('_blank');
    expect(form.attrs.rel).toBe('noopener');
    const fields = Object.fromEntries(form.children.map((c) => [c.name, c.value]));
    expect(form.children.every((c) => c.tag === 'input' && c.type === 'hidden')).toBe(true);
    expect(fields).toEqual({ encoded_snip: encodeURIComponent(output.tex), engine: 'xelatex' });
    expect(events).toEqual(['submit', 'remove']);
  });
});

describe('escapeLatex: 뜻이 바뀌는 기호는 지우지 않는다', () => {
  it('통화 기호와 첨자 숫자를 옮긴다', () => {
    expect(escapeLatex('Raised \u20A9500M, \u20AB10M, \u20B92 crore')).toBe(
      'Raised \\textwon{}500M, \\textdong{}10M, INR 2 crore',
    );
    expect(escapeLatex('H\u2082O and 10\u2074 users')).toBe('H\\textsubscript{2}O and 10\\textsuperscript{4} users');
  });

  it('통화 기호 · 첨자 숫자만으로는 엔진을 바꾸지 않는다', () => {
    const doc = coerceResume({
      basics: { name: 'Jamie Park' },
      experience: [{ id: 'e1', company: 'Acme', title: 'Analyst', bullets: ['Raised \u20A9500M and cut CO\u2082 by 12%'] }],
    });
    const out = toLatex(doc);
    expect(out.engine).toBe('pdflatex');
    expect(out.tex).toContain('Raised \\textwon{}500M and cut CO\\textsubscript{2} by 12\\%');
  });
});
