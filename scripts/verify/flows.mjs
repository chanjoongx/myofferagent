/**
 * 안내형 작업 공간 화면 시험 (모의 SSE, 모델 호출 없음)
 *
 * POST /api/agent 는 네트워크에 나가지 않습니다:
 *  1) 페이지의 fetch 를 감싸 POST 를 node 쪽 모의 응답기로 돌리고(지연을 두어 진짜 스트리밍처럼 흘림),
 *  2) 혹시 감싸기를 지나쳐도 page.route 가 POST 를 abort 합니다.
 * GET /api/agent(상태 조회)는 route 로 원하는 상태를 돌려줍니다.
 *
 * 쓰기: node scripts/verify/flows.mjs [base] [캡처 폴더]
 *   base 기본값 http://localhost:8787 (cf:preview). 캡처 폴더를 주지 않으면 OS 임시 폴더에 씁니다.
 *   로컬 .env.local 이 AI 를 열어 두어도 이 스크립트의 POST 는 서버에 닿지 않습니다.
 */
import { chromium } from 'playwright';
import { randomBytes } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const REPO = fileURLToPath(new URL('../..', import.meta.url)).split('\\').join('/').replace(/\/+$/, '');

const BASE = process.argv[2] || 'http://localhost:8787';
const OUT = (process.argv[3] || join(tmpdir(), 'moa-verify-flows')).split('\\').join('/');
mkdirSync(OUT, { recursive: true });
const PDF = `${REPO}/scripts/verify/fixture-resume.pdf`;

/* ── 한국어 문구는 i18n.ts 에서 읽습니다(ko 블록이 먼저 나옴) ── */
const ko = {};
for (const m of readFileSync(`${REPO}/src/lib/i18n.ts`, 'utf8').matchAll(/^\s*'([^']+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"),?\s*$/gm)) {
  if (!(m[1] in ko)) ko[m[1]] = (m[2] ?? m[3]).replace(/\\'/g, "'");
}
const T = (k, p = {}) => (ko[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(p[n] ?? `{${n}}`));

/* ── 결과 ── */
const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`  ${pass ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m'}  ${name}${detail ? `\x1b[2m: ${detail}\x1b[0m` : ''}`);
};
const captures = [];
async function shot(page, name) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({ path, fullPage: false });
  captures.push(path);
}

/* ── 모의 데이터 ── */
const DOC = {
  basics: { name: 'Jamie Park', email: 'jamie.park@example.com', phone: '', location: 'Seattle, WA', linkedin: '', github: 'github.com/jamiepark', website: '', summary: '' },
  targetRole: 'Software Engineer',
  experience: [
    {
      id: 'exp1',
      company: 'Northwind Labs',
      title: 'Software Engineer Intern',
      location: 'Seattle, WA',
      startDate: 'Jun 2025',
      endDate: 'Aug 2025',
      current: false,
      bullets: ['Worked on the billing service.', 'Cut API p95 latency 38% by caching hot queries'],
    },
  ],
  education: [{ id: 'edu1', school: 'University of Washington', degree: 'B.S.', major: 'Computer Science', gpa: '', location: 'Seattle, WA', startDate: '2022', endDate: '2026', highlights: [] }],
  projects: [{ id: 'prj1', name: 'Course Planner', role: '', url: '', tech: ['React', 'TypeScript'], startDate: '', endDate: '', bullets: ['Built a React scheduler used by 400 students'] }],
  skills: { languages: ['TypeScript', 'Python', 'Go'], frameworks: ['React', 'Next.js'], tools: ['PostgreSQL', 'Docker'], other: [] },
};
const WEAK = 'Worked on the billing service.';
const USAGE = { requests: 2, inputTokens: 5400, cachedInputTokens: 1200, outputTokens: 900, reasoningTokens: 300, webSearches: 0 };
const sec = (score, maxScore, extra = {}) => ({ score, maxScore, feedback: '', ...extra });
const ats = (overallScore, target) => ({
  overallScore,
  sections: {
    formatCompatibility: sec(18, 20),
    keywordOptimization: sec(13, 25, { found: ['React', 'TypeScript'], missing: ['Kubernetes', 'gRPC', 'CI/CD'] }),
    achievementQuality: sec(11, 20, { weakBullets: [WEAK] }),
    structuralCompleteness: sec(13, 15),
    readability: sec(8, 10),
    grammar: sec(1, 10),
  },
  topStrengths: ['Quantified latency win', 'Relevant stack'],
  criticalImprovements: ['Add impact numbers to the billing bullet', 'Name the CI tools you used'],
  ...(target ? { target } : {}),
});
const JOBS = [
  { company: 'Stripe', position: 'Software Engineer, New Grad (Payments Infrastructure and Reliability)', location: 'Seattle, WA', type: 'hybrid', url: 'https://boards.greenhouse.io/stripe/jobs/101', requirements: ['Go', 'distributed systems', 'SQL'], estimatedMatch: 82, sponsorship: 'sponsors', postedDate: '2026-11-21', linkStatus: 'live' },
  { company: 'Figma', position: 'Frontend Engineer Intern', location: 'Remote (US)', type: 'remote', url: 'https://jobs.lever.co/figma/202', requirements: ['React', 'TypeScript'], estimatedMatch: 76, sponsorship: 'unknown', linkStatus: 'unverified' },
  { company: 'Acme Robotics', position: 'Software Engineer I', location: 'Austin, TX', type: 'onsite', url: '', requirements: ['C++'], estimatedMatch: 58, sponsorship: 'no-sponsorship' },
];
const POSTING_READ = {
  company: 'Stripe',
  title: 'Software Engineer, New Grad',
  location: 'Seattle, WA',
  url: 'https://boards.greenhouse.io/stripe/jobs/101',
  datePosted: '2026-11-21',
  validThrough: '2026-12-31',
  freshness: 'fresh',
  source: 'greenhouse',
  text: 'Stripe is hiring new grad software engineers to build payments infrastructure. You will work in Go and SQL on reliable distributed systems.',
};
const PASTED = 'Software Engineer, New Grad at Lumen Pay. We build card issuing APIs in TypeScript and Go. You will own billing retries, write SQL, and ship with CI/CD on Kubernetes. Visa sponsorship available.';
const SUGGESTED = 'Built billing retry logic in Go that cut failed charges 12% across 40k monthly invoices';
const match = (company, role, posting) => ({
  matchScore: 74,
  summary: `${company} 공고와 74점 맞습니다. Go 와 SQL 경험은 충분하고 Kubernetes 가 빠져 있습니다.`,
  company,
  role,
  ...(posting ? { posting } : {}),
  keywordGap: { matched: ['Go', 'SQL', 'TypeScript'], missing: ['Kubernetes', 'CI/CD'] },
  skillMatch: { required: { met: ['Go', 'SQL'], unmet: ['Kubernetes'], percentage: 67 }, preferred: { met: ['TypeScript'], unmet: ['gRPC'], percentage: 50 } },
  resumeEdits: [
    { section: 'Experience · Northwind Labs', original: WEAK, suggested: SUGGESTED, reason: '공고의 billing retries 와 같은 말로, 수치를 넣었습니다.', target: { section: 'experience', id: 'exp1', index: 0 } },
    { section: 'Skills', original: 'Docker', suggested: 'Docker, Kubernetes (coursework)', reason: '필수 기술 키워드' },
  ],
});
const LETTER_BODY =
  'Dear Lumen Pay team,\n\nI am applying for the Software Engineer, New Grad role. At Northwind Labs I cut API p95 latency 38% by caching hot queries, and I want to bring the same care to your billing retries.\n\nThank you for your time.\nJamie Park';
const letter = (tone, length) => ({ company: 'Lumen Pay', role: 'Software Engineer, New Grad', body: LETTER_BODY, tone, length, wordCount: 52, warnings: [] });

/* ── 모의 응답기 ── */
const done = (payload) => ({ type: 'done', payload: { output: '', structuredData: [], usage: USAGE, ...payload } });
let queue = [];
let posts = [];
let unexpected = 0;
function mockAgent(bodyText) {
  let body = null;
  try {
    body = JSON.parse(bodyText);
  } catch {}
  posts.push(body);
  const next = queue.shift();
  if (!next) {
    unexpected++;
    return { delay: 0, events: [{ type: 'error', message: 'NO_MOCK' }] };
  }
  return next(body);
}
const R = {
  import: () => ({
    delay: 60,
    events: [
      { type: 'agent', name: 'Resume Analyzer' },
      { type: 'tool_start', tool: 'import_resume_text' },
      { type: 'resume', doc: DOC },
      { type: 'tool_end', tool: 'import_resume_text' },
      { type: 'tool_start', tool: 'analyze_ats' },
      { type: 'tool_end', tool: 'analyze_ats' },
      done({ activeAgent: 'Resume Analyzer', resumeDoc: DOC, structuredData: [{ type: 'ats_analysis', data: ats(64, { kind: 'role', role: 'Software Engineer' }) }] }),
    ],
  }),
  ats: (score) => () => ({
    delay: 40,
    events: [{ type: 'agent', name: 'Resume Analyzer' }, done({ activeAgent: 'Resume Analyzer', structuredData: [{ type: 'ats_analysis', data: ats(score, { kind: 'role', role: 'Software Engineer' }) }] })],
  }),
  jobs: () => ({
    delay: 60,
    events: [
      { type: 'agent', name: 'Job Scout' },
      { type: 'tool_start', tool: 'web_search' },
      { type: 'tool_end', tool: 'web_search' },
      { type: 'delta', text: '조건에 맞는 공고 3건을 찾았습니다. 스폰서십이 확인된 곳을 먼저 두었습니다.' },
      done({ activeAgent: 'Job Scout', structuredData: [{ type: 'job_results', data: JOBS }], lastResponseId: 'resp_scout_1', usage: { ...USAGE, webSearches: 3 } }),
    ],
  }),
  matchByUrl: () => {
    const m = match('Stripe', 'Software Engineer, New Grad', { company: 'Stripe', title: 'Software Engineer, New Grad', location: 'Seattle, WA', url: POSTING_READ.url, datePosted: '2026-11-21', validThrough: '2026-12-31', freshness: 'fresh', source: 'greenhouse' });
    return {
      delay: 60,
      events: [
        { type: 'agent', name: 'Match Strategy' },
        { type: 'tool_start', tool: 'fetch_posting' },
        { type: 'tool_end', tool: 'fetch_posting' },
        { type: 'tool_start', tool: 'match_posting' },
        { type: 'tool_end', tool: 'match_posting' },
        { type: 'delta', text: m.summary },
        done({ activeAgent: 'Match Strategy', structuredData: [{ type: 'posting', data: POSTING_READ }, { type: 'match_analysis', data: m }] }),
      ],
    };
  },
  matchPasted: () => {
    const m = match('Lumen Pay', 'Software Engineer, New Grad');
    return {
      delay: 50,
      events: [{ type: 'agent', name: 'Match Strategy' }, { type: 'delta', text: m.summary }, done({ activeAgent: 'Match Strategy', structuredData: [{ type: 'match_analysis', data: m }] })],
    };
  },
  letter: (tone, length) => () => {
    const words = LETTER_BODY.split(/(?<= )/);
    return {
      delay: 90,
      events: [
        { type: 'agent', name: 'Application Writer' },
        { type: 'tool_start', tool: 'write_cover_letter' },
        ...words.map((w) => ({ type: 'delta', text: w })),
        { type: 'tool_end', tool: 'write_cover_letter' },
        done({ activeAgent: 'Application Writer', structuredData: [{ type: 'cover_letter', data: letter(tone, length) }] }),
      ],
    };
  },
  chatWithChoices: () => ({
    delay: 40,
    events: [
      { type: 'agent', name: 'Triage Agent' },
      { type: 'delta', text: '커버레터까지 준비됐습니다. ' },
      { type: 'delta', text: '다음으로 무엇을 할까요?' },
      done({
        output: '커버레터까지 준비됐습니다. 다음으로 무엇을 할까요?',
        activeAgent: 'Triage Agent',
        lastResponseId: 'resp_chat_1',
        choices: { question: '어느 쪽을 먼저 볼까요?', options: [{ label: '불릿 더 다듬기', description: '약한 불릿부터' }, { label: '공고 더 찾기' }], multiple: false, allowOther: true },
      }),
    ],
  }),
  chatPlain: () => ({
    delay: 30,
    events: [{ type: 'agent', name: 'Job Scout' }, { type: 'delta', text: '좋습니다. 검색 조건을 정해 주세요.' }, done({ output: '좋습니다. 검색 조건을 정해 주세요.', activeAgent: 'Job Scout', lastResponseId: 'resp_chat_2' })],
  }),
  bullets: () => ({
    delay: 40,
    events: [
      { type: 'agent', name: 'Resume Builder' },
      done({
        activeAgent: 'Resume Builder',
        structuredData: [
          {
            type: 'bullet_suggestions',
            data: {
              mode: 'improve',
              section: 'experience',
              id: 'exp1',
              entryLabel: 'Software Engineer Intern · Northwind Labs',
              items: [
                {
                  original: WEAK,
                  options: [
                    { text: 'Rebuilt billing retries in Go, cutting failed charges 12%', style: 'impact', why: '결과와 수치를 앞에 둠' },
                    { text: 'Owned billing retry logic in Go', style: 'concise', why: '한 줄로 짧게' },
                  ],
                },
              ],
            },
          },
        ],
      }),
    ],
  }),
  error: (code) => () => ({ delay: 40, events: [{ type: 'agent', name: 'Match Strategy' }, { type: 'tool_start', tool: 'fetch_posting' }, { type: 'error', message: code }] }),
};

/* ── 페이지 준비 ── */
const browser = await chromium.launch();

async function openPage({ width = 1440, height = 900, theme = 'dark', status = { access: 'open', byok: true }, freshStorage = true } = {}) {
  const context = await browser.newContext({ locale: 'ko-KR', viewport: { width, height }, colorScheme: theme });
  await context.exposeFunction('__mockAgent', mockAgent);
  await context.addInitScript(
    ({ theme }) => {
      try {
        localStorage.setItem('theme', theme);
      } catch {}
      const realFetch = window.fetch.bind(window);
      window.fetch = async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = String(init.method || (typeof input === 'object' && input.method) || 'GET').toUpperCase();
        if (url.includes('/api/agent') && method === 'POST') {
          const spec = await window.__mockAgent(String(init.body ?? ''));
          const enc = new TextEncoder();
          const signal = init.signal;
          const stream = new ReadableStream({
            async start(controller) {
              let aborted = false;
              signal?.addEventListener('abort', () => {
                aborted = true;
                try {
                  controller.error(new DOMException('Aborted', 'AbortError'));
                } catch {}
              });
              for (const ev of spec.events) {
                if (aborted) return;
                await new Promise((r) => setTimeout(r, spec.delay ?? 0));
                if (aborted) return;
                controller.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`));
              }
              controller.close();
            },
          });
          return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
        }
        return realFetch(input, init);
      };
    },
    { theme },
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/favicon|404/.test(m.text()) && errors.push(m.text()));
  /* 감싸기를 지나친 POST 는 네트워크로 보내지 않습니다(과금 방지 마지막 방어선) */
  await page.route('**/api/agent', (route) => {
    if (route.request().method() === 'POST') {
      unexpected++;
      return route.abort();
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(status) });
  });
  await page.goto(`${BASE}/ko/agent`, { waitUntil: 'networkidle' });
  if (freshStorage) {
    await page.evaluate(() => localStorage.removeItem('moa.resume.v1'));
    await page.reload({ waitUntil: 'networkidle' });
  }
  await page.waitForTimeout(400);
  return { page, context, errors };
}

const log = (page) => page.locator('[role="log"]');
const idle = async (page) => {
  await page.locator('[role="log"] [aria-busy="true"]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.getByRole('button', { name: T('chat.stop') }).waitFor({ state: 'detached', timeout: 15000 });
  // 보내기 쿨다운(1초)을 넘겨 다음 전송이 막히지 않게
  await page.waitForTimeout(1100);
};
const lastPost = () => posts[posts.length - 1];
const storedDoc = (page) => page.evaluate(() => localStorage.getItem('moa.resume.v1') || '');
const nextGroup = (page) => page.getByRole('group', { name: T('next.label') });
/* 입력창은 AI 고지와 연결된 textarea 입니다. 잠긴 이유가 붙으면 describedby 가 둘이 되므로 낱말 일치(~=)로 찾습니다 */
const composerInput = (page) => page.locator('textarea[aria-describedby~="chat-ai-notice"]');

/** 요소 글자색과 그 뒤 첫 불투명 배경의 대비 (1×1 canvas 로 sRGB 를 읽습니다, 이 환경의 함정 참고) */
const contrastOf = (page, id) =>
  page.evaluate((id) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const rgb = (css) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const lum = ([r, g, b]) => {
      const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const el = document.getElementById(id);
    if (!el) return { ratio: 0, size: 'missing' };
    let node = el;
    let bg = 'rgb(255,255,255)';
    while (node) {
      const c = getComputedStyle(node).backgroundColor;
      if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) {
        bg = c;
        break;
      }
      node = node.parentElement;
    }
    const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(rgb(bg))];
    return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), size: getComputedStyle(el).fontSize };
  }, id);

/**
 * 반투명 바탕을 겹친 채로 대비를 잽니다. 요소에서 위로 올라가며 바탕색을 모으고, 처음 불투명한 바탕 위에 반투명한 것들을
 * 차례로 칠해(source-over) 실제로 보이는 바탕을 1×1 canvas 에서 읽습니다. 글자색이 반투명이어도 그 바탕 위에 칠해 봅니다.
 */
const contrastOfSel = (page, selector) =>
  page.evaluate((selector) => {
    const el = document.querySelector(selector);
    if (!el) return { ratio: 0, size: 'missing' };
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      const c = getComputedStyle(node).backgroundColor;
      if (!c || /rgba\(0, 0, 0, 0\)|transparent/.test(c)) continue;
      layers.push(c);
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      if (ctx.getImageData(0, 0, 1, 1).data[3] === 255) break;
    }
    const paint = (top) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 1, 1);
      for (const c of [...layers].reverse()) {
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
      }
      if (top) {
        ctx.fillStyle = top;
        ctx.fillRect(0, 0, 1, 1);
      }
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const lum = ([r, g, b]) => {
      const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const [a, b] = [lum(paint(getComputedStyle(el).color)), lum(paint(null))];
    return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), size: getComputedStyle(el).fontSize };
  }, selector);

/**
 * 단추가 창 안(접힌 아래가 아님)에 다 들어오는가. container 를 주면 그 상자의 보이는 영역 안인지 봅니다
 * (진행 목록은 입력창 위의 스크롤 상자라, 창 안이어도 상자 밖이면 잘려 안 보입니다).
 */
const inViewport = async (page, locator, container) => {
  const box = await locator.boundingBox();
  const area = container
    ? await page.locator(container).first().evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; })
    : { top: 0, bottom: page.viewportSize().height };
  return { ok: !!box && box.y >= area.top && box.y + box.height <= area.bottom, box: box && { y: Math.round(box.y), h: Math.round(box.height), bottom: Math.round(area.bottom) } };
};

/** 주 단추(초록 알약) 수: btnPrimary · btnSmallPrimary 의 bg-accent (bg-accent/10 같은 옅은 바탕은 빼고) */
const primaryCount = (page, scope) =>
  page.evaluate((scope) => [...document.querySelectorAll(`${scope} button`)].filter((b) => /(^|\s)bg-accent(\s|$)/.test(b.className)).length, scope);

/* ══════════ 1. 닫힌 상태의 런처 ══════════ */
console.log('\n\x1b[1m1. 런처 (AI 닫힘)\x1b[0m');
{
  const { page, context, errors } = await openPage({ status: { access: 'closed', byok: true } });
  const main = page.locator('main');
  const disabled = async (name) => main.getByRole('button', { name }).first().isDisabled();
  const aiOff = (await disabled(T('launch.1.pdf'))) && (await disabled(T('launch.2.run'))) && (await disabled(T('launch.3.open'))) && (await disabled(T('launch.4.open')));
  check('1a 닫힘: AI 버튼이 모두 꺼짐', aiOff);
  check('1b 닫힘: 키 입력 칸이 보임 (런처 맨 위)', await page.locator('input[name="api-key"]').isVisible().catch(() => false) && (await page.locator('main > div').first().evaluate((el) => el.scrollTop)) === 0);
  check('1c 닫힘: 입력창 잠김', await composerInput(page).isDisabled());

  /* 키 없는 첫인상 (2026-12-01): 본문 한 줄 + 접힌 자세히, 키 없이 되는 길이 단추로, 주 단추는 하나 */
  const notice = main.locator('section').filter({ has: page.locator('input[name="api-key"]') });
  const details = notice.locator('details');
  /* 저장소 링크는 본문 문장과 같은 문단에 하나, 새 탭으로 엽니다 (2026-12-01 아래 줄에서 옮김) */
  const sourceLink = notice.getByRole('link', { name: T('access.source') });
  const sourceOk = (await sourceLink.count()) === 1 && (await sourceLink.evaluate(
    (a, short) => a.href.startsWith('https://github.com/') && a.target === '_blank' && a.rel.includes('noopener') && (a.closest('p')?.textContent ?? '').includes(short),
    T('access.byokShort')));
  check('1h 키 안내: 본문과 바로 뒤 저장소 링크 · 과금 설명은 "자세히" 안에 접힘',
    (await notice.getByText(T('access.byokShort')).isVisible()) && sourceOk && (await details.count()) === 1 && !(await details.evaluate((d) => d.open)) && !(await notice.getByText(T('access.byokMore')).isVisible()));
  await details.locator('summary').focus();
  await page.keyboard.press('Enter');
  check('1i "자세히" 는 키보드로 열림', (await details.evaluate((d) => d.open)) && (await notice.getByText(T('access.byokMore')).isVisible()));
  await page.keyboard.press('Enter');
  check('1j 키 안내 안에 "키 없이 직접 쓰기" 단추', await notice.getByRole('button', { name: T('access.manual') }).isEnabled());
  const gap = await page.evaluate(() => {
    const s = document.querySelector('main section');
    const h = document.querySelector('main h1');
    return Math.round(h.getBoundingClientRect().top - s.getBoundingClientRect().bottom);
  });
  check('1k 키 안내 상자와 제목 사이 여백 24px 이상', gap >= 24, `${gap}px`);
  const manual = main.getByRole('button', { name: T('launch.1.manual'), exact: true });
  check('1d 닫힘: 01 의 주 단추가 직접 채우기 (펼침 없음)',
    (await manual.isEnabled()) && /(^|\s)bg-accent(\s|$)/.test((await manual.getAttribute('class')) ?? '') && (await main.getByRole('button', { name: T('launch.1.scratch') }).count()) === 0);
  check('1l 닫힘: 런처의 주 단추는 하나', (await primaryCount(page, 'main ol')) === 1, `primary=${await primaryCount(page, 'main ol')}`);
  check('1m 닫힘: 01 설명에 잠긴 까닭', ((await main.locator('ol > li').first().innerText()) ?? '').includes(T('launch.1.lockedWhy')));
  const colors = await page.evaluate((needText) => {
    const need = [...document.querySelectorAll('main p')].find((p) => p.textContent.trim() === needText);
    const sub = document.querySelector('main h1 + p');
    return { need: need && getComputedStyle(need).color, sub: getComputedStyle(sub).color };
  }, T('launch.2.needResume'));
  check('1n 점검 선행 안내는 주황이 아니라 보조 글자색', !!colors.need && colors.need === colors.sub, JSON.stringify(colors));
  await shot(page, '01-launcher-closed-1440-dark');
  await manual.click();
  await page.waitForTimeout(250);
  const focus = await page.evaluate(() => ({ label: document.activeElement?.getAttribute('aria-label'), inCanvas: !!document.getElementById('workspace-canvas')?.contains(document.activeElement) }));
  check('1e 직접 채우기 → 캔버스 이름 칸 포커스', focus.label === T('resume.field.name') && focus.inCanvas, JSON.stringify(focus));
  check('1f 닫힘: POST 없음', posts.length === 0, `posts=${posts.length}`);
  check('1g 콘솔 오류 없음', errors.length === 0, errors[0] ?? '');
  await context.close();
}

/* ══════════ 데스크톱 다크: 2 ~ 10 ══════════ */
console.log('\n\x1b[1m2 ~ 10. 작업 흐름 (1440 다크)\x1b[0m');
{
  posts = [];
  const { page, context, errors } = await openPage();
  check('2g 열림 · 빈 이력서: 런처 주 단추는 01 (PDF 올리기) 하나', (await primaryCount(page, 'main ol')) === 1 &&
    /(^|\s)bg-accent(\s|$)/.test((await page.locator('main ol').getByRole('button', { name: T('launch.1.pdf') }).getAttribute('class')) ?? ''));
  await shot(page, '02-launcher-open-1440-dark');

  /* 2. PDF 가져오기 */
  queue.push(R.import);
  await page.setInputFiles('input[name="import-pdf"]', PDF);
  await page.locator(`section[aria-label="${T('ats.title')}"]`).waitFor({ timeout: 20000 });
  await idle(page);
  const p2 = posts[0];
  check('2a 가져오기 POST: task.kind=import_resume · resumeText 있음 · lastResponseId 없음',
    p2?.task?.kind === 'import_resume' && typeof p2?.resumeText === 'string' && p2.resumeText.length > 50 && !('lastResponseId' in p2),
    `task=${JSON.stringify(p2?.task)} text=${p2?.resumeText?.length}`);
  check('2b 작업 알약 + 고정 안내 줄', (await log(page).getByText(T('task.import_resume')).count()) > 0 && (await log(page).getByText(T('done.importAts', { score: 64 })).count()) > 0);
  const railText = await page.locator('nav[aria-label="진행 단계"]').innerText();
  check('2c 레일에 ATS 점수', railText.includes(T('ws.stage.2.ats', { score: 64 })), railText.replace(/\s+/g, ' ').slice(0, 120));
  const chips2 = await nextGroup(page).getByRole('button').allInnerTexts();
  check('2d 다음 칩: 약한 불릿 · 공고 찾기 · 공고에 맞추기', isDeepStrictEqual(chips2.map((s) => s.trim()), [T('next.improveWeak'), T('next.findJobs'), T('next.tailor')]), chips2.join(' | '));
  check('2e 캔버스에 가져온 이름', (await page.getByLabel(T('resume.field.name'), { exact: true }).first().inputValue()) === 'Jamie Park');
  const breaks = await page.evaluate(() => {
    const cs = (el) => el && `${getComputedStyle(el).wordBreak}/${getComputedStyle(el).overflowWrap}`;
    return { app: cs(document.querySelector('[role="log"]')), paper: cs(document.querySelector('.jake')) };
  });
  check('2f 한국어 낱말 단위 줄바꿈 (종이 .jake 안은 기본값)', breaks.app === 'keep-all/break-word' && breaks.paper === 'normal/normal', JSON.stringify(breaks));
  await shot(page, '03-import-ats-1440-dark');

  /* 3. 검색 양식 → job_search → JobCard 매칭 */
  await nextGroup(page).getByRole('button', { name: T('next.findJobs') }).click();
  const search = page.getByRole('dialog', { name: T('search.title') });
  await search.waitFor();
  check('3a 검색 양식: 직무가 목표 직무로 채워짐', (await search.locator('input[name="role"]').inputValue()) === 'Software Engineer');
  await search.getByRole('button', { name: 'Frontend Engineer', exact: true }).click();
  await search.getByRole('button', { name: T('search.level.intern'), exact: true }).click();
  await search.getByLabel(T('search.locationLabel')).fill('Seattle, WA');
  await search.getByRole('button', { name: T('search.locationAdd') }).click();
  await search.getByRole('button', { name: T('search.mode.remote'), exact: true }).click();
  await search.locator('input[name="keywords"]').fill('React');
  const searchSubmit = await inViewport(page, search.getByRole('button', { name: T('search.submit'), exact: true }));
  check('3j 검색 양식: 실행 단추가 1440×900 창 안 (바닥 고정)', searchSubmit.ok, JSON.stringify(searchSubmit.box));
  await shot(page, '04-search-form-1440-dark');
  queue.push(R.jobs);
  await search.getByRole('button', { name: T('search.submit'), exact: true }).click();
  await page.locator(`section[aria-label="${T('card.jobs', { count: 3 })}"]`).waitFor({ timeout: 15000 });
  await idle(page);
  const p3 = lastPost();
  check('3b task.filters 가 고른 값과 같음',
    isDeepStrictEqual(p3?.task, { kind: 'job_search', filters: { role: 'Frontend Engineer', level: 'intern', locations: ['Seattle, WA'], workMode: 'remote', needsSponsorship: true, keywords: 'React' } }),
    JSON.stringify(p3?.task));
  check('3c 양식이 닫힘', (await search.count()) === 0);
  const titleClamp = await page.locator('article').first().locator('p.line-clamp-2').first().evaluate((el) => getComputedStyle(el).webkitLineClamp);
  check('3d 공고 제목 두 줄 자름', titleClamp === '2', `line-clamp=${titleClamp}`);
  await page.waitForTimeout(600); // 부드러운 스크롤이 끝나도록
  const answerView = await page.evaluate(() => {
    const box = document.querySelector('main > div');
    const answers = box.querySelectorAll('[data-answer]');
    const last = answers[answers.length - 1];
    const b = box.getBoundingClientRect();
    const r = last.getBoundingClientRect();
    return { top: Math.round(r.top - b.top), height: Math.round(b.height), atBottom: box.scrollHeight - box.scrollTop - box.clientHeight < 2 };
  });
  check('3g 긴 카드 답은 머리부터 보임 (바닥까지 밀지 않음)', answerView.top >= -2 && answerView.top < answerView.height / 2 && !answerView.atBottom, JSON.stringify(answerView));
  await shot(page, '05-job-results-1440-dark');
  queue.push(R.matchByUrl);
  await page.locator('article').first().getByRole('button', { name: new RegExp(`^${T('job.analyze')}`) }).click();
  await page.locator(`section[aria-label="${T('card.match')}"]`).waitFor({ timeout: 15000 });
  await idle(page);
  const p3b = lastPost();
  check('3e JobCard 매칭: task.kind=match · posting.url · 회사 · 직함',
    p3b?.task?.kind === 'match' && p3b.task.posting?.url === JOBS[0].url && p3b.task.posting?.company === 'Stripe' && p3b.task.posting?.role === JOBS[0].position && !('lastResponseId' in p3b),
    JSON.stringify(p3b?.task));
  check('3f 주소로 읽은 공고 카드 (AI 표시 없음)', (await page.locator(`section[aria-label="${T('card.posting')}"]`).count()) === 1 &&
    (await page.locator(`section[aria-label="${T('card.posting')}"]`).evaluate((el) => !el.closest('[data-ai-generated]'))));

  /* 3h · 3i. 서버가 확인하지 못한 주소(모델이 고른 주소)는 보내지 않고 양식에 채워 보여 줌 (2026-12-01 보안) */
  const postsBeforeCard = posts.length;
  const figma = page.locator('article', { hasText: 'Figma' });
  check('3k 공고 카드 점수에 보이는 라벨 "예상 적합도"', (await figma.getByText(T('job.matchCaption'), { exact: true }).isVisible()));
  await figma.getByRole('button', { name: new RegExp(`^${T('job.analyze')}`) }).click();
  const linkForm = page.getByRole('dialog', { name: T('posting.title') });
  await linkForm.waitFor();
  check('3h 확인 못 한 주소: POST 없이 링크 탭에 주소를 채운 양식 + 까닭 한 줄',
    posts.length === postsBeforeCard &&
      (await linkForm.getByRole('tab', { name: T('posting.tab.link') }).getAttribute('aria-selected')) === 'true' &&
      (await linkForm.locator('input[name="posting-url"]').inputValue()) === JOBS[1].url &&
      (await linkForm.getByRole('alert').innerText()).includes(T('job.linkConfirm')) &&
      (await linkForm.getByRole('radio', { name: new RegExp(T('posting.mode.match')) }).isChecked()),
    `posts +${posts.length - postsBeforeCard}`);
  await page.waitForTimeout(400); // 올라오는 연출이 끝난 뒤 캡처
  await shot(page, '05b-unverified-link-form-1440-dark');
  await linkForm.getByRole('button', { name: T('form.close') }).click();
  await page.locator('article', { hasText: 'Acme Robotics' }).getByRole('button', { name: new RegExp(`^${T('job.coverLetter')}`) }).click();
  await linkForm.waitFor();
  check('3i 주소 없는 공고: POST 없이 붙여넣기 탭 · 회사 채움 · 커버레터',
    posts.length === postsBeforeCard &&
      (await linkForm.getByRole('tab', { name: T('posting.tab.paste') }).getAttribute('aria-selected')) === 'true' &&
      (await linkForm.locator('input[name="posting-company"]').inputValue()) === 'Acme Robotics' &&
      (await linkForm.getByRole('radio', { name: new RegExp(T('posting.mode.cover')) }).isChecked()));
  await linkForm.getByRole('button', { name: T('form.close') }).click();

  /* 4. 붙여넣기 → 매칭 → 적용 · 되돌리기 */
  await page.getByRole('button', { name: T('composer.tasks'), exact: true }).click();
  await page.locator('[data-menu-item]', { hasText: T('launch.4.title') }).click();
  const pf = page.getByRole('dialog', { name: T('posting.title') });
  await pf.waitFor();
  check('4a 저장된 공고 칩이 기본 선택', (await pf.getByRole('button', { name: /^이 공고 쓰기/ }).getAttribute('aria-pressed')) === 'true');
  await pf.getByRole('tab', { name: T('posting.tab.paste') }).click();
  await pf.getByRole('radio', { name: new RegExp(T('posting.mode.cover')) }).check({ force: true });
  const postingSubmit = await inViewport(page, pf.getByRole('button', { name: T('posting.submit.cover') }));
  check('4g 공고 양식(붙여넣기 · 커버레터, 가장 긴 상태): 실행 단추가 창 안', postingSubmit.ok, JSON.stringify(postingSubmit.box));
  await pf.getByRole('radio', { name: new RegExp(T('posting.mode.match')) }).check({ force: true });
  await pf.locator('textarea[name="posting-text"]').fill('짧은 글');
  await pf.getByRole('button', { name: T('posting.submit.match') }).click();
  check('4b 80자 미만이면 보내지 않고 안내', (await pf.getByRole('alert').count()) > 0 && lastPost() === p3b);
  await pf.locator('textarea[name="posting-text"]').fill(PASTED);
  await pf.locator('input[name="posting-company"]').fill('Lumen Pay');
  await pf.locator('input[name="posting-role"]').fill('Software Engineer, New Grad');
  await shot(page, '06-posting-form-paste-1440-dark');
  queue.push(R.matchPasted);
  await pf.getByRole('button', { name: T('posting.submit.match') }).click();
  await page.locator(`section[aria-label="${T('card.match')}"]`).nth(1).waitFor({ timeout: 15000 });
  await idle(page);
  const p4 = lastPost();
  check('4c 붙여넣기 매칭: posting.text · 회사 · 직함, url 없음',
    p4?.task?.kind === 'match' && p4.task.posting?.text === PASTED && p4.task.posting?.company === 'Lumen Pay' && !p4.task.posting?.url,
    JSON.stringify(p4?.task).slice(0, 160));
  const card = page.locator(`section[aria-label="${T('card.match')}"]`).nth(1);
  await card.getByRole('button', { name: T('match.apply'), exact: true }).click();
  await page.waitForTimeout(500);
  const afterApply = await storedDoc(page);
  check('4d [적용] 이 불릿을 바꿈 (localStorage)', afterApply.includes(SUGGESTED) && !afterApply.includes(WEAK));
  check('4e 적용됨 + 되돌리기 보임', (await card.getByText(T('match.applied')).count()) > 0 && (await card.getByRole('button', { name: T('match.undo') }).isVisible()));
  check('4h 적용 뒤에도 옛 문장은 취소선 (두 문장이 다 들어간 것처럼 보이지 않게)',
    (await card.locator('ol > li').first().locator('.line-through', { hasText: WEAK }).count()) === 1);
  await shot(page, '07-match-applied-1440-dark');
  await card.getByRole('button', { name: T('match.undo') }).click();
  await page.waitForTimeout(500);
  const afterUndo = await storedDoc(page);
  check('4f [되돌리기] 가 원문으로', afterUndo.includes(WEAK) && !afterUndo.includes(SUGGESTED));

  /* 5. 커버레터 스트리밍 → 어조 칩 */
  queue.push(R.letter('concise', 'standard'));
  await card.getByRole('button', { name: T('match.writeLetter') }).click();
  const letterCard = page.locator(`section[aria-label="${T('card.letter')}"]`).last();
  await letterCard.waitFor({ timeout: 10000 });
  await page.waitForTimeout(700);
  const mid = await letterCard.evaluate((el) => ({ busy: el.getAttribute('aria-busy'), text: el.innerText }));
  const midLen = mid.text.length;
  await shot(page, '08-letter-streaming-1440-dark');
  await idle(page);
  const final = await letterCard.innerText();
  check('5a 델타가 카드 본문으로 흐름 (스트리밍 중 aria-busy · 부분 본문)', mid.busy === 'true' && mid.text.includes('Dear Lumen Pay') && midLen < final.length, `mid=${midLen} final=${final.length}`);
  const p5 = lastPost();
  check('5b 커버레터 POST: 붙여넣은 본문 · concise · standard', p5?.task?.kind === 'cover_letter' && p5.task.posting?.text === PASTED && p5.task.tone === 'concise' && p5.task.length === 'standard');
  check('5c 단어 수 · 복사 · 내려받기', final.includes(T('letter.words', { count: 52 })) && (await letterCard.getByRole('button', { name: T('letter.copy') }).isVisible()) && (await letterCard.getByRole('button', { name: T('letter.download') }).isVisible()));
  const bubbleLetter = await log(page).getByText(T('done.letter', { words: 52 })).count();
  check('5d 말풍선은 고정 안내 줄 (본문은 카드에만)', bubbleLetter > 0);
  await shot(page, '09-letter-done-1440-dark');
  queue.push(R.letter('warm', 'standard'));
  await letterCard.getByRole('button', { name: T('tone.warm'), exact: true }).click();
  await page.locator(`section[aria-label="${T('card.letter')}"]`).nth(1).waitFor({ timeout: 10000 });
  await idle(page);
  const p5b = lastPost();
  check('5e 어조 칩: 저장된 공고 본문(text)을 다시 보냄 · tone=warm', p5b?.task?.kind === 'cover_letter' && p5b.task.tone === 'warm' && p5b.task.posting?.text === PASTED, JSON.stringify(p5b?.task?.posting).slice(0, 120));

  /* 9 + 6. 작업 뒤 채팅(사슬 없음 · 요약 실림) → 보기 */
  queue.push(R.chatWithChoices);
  const ta = composerInput(page);
  await ta.fill('다음엔 뭘 하면 좋을까요?');
  await ta.press('Enter');
  const choices = page.getByRole('group', { name: '어느 쪽을 먼저 볼까요?' });
  await choices.waitFor({ timeout: 10000 });
  await idle(page);
  const p9 = lastPost();
  const assistantWithDigest = (p9?.messages ?? []).filter((m) => m.role === 'assistant' && m.content.includes('[Shown to the user as cards]'));
  check('9a 작업 뒤 첫 채팅: lastResponseId 없음 · task 없음', !!p9 && !('lastResponseId' in p9) && !p9.task, `keys=${Object.keys(p9 ?? {}).join(',')}`);
  check('9b 이력의 답에 카드 요약이 실림', assistantWithDigest.length >= 3 && assistantWithDigest.some((m) => m.content.includes('Cover letter for Lumen Pay')), `digests=${assistantWithDigest.length}`);
  check('9c 작업 알약이 이력에서 영어 한 줄', (p9?.messages ?? []).some((m) => m.role === 'user' && m.content.startsWith('[Action] Job search: Frontend Engineer')));
  check('6a 보기 버튼이 뜸 (다음 칩 대신)', (await choices.getByRole('button').count()) === 2 && (await nextGroup(page).count()) === 0);
  await shot(page, '10-choices-1440-dark');
  queue.push(R.chatPlain);
  await choices.getByRole('button', { name: '공고 더 찾기' }).click();
  await page.waitForTimeout(300);
  await idle(page);
  const p6 = lastPost();
  check('6b 보기 클릭 → 그 라벨로 채팅 · 사슬 유지', p6?.lastResponseId === 'resp_chat_1' && !p6.task && p6.messages.at(-1)?.content === '공고 더 찾기', `last=${p6?.messages?.at(-1)?.content} chain=${p6?.lastResponseId}`);
  check('6c 보낸 뒤 보기가 사라짐', (await choices.count()) === 0);
  check('6d 내부 에이전트 전환 안내("…로 전환되었습니다")를 그리지 않음', (await log(page).getByText(/전환되었습니다/).count()) === 0);

  /* 7. 불릿 대안 → 적용 */
  queue.push(R.ats(66));
  await page.getByRole('button', { name: T('composer.tasks'), exact: true }).click();
  await page.locator('[data-menu-item]', { hasText: T('launch.2.run') }).click();
  await nextGroup(page).waitFor({ timeout: 10000 });
  await idle(page);
  check('7a 작업 ATS 는 사슬을 비우고 보냄', !('lastResponseId' in lastPost()) && lastPost()?.task?.kind === 'ats_check');
  queue.push(R.bullets);
  await nextGroup(page).getByRole('button', { name: T('next.improveWeak') }).click();
  const bcard = page.locator(`section[aria-label="${T('card.bullets')}"]`);
  await bcard.waitFor({ timeout: 10000 });
  await idle(page);
  check('7b improve_bullets POST: 찾은 항목', isDeepStrictEqual(lastPost()?.task, { kind: 'improve_bullets', section: 'experience', id: 'exp1' }), JSON.stringify(lastPost()?.task));
  await bcard.getByRole('radio', { name: /Rebuilt billing retries/ }).check();
  await shot(page, '11-bullets-1440-dark');
  await bcard.getByRole('button', { name: T('bullets.apply') }).click();
  await page.waitForTimeout(500);
  const afterBullets = await storedDoc(page);
  check('7c 고른 대안이 이력서에 들어감', afterBullets.includes('Rebuilt billing retries in Go, cutting failed charges 12%') && !afterBullets.includes(WEAK));
  check('7d 다음 칩: 점수 다시 보기', (await nextGroup(page).getByRole('button', { name: T('next.rescore') }).count()) === 1);

  /* 8. POSTING_UNREADABLE → 안내 + 붙여넣기 탭 */
  queue.push(R.error('POSTING_UNREADABLE'));
  await page.getByRole('button', { name: T('composer.tasks'), exact: true }).click();
  await page.locator('[data-menu-item]', { hasText: T('launch.4.title') }).click();
  const pf2 = page.getByRole('dialog', { name: T('posting.title') });
  await pf2.waitFor();
  await pf2.getByRole('tab', { name: T('posting.tab.link') }).click();
  await pf2.locator('input[name="posting-url"]').fill('https://www.linkedin.com/jobs/view/4242');
  await pf2.getByRole('button', { name: T('posting.submit.match') }).click();
  await page.waitForTimeout(1200);
  const reopened = page.getByRole('dialog', { name: T('posting.title') });
  const p8 = lastPost();
  check('8a 링크 매칭 POST', p8?.task?.kind === 'match' && p8.task.posting?.url === 'https://www.linkedin.com/jobs/view/4242');
  check('8b 번역된 오류 말풍선', (await log(page).getByText(T('taskError.POSTING_UNREADABLE')).count()) > 0);
  const errEl = log(page).locator('[data-error-message]');
  const errContrast = await contrastOfSel(page, '[role="log"] [data-error-message]');
  check('8d 오류는 경고 모양으로 따로 (role=alert · 대비 4.5:1 이상)',
    (await errEl.count()) === 1 && (await errEl.getAttribute('role')) === 'alert' && (await errEl.innerText()).includes(T('taskError.POSTING_UNREADABLE')) && errContrast.ratio >= 4.5,
    `${errContrast.ratio.toFixed(2)}:1`);
  check('8c 양식이 붙여넣기 탭으로 다시 열림 + 까닭',
    (await reopened.isVisible()) && (await reopened.getByRole('tab', { name: T('posting.tab.paste') }).getAttribute('aria-selected')) === 'true' && (await reopened.getByRole('alert').innerText()).includes(T('taskError.POSTING_UNREADABLE')));
  await shot(page, '12-posting-unreadable-1440-dark');

  /* 10. 재시도 = 같은 작업 */
  await reopened.getByRole('button', { name: T('form.close') }).click();
  await page.waitForTimeout(1100);
  const pillsBefore = await log(page).locator('[data-task="match"]').count();
  queue.push(R.matchByUrl);
  await page.getByRole('button', { name: T('chat.retry') }).click();
  await page.locator(`section[aria-label="${T('card.match')}"]`).nth(2).waitFor({ timeout: 10000 });
  await idle(page);
  const p10 = lastPost();
  check('10a 재시도가 같은 작업을 다시 보냄', isDeepStrictEqual(p10?.task, p8?.task), JSON.stringify(p10?.task));
  check('10b 실패한 교환을 지우고 알약 하나만 남김', (await log(page).locator('[data-task="match"]').count()) === pillsBefore && (await log(page).getByText(T('taskError.POSTING_UNREADABLE')).count()) === 0);
  check('10c 오류 뒤 재시도 버튼 사라짐', (await page.getByRole('button', { name: T('chat.retry') }).count()) === 0);

  /* 10d · 10e. 입력창 클립으로 PDF 만 보내기: 이력서가 있으면 "대체합니다" 를 먼저 거침 */
  const postsBeforeClip = posts.length;
  await page.setInputFiles('input[name="attach-pdf"]', PDF);
  await page.getByRole('button', { name: T('chat.removeFile') }).waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: T('chat.send') }).click();
  await page.waitForTimeout(300);
  const replaceAlert = page.getByRole('alert').filter({ hasText: T('import.replace') });
  check('10d 클립 PDF 만 보내기: 이력서가 있으면 대체 경고부터 (POST 없음)', posts.length === postsBeforeClip && (await replaceAlert.isVisible()));
  await shot(page, '12b-clip-replace-confirm-1440-dark');
  await replaceAlert.getByRole('button', { name: T('form.cancel') }).click();
  check('10f [취소] 하면 경고가 닫히고 첨부는 남음', (await replaceAlert.count()) === 0 && (await page.getByRole('button', { name: T('chat.removeFile') }).isVisible()) && posts.length === postsBeforeClip);
  await page.getByRole('button', { name: T('chat.send') }).click();
  queue.push(R.import);
  await replaceAlert.getByRole('button', { name: T('composer.replaceConfirm') }).click();
  await page.locator('[data-task="import_resume"]').nth(1).waitFor({ timeout: 15000 });
  await idle(page);
  check('10e [대체하고 가져오기] 를 눌러야 가져오기 POST', posts.length === postsBeforeClip + 1 && lastPost()?.task?.kind === 'import_resume' && typeof lastPost()?.resumeText === 'string');

  /* 10g. 메뉴에서 연 양식을 Escape 로 닫으면, 연 단추(메뉴 항목)가 사라졌으니 [작업] 단추로 포커스 */
  await page.getByRole('button', { name: T('composer.tasks'), exact: true }).click();
  await page.locator('[data-menu-item]', { hasText: T('launch.4.title') }).click();
  await page.getByRole('dialog', { name: T('posting.title') }).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const afterEsc = await page.evaluate(() => ({ body: document.activeElement === document.body, fallback: document.activeElement?.hasAttribute('data-focus-fallback') ?? false }));
  check('10g 메뉴에서 연 양식을 Escape: 포커스가 body 가 아니라 [작업] 단추', !afterEsc.body && afterEsc.fallback, JSON.stringify(afterEsc));

  /* 10h. 새 대화 → 이력서가 있는 런처: 주 단추는 지금 단계 하나, 끝난 단계는 체크, 01 은 "다시 가져오기", 규칙 점수는 정수 */
  await page.locator('nav[aria-label="진행 단계"]').locator('xpath=..').getByRole('button', { name: T('sidebar.newChat') }).click();
  await page.locator('main h1').waitFor();
  const railNow = (await page.locator('nav[aria-label="진행 단계"]').innerText()).replace(/\s+/g, ' ');
  const launcherNow = await page.locator('main ol').innerText();
  check('10h 이력서 있는 런처: 주 단추 하나 · 01 체크 · "다시 가져오기" · 규칙 점수 정수',
    (await primaryCount(page, 'main ol')) === 1 &&
      (await page.locator('main ol > li').first().getByText(T('launch.done')).count()) === 1 &&
      launcherNow.includes(T('launch.1.titleAgain')) &&
      /규칙 \d+\/65/.test(railNow),
    `primary=${await primaryCount(page, 'main ol')} rail=${railNow.slice(0, 90)}`);
  await shot(page, '12c-launcher-with-resume-1440-dark');

  check('2~10 예상하지 않은 POST 없음', unexpected === 0, `unexpected=${unexpected}`);
  check('2~10 콘솔 오류 없음', errors.length === 0, errors.slice(0, 2).join(' | '));
  const scrollW = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('1440 가로 스크롤 없음', scrollW <= 1, `${scrollW}px`);
  await context.close();
}

/* ══════════ 11. 방문자 키 공급자: Claude · Gemini 는 버튼 작업만, OpenAI 는 전부 ══════════
 * 키는 모두 가짜(모양만 맞춤)이고 POST 는 위의 모의 응답기로 갑니다. */
console.log('\n\x1b[1m11. 방문자 키 공급자 (Claude · Gemini · OpenAI)\x1b[0m');
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const randomAlnum = (n) => [...randomBytes(n)].map((b) => ALNUM[b % ALNUM.length]).join('');
const keyName = (vendor, model) => T('access.keyName', { vendor, model });
const maskedKey = (key) => `${key.slice(0, 7)}…${key.slice(-4)}`;
/** 닫힌 런처의 키 칸에 키를 넣고 [키 사용]. 누르기 전 미리보기 글을 돌려줍니다 */
async function enterKey(page, key) {
  await page.locator('input[name="api-key"]').fill(key);
  await page.waitForTimeout(100);
  const preview = ((await page.locator('#api-key-preview').textContent()) ?? '').trim();
  await page.getByRole('button', { name: T('access.keySubmit'), exact: true }).click();
  await page.waitForTimeout(300);
  return preview;
}
{
  posts = [];
  const { page, context, errors } = await openPage({ status: { access: 'closed', byok: true } });
  const main = page.locator('main');
  const claudeKey = `sk-ant-api03-${randomBytes(24).toString('hex')}`;
  const claudeName = keyName('Anthropic', 'Claude');
  const preview = await enterKey(page, claudeKey);
  check('11a Claude 키: 넣는 순간 읽힌 공급자와 되는 일이 보임', preview.includes(T('access.keyDetected', { name: claudeName })) && preview.includes(T('access.keyTasksOnly')), preview.slice(0, 120));
  check('11b 키 칸이 닫히고 레일에 "Claude 키 사용 중"', (await page.locator('input[name="api-key"]').count()) === 0 && (await page.getByText(T('access.usingKey', { name: claudeName, key: maskedKey(claudeKey) })).count()) > 0);
  const focusAfterKey = await page.evaluate(() => ({ body: document.activeElement === document.body, fallback: document.activeElement?.hasAttribute('data-focus-fallback') ?? false }));
  check('11u 키를 넣은 뒤 포커스가 body 에 남지 않음 (잠긴 글 칸 대신 [작업] 단추)', !focusAfterKey.body && focusAfterKey.fallback, JSON.stringify(focusAfterKey));
  const ta = composerInput(page);
  const reason = page.locator('#chat-lock-reason');
  check('11c 입력창 잠김 + 이유 한 줄 (aria-describedby 로 연결)',
    (await ta.isDisabled()) && ((await ta.getAttribute('aria-describedby')) ?? '').split(' ').includes('chat-lock-reason') && ((await reason.textContent()) ?? '').trim() === T('chat.tasksOnly', { name: claudeName }));
  const darkReason = await contrastOf(page, 'chat-lock-reason');
  check('11d 다크: 잠김 이유 줄 대비 4.5:1 이상', darkReason.ratio >= 4.5, `${darkReason.ratio.toFixed(2)}:1 ${darkReason.size}`);
  const searchBtn = main.getByRole('button', { name: T('launch.3.open') }).first();
  check('11e 런처 공고 찾기: 꺼짐 + title · 읽는 이름에 "OpenAI 키가 필요합니다"',
    (await searchBtn.isDisabled()) && (await searchBtn.getAttribute('title')) === T('launch.needsOpenAI') && ((await searchBtn.textContent()) ?? '').includes(T('launch.needsOpenAI')));
  check('11f 런처 PDF 올리기(버튼 작업)는 켜짐', await main.getByRole('button', { name: T('launch.1.pdf') }).first().isEnabled());
  await main.getByRole('button', { name: T('launch.1.scratch') }).click();
  const chatBuild = main.getByRole('button', { name: T('launch.1.chat') });
  check('11g 대화로 만들기: 꺼짐 + 이유', (await chatBuild.isDisabled()) && ((await chatBuild.textContent()) ?? '').includes(T('launch.needsOpenAI')));
  await page.getByRole('button', { name: T('composer.tasks'), exact: true }).click();
  check('11h 작업 메뉴: 공고 찾기만 꺼짐 (가져오기는 켜짐)',
    (await page.locator('[data-menu-item]', { hasText: T('launch.3.title') }).isDisabled()) && (await page.locator('[data-menu-item]', { hasText: T('launch.1.title') }).isEnabled()));
  await page.keyboard.press('Escape');

  /* 버튼 작업은 Claude 키를 실어 보냄 */
  queue.push(R.import);
  await page.setInputFiles('input[name="import-pdf"]', PDF);
  await page.locator(`section[aria-label="${T('ats.title')}"]`).waitFor({ timeout: 20000 });
  await idle(page);
  const pImport = lastPost();
  check('11i 가져오기 POST: task=import_resume · 본문 apiKey 가 그 Claude 키', pImport?.task?.kind === 'import_resume' && pImport?.apiKey === claudeKey, `task=${pImport?.task?.kind} key=${pImport?.apiKey === claudeKey}`);
  const chips = (await nextGroup(page).getByRole('button').allInnerTexts()).map((s) => s.trim());
  check('11j 다음 칩: 공고 찾기는 없고 작업 칩은 남음', !chips.includes(T('next.findJobs')) && chips.includes(T('next.tailor')), chips.join(' | '));
  queue.push(R.ats(70));
  await page.getByRole('button', { name: T('composer.tasks'), exact: true }).click();
  await page.locator('[data-menu-item]', { hasText: T('launch.2.run') }).click();
  await page.waitForTimeout(300);
  await idle(page);
  check('11k ATS 작업 POST 에도 Claude 키', lastPost()?.task?.kind === 'ats_check' && lastPost()?.apiKey === claudeKey, `task=${lastPost()?.task?.kind}`);
  await shot(page, '22-claude-key-1440-dark');

  /* 마지막 방어: 잠금을 억지로 풀고 채팅을 보내도 POST 하지 않고 안내만 남김(재시도 단추 없음, 친 글은 남김) */
  const before = posts.length;
  await ta.evaluate((el) => el.removeAttribute('disabled'));
  await ta.fill('공고 더 찾아 줘');
  await ta.press('Enter');
  await page.waitForTimeout(400);
  check('11l 방어: 채팅 POST 없음 + 안내 한 줄 + 재시도 없음 + 글 남음',
    posts.length === before &&
      (await log(page).getByText(T('chat.keyTasksOnly')).count()) === 1 &&
      (await page.getByRole('button', { name: T('chat.retry') }).count()) === 0 &&
      (await ta.inputValue()) === '공고 더 찾아 줘',
    `posts +${posts.length - before}`);

  /* 11v · 11w. 키 한도 오류: 다시 시도만 두면 같은 실패를 되풀이하므로 [키 바꾸기] 가 옆에 있고, 누르면 키를 지우고 키 칸으로 */
  queue.push(R.error('KEY_QUOTA'));
  await page.getByRole('button', { name: T('composer.tasks'), exact: true }).click();
  await page.locator('[data-menu-item]', { hasText: T('launch.2.run') }).click();
  await log(page).getByText(T('chat.keyQuota')).waitFor({ timeout: 10000 });
  await idle(page);
  const changeKeyBtn = page.getByRole('button', { name: T('chat.changeKey') });
  const changeKeyView = await inViewport(page, changeKeyBtn, 'main > div');
  check('11v 키 한도 오류: 경고 말풍선 + [다시 시도] 옆에 [키 바꾸기] (자동 스크롤로 화면 안)',
    (await log(page).locator('[data-error-message][role="alert"]').count()) === 1 && (await page.getByRole('button', { name: T('chat.retry') }).isVisible()) && changeKeyView.ok,
    JSON.stringify(changeKeyView.box));
  await shot(page, '22b-key-quota-error-1440-dark');
  await changeKeyBtn.click();
  await page.waitForTimeout(300);
  const afterChange = await page.evaluate(() => document.activeElement?.getAttribute('name'));
  check('11w [키 바꾸기] → 키를 지우고 키 입력 칸으로 포커스', afterChange === 'api-key' && (await page.getByText(T('access.usingKey', { name: claudeName, key: maskedKey(claudeKey) })).count()) === 0, `focus=${afterChange}`);
  const retryLocked = page.getByRole('button', { name: new RegExp(`^${T('chat.retry')}`) });
  check('11x 잠긴 [다시 시도]: 이유를 title 과 읽는 이름으로', (await retryLocked.isDisabled()) && (await retryLocked.getAttribute('title')) === T('launch.locked') && ((await retryLocked.textContent()) ?? '').includes(T('launch.locked')));
  check('11m 예상 밖 POST 없음 · 콘솔 오류 없음', unexpected === 0 && errors.length === 0, errors[0] ?? `unexpected=${unexpected}`);
  await context.close();
}
{
  posts = [];
  const { page, context, errors } = await openPage({ theme: 'light', status: { access: 'closed', byok: true } });
  const geminiKey = `AIza${randomAlnum(35)}`;
  const geminiName = keyName('Google', 'Gemini');
  const preview = await enterKey(page, geminiKey);
  check('11n Gemini 키: 미리보기 · 입력창 잠김 · 공고 찾기 꺼짐',
    preview.includes(T('access.keyDetected', { name: geminiName })) &&
      preview.includes(T('access.keyTasksOnly')) &&
      (await composerInput(page).isDisabled()) &&
      (await page.locator('main').getByRole('button', { name: T('launch.3.open') }).first().isDisabled()),
    preview.slice(0, 120));
  const lightReason = await contrastOf(page, 'chat-lock-reason');
  check('11o 라이트: 잠김 이유 줄 대비 4.5:1 이상', lightReason.ratio >= 4.5, `${lightReason.ratio.toFixed(2)}:1 ${lightReason.size}`);
  queue.push(R.import);
  await page.setInputFiles('input[name="import-pdf"]', PDF);
  await page.locator(`section[aria-label="${T('ats.title')}"]`).waitFor({ timeout: 20000 });
  await idle(page);
  check('11p Gemini: 가져오기 POST 에 그 키', lastPost()?.task?.kind === 'import_resume' && lastPost()?.apiKey === geminiKey);
  await shot(page, '23-gemini-key-1440-light');
  queue.push(R.error('KEY_NO_MODEL'));
  await page.getByRole('button', { name: T('composer.tasks'), exact: true }).click();
  await page.locator('[data-menu-item]', { hasText: T('launch.2.run') }).click();
  await log(page).getByText(T('chat.keyNoModel')).waitFor({ timeout: 10000 });
  await idle(page);
  const lightErr = await contrastOfSel(page, '[role="log"] [data-error-message]');
  check('11y 라이트: 오류 말풍선 대비 4.5:1 이상 + [키 바꾸기] 가 화면 안',
    lightErr.ratio >= 4.5 && (await inViewport(page, page.getByRole('button', { name: T('chat.changeKey') }), 'main > div')).ok,
    `${lightErr.ratio.toFixed(2)}:1`);
  await shot(page, '23b-key-error-1440-light');
  check('11q 예상 밖 POST 없음 · 콘솔 오류 없음', unexpected === 0 && errors.length === 0, errors[0] ?? `unexpected=${unexpected}`);
  await context.close();
}
{
  posts = [];
  const { page, context, errors } = await openPage({ status: { access: 'closed', byok: true } });
  const openaiKey = `sk-proj-${randomBytes(24).toString('hex')}`;
  const preview = await enterKey(page, openaiKey);
  const ta = composerInput(page);
  check('11r OpenAI 키: "모든 기능" 안내 · 입력창 · 공고 찾기 켜짐 · 이유 줄 없음',
    preview.includes(T('access.keyDetected', { name: keyName('OpenAI', 'GPT') })) &&
      preview.includes(T('access.keyAll')) &&
      (await ta.isEnabled()) &&
      (await page.locator('main').getByRole('button', { name: T('launch.3.open') }).first().isEnabled()) &&
      (await page.locator('#chat-lock-reason').count()) === 0,
    preview.slice(0, 120));
  queue.push(R.chatPlain);
  await ta.fill('공고 찾는 것부터 도와줘');
  await ta.press('Enter');
  await log(page).getByText('좋습니다. 검색 조건을 정해 주세요.').first().waitFor({ timeout: 10000 });
  await idle(page);
  const pChat = lastPost();
  check('11s OpenAI 키: 채팅 POST 가 나가고 본문 apiKey 가 그 키', !!pChat && !pChat.task && pChat.apiKey === openaiKey && pChat.messages?.at(-1)?.content === '공고 찾는 것부터 도와줘');
  check('11t 예상 밖 POST 없음 · 콘솔 오류 없음', unexpected === 0 && errors.length === 0, errors[0] ?? `unexpected=${unexpected}`);
  await context.close();
}

/* ══════════ 라이트 테마 1440: 같은 상태를 캡처 ══════════ */
console.log('\n\x1b[1m라이트 1440 캡처\x1b[0m');
{
  posts = [];
  const { page, context, errors } = await openPage({ theme: 'light' });
  check('L1 html.light', await page.evaluate(() => document.documentElement.classList.contains('light')));
  await shot(page, '13-launcher-1440-light');
  queue.push(R.import);
  await page.setInputFiles('input[name="import-pdf"]', PDF);
  await page.locator(`section[aria-label="${T('ats.title')}"]`).waitFor({ timeout: 20000 });
  await idle(page);
  await shot(page, '14-import-ats-1440-light');
  queue.push(R.jobs);
  await nextGroup(page).getByRole('button', { name: T('next.findJobs') }).click();
  const search = page.getByRole('dialog', { name: T('search.title') });
  await search.getByRole('button', { name: T('search.submit'), exact: true }).click();
  await page.locator('article').first().waitFor({ timeout: 10000 });
  await idle(page);
  queue.push(R.matchByUrl);
  await page.locator('article').first().getByRole('button', { name: new RegExp(`^${T('job.analyze')}`) }).click();
  await page.locator(`section[aria-label="${T('card.match')}"]`).waitFor({ timeout: 10000 });
  await idle(page);
  await shot(page, '15-match-1440-light');
  queue.push(R.letter('concise', 'standard'));
  await nextGroup(page).getByRole('button', { name: T('next.writeLetter') }).click();
  await page.locator(`section[aria-label="${T('card.letter')}"]`).waitFor({ timeout: 10000 });
  await idle(page);
  check('L2 매칭 뒤 [커버레터 쓰기] 칩: 주소로 읽은 공고의 본문을 보냄', lastPost()?.task?.posting?.text === POSTING_READ.text && lastPost()?.task?.posting?.url === POSTING_READ.url);
  await shot(page, '16-letter-1440-light');

  /* 작은 글자 대비 (라이트): 보조 글자색 vs 배경 */
  const ratio = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const rgb = (css) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    };
    const lum = ([r, g, b]) => {
      const f = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const el = document.getElementById('chat-ai-notice');
    let node = el;
    let bg = 'rgb(255,255,255)';
    while (node) {
      const c = getComputedStyle(node).backgroundColor;
      if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) {
        bg = c;
        break;
      }
      node = node.parentElement;
    }
    const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(rgb(bg))];
    return { ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05), size: getComputedStyle(el).fontSize };
  });
  check('L3 라이트: AI 고지 12px 글자 대비 4.5:1 이상', ratio.ratio >= 4.5 && ratio.size === '12px', `${ratio.ratio.toFixed(2)}:1 ${ratio.size}`);
  const tiny = await page.evaluate(() =>
    [...document.querySelectorAll('main *, #workspace-canvas *, nav *')]
      .filter((el) => el.childNodes.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))
      .filter((el) => el.offsetParent !== null)
      // 미리보기 종이(.jake)는 LaTeX 판의 pt 크기를 그대로 그려 줄인 그림이라 화면 글자 규칙 밖 (2026-11-30 c2)
      .filter((el) => !el.closest('.jake'))
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 12)
      .filter((el) => !(parseFloat(getComputedStyle(el).fontSize) === 11 && getComputedStyle(el).textTransform === 'uppercase'))
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} "${el.textContent.trim().slice(0, 20)}" ${getComputedStyle(el).fontSize}`),
  );
  check('L4 작업 공간 본문 글자 12px 이상 (11px 는 대문자 라벨만)', tiny.length === 0, tiny.slice(0, 4).join(' | '));
  check('L5 콘솔 오류 없음 · 예상 밖 POST 없음', errors.length === 0 && unexpected === 0, errors[0] ?? '');
  await context.close();
}

/* ══════════ 폰 390 × 844 ══════════ */
console.log('\n\x1b[1m폰 390\x1b[0m');
{
  const closed = await openPage({ width: 390, height: 844, status: { access: 'closed', byok: true } });
  await shot(closed.page, '17-launcher-closed-390');
  const w1 = await closed.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('M1 폰 닫힘 런처: 가로 스크롤 없음', w1 <= 1, `${w1}px`);
  /* 키 안내가 첫 화면 위쪽 절반을 차지하지 않고, 01 의 주 단추(직접 채우기)가 스크롤 없이 보이는가 */
  const first = await closed.page.evaluate(() => {
    const s = document.querySelector('main section').getBoundingClientRect();
    const m = [...document.querySelectorAll('main ol button')].find((b) => /(^|\s)bg-accent(\s|$)/.test(b.className))?.getBoundingClientRect();
    return { notice: Math.round(s.height), manualBottom: m ? Math.round(m.bottom) : -1, vh: window.innerHeight };
  });
  check('M9 폰 닫힘: 키 안내 높이 < 화면의 40% · 01 주 단추가 첫 화면 안', first.notice < first.vh * 0.4 && first.manualBottom > 0 && first.manualBottom < first.vh - 120, JSON.stringify(first));
  await closed.context.close();

  posts = [];
  const { page, context, errors } = await openPage({ width: 390, height: 844 });
  queue.push(R.import);
  await page.setInputFiles('input[name="import-pdf"]', PDF);
  await page.locator(`section[aria-label="${T('ats.title')}"]`).waitFor({ timeout: 20000 });
  await idle(page);
  const top = await page.locator('header').first().innerText();
  check('M2 위 막대: 지금 단계 번호 · [이력서]', /0[1-4]/.test(top) && top.includes(T('resume.title')), top.replace(/\s+/g, ' '));
  await shot(page, '18-import-ats-390');
  await page.getByRole('button', { name: T('resume.show') }).click();
  await page.waitForTimeout(300);
  check('M3 [이력서] → 전체 화면 캔버스 dialog', (await page.locator('#workspace-canvas').getAttribute('role')) === 'dialog');
  await shot(page, '19-canvas-390');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await nextGroup(page).getByRole('button', { name: T('next.tailor') }).click();
  const sheet = page.getByRole('dialog', { name: T('posting.title') });
  await sheet.waitFor();
  await page.waitForTimeout(500); // 올라오는 연출이 끝난 뒤 잽니다
  const box = await sheet.boundingBox();
  check('M4 공고 양식은 아래 시트', !!box && Math.abs(box.y + box.height - 844) <= 2 && box.width >= 388, JSON.stringify(box));
  await sheet.getByRole('tab', { name: T('posting.tab.paste') }).click();
  const sheetSubmit = await inViewport(page, sheet.getByRole('button', { name: T('posting.submit.match') }));
  check('M7 폰 시트(붙여넣기 탭): 실행 단추가 화면 안 (바닥 고정)', sheetSubmit.ok, JSON.stringify(sheetSubmit.box));
  await page.waitForTimeout(300); // 탭 색 전환(transition-colors)이 끝난 뒤 캡처
  await shot(page, '20-posting-sheet-390');
  await sheet.getByRole('button', { name: T('form.close') }).click();
  await page.getByRole('button', { name: T('ws.menu') }).click();
  await page.waitForTimeout(300);
  const newChat = await page.getByRole('dialog', { name: T('ws.rail.label') }).getByRole('button', { name: T('sidebar.newChat') }).boundingBox();
  check('M8 폰 서랍: [새 대화] 가 한 줄 (세로로 깨지지 않음)', !!newChat && newChat.height <= 40 && newChat.width >= 80, JSON.stringify(newChat));
  await shot(page, '21-drawer-390');
  await page.keyboard.press('Escape');
  const w2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check('M5 폰: 가로 스크롤 없음', w2 <= 1, `${w2}px`);
  check('M6 콘솔 오류 없음 · 예상 밖 POST 없음', errors.length === 0 && unexpected === 0, errors[0] ?? '');
  await context.close();
}

await browser.close();
const passed = results.filter((r) => r.pass).length;
console.log(`\n\x1b[1m화면 시험: ${passed}/${results.length} 통과\x1b[0m`);
console.log(`캡처 ${captures.length}장: ${OUT}`);
if (passed !== results.length) {
  results.filter((r) => !r.pass).forEach((r) => console.log(`  x ${r.name} ${r.detail}`));
  process.exitCode = 1;
}
