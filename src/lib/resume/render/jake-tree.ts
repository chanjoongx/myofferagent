/**
 * Jake 모델 → 요소 나무 (인쇄 문자열과 React 가 같은 DOM 을 그리게 하는 한 곳)
 * ------------------------------------------------------------------
 * 줄바꿈은 DOM 구조에 따라 달라집니다(어디가 span 이고 공백이 어느 요소 안에 있는지). 화면 판과 인쇄 판이
 * 같은 줄에서 끊기려면 같은 나무를 그려야 해서, 구조는 여기서 한 번만 정하고
 *  - `print-jake.ts` 는 이 나무를 이스케이프해 문자열로,
 *  - `ResumePaper.tsx` 는 같은 나무를 `createElement` 로(React 가 이스케이프)
 * 그립니다. 나무의 글자는 사용자 원문이므로 그리는 쪽이 반드시 이스케이프합니다.
 */

import type { JakeDensity, JakeEntry, JakeModel, JakeSpan, PaperSection } from './jake-model';
import { spaceRuns, texGlyphs, touchedByAi } from './jake-model';

export type JakeTag = 'div' | 'span' | 'a' | 'section' | 'h2' | 'ul' | 'li' | 'p';

export interface JakeEl {
  tag: JakeTag;
  cls?: string;
  /** 링크 주소(`safeHref` 통과분만 모델에 있습니다) */
  href?: string;
  /** 밑줄 친 글자의 가장 깊은 내림(em). `style="--jd:…"` 로 나가 CSS 가 밑줄을 그만큼 내립니다 */
  jd?: number;
  /** 에이전트가 쓴 칸에서 나온 요소(화면 판이 AI 표시 속성을 붙임) */
  ai?: boolean;
  /** 누르면 편집으로 보낼 곳(화면 판이 role · 키보드를 붙임) */
  select?: { section: PaperSection; id: string };
  kids: JakeChild[];
}

export type JakeChild = JakeEl | string;

const el = (tag: JakeTag, cls: string | undefined, kids: JakeChild[], extra: Partial<JakeEl> = {}): JakeEl => ({
  tag,
  ...(cls ? { cls } : {}),
  ...extra,
  kids,
});

/* 붙임표가 든 낱말("on-call", "2019-2020")은 한 덩어리로 묶습니다. 브라우저는 붙임표 뒤에서 줄을 바꾸지만
 * TeX 는 그 자리에 벌점(\exhyphenpenalty 50)을 매겨 낱말째 다음 줄로 넘기는 쪽을 고르기 때문입니다.
 * 줄표 글자를 소스에 쓰지 않으려고 코드 포인트로 만듭니다. */
const DASHES = `-${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}`;
const HYPHENATED = new RegExp(`(\\S*[${DASHES}]\\S*)`);

function keepHyphenated(text: string): JakeChild[] {
  return text
    .split(HYPHENATED)
    .map(texGlyphs)
    .map((part, i): JakeChild | null => (i % 2 === 1 ? el('span', 'jake-k', [part]) : part || null))
    .filter((c): c is JakeChild => c !== null);
}

/** 문장 부호 뒤 공백(`.jake-s<sf>`)을 따로 두고, 붙임표 낱말을 묶은 글자. 보통 공백은 글자에 그대로 둡니다 */
function runs(text: string): JakeChild[] {
  const out: JakeChild[] = [];
  let plain = '';
  for (const { text: part, sf } of spaceRuns(text)) {
    plain += part;
    if (sf === 1000) {
      plain += ' ';
      continue;
    }
    out.push(...keepHyphenated(plain));
    plain = '';
    if (sf > 0) out.push(spaceEl(sf));
  }
  return out;
}

const spaceEl = (sf: number) => el('span', `jake-s${sf}`, [' ']);

function spanEl(s: JakeSpan, ai: ReadonlySet<string> | undefined): JakeEl {
  const cls = [s.bold ? 'jake-b' : '', s.italic ? 'jake-i' : '', s.underline ? 'jake-u' : '', s.keep ? 'jake-k' : '']
    .filter(Boolean)
    .join(' ');
  return el(s.href ? 'a' : 'span', cls || undefined, [texGlyphs(s.text)], {
    ...(s.href ? { href: s.href } : {}),
    ...(s.underline && s.depth ? { jd: s.depth } : {}),
    ...(touchedByAi(ai, s.paths) ? { ai: true } : {}),
  });
}

function entryEl(e: JakeEntry, ai: ReadonlySet<string> | undefined): JakeEl {
  const rows = el(
    'div',
    'jake-rows',
    e.rows.map((r) =>
      el('div', `jake-row jake-row--${r.kind}`, [
        el('div', 'jake-l', r.left.map((s) => spanEl(s, ai))),
        el('div', 'jake-r', r.right.map((s) => spanEl(s, ai))),
      ]),
    ),
  );
  const kids: JakeChild[] = [rows];
  if (e.bullets.length > 0) {
    kids.push(
      el(
        'ul',
        `jake-ul jg-${e.bulletsGap}`,
        e.bullets.map((b) => el('li', 'jake-li', runs(b.text), touchedByAi(ai, [b.path]) ? { ai: true } : {})),
      ),
    );
  }
  return el('div', `jake-entry jg-${e.gap}`, kids, { select: { section: e.section, id: e.id } });
}

/**
 * 종이 안쪽 요소들(바깥 `.jake` 틀은 그리는 쪽이 만듭니다: 인쇄는 문서 속성, 화면은 className 을 더하므로).
 * `ai` 는 에이전트가 쓴 칸의 경로(`provenance.ts`). 화면 판만 넘깁니다.
 */
export function jakeTree(model: JakeModel, density: JakeDensity, ai?: ReadonlySet<string>): JakeEl[] {
  const out: JakeEl[] = [];
  const head = model.head;
  if (head) {
    const kids: JakeChild[] = [
      el('div', `jake-name jg-${head.nameGap}`, [texGlyphs(head.name)], touchedByAi(ai, ['basics.name']) ? { ai: true } : {}),
    ];
    if (head.contacts.length > 0) {
      const line: JakeChild[] = [];
      head.contacts.forEach((c, i) => {
        if (i > 0) line.push(' | ');
        line.push(spanEl(c, ai));
      });
      kids.push(el('div', `jake-contact jg-${head.contactGap}`, line));
    }
    out.push(el('div', 'jake-head', kids, { select: { section: 'basics', id: 'basics' } }));
  }
  if (model.summary) {
    out.push(
      el('p', `jake-summary jg-${model.summary.gap}`, runs(model.summary.text), {
        select: { section: 'basics', id: 'summary' },
        ...(touchedByAi(ai, ['basics.summary']) ? { ai: true } : {}),
      }),
    );
  }
  model.sections.forEach((s, i) => {
    // 연락처 마지막 줄의 깊은 밑줄은 바로 뒤 섹션 제목만 밀어냅니다(밀도마다 줄 나뉨이 달라 여기서 고름)
    const deep = i === 0 && !model.summary && head?.deepTail[density] && s.gap === 'contact-heading';
    const h = el('h2', 'jake-h', [s.title]);
    const cls = `jake-sec jg-${s.gap}${deep ? ' jg-deep' : ''}`;
    if (s.key === 'skills') {
      const lines = s.lines.map((l) =>
        el('div', 'jake-skill', [el('span', 'jake-b', [texGlyphs(l.label)]), ':', spaceEl(2000), ...runs(l.value)], {
          select: { section: 'skills', id: l.path.slice('skills.'.length) },
          ...(touchedByAi(ai, [l.path]) ? { ai: true } : {}),
        }),
      );
      out.push(el('section', cls, [h, el('div', `jake-skills jg-${s.linesGap}`, lines)]));
    } else {
      out.push(el('section', cls, [h, el('div', 'jake-list', s.entries.map((e) => entryEl(e, ai)))]));
    }
  });
  return out;
}

/** 바깥 틀의 class */
export function jakeRootClass(density: JakeDensity): string {
  return `jake jake--${density === 'compact' ? 'compact' : 'normal'}`;
}
