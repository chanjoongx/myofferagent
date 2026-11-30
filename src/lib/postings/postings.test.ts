import { describe, expect, it, vi } from 'vitest';
import { checkPostingUrl } from './url-guard';
import { computeFreshness, toIsoDate } from './freshness';
import { decodeEntities, dropBlocks, htmlToText, pageTitle } from './html-text';
import { findJobPosting } from './jsonld';
import { detectProvider } from './providers';
import { resolvePosting, MIN_POSTING_CHARS } from './resolve';
import { checkLink, verifyJobLinks } from './verify-links';
import { PostingError } from './errors';
import type { JobSearchResult } from '@/lib/types';

/* 모든 요청은 모의 fetch 로만 갑니다(실제 외부 요청 없음). 주소 → 응답 표로 돌려줍니다 */
type Route = Response | (() => Response) | Error;
function mockFetch(routes: Record<string, Route>) {
  return vi.fn(async (input: string | URL | Request) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const r = routes[href];
    if (!r) throw new TypeError(`unexpected fetch: ${href}`);
    if (r instanceof Error) throw r;
    return typeof r === 'function' ? r() : r.clone();
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}
const htmlRes = (body: string, status = 200, type = 'text/html; charset=utf-8') =>
  new Response(body, { status, headers: { 'content-type': type } });
const jsonRes = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const redirectRes = (location: string, status = 302) => new Response(null, { status, headers: { location } });

const NOW = new Date('2026-11-30T12:00:00Z');
const PARA = 'You will build and operate payment APIs used by millions of customers across the United States. ';
const LONG = PARA.repeat(6); // 300자 이상

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'resolved';
  } catch (e) {
    return e instanceof PostingError ? e.code : `other:${(e as Error).name}`;
  }
}

/* ────────────────────────────────────────────
   주소 검사
   ──────────────────────────────────────────── */

describe('url-guard', () => {
  it('공개 https 주소는 통과', () => {
    const r = checkPostingUrl('https://boards.greenhouse.io/acme/jobs/123#apply');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.url.href).toBe('https://boards.greenhouse.io/acme/jobs/123');
  });

  it.each([
    'http://acme.com/jobs/1',
    'ftp://acme.com/x',
    'javascript:alert(1)',
    'https://127.0.0.1/jobs',
    'https://[::1]/jobs',
    'https://2130706433/',
    'https://0x7f.1/',
    'https://10.0.0.8/',
    'https://169.254.169.254/latest/meta-data',
    'https://a@b.com/',
    'https://user:pass@acme.com/',
    'https://acme.com:8443/jobs',
    'https://localhost/',
    'https://localhost./',
    'https://app.localhost/',
    'https://printer.local/',
    'https://svc.internal/',
    'https://site.test/',
    'https://intranet/',
    'https://myofferagent.com/api/agent',
    'https://www.myofferagent.com/',
    'not a url',
  ])('거절: %s', (raw) => {
    expect(checkPostingUrl(raw)).toEqual({ ok: false, code: 'POSTING_URL_INVALID' });
  });

  it('기본 포트(:443)를 적은 것은 기본 포트로 본다', () => {
    expect(checkPostingUrl('https://acme.com:443/jobs').ok).toBe(true);
  });

  it.each([
    'https://www.linkedin.com/jobs/view/123',
    'https://kr.linkedin.com/jobs/view/123',
    'https://lnkd.in/abc',
    'https://www.indeed.com/viewjob?jk=1',
    'https://uk.indeed.com/viewjob?jk=1',
    'https://www.indeed.co.uk/viewjob?jk=1',
    'https://www.glassdoor.com/job-listing/x',
    'https://www.glassdoor.co.uk/job-listing/x',
  ])('읽지 않는 호스트: %s', (raw) => {
    expect(checkPostingUrl(raw)).toEqual({ ok: false, code: 'POSTING_BLOCKED_HOST' });
  });

  it('이름이 비슷할 뿐인 호스트는 막지 않는다', () => {
    expect(checkPostingUrl('https://notlinkedin.com/jobs').ok).toBe(true);
    expect(checkPostingUrl('https://indeedjobs.example.com/x').ok).toBe(true);
  });
});

/* ────────────────────────────────────────────
   신선도
   ──────────────────────────────────────────── */

describe('freshness', () => {
  it('30일 · 31일 · 60일 · 61일 경계', () => {
    expect(computeFreshness({ datePosted: '2026-10-31' }, NOW)).toBe('fresh');
    expect(computeFreshness({ datePosted: '2026-10-30' }, NOW)).toBe('aging');
    expect(computeFreshness({ datePosted: '2026-10-01' }, NOW)).toBe('aging');
    expect(computeFreshness({ datePosted: '2026-09-30' }, NOW)).toBe('stale');
  });

  it('마감일: 날짜만이면 그날까지 유효, 시각이 있으면 그 시각까지', () => {
    expect(computeFreshness({ datePosted: '2026-11-20', validThrough: '2026-11-29' }, NOW)).toBe('expired');
    expect(computeFreshness({ datePosted: '2026-11-20', validThrough: '2026-11-30' }, NOW)).toBe('fresh');
    expect(computeFreshness({ validThrough: '2026-11-30T08:00:00Z' }, NOW)).toBe('expired');
    expect(computeFreshness({ validThrough: '2026-12-31T23:59:59-05:00' }, NOW)).toBe('unknown');
  });

  it('없거나 읽을 수 없는 날짜는 unknown, 앞날짜 게시일은 fresh', () => {
    expect(computeFreshness({}, NOW)).toBe('unknown');
    expect(computeFreshness({ datePosted: 'last week' }, NOW)).toBe('unknown');
    expect(computeFreshness({ datePosted: '1970-01-01' }, NOW)).toBe('unknown');
    expect(computeFreshness({ datePosted: '2026-12-02' }, NOW)).toBe('fresh');
  });

  it('toIsoDate: ISO · 밀리초 숫자(Lever) · 시간대', () => {
    expect(toIsoDate('2026-11-01T23:30:00-08:00', NOW)).toBe('2026-11-02');
    expect(toIsoDate(Date.parse('2026-11-15T00:00:00Z'), NOW)).toBe('2026-11-15');
    expect(toIsoDate('', NOW)).toBe('');
    expect(toIsoDate(null, NOW)).toBe('');
  });
});

/* ────────────────────────────────────────────
   HTML → 평문 · JSON-LD
   ──────────────────────────────────────────── */

describe('html-text', () => {
  it('스크립트 · 스타일 · svg · 주석을 걷고 목록과 엔티티를 정리한다', () => {
    const html =
      '<html><head><title>x</title><style>p{color:red}</style></head><body>' +
      '<script>var a = "</div>";</script><!-- hidden -->' +
      '<h2>About&nbsp;the role</h2><ul><li>Go &amp; SQL</li><li>Ship &mdash; fast &#8212; &#x27;now&#x27;</li></ul>' +
      '<svg><text>logo</text></svg><p>Tom&apos;s team</p></body></html>';
    const text = htmlToText(html);
    expect(text).toBe("About the role\n\n- Go & SQL\n- Ship - fast - 'now'\n\nTom's team");
    expect(text).not.toMatch(new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']'));
  });

  it('닫는 태그가 없는 덩어리는 그 뒤를 버린다', () => {
    expect(dropBlocks('keep<script>never closed... secret')).toBe('keep');
  });

  it('병적인 입력도 선형으로 끝난다', () => {
    const start = Date.now();
    htmlToText('<'.repeat(1_500_000));
    htmlToText('<script'.repeat(200_000));
    htmlToText('<div '.repeat(300_000));
    htmlToText('&amp'.repeat(300_000));
    expect(Date.now() - start).toBeLessThan(3_000);
  });

  it('제목은 og:title 이 먼저', () => {
    expect(pageTitle('<title>Fallback</title><meta property="og:title" content="SWE &amp; Data">')).toBe('SWE & Data');
    expect(pageTitle('<title> Just  Title </title>')).toBe('Just Title');
  });

  it('홀로 선 서로게이트 · 제어 문자 엔티티는 공백으로', () => {
    expect(decodeEntities('a&#xD800;b&#1;c')).toBe('a b c');
  });
});

describe('jsonld', () => {
  const posting = {
    '@type': 'JobPosting',
    title: 'Software Engineer, New Grad',
    description: '<p>Build things &amp; ship.</p>',
    datePosted: '2026-11-10',
    validThrough: '2026-12-31',
    hiringOrganization: { '@type': 'Organization', name: 'Acme' },
    jobLocation: [
      { address: { addressLocality: 'Seattle', addressRegion: 'WA', addressCountry: { name: 'US' } } },
      { address: { addressLocality: 'New York', addressRegion: 'NY', addressCountry: 'US' } },
    ],
    employmentType: ['FULL_TIME'],
  };
  const wrap = (v: unknown) => `<script type="application/ld+json">${JSON.stringify(v)}</script>`;

  it('단일 객체', () => {
    const job = findJobPosting(`<html>${wrap(posting)}</html>`);
    expect(job).toMatchObject({
      title: 'Software Engineer, New Grad',
      company: 'Acme',
      location: 'Seattle, WA, US; New York, NY, US',
      datePosted: '2026-11-10',
      validThrough: '2026-12-31',
      employmentType: 'FULL_TIME',
      remote: false,
    });
  });

  it('최상위 배열 · @graph · @type 배열 · 문자열 회사 · 원격', () => {
    expect(findJobPosting(wrap([{ '@type': 'WebSite' }, posting]))?.title).toBe(posting.title);
    expect(findJobPosting(wrap({ '@context': 'https://schema.org', '@graph': [{ '@type': 'Organization' }, posting] }))?.company).toBe('Acme');
    const job = findJobPosting(
      wrap({ ...posting, '@type': ['Thing', 'JobPosting'], hiringOrganization: 'Beta Corp', jobLocation: undefined, jobLocationType: 'TELECOMMUTE' }),
    );
    expect(job).toMatchObject({ company: 'Beta Corp', location: 'Remote', remote: true });
  });

  it('깨진 블록은 건너뛰고 다음 블록을 본다', () => {
    const html = `<script type='application/ld+json'>{ broken</script>${wrap({ '@type': 'BreadcrumbList' })}${wrap(posting)}`;
    expect(findJobPosting(html)?.title).toBe(posting.title);
  });

  it('JobPosting 이 없으면 null', () => {
    expect(findJobPosting(wrap({ '@type': 'Organization', name: 'Acme' }))).toBeNull();
    expect(findJobPosting('<p>no scripts</p>')).toBeNull();
  });
});

/* ────────────────────────────────────────────
   공급자 · 공고 읽기
   ──────────────────────────────────────────── */

describe('detectProvider', () => {
  it.each([
    ['https://boards.greenhouse.io/acme/jobs/4012345', { kind: 'greenhouse', board: 'acme', id: '4012345' }],
    ['https://job-boards.greenhouse.io/acme/jobs/4012345?gh_src=x', { kind: 'greenhouse', board: 'acme', id: '4012345' }],
    ['https://boards.greenhouse.io/embed/job_app?for=acme&token=55', { kind: 'greenhouse', board: 'acme', id: '55' }],
    ['https://jobs.lever.co/acme/3f2a9c1e-1111-2222-3333-444455556666/apply', { kind: 'lever', org: 'acme', id: '3f2a9c1e-1111-2222-3333-444455556666', eu: false }],
    ['https://jobs.ashbyhq.com/acme/0b7e1f3a-aaaa-bbbb-cccc-ddddeeeeffff', { kind: 'ashby', org: 'acme', id: '0b7e1f3a-aaaa-bbbb-cccc-ddddeeeeffff' }],
  ])('%s', (raw, expected) => {
    expect(detectProvider(new URL(raw))).toEqual(expected);
  });

  it('회사 자체 도메인의 Greenhouse 공고는 보드 이름을 추측하지 않는다', () => {
    expect(detectProvider(new URL('https://stripe.com/jobs/search?gh_jid=8172510'))).toBeNull();
    expect(detectProvider(new URL('https://boards.greenhouse.io/../jobs/1'))).toBeNull();
  });
});

describe('resolvePosting', () => {
  it('붙여넣은 본문(80자 이상)은 읽지 않고 그대로, 회사 · 직함은 입력값', async () => {
    const fetchMock = mockFetch({});
    const p = await resolvePosting(
      { text: `  ${LONG}  `, company: 'Acme', role: 'SWE', url: 'https://acme.com/jobs/1' },
      { fetch: fetchMock, now: NOW },
    );
    expect(p).toMatchObject({ source: 'pasted', company: 'Acme', title: 'SWE', url: 'https://acme.com/jobs/1', freshness: 'unknown' });
    expect(p.text).toBe(LONG.trim());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('되돌려 받은 공고는 다시 읽지 않고, 날짜가 있으면 신선도를 지금 시각으로 다시 계산한다', async () => {
    const fetchMock = mockFetch({});
    const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();
    const base = { text: LONG, company: 'Acme', role: 'SWE', url: 'https://acme.com/jobs/1', location: 'Austin, TX' };

    const fresh = await resolvePosting({ ...base, datePosted: daysAgo(3) }, { fetch: fetchMock, now: NOW });
    expect(fresh).toMatchObject({ source: 'pasted', location: 'Austin, TX', freshness: 'fresh' });
    expect(fresh.datePosted).toBe(daysAgo(3).slice(0, 10));

    const closed = await resolvePosting(
      { ...base, datePosted: daysAgo(10), validThrough: daysAgo(1).slice(0, 10) },
      { fetch: fetchMock, now: NOW },
    );
    expect(closed.freshness).toBe('expired');

    const junk = await resolvePosting({ ...base, datePosted: 'last week' }, { fetch: fetchMock, now: NOW });
    expect(junk).toMatchObject({ datePosted: '', freshness: 'unknown' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('본문도 주소도 없으면 POSTING_REQUIRED, 읽지 않는 호스트는 요청 없이 POSTING_BLOCKED_HOST', async () => {
    const fetchMock = mockFetch({});
    expect(await codeOf(resolvePosting({ text: 'too short' }, { fetch: fetchMock }))).toBe('POSTING_REQUIRED');
    expect(await codeOf(resolvePosting({ url: 'https://www.linkedin.com/jobs/view/1' }, { fetch: fetchMock }))).toBe(
      'POSTING_BLOCKED_HOST',
    );
    expect(await codeOf(resolvePosting({ url: 'https://127.0.0.1/x' }, { fetch: fetchMock }))).toBe('POSTING_URL_INVALID');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Greenhouse: 공개 API 의 이스케이프된 본문 · company_name · first_published · application_deadline', async () => {
    const fetchMock = mockFetch({
      'https://boards-api.greenhouse.io/v1/boards/acme/jobs/4012345': jsonRes({
        id: 4012345,
        title: 'Software Engineer, New Grad',
        company_name: 'Acme Payments',
        location: { name: 'Seattle, WA' },
        content: `&lt;p&gt;${LONG}&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Go &amp;amp; SQL&lt;/li&gt;&lt;/ul&gt;`,
        updated_at: '2026-11-28T10:00:00-05:00',
        first_published: '2026-10-15T10:00:00-04:00',
        application_deadline: null,
        absolute_url: 'https://boards.greenhouse.io/acme/jobs/4012345',
      }),
    });
    const p = await resolvePosting({ url: 'https://boards.greenhouse.io/acme/jobs/4012345' }, { fetch: fetchMock, now: NOW });
    expect(p).toMatchObject({
      source: 'greenhouse',
      company: 'Acme Payments',
      title: 'Software Engineer, New Grad',
      location: 'Seattle, WA',
      datePosted: '2026-10-15',
      validThrough: '',
      freshness: 'aging',
    });
    expect(p.text).toContain('- Go & SQL');
    expect(p.text).not.toContain('&lt;');
  });

  it('Greenhouse API 가 실패하면 페이지를 직접 읽는다', async () => {
    const fetchMock = mockFetch({
      'https://boards-api.greenhouse.io/v1/boards/acme/jobs/9': new Response('err', { status: 500 }),
      'https://boards.greenhouse.io/acme/jobs/9': htmlRes(`<title>SWE at Acme</title><main><p>${LONG}</p></main>`),
    });
    const p = await resolvePosting({ url: 'https://boards.greenhouse.io/acme/jobs/9' }, { fetch: fetchMock, now: NOW });
    expect(p).toMatchObject({ source: 'html', title: 'SWE at Acme' });
  });

  it('Lever: 설명 + lists + additional 을 잇고, 회사는 주소의 org', async () => {
    const id = '3f2a9c1e-1111-2222-3333-444455556666';
    const fetchMock = mockFetch({
      [`https://api.lever.co/v0/postings/acme-pay/${id}`]: jsonRes({
        id,
        text: 'Backend Engineer',
        categories: { location: 'Austin, TX', commitment: 'Full-time', team: 'Payments', allLocations: ['Austin, TX'] },
        descriptionPlain: LONG,
        lists: [
          { text: 'Requirements', content: '<li>Go</li><li>PostgreSQL</li>' },
          { text: 'Nice to have', content: '<li>Kafka</li>' },
        ],
        additionalPlain: 'We sponsor visas.',
        createdAt: Date.parse('2026-11-20T00:00:00Z'),
        workplaceType: 'hybrid',
      }),
    });
    const p = await resolvePosting({ url: `https://jobs.lever.co/acme-pay/${id}` }, { fetch: fetchMock, now: NOW });
    expect(p).toMatchObject({
      source: 'lever',
      company: 'Acme Pay',
      title: 'Backend Engineer',
      location: 'Austin, TX',
      datePosted: '2026-11-20',
      freshness: 'fresh',
    });
    expect(p.text).toContain('Requirements\n- Go\n- PostgreSQL');
    expect(p.text).toContain('We sponsor visas.');
  });

  it('Ashby: 보드 전체에서 id 로 찾고, 원격이면 위치에 표시', async () => {
    const id = '0b7e1f3a-aaaa-bbbb-cccc-ddddeeeeffff';
    const fetchMock = mockFetch({
      'https://api.ashbyhq.com/posting-api/job-board/acme': jsonRes({
        apiVersion: '1',
        jobs: [
          { id: 'other', title: 'Designer', descriptionPlain: 'x' },
          {
            id: id.toUpperCase(),
            title: 'ML Engineer Intern',
            location: 'San Francisco',
            isRemote: true,
            publishedAt: '2026-08-01T00:00:00.000Z',
            descriptionPlain: LONG,
          },
        ],
      }),
    });
    const p = await resolvePosting({ url: `https://jobs.ashbyhq.com/acme/${id}` }, { fetch: fetchMock, now: NOW });
    expect(p).toMatchObject({
      source: 'ashby',
      company: 'Acme',
      title: 'ML Engineer Intern',
      location: 'San Francisco (Remote)',
      datePosted: '2026-08-01',
      freshness: 'stale',
    });
  });

  it('JSON-LD 가 있으면 구조화된 날짜 · 회사 · 위치를 쓴다(@graph 안)', async () => {
    const ld = {
      '@graph': [
        { '@type': 'WebPage' },
        {
          '@type': 'JobPosting',
          title: 'Data Engineer',
          description: `<p>${LONG}</p>`,
          datePosted: '2026-11-25',
          validThrough: '2026-11-28',
          hiringOrganization: { name: 'Northwind' },
          jobLocationType: 'TELECOMMUTE',
        },
      ],
    };
    const fetchMock = mockFetch({
      'https://careers.northwind.com/jobs/77': htmlRes(
        `<head><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body><div id="app"></div></body>`,
      ),
    });
    const p = await resolvePosting({ url: 'https://careers.northwind.com/jobs/77' }, { fetch: fetchMock, now: NOW });
    expect(p).toMatchObject({
      source: 'jsonld',
      company: 'Northwind',
      title: 'Data Engineer',
      location: 'Remote',
      datePosted: '2026-11-25',
      validThrough: '2026-11-28',
      freshness: 'expired',
    });
  });

  it('JS 로만 그리는 페이지 · 로그인 벽 · 문서 파일 · 404 는 POSTING_UNREADABLE', async () => {
    const fetchMock = mockFetch({
      'https://spa.example.com/job/1': htmlRes('<html><body><div id="root"></div><script src="/app.js"></script></body></html>'),
      'https://wall.example.com/job/1': htmlRes(
        `<body><nav>${'Home Jobs About Careers Blog Press '.repeat(12)}</nav><p>Please sign in to view this job.</p></body>`,
      ),
      'https://pdf.example.com/job.pdf': new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf' } }),
      'https://gone.example.com/job/1': htmlRes('not found', 404),
    });
    for (const url of [
      'https://spa.example.com/job/1',
      'https://wall.example.com/job/1',
      'https://pdf.example.com/job.pdf',
      'https://gone.example.com/job/1',
    ]) {
      expect(await codeOf(resolvePosting({ url }, { fetch: fetchMock, now: NOW })), url).toBe('POSTING_UNREADABLE');
    }
  });

  it('리다이렉트는 홉마다 다시 검사한다(사설 주소 · 읽지 않는 호스트로 가면 멈춤)', async () => {
    const fetchMock = mockFetch({
      'https://short.example.com/a': redirectRes('https://127.0.0.1/admin'),
      'https://short.example.com/b': redirectRes('https://www.linkedin.com/jobs/view/1', 301),
      'https://short.example.com/c': redirectRes('http://acme.com/jobs/1', 307),
    });
    expect(await codeOf(resolvePosting({ url: 'https://short.example.com/a' }, { fetch: fetchMock }))).toBe('POSTING_URL_INVALID');
    expect(await codeOf(resolvePosting({ url: 'https://short.example.com/b' }, { fetch: fetchMock }))).toBe('POSTING_BLOCKED_HOST');
    expect(await codeOf(resolvePosting({ url: 'https://short.example.com/c' }, { fetch: fetchMock }))).toBe('POSTING_URL_INVALID');
    const hrefs = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(hrefs.some((h) => h.includes('127.0.0.1') || h.includes('linkedin') || h.startsWith('http:'))).toBe(false);
  });

  it('상대 리다이렉트는 따라가고, 3번을 넘으면 멈춘다', async () => {
    const ok = mockFetch({
      'https://acme.com/j/1': redirectRes('/careers/1'),
      'https://acme.com/careers/1': htmlRes(`<p>${LONG}</p>`),
    });
    expect((await resolvePosting({ url: 'https://acme.com/j/1' }, { fetch: ok, now: NOW })).url).toBe('https://acme.com/careers/1');

    const loop = mockFetch({
      'https://acme.com/r0': redirectRes('/r1'),
      'https://acme.com/r1': redirectRes('/r2'),
      'https://acme.com/r2': redirectRes('/r3'),
      'https://acme.com/r3': redirectRes('/r4'),
    });
    expect(await codeOf(resolvePosting({ url: 'https://acme.com/r0' }, { fetch: loop }))).toBe('POSTING_UNREADABLE');
    expect(loop).toHaveBeenCalledTimes(4);
  });

  it('요청은 수동 리다이렉트 · 쿠키 없음 · 사이트 이름 없는 User-Agent', async () => {
    const fetchMock = mockFetch({ 'https://acme.com/jobs/1': htmlRes(`<p>${LONG}</p>`) });
    await resolvePosting({ url: 'https://acme.com/jobs/1' }, { fetch: fetchMock, now: NOW });
    const init = fetchMock.mock.calls[0][1] as RequestInit & { headers: Record<string, string> };
    expect(init.redirect).toBe('manual');
    expect(Object.keys(init.headers).map((k) => k.toLowerCase())).not.toContain('cookie');
    expect(init.headers['User-Agent']).not.toMatch(/myofferagent|@|http/i);
  });

  it('본문은 1.5 MB 에서 끊고 나머지 스트림을 취소한다', async () => {
    let pulled = 0;
    let cancelled = false;
    const chunk = new TextEncoder().encode(`<p>${'x'.repeat(65_533)}</p>`.slice(0, 65_536));
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(chunk);
      },
      cancel() {
        cancelled = true;
      },
    });
    const fetchMock = mockFetch({
      'https://big.example.com/job': () => new Response(body, { headers: { 'content-type': 'text/html' } }),
    });
    const p = await resolvePosting({ url: 'https://big.example.com/job' }, { fetch: fetchMock, now: NOW });
    expect(cancelled).toBe(true);
    expect(pulled * 65_536).toBeLessThan(1_500_000 + 3 * 65_536);
    expect(p.text.length).toBeLessThanOrEqual(20_000);
    expect(p.text.length).toBeGreaterThanOrEqual(MIN_POSTING_CHARS);
  });

  it('호출자가 취소하면 PostingError 가 아니라 취소 오류 그대로', async () => {
    const ac = new AbortController();
    ac.abort();
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) => {
      if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      return htmlRes(`<p>${LONG}</p>`);
    }) as unknown as typeof fetch;
    expect(await codeOf(resolvePosting({ url: 'https://acme.com/jobs/1' }, { fetch: fetchMock, signal: ac.signal }))).toBe(
      'other:AbortError',
    );
  });
});

/* ────────────────────────────────────────────
   링크 확인
   ──────────────────────────────────────────── */

describe('verify-links', () => {
  const job = (url: string, extra: Partial<JobSearchResult> = {}): JobSearchResult => ({
    company: 'Acme',
    position: 'SWE',
    location: '',
    type: 'onsite',
    url,
    requirements: [],
    estimatedMatch: 50,
    postedDate: '',
    ...extra,
  });

  /* 링크 확인은 공급자 보드의 공개 API 로만 합니다. 모델이 쓴 주소를 임의의 호스트로 열면 주소에 실린
   * 내용이 그대로 나가기 때문입니다(verify-links.ts 머리 주석). */
  const GH = (id: number) => `https://boards.greenhouse.io/acme/jobs/${id}`;
  const GH_API = (id: number) => `https://boards-api.greenhouse.io/v1/boards/acme/jobs/${id}`;
  const ghJob = (id: number, extra: Record<string, unknown> = {}) =>
    jsonRes({
      id,
      title: 'Software Engineer',
      company_name: 'Acme',
      location: { name: 'Austin, TX' },
      content: `&lt;p&gt;${LONG}&lt;/p&gt;`,
      updated_at: '2026-11-28T10:00:00-05:00',
      first_published: '2026-11-20T10:00:00-05:00',
      application_deadline: null,
      absolute_url: GH(id),
      ...extra,
    });
  const called = (fetchMock: ReturnType<typeof mockFetch>) => fetchMock.mock.calls.map((c) => String(c[0]));

  it('공급자 API 가 공고를 주면 live(게시일 포함), 없다고 하면 dead, 마감이 지났으면 dead', async () => {
    const fetchMock = mockFetch({
      [GH_API(1)]: ghJob(1),
      [GH_API(2)]: jsonRes({ status: 404 }, 404),
      [GH_API(3)]: ghJob(3, { application_deadline: '2026-10-01' }),
    });
    expect(await checkLink(GH(1), { fetch: fetchMock, now: NOW })).toEqual({ status: 'live', datePosted: '2026-11-20' });
    expect(await checkLink(GH(2), { fetch: fetchMock, now: NOW })).toEqual({ status: 'dead', reason: 'not_found' });
    expect(await checkLink(GH(3), { fetch: fetchMock, now: NOW })).toEqual({ status: 'dead', reason: 'expired' });
  });

  it('공급자 보드가 아닌 주소는 요청 없이 unverified (모델이 쓴 주소를 임의 호스트로 열지 않는다)', async () => {
    const fetchMock = mockFetch({});
    for (const url of [
      'https://acme.com/jobs/1',
      'https://attacker.example/collect?d=jamie%40example.com',
      'https://www.linkedin.com/jobs/view/1',
      'http://acme.com/x',
      'not a url',
    ]) {
      expect(await checkLink(url, { fetch: fetchMock, now: NOW }), url).toEqual({ status: 'unverified' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('모델이 공급자 주소에 붙인 쿼리는 API 요청으로 나가지 않는다', async () => {
    const fetchMock = mockFetch({ [GH_API(1)]: ghJob(1) });
    const r = await checkLink(`${GH(1)}?d=jamie%40example.com`, { fetch: fetchMock, now: NOW });
    expect(r.status).toBe('live');
    expect(called(fetchMock)).toEqual([GH_API(1)]);
  });

  it('공급자 API 가 실패하면 페이지를 열지 않고 unverified (막지 않음)', async () => {
    const fetchMock = mockFetch({
      [GH_API(8)]: new Response('err', { status: 500 }),
      [GH_API(9)]: new TypeError('fetch failed'),
    });
    expect(await checkLink(GH(8), { fetch: fetchMock, now: NOW })).toEqual({ status: 'unverified' });
    expect(await checkLink(GH(9), { fetch: fetchMock, now: NOW })).toEqual({ status: 'unverified' });
    expect(called(fetchMock).every((u) => u.startsWith('https://boards-api.greenhouse.io/'))).toBe(true);
  });

  it('최대 건수를 넘는 공고는 확인하지 않고 unverified', async () => {
    const fetchMock = mockFetch(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [GH_API(i + 1), ghJob(i + 1)])));
    const jobs = Array.from({ length: 12 }, (_, i) => job(GH(i + 1)));
    const { jobs: kept, dead } = await verifyJobLinks(jobs, { fetch: fetchMock, now: NOW, max: 10 });
    expect(dead).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(kept.filter((j) => j.linkStatus === 'live')).toHaveLength(10);
    expect(kept.slice(10).every((j) => j.linkStatus === 'unverified')).toBe(true);
  });

  it('닫힌 공고는 빼고, 이미 있는 postedDate 는 덮어쓰지 않으며, 비어 있으면 공급자 값으로 채운다', async () => {
    const fetchMock = mockFetch({
      [GH_API(1)]: ghJob(1),
      [GH_API(2)]: ghJob(2),
      [GH_API(3)]: jsonRes({ status: 404 }, 404),
    });
    const { jobs, dead } = await verifyJobLinks(
      [job(GH(1), { postedDate: '3 days ago' }), job(GH(2)), job(GH(3)), job('https://acme.com/careers/7')],
      { fetch: fetchMock, now: NOW },
    );
    expect(dead).toBe(1);
    expect(jobs.map((j) => j.postedDate)).toEqual(['3 days ago', '2026-11-20', '']);
    expect(jobs.map((j) => j.linkStatus)).toEqual(['live', 'live', 'unverified']);
  });
});
