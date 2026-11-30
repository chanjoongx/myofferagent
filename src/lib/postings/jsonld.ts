/**
 * JSON-LD JobPosting 읽기
 * ------------------------------------------------------------------
 * 채용 페이지 대부분은 구글 채용 검색에 나오려고 schema.org `JobPosting` 을 JSON-LD 로 싣습니다.
 * 화면은 JS 로 그려도 이 블록은 서버 HTML 에 있는 경우가 많아, 본문 · 게시일 · 마감일을
 * 구조화된 값으로 얻는 가장 믿을 만한 길입니다(본문 텍스트에서 날짜를 추측하지 않습니다).
 *
 * 실제 페이지의 변형을 모두 받습니다: 최상위 배열, `@graph` 안, `@type` 이 문자열 배열,
 * `hiringOrganization` 이 문자열, `jobLocation` 이 배열, `addressCountry` 가 객체.
 *
 * 순수 모듈입니다.
 */

import { clipText, decodeEntities, tidyWhitespace } from './html-text';

export interface JsonLdJob {
  title: string;
  /** HTML 일 수 있습니다(대개 그렇습니다). 평문화는 호출자가 합니다 */
  descriptionHtml: string;
  datePosted: string;
  validThrough: string;
  company: string;
  location: string;
  employmentType: string;
  remote: boolean;
}

/** 한 페이지에서 살펴볼 블록 수와 객체 수의 상한(거대한 그래프로 CPU 를 태우지 않게) */
const MAX_BLOCKS = 20;
const MAX_NODES = 2_000;
const MAX_DEPTH = 8;

/** `<script type="application/ld+json">` 블록의 원문들. 위치를 앞으로만 옮깁니다 */
export function jsonLdBlocks(html: string): string[] {
  const open = /<script\b([^<>]{0,1000})>/gi;
  const blocks: string[] = [];
  for (let m = open.exec(html); m && blocks.length < MAX_BLOCKS; m = open.exec(html)) {
    const isLd = /type\s*=\s*["']?application\/ld\+json/i.test(m[1]);
    const close = /<\/script\s*>/gi;
    close.lastIndex = open.lastIndex;
    const c = close.exec(html);
    if (!c) break;
    if (isLd) blocks.push(html.slice(open.lastIndex, c.index));
    open.lastIndex = c.index + c[0].length;
  }
  return blocks;
}

function parseBlock(raw: string): unknown {
  const text = raw
    .trim()
    .replace(/^<!--/, '')
    .replace(/-->$/, '')
    .replace(/^\s*\/\/\s*<!\[CDATA\[/, '')
    .replace(/\/\/\s*\]\]>\s*$/, '')
    .trim();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function isJobPosting(node: Record<string, unknown>): boolean {
  const type = node['@type'];
  const types = Array.isArray(type) ? type : [type];
  return types.some((t) => typeof t === 'string' && /(^|[/:])JobPosting$/i.test(t.trim()));
}

/** 그래프를 넓이 우선으로 훑어 첫 JobPosting 을 찾는다 */
function findNode(root: unknown): Record<string, unknown> | null {
  const queue: Array<{ v: unknown; depth: number }> = [{ v: root, depth: 0 }];
  let seen = 0;
  while (queue.length > 0 && seen < MAX_NODES) {
    const { v, depth } = queue.shift()!;
    seen++;
    if (!v || typeof v !== 'object' || depth > MAX_DEPTH) continue;
    if (Array.isArray(v)) {
      for (const item of v) queue.push({ v: item, depth: depth + 1 });
      continue;
    }
    const node = v as Record<string, unknown>;
    if (isJobPosting(node)) return node;
    for (const key of ['@graph', 'mainEntity', 'itemListElement', 'item']) {
      if (key in node) queue.push({ v: node[key], depth: depth + 1 });
    }
  }
  return null;
}

/** 문자열 · 숫자는 그대로, 객체면 `name`, 배열이면 첫 값 */
function str(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (Array.isArray(v)) return v.length > 0 ? str(v[0]) : '';
  if (v && typeof v === 'object') return str((v as { name?: unknown }).name);
  return '';
}

function clean(v: unknown, max = 300): string {
  return clipText(tidyWhitespace(decodeEntities(str(v))), max);
}

function placeText(place: unknown): string {
  if (typeof place === 'string') return clean(place);
  if (!place || typeof place !== 'object') return '';
  const p = place as { address?: unknown; name?: unknown };
  const address = p.address;
  if (typeof address === 'string') return clean(address);
  if (address && typeof address === 'object') {
    const a = address as Record<string, unknown>;
    const parts = [a.addressLocality, a.addressRegion, a.addressCountry].map((x) => clean(x, 80)).filter(Boolean);
    if (parts.length > 0) return parts.join(', ');
  }
  return clean(p.name);
}

function locationText(node: Record<string, unknown>, remote: boolean): string {
  const raw = node.jobLocation;
  const places = (Array.isArray(raw) ? raw : raw ? [raw] : []).slice(0, 5);
  const names = [...new Set(places.map(placeText).filter(Boolean))];
  if (remote && !names.some((n) => /remote/i.test(n))) names.unshift('Remote');
  return clipText(names.join('; '), 200);
}

/** JSON 값(이미 파싱한 것)에서 JobPosting 을 꺼낸다 */
export function jobPostingFromJson(value: unknown): JsonLdJob | null {
  const node = findNode(value);
  if (!node) return null;
  const typeOf = (v: unknown) => (Array.isArray(v) ? v : [v]).map(str).join(' ');
  const remote = /telecommute/i.test(typeOf(node.jobLocationType));
  const description = typeof node.description === 'string' ? node.description : str(node.description);
  return {
    title: clean(node.title),
    descriptionHtml: description,
    datePosted: str(node.datePosted).trim(),
    validThrough: str(node.validThrough).trim(),
    company: clean(node.hiringOrganization, 200),
    location: locationText(node, remote),
    employmentType: clipText(typeOf(node.employmentType).trim(), 80),
    remote,
  };
}

/** HTML 페이지의 JSON-LD 블록들에서 첫 JobPosting 을 꺼낸다. 없으면 null */
export function findJobPosting(html: string): JsonLdJob | null {
  for (const block of jsonLdBlocks(html)) {
    const job = jobPostingFromJson(parseBlock(block));
    if (job) return job;
  }
  return null;
}
