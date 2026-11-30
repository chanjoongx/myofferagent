import { describe, expect, it } from 'vitest';
import { coerceResume, emptyResume } from '@/lib/resume/schema';
import { cleanText, inkDepth, jakeModel, safeHref, spaceRuns, texGlyphs, touchedByAi } from './jake-model';
import { jakeTree, type JakeChild } from './jake-tree';

const NOW = new Date('2026-11-30T12:00:00Z');
// 줄표 글자를 소스에 쓰지 않으려고 코드 포인트로 만듭니다
const EN = String.fromCharCode(0x2013);
const EM = String.fromCharCode(0x2014);

/** 나무의 글자만 이어 붙입니다 */
function textOf(nodes: readonly JakeChild[]): string {
  return nodes.map((n) => (typeof n === 'string' ? n : textOf(n.kids))).join('');
}

describe('cleanText', () => {
  it('합자 글자를 낱자로, 둥근 따옴표를 직선으로, 이모지와 보이지 않는 글자를 지웁니다', () => {
    expect(cleanText('e\uFB03cient \u201Cfast\u201D it\u2019s \u{1F680}a\u200Bb')).toBe('efficient "fast" it\'s ab');
  });

  it('줄바꿈과 겹친 공백을 한 칸으로 줄이고 문자열이 아니면 빈 문자열입니다', () => {
    expect(cleanText('a\n\n b\u2028c')).toBe('a b c');
    expect(cleanText(42)).toBe('');
    expect(cleanText(undefined)).toBe('');
  });
});

describe('safeHref', () => {
  it('http · https · mailto 만 통과시키고 스킴이 없으면 https 로 봅니다', () => {
    expect(safeHref('github.com/jake')).toBe('https://github.com/jake');
    expect(safeHref('mailto:a@b.co')).toBe('mailto:a@b.co');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref(' JaVaScRiPt:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,<b>x</b>')).toBeNull();
    expect(safeHref('')).toBeNull();
  });
});

describe('spaceRuns', () => {
  const sfs = (s: string) => spaceRuns(s).map((r) => r.sf);

  it('문장 부호마다 TeX 의 space factor 를 매깁니다', () => {
    expect(sfs('a. b? c! d: e; f, g h')).toEqual([3000, 3000, 3000, 2000, 1500, 1250, 1000, 0]);
  });

  it('대문자 바로 뒤의 마침표는 보통 공백이고, 닫는 괄호 · 작은따옴표는 건너뛰고 봅니다', () => {
    expect(sfs('U.S. Army')).toEqual([1000, 0]);
    expect(sfs('(USA). Next')).toEqual([1000, 0]);
    expect(sfs('done.) Next')).toEqual([3000, 0]);
    expect(sfs("said.' Then")).toEqual([3000, 0]);
    // 큰따옴표는 \textquotedbl 로 찍혀 건너뛰지 않습니다
    expect(sfs('said." Then')).toEqual([1000, 0]);
  });

  it('조각을 이으면 원문이 됩니다', () => {
    const s = 'Led 3 teams. Cut cost by 40%: fast, cheap; done.';
    expect(spaceRuns(s).map((r) => r.text).join(' ')).toBe(s);
  });
});

describe('texGlyphs', () => {
  it("XeLaTeX 의 TeX 합자처럼 ' '' -- --- 를 바꿉니다", () => {
    expect(texGlyphs("it's ''x'' a--b c---d")).toBe(`it\u2019s \u201Dx\u201D a${EN}b c${EM}d`);
    expect(texGlyphs('on-call "q" `t`')).toBe('on-call "q" `t`');
  });
});

describe('inkDepth', () => {
  it('가장 깊이 내려가는 글자의 깊이를 냅니다', () => {
    expect(inkDepth('abc')).toBeCloseTo(0.011);
    expect(inkDepth('gig@mail.io')).toBeCloseTo(0.206);
    expect(inkDepth('linkedin.com/in/x')).toBeCloseTo(0.25);
    expect(inkDepth('HI')).toBe(0);
  });
});

describe('jakeModel', () => {
  it('빈 문서는 머리 · 요약 · 섹션이 모두 없습니다', () => {
    expect(jakeModel(emptyResume(), NOW)).toEqual({ head: null, summary: null, sections: [] });
  });

  it('이름이 없으면 연락처 줄도 내지 않습니다(toLatex 와 같음)', () => {
    const m = jakeModel(coerceResume({ basics: { email: 'a@b.co', summary: 'Hi.' } }), NOW);
    expect(m.head).toBeNull();
    expect(m.summary?.gap).toBe('top-summary');
  });

  it('javascript: 링크는 글자만 남기고 주소는 버립니다', () => {
    const doc = coerceResume({
      basics: { name: 'A B', github: 'javascript:alert(1)', website: 'example.com' },
      projects: [{ name: 'Evil', url: 'javascript:alert(1)', bullets: ['x'] }],
    });
    const m = jakeModel(doc, NOW);
    const hrefs = JSON.stringify(m).match(/"href":"[^"]*"/g) ?? [];
    expect(hrefs).toEqual(['"href":"https://example.com/"']);
  });

  it('빈 항목과 빈 섹션은 건너뜁니다', () => {
    const doc = coerceResume({
      basics: { name: 'A B' },
      experience: [{ company: '', title: '', bullets: [] }],
      skills: { languages: ['Go'] },
    });
    const m = jakeModel(doc, NOW);
    expect(m.sections.map((s) => s.key)).toEqual(['skills']);
  });

  it('기간은 formatDateRange 결과를 그대로 씁니다', () => {
    const doc = coerceResume({
      basics: { name: 'A B' },
      experience: [{ company: 'C', title: 'T', startDate: '2024-01', endDate: '2024-06', bullets: ['x'] }],
    });
    const tree = jakeTree(jakeModel(doc, NOW), 'normal');
    expect(textOf(tree)).toContain(`Jan 2024 ${EN} Jun 2024`);
  });

  it('붙임표 낱말은 한 덩어리로, 문장 끝 공백은 따로 그립니다', () => {
    const doc = coerceResume({ basics: { name: 'A B', summary: 'Ran on-call. Shipped it.' } });
    const tree = jakeTree(jakeModel(doc, NOW), 'normal');
    const summary = tree.find((n) => n.cls?.startsWith('jake-summary'));
    expect(summary?.kids).toEqual([
      'Ran ',
      { tag: 'span', cls: 'jake-k', kids: ['on-call.'] },
      { tag: 'span', cls: 'jake-s3000', kids: [' '] },
      'Shipped it.',
    ]);
  });

  it('에이전트가 쓴 칸만 ai 로 표시합니다', () => {
    const doc = coerceResume({
      basics: { name: 'A B', summary: 'S.' },
      skills: { languages: ['Go'], tools: ['Git'] },
    });
    const ai = new Set(['basics.summary', 'skills.tools']);
    const tree = jakeTree(jakeModel(doc, NOW), 'normal', ai);
    const flagged: string[] = [];
    const walk = (n: JakeChild) => {
      if (typeof n === 'string') return;
      if (n.ai) flagged.push(textOf([n]));
      n.kids.forEach(walk);
    };
    tree.forEach(walk);
    expect(flagged).toEqual(['S.', 'Developer Tools: Git']);
    expect(touchedByAi(undefined, ['basics.summary'])).toBe(false);
  });
});
