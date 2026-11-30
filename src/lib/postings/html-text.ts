/**
 * HTML → 평문 (의존성 없이)
 * ------------------------------------------------------------------
 * 공고 페이지는 남의 HTML 이라 최악의 입력을 가정합니다. 정규식 하나로 `<script>…</script>` 를
 * 지우면(`[\s\S]*?</\1>`) 닫는 태그가 없는 여는 태그마다 끝까지 다시 훑어 1.5 MB 에서 2차 시간이
 * 됩니다(sanitize.ts 머리말의 같은 계열 결함). 그래서
 *  - 덩어리 제거는 위치를 앞으로만 옮기는 스캐너로 하고(닫는 태그가 없으면 나머지를 버림),
 *  - 태그 정규식은 `[^<>]{0,N}` 으로 길이를 묶어 되돌아갈 거리를 없앱니다.
 * 모든 단계가 입력 길이에 선형입니다.
 *
 * 순수 모듈입니다(Workers · 단위 테스트 공용, DOM API 를 쓰지 않습니다).
 */

/** 본문으로 보지 않는 덩어리. head 는 제목을 먼저 따로 읽은 뒤 버립니다 */
const DROP_BLOCKS = ['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'head', 'select', 'object'];

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  // 줄표 엔티티는 붙임표로 풉니다. 공고 내용에는 차이가 없고, 모델에 가는 본문을 단순하게 둡니다
  ndash: '-',
  mdash: '-',
  minus: '-',
  hellip: '...',
  lsquo: "'",
  rsquo: "'",
  sbquo: "'",
  ldquo: '"',
  rdquo: '"',
  bdquo: '"',
  laquo: '"',
  raquo: '"',
  bull: '•',
  middot: '·',
  copy: '(c)',
  reg: '(R)',
  trade: '(TM)',
  deg: '°',
  times: 'x',
  euro: '€',
  pound: '£',
  yen: '¥',
  cent: '¢',
  shy: '',
  zwj: '',
  zwnj: '',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
};

/** `&amp;` · `&#39;` · `&#x27;` 를 푼다. 모르는 이름은 그대로 둡니다 */
export function decodeEntities(text: string): string {
  return text.replace(/&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z][a-zA-Z0-9]{1,31});/g, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      // 제어 문자 · 서로게이트 · 범위 밖은 공백으로 둡니다(홀로 선 서로게이트는 모델 API 가 거부)
      if (!Number.isFinite(code) || code < 9 || (code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff) return ' ';
      // 줄표(U+2013 · U+2014)는 이름 엔티티와 같이 붙임표로 풉니다
      if (code === 0x2013 || code === 0x2014) return '-';
      return String.fromCodePoint(code);
    }
    const named = NAMED_ENTITIES[body.toLowerCase()];
    return named ?? whole;
  });
}

/**
 * 이름이 `names` 가운데 하나인 덩어리(`<script>…</script>`)와 주석을 걷어낸다.
 * 위치를 앞으로만 옮기므로 선형입니다. 닫는 태그가 없으면 그 뒤를 모두 버립니다(본문이 아님).
 */
export function dropBlocks(html: string, names: readonly string[] = DROP_BLOCKS): string {
  const open = new RegExp(`<!--|<(${names.join('|')})(?=[\\s>/])`, 'gi');
  let out = '';
  let pos = 0;
  open.lastIndex = 0;
  for (let m = open.exec(html); m; m = open.exec(html)) {
    out += html.slice(pos, m.index);
    let end: number;
    if (m[0] === '<!--') {
      const close = html.indexOf('-->', open.lastIndex);
      end = close < 0 ? html.length : close + 3;
    } else {
      const close = new RegExp(`</${m[1]}\\s*>`, 'gi');
      close.lastIndex = open.lastIndex;
      const c = close.exec(html);
      end = c ? c.index + c[0].length : html.length;
    }
    pos = end;
    open.lastIndex = end;
    if (end >= html.length) break;
  }
  return out + html.slice(pos);
}

/** 문단을 가르는 태그는 줄바꿈으로, 목록 항목은 "- " 로 */
const BREAK_TAG = /<\/?(?:br|p|div|section|article|header|footer|main|aside|h[1-6]|ul|ol|table|tr|blockquote|pre|hr|dl|dt|dd)\b[^<>]{0,2000}>/gi;
const LIST_ITEM = /<li\b[^<>]{0,2000}>/gi;
/* `<!DOCTYPE>` · `<?xml?>` 도 태그로 봅니다 */
const ANY_TAG = /<[!?/]?[a-zA-Z][^<>]{0,4000}>/g;

/** 공백 정리: 줄 안의 연속 공백을 한 칸으로, 빈 줄은 최대 하나로 */
export function tidyWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v  -​　]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 상한까지 자른다(서로게이트 반쪽을 남기지 않음) */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}

/** HTML 조각을 읽을 수 있는 평문으로 */
export function htmlToText(html: string): string {
  const body = dropBlocks(html)
    .replace(LIST_ITEM, '\n- ')
    .replace(BREAK_TAG, '\n')
    .replace(ANY_TAG, ' ');
  return tidyWhitespace(decodeEntities(body));
}

/** 태그 하나의 속성 값. 따옴표 없는 값도 받습니다 */
function attr(tag: string, name: string): string {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]{0,2000})"|'([^']{0,2000})'|([^\\s"'>]{1,2000}))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
}

/** 페이지 제목: og:title 이 있으면 그것, 없으면 `<title>` */
export function pageTitle(html: string): string {
  const meta = /<meta\b[^<>]{0,2000}>/gi;
  for (let m = meta.exec(html); m; m = meta.exec(html)) {
    const tag = m[0];
    const key = (attr(tag, 'property') || attr(tag, 'name')).toLowerCase();
    if (key === 'og:title') {
      const content = tidyWhitespace(decodeEntities(attr(tag, 'content')));
      if (content) return clipText(content, 300);
    }
  }
  const t = html.match(/<title\b[^<>]{0,200}>([^<]{0,1000})<\/title/i);
  return t ? clipText(tidyWhitespace(decodeEntities(t[1])), 300) : '';
}
