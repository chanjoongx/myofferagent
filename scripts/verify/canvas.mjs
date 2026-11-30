/**
 * 캔버스 [미리보기] [편집] · 한 장 계측 · 내보내기 메뉴 · 크게 보기 화면 시험 (모델 호출 없음)
 *
 * POST /api/agent 는 네트워크에 나가지 않습니다(flows.mjs 와 같은 방식):
 *  1) 페이지의 fetch 를 감싸 POST 를 node 쪽 모의 응답기로 돌리고,
 *  2) 감싸기를 지나친 POST 는 page.route 가 abort 하고 세어 실패로 칩니다.
 * Overleaf 로 가는 요청은 context.route 로 가로채 본문만 보고 abort 합니다(실제 요청 없음).
 *
 * 쓰기: node scripts/verify/canvas.mjs [base] [캡처 폴더]
 *   base 기본값 http://localhost:8787 (cf:preview). 캡처 폴더를 주지 않으면 OS 임시 폴더에 씁니다.
 */
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url)).split('\\').join('/').replace(/\/+$/, '');

const BASE = process.argv[2] || 'http://localhost:8787';
const OUT = (process.argv[3] || join(tmpdir(), 'moa-verify-canvas')).split('\\').join('/');
mkdirSync(OUT, { recursive: true });

/* ── 문구는 i18n.ts 에서 읽습니다(ko 블록이 먼저, en 은 따로) ── */
const src = readFileSync(`${REPO}/src/lib/i18n.ts`, 'utf8');
const enStart = src.indexOf('\n  en: {');
function dictOf(text) {
  const d = {};
  for (const m of text.matchAll(/^\s*'([^']+)':\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"),?\s*$/gm)) {
    if (!(m[1] in d)) d[m[1]] = (m[2] ?? m[3]).replace(/\\'/g, "'");
  }
  return d;
}
const ko = dictOf(src.slice(0, enStart));
const en = dictOf(src.slice(enStart));
const T = (k, p = {}) => (ko[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(p[n] ?? `{${n}}`));
const E = (k, p = {}) => (en[k] ?? k).replace(/\{(\w+)\}/g, (_, n) => String(p[n] ?? `{${n}}`));

/* ── 결과 ── */
const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(`  ${pass ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m'}  ${name}${detail ? `\x1b[2m: ${detail}\x1b[0m` : ''}`);
};
const captures = [];
async function shot(page, name, opts = {}) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({ path, fullPage: false, ...opts });
  captures.push(path);
}

/* ── 문서 ── */
const base = {
  basics: { name: 'Jamie Park', email: 'jamie.park@example.com', phone: '(206) 555-0142', location: 'Seattle, WA', linkedin: 'linkedin.com/in/jamiepark', github: 'github.com/jamiepark', website: '', summary: '' },
  targetRole: 'Software Engineer',
  skills: { languages: ['TypeScript', 'Python', 'Go', 'SQL'], frameworks: ['React', 'Next.js', 'Node.js'], tools: ['PostgreSQL', 'Docker', 'Git'], other: [] },
};
const WEAK = 'Worked on the billing service.';
/* 11pt 에서 두 줄, 10pt 에서 한 줄이 되도록 길이를 맞춘 불릿(밀도가 줄바꿈을 바꾸는지 보는 데 씀) */
/* 길이가 113 · 120 · 126 · 132 자인 불릿. 한 줄 용량이 그 사이 어디든 적어도 하나는 11pt 에서 두 줄, 10pt 에서 한 줄 */
const WRAPPY = 'Cut API p95 latency 38% by caching hot billing queries in Redis and batching writes across 12 downstream services';
const W2 = 'Shipped a retry queue in Go that recovered 4,100 failed invoices a month and cut manual finance escalations by about 60%';
const W3 = 'Built a React scheduler used by 400 students each term, with conflict detection, waitlist alerts and one-click calendar export';
const W4 = 'Added a query cache and trigram search index that cut course search time from 2.1 seconds to 300 ms in the busiest registration week';
/* 미리보기에 보이는 종이만(자동 밀도의 재기용 사본은 aria-hidden 안에 있음) */
const SHOWN = ':not([aria-hidden="true"] *)';
const ONE = {
  ...base,
  education: [{ id: 'edu1', school: 'University of Washington', degree: 'B.S.', major: 'Computer Science', gpa: '3.8/4.0', location: 'Seattle, WA', startDate: '2022', endDate: 'Jun 2026', highlights: [] }],
  experience: [
    { id: 'exp1', company: 'Northwind Labs', title: 'Software Engineer Intern', location: 'Seattle, WA', startDate: 'Jun 2025', endDate: 'Aug 2025', current: false, bullets: [WEAK, WRAPPY, W2] },
  ],
  projects: [{ id: 'prj1', name: 'Course Planner', role: '', url: 'github.com/jamiepark/planner', tech: ['React', 'TypeScript'], startDate: 'Jan 2025', endDate: 'May 2025', bullets: [W3, W4] }],
};
const bullet = (i, j) =>
  [
    `Designed and shipped feature ${i}.${j} for the payments dashboard, raising weekly active merchants by ${8 + j}%`,
    `Reduced cold start time of service ${i} by ${20 + j}% by trimming dependencies and lazy loading SDKs`,
    `Wrote ${30 + j} integration tests in Go covering refund edge cases that had caused two incidents`,
    `Led a design review with ${3 + j} engineers and documented the migration plan for the ledger tables`,
  ][j % 4];
function longDoc(exps, bulletsEach, projs) {
  return {
    ...base,
    education: [
      { id: 'edu1', school: 'University of Washington', degree: 'B.S.', major: 'Computer Science', gpa: '3.8/4.0', location: 'Seattle, WA', startDate: '2022', endDate: 'Jun 2026', highlights: [] },
      { id: 'edu2', school: 'Bellevue College', degree: 'A.S.', major: 'Computer Science', gpa: '', location: 'Bellevue, WA', startDate: '2020', endDate: 'Jun 2022', highlights: [] },
    ],
    experience: Array.from({ length: exps }, (_, i) => ({
      id: `exp${i + 1}`,
      company: ['Northwind Labs', 'Contoso Pay', 'Fabrikam Cloud', 'Tailspin Data', 'Adatum Health'][i % 5],
      title: ['Software Engineer Intern', 'Backend Engineer Intern', 'Platform Engineering Intern', 'Data Engineering Intern', 'Research Assistant'][i % 5],
      location: 'Seattle, WA',
      startDate: `Jun ${2025 - i}`,
      endDate: `Sep ${2025 - i}`,
      current: false,
      bullets: Array.from({ length: bulletsEach }, (_, j) => bullet(i, j)),
    })),
    projects: Array.from({ length: projs }, (_, i) => ({
      id: `prj${i + 1}`,
      name: ['Course Planner', 'Ledger Lens', 'Transit Ping', 'Recipe Graph'][i % 4],
      role: '',
      url: '',
      tech: ['React', 'TypeScript', 'Postgres'],
      startDate: 'Jan 2025',
      endDate: 'May 2025',
      bullets: Array.from({ length: 3 }, (_, j) => bullet(i + 7, j)),
    })),
  };
}
const TECH14 = ['React', 'TypeScript', 'Node.js', 'Express', 'PostgreSQL', 'Redis', 'Docker', 'Kubernetes', 'GraphQL', 'Apollo', 'Jest', 'Playwright', 'Terraform', 'AWS Lambda'];
const WIDE = { ...ONE, projects: [{ ...ONE.projects[0], tech: TECH14 }] };
const RULES = {
  ...ONE,
  basics: { ...ONE.basics, phone: '', location: '', linkedin: '', github: '' },
  experience: [{ ...ONE.experience[0], bullets: [WEAK, 'I helped my team with various tasks during the internship', WRAPPY] }],
};

/* ── 모의 응답기 ── */
const USAGE = { requests: 1, inputTokens: 2100, cachedInputTokens: 0, outputTokens: 400, reasoningTokens: 100, webSearches: 0 };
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
const suggestions = (mode, section, id, items) => ({
  delay: 40,
  events: [
    { type: 'agent', name: 'Resume Builder' },
    done({ activeAgent: 'Resume Builder', structuredData: [{ type: 'bullet_suggestions', data: { mode, section, id, entryLabel: 'Software Engineer Intern, Northwind Labs', items } }] }),
  ],
});
const R = {
  improve: () =>
    suggestions('improve', 'experience', 'exp1', [
      { original: WEAK, options: [{ text: 'Rebuilt billing retries in Go, cutting failed charges 12%', style: 'impact', why: '결과와 수치를 앞에 둠' }] },
    ]),
  draft: () =>
    suggestions('draft', 'projects', 'prj1', [
      { original: '', options: [{ text: 'Added a query cache that cut course search time from 2.1s to 300ms', style: 'draft', why: '메모의 캐시 이야기' }] },
    ]),
};

/* ── 페이지 준비 ── */
const browser = await chromium.launch();

async function openPage({ width = 1440, height = 900, theme = 'dark', doc = ONE, locale = 'ko', density = null } = {}) {
  const context = await browser.newContext({ locale: locale === 'ko' ? 'ko-KR' : 'en-US', viewport: { width, height }, colorScheme: theme, acceptDownloads: true });
  await context.exposeFunction('__mockAgent', mockAgent);
  await context.addInitScript(
    ({ theme, doc, density }) => {
      try {
        localStorage.setItem('theme', theme);
        // 탭마다 처음 한 번만 심습니다(새로고침해도 사용자가 고친 값이 남게)
        if (window.top === window && !sessionStorage.getItem('__seeded')) {
          sessionStorage.setItem('__seeded', '1');
          if (doc) localStorage.setItem('moa.resume.v1', JSON.stringify(doc));
          else localStorage.removeItem('moa.resume.v1');
          localStorage.removeItem('moa.resume.ai.v1');
          if (density) localStorage.setItem('moa.resume.density.v1', density);
          else localStorage.removeItem('moa.resume.density.v1');
        }
      } catch {}
      if (window.top !== window) return;
      /* PDF: 앱이 만드는 숨은 iframe 의 print() 를 가로채 무엇을 인쇄하려 했는지 남깁니다.
       * 인쇄 창은 띄우지 않고 afterprint 를 보내 앱이 정리하게 합니다 */
      window.__printCalls = [];
      new MutationObserver((records) => {
        for (const r of records)
          for (const n of r.addedNodes) {
            if (!(n instanceof HTMLIFrameElement)) continue;
            n.addEventListener('load', () => {
              const win = n.contentWindow;
              if (!win) return;
              win.print = () => {
                const d = win.document;
                window.__printCalls.push({
                  srcdoc: n.srcdoc,
                  rootClass: d.querySelector('.jake')?.className ?? '',
                  fontsOk: d.fonts.check("10pt 'JakeLM10'") && d.fonts.check("700 24pt 'JakeLM12'"),
                  title: d.title,
                });
                setTimeout(() => win.dispatchEvent(new Event('afterprint')), 50);
              };
            });
          }
      }).observe(document, { childList: true, subtree: true });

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
    { theme, doc, density },
  );
  /* Overleaf: 본문만 보고 끊습니다(실제 요청 없음). 새 탭에서 열리므로 context 에 겁니다 */
  const overleaf = [];
  await context.route('**://www.overleaf.com/**', (route) => {
    overleaf.push({ url: route.request().url(), method: route.request().method(), body: route.request().postData() ?? '' });
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/favicon|404|ERR_FAILED|net::/.test(m.text()) && errors.push(m.text()));
  await page.route('**/api/agent', (route) => {
    if (route.request().method() === 'POST') {
      unexpected++;
      return route.abort();
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ access: 'open', byok: true }) });
  });
  await page.goto(`${BASE}${locale === 'ko' ? '/ko' : ''}/agent`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  return { page, context, errors, overleaf };
}

const canvasOf = (page) => page.locator('#workspace-canvas');
const tabOf = (page, key, dict = T) => canvasOf(page).getByRole('tab', { name: dict(`canvas.tab.${key}`) });
const meter = (page) => canvasOf(page).locator('[data-meter]');
/** 계측이 자리 잡을 때까지(글꼴 로드 · 자동 밀도 결정) */
async function settled(page) {
  await page.waitForFunction(() => {
    const m = document.querySelector('#workspace-canvas [data-meter]');
    return !!m && /%/.test(m.textContent || '');
  }, null, { timeout: 15000 });
  await page.waitForTimeout(400);
}
const paperState = (page) =>
  page.evaluate(() => {
    const paper = document.querySelector('#workspace-canvas [role="tabpanel"] .jake[data-density]');
    const lis = [...(paper?.querySelectorAll('.jake-li') ?? [])];
    return {
      density: paper?.getAttribute('data-density'),
      lines: lis.map((li) => Math.round(li.offsetHeight / parseFloat(getComputedStyle(li).lineHeight))),
      breaks: document.querySelectorAll('#workspace-canvas [data-page-break]').length,
    };
  });
const idle = async (page) => {
  await page.locator('[role="log"] [aria-busy="true"]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.getByRole('button', { name: T('chat.stop') }).waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1100);
};

/* ══════════ A. 한 장 문서: 글꼴 · 계측 · 밀도 · 항목 이동 · 내보내기 (1440 다크) ══════════ */
console.log('\n\x1b[1mA. 한 장 문서 (1440 다크)\x1b[0m');
{
  posts = [];
  const { page, context, errors, overleaf } = await openPage();
  const canvas = canvasOf(page);
  check('A0 내용이 있으면 미리보기 탭으로 열림', (await tabOf(page, 'preview').getAttribute('aria-selected')) === 'true');
  await settled(page);

  // (가) Latin Modern 이 실제로 뜸
  const fonts = await page.evaluate(() => ({
    lm10: document.fonts.check("10pt 'JakeLM10'"),
    lm12: document.fonts.check("700 24pt 'JakeLM12'"),
    caps: document.fonts.check("12pt 'JakeLMCaps'"),
    family: getComputedStyle(document.querySelector('#workspace-canvas .jake-li')).fontFamily,
  }));
  check('(가) 미리보기에 Latin Modern 이 뜸 (document.fonts.check)', fonts.lm10 && fonts.lm12 && fonts.caps && /JakeLM10/.test(fonts.family), JSON.stringify(fonts));

  // (나) 한 장 문서는 1쪽
  const m1 = (await meter(page).innerText()).trim();
  check('(나-1) 한 장 문서: 계측 줄이 1쪽', m1.startsWith(T('canvas.meter.one', { fill: '', size: '' }).split(' · ')[0]) && /%/.test(m1), m1);
  await shot(page, '01-preview-one-1440-dark');

  // (다) 밀도 고르기가 줄바꿈을 바꿈
  const radios = canvas.getByRole('radiogroup', { name: T('canvas.density.label') });
  await radios.getByRole('radio', { name: '11pt' }).click();
  await page.waitForTimeout(500);
  const s11 = await paperState(page);
  await radios.getByRole('radio', { name: '10pt' }).click();
  await page.waitForTimeout(800);
  const s10 = await paperState(page);
  const stored = await page.evaluate(() => localStorage.getItem('moa.resume.density.v1'));
  check('(다-1) 10pt 를 고르면 compact 판 + 줄 수가 바뀜', s11.density === 'normal' && s10.density === 'compact' && JSON.stringify(s11.lines) !== JSON.stringify(s10.lines), `11pt ${s11.lines.join(',')} / 10pt ${s10.lines.join(',')}`);
  check('(다-2) 고른 밀도를 localStorage 에 둠', stored === 'compact', String(stored));
  // 화살표로도 고름(라디오 묶음)
  await radios.getByRole('radio', { name: '10pt' }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(400);
  check('(다-3) 화살표 키로 11pt 로 옮김', (await radios.getByRole('radio', { name: '11pt' }).getAttribute('aria-checked')) === 'true' && (await page.evaluate(() => document.activeElement?.textContent)) === '11pt');
  await page.reload({ waitUntil: 'networkidle' });
  await settled(page);
  check('(다-4) 새로고침해도 고른 밀도 유지', (await radios.getByRole('radio', { name: '11pt' }).getAttribute('aria-checked')) === 'true');
  await radios.getByRole('radio', { name: T('canvas.density.auto') }).click();
  await page.waitForTimeout(400);

  // (라) 종이의 항목 클릭 → 편집 탭의 그 항목에 포커스
  await canvas.locator(`.jake [data-section="experience"][data-id="exp1"]${SHOWN}`).click({ position: { x: 30, y: 10 } });
  await page.waitForTimeout(400);
  const focus = await page.evaluate(() => ({
    tag: document.activeElement?.tagName,
    inEntry: !!document.activeElement?.closest('[data-edit-target="experience:exp1"]'),
    label: document.activeElement?.getAttribute('aria-label'),
  }));
  check('(라-1) 종이 항목 클릭 → 편집 탭 + 그 항목 첫 칸 포커스', (await tabOf(page, 'edit').getAttribute('aria-selected')) === 'true' && focus.inEntry && focus.label === T('resume.field.title'), JSON.stringify(focus));
  await shot(page, '03-edit-1440-dark');
  // 키보드로도: 미리보기로 돌아가 요약 없는 머리(이름 줄)에서 Enter
  await tabOf(page, 'edit').focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  check('(라-2) 탭 목록: 화살표로 미리보기 탭 선택 + 포커스', (await tabOf(page, 'preview').getAttribute('aria-selected')) === 'true' && (await page.evaluate(() => document.activeElement?.getAttribute('role'))) === 'tab');
  await canvas.locator(`.jake [data-section="projects"][data-id="prj1"]${SHOWN}`).focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const focus2 = await page.evaluate(() => !!document.activeElement?.closest('[data-edit-target="projects:prj1"]'));
  check('(라-3) 종이 항목에서 Enter → 그 프로젝트 첫 칸 포커스', focus2);
  await tabOf(page, 'preview').click();
  await page.waitForTimeout(300);

  // 내보내기 메뉴 (키보드)
  const latex = canvas.getByRole('button', { name: 'LaTeX', exact: true });
  await latex.click();
  const firstItemFocused = await page.evaluate(() => document.activeElement?.hasAttribute('data-menu-item') && /\.tex/.test(document.activeElement.textContent));
  check('메뉴: 펼치면 aria-expanded=true, 첫 항목 포커스', (await latex.getAttribute('aria-expanded')) === 'true' && firstItemFocused);
  check('메뉴: Overleaf 항목에 외부 전송 안내가 보임', await canvas.getByText(T('export.overleafDesc')).isVisible());
  await page.keyboard.press('ArrowDown');
  const second = await page.evaluate(() => document.activeElement?.textContent ?? '');
  await page.keyboard.press('ArrowDown');
  const wrapped = await page.evaluate(() => document.activeElement?.textContent ?? '');
  check('메뉴: 화살표로 항목 사이 이동(끝에서 처음으로)', second.includes('Overleaf') && /\.tex/.test(wrapped), `${second.slice(0, 20)} → ${wrapped.slice(0, 20)}`);
  await page.waitForTimeout(350);
  await shot(page, '04-export-menu-1440-dark');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(150);
  check('메뉴: Escape 로 닫히고 단추로 포커스 복귀', (await latex.getAttribute('aria-expanded')) === 'false' && (await latex.evaluate((el) => el === document.activeElement)));
  await latex.click();
  await page.mouse.click(700, 300);
  await page.waitForTimeout(150);
  check('메뉴: 바깥 클릭으로 닫힘', (await latex.getAttribute('aria-expanded')) === 'false');

  // (마) .tex 받기
  await latex.click();
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), canvas.locator('[data-menu-item]', { hasText: T('export.tex') }).click()]);
  const texPath = await dl.path();
  const tex = readFileSync(texPath, 'utf8');
  check('(마) .tex 받기: \\documentclass 를 담은 파일', tex.includes('\\documentclass') && dl.suggestedFilename().endsWith('.tex') && tex.includes('Jamie Park'), dl.suggestedFilename());

  // (바) Overleaf: 새 탭의 POST 를 가로채 본문만 봄
  await latex.click();
  const popupP = context.waitForEvent('page', { timeout: 10000 }).catch(() => null);
  await canvas.locator('[data-menu-item]', { hasText: T('export.overleaf') }).click();
  const popup = await popupP;
  for (let i = 0; i < 30 && overleaf.length === 0; i++) await page.waitForTimeout(100);
  const ol = overleaf[0];
  check('(바) Overleaf: POST 본문에 encoded_snip · engine (요청은 끊음)', !!ol && ol.method === 'POST' && ol.body.includes('encoded_snip=') && ol.body.includes('engine='), ol ? `${ol.url} ${ol.body.length}B` : 'no request');
  await popup?.close().catch(() => {});

  // (사) PDF: print 가로채기 + Jake 판 마크업
  await canvas.getByRole('button', { name: T('export.pdf') }).click();
  await page.waitForFunction(() => window.__printCalls.length > 0, null, { timeout: 15000 }).catch(() => {});
  const pc = await page.evaluate(() => window.__printCalls[0] ?? null);
  check('(사) PDF: 숨은 iframe 의 print() 가 불림 + Jake 판 마크업 + 글꼴을 다 받은 뒤', !!pc && /jake jake--(normal|compact)/.test(pc.rootClass) && pc.srcdoc.includes("font-family:'JakeLM10'") && pc.fontsOk && pc.title.startsWith('Jamie_Park_Resume'), pc ? `${pc.rootClass} fontsOk=${pc.fontsOk} ${pc.title}` : 'no print');
  await page.waitForTimeout(300);
  check('(사-2) 인쇄 뒤 iframe 정리 · PDF 단추 다시 켜짐', (await page.locator('iframe[sandbox]').count()) === 0 && (await canvas.getByRole('button', { name: T('export.pdf') }).isEnabled()));

  // 크게 보기
  const zoomBtn = canvas.getByRole('button', { name: T('canvas.zoom') });
  await zoomBtn.click();
  await page.waitForTimeout(500);
  const dialog = page.getByRole('dialog', { name: T('canvas.zoom.title') });
  const zinfo = await page.evaluate(() => {
    const d = document.querySelector('[role="dialog"][aria-modal="true"]:not(#workspace-canvas)');
    const sheet = d?.querySelector('.canvas-paper');
    return { inside: !!d?.contains(document.activeElement), w: sheet?.getBoundingClientRect().width ?? 0, h: sheet?.getBoundingClientRect().height ?? 0, vh: window.innerHeight };
  });
  check('크게 보기: 이름 있는 dialog, 포커스 안으로, 화면 맞춤은 한 쪽이 화면 높이 안', (await dialog.getAttribute('aria-modal')) === 'true' && zinfo.inside && zinfo.h <= zinfo.vh && zinfo.h > zinfo.vh * 0.6, JSON.stringify(zinfo));
  await shot(page, '05-zoom-1440-dark');
  await dialog.getByRole('radio', { name: '100%' }).click();
  await page.waitForTimeout(300);
  const w100 = await page.evaluate(() => document.querySelector('[role="dialog"][aria-modal="true"]:not(#workspace-canvas) .canvas-paper')?.getBoundingClientRect().width ?? 0);
  check('크게 보기: 100% 는 실제 크기(816px)', Math.abs(w100 - 816) < 1, `${w100}`);
  let escaped = false;
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    if (!(await page.evaluate(() => !!document.querySelector('[role="dialog"][aria-modal="true"]:not(#workspace-canvas)')?.contains(document.activeElement)))) {
      escaped = true;
      break;
    }
  }
  check('크게 보기: Tab 포커스 트랩', !escaped);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('크게 보기: Escape 로 닫히고 확대 단추로 포커스 복귀', (await dialog.count()) === 0 && (await zoomBtn.evaluate((el) => el === document.activeElement)));

  check('A POST 없음 (모델 호출 없음)', posts.length === 0 && unexpected === 0, `posts=${posts.length} unexpected=${unexpected}`);
  check('A 콘솔 오류 없음', errors.length === 0, errors.slice(0, 2).join(' | '));
  await context.close();
}

/* ══════════ B. 넘치는 문서: 자동 → 10pt, 더 넘치면 2쪽 ══════════ */
console.log('\n\x1b[1mB. 넘치는 문서\x1b[0m');
{
  // 11pt 로는 넘치고 10pt 로는 들어가는 문서를 찾습니다(불릿 수를 늘려 가며)
  let found = null;
  for (const [exps, each, projs] of [[3, 5, 2], [3, 6, 2], [4, 5, 2], [4, 5, 3], [4, 6, 2]]) {
    const { page, context } = await openPage({ doc: longDoc(exps, each, projs) });
    await settled(page);
    const st = await paperState(page);
    const text = (await meter(page).innerText()).trim();
    await context.close();
    if (st.density === 'compact' && st.breaks === 0) {
      found = { exps, each, projs, text };
      break;
    }
  }
  check('(나-2) 자동: 11pt 로 넘치는 문서는 10pt 로 내려가 1쪽', !!found && found.text.includes('10pt') && found.text.startsWith('1'), found ? `${found.exps}x${found.each}+${found.projs} ${found.text}` : 'no doc found');

  const { page, context, errors } = await openPage({ doc: longDoc(5, 6, 4) });
  await settled(page);
  const st = await paperState(page);
  const text = (await meter(page).innerText()).trim();
  const trim = await canvasOf(page).getByText(T('canvas.trim')).isVisible().catch(() => false);
  check('(나-3) 10pt 로도 넘치면 "N쪽 · 1쪽을 X% 넘음" + 쪽 경계선 + 줄이라는 안내', st.density === 'compact' && st.breaks >= 1 && /쪽을 \d+% 넘음/.test(text) && trim, `${text} breaks=${st.breaks}`);
  await shot(page, '02-preview-over-1440-dark');
  // 넘친 부분이 경계선 아래로 보이는지: 종이 높이가 두 쪽
  const h = await page.evaluate(() => {
    const s = document.querySelector('#workspace-canvas .canvas-paper');
    return s ? s.getBoundingClientRect().height / s.getBoundingClientRect().width : 0;
  });
  check('(나-4) 넘친 부분이 경계선 아래로 이어서 보임 (종이 높이가 두 쪽)', h > (11 / 8.5) * 1.9, h.toFixed(2));
  check('B 콘솔 오류 없음', errors.length === 0, errors[0] ?? '');
  await context.close();
}

/* ══════════ C. 폭을 넘는 줄 경고 ══════════ */
console.log('\n\x1b[1mC. 폭을 넘는 줄\x1b[0m');
{
  const { page, context, errors } = await openPage({ doc: WIDE });
  await settled(page);
  const warn = canvasOf(page).locator('[data-wide-warning]');
  check('(차-1) 기술 14개 프로젝트: 폭을 넘는 줄 경고가 뜸', (await warn.isVisible().catch(() => false)) && (await warn.innerText()).includes(T('canvas.wide')));
  await shot(page, '11-wide-warning-1440-dark');
  await warn.getByRole('button', { name: T('canvas.wideFix') }).click();
  await page.waitForTimeout(400);
  const inProject = await page.evaluate(() => !!document.activeElement?.closest('[data-edit-target="projects:prj1"]'));
  check('(차-2) 경고의 [고치러 가기] → 편집 탭의 그 프로젝트', (await tabOf(page, 'edit').getAttribute('aria-selected')) === 'true' && inProject);
  await canvasOf(page).getByLabel(T('resume.field.tech'), { exact: true }).fill('React, TypeScript');
  await page.waitForTimeout(600);
  await tabOf(page, 'preview').click();
  await page.waitForTimeout(800);
  check('(차-3) 기술을 줄이면 경고가 사라짐', (await warn.count()) === 0);
  check('C 콘솔 오류 없음', errors.length === 0, errors[0] ?? '');
  await context.close();
}

/* ══════════ D. 항목의 AI 단추 (모의 SSE) ══════════ */
console.log('\n\x1b[1mD. 항목 AI 단추\x1b[0m');
{
  posts = [];
  const { page, context, errors } = await openPage();
  const canvas = canvasOf(page);
  await tabOf(page, 'edit').click();
  const exp = canvas.locator('[data-edit-target="experience:exp1"]');
  queue.push(R.improve);
  await exp.getByRole('button', { name: T('resume.ai.improve') }).click();
  const card = page.locator(`section[aria-label="${T('card.bullets')}"]`);
  await card.first().waitFor({ timeout: 10000 });
  await idle(page);
  const p1 = posts[0];
  check('(아-1) [다듬기] → task improve_bullets 를 실은 POST (가로챔) + 불릿 대안 카드', p1?.task?.kind === 'improve_bullets' && p1.task.section === 'experience' && p1.task.id === 'exp1' && (await card.count()) === 1, JSON.stringify(p1?.task));

  const prj = canvas.locator('[data-edit-target="projects:prj1"]');
  const draftBtn = prj.getByRole('button', { name: T('resume.ai.draft') });
  await draftBtn.click();
  await page.waitForTimeout(200);
  check('(아-2) [초안 쓰기] → 메모 칸이 열리고 포커스 (aria-expanded)', (await draftBtn.getAttribute('aria-expanded')) === 'true' && (await prj.locator('textarea[name="draft-notes"]').getAttribute('maxlength')) === '4000' && (await page.evaluate(() => document.activeElement?.getAttribute('name'))) === 'draft-notes');
  const get = prj.getByRole('button', { name: T('resume.ai.getDraft') });
  check('(아-3) 메모가 비면 [초안 받기] 꺼짐', await get.isDisabled());
  await prj.locator('textarea[name="draft-notes"]').fill('수강 신청 검색이 느려서 캐시를 넣음. 2초 걸리던 게 0.3초');
  await shot(page, '12-draft-notes-1440-dark');
  queue.push(R.draft);
  await get.click();
  await page.locator(`section[aria-label="${T('card.bullets')}"]`).nth(1).waitFor({ timeout: 10000 });
  await idle(page);
  const p2 = posts[1];
  check('(아-4) [초안 받기] → task draft_bullets(notes) POST + 카드', p2?.task?.kind === 'draft_bullets' && p2.task.id === 'prj1' && p2.task.notes.includes('캐시'), JSON.stringify(p2?.task));
  check('(아-5) 보낸 뒤 메모 칸이 닫힘', (await prj.locator('textarea[name="draft-notes"]').count()) === 0);
  check('D 예상 밖 POST 없음 · 콘솔 오류 없음', unexpected === 0 && errors.length === 0, `unexpected=${unexpected} ${errors[0] ?? ''}`);
  await context.close();

  // 잠겨 있으면 꺼지고 까닭이 보임
  const locked = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 } });
  await locked.addInitScript((doc) => {
    if (!sessionStorage.getItem('__seeded')) {
      sessionStorage.setItem('__seeded', '1');
      localStorage.setItem('moa.resume.v1', JSON.stringify(doc));
    }
  }, ONE);
  const lp = await locked.newPage();
  await lp.route('**/api/agent', (route) => (route.request().method() === 'POST' ? (unexpected++, route.abort()) : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ access: 'closed', byok: true }) })));
  await lp.goto(`${BASE}/ko/agent`, { waitUntil: 'networkidle' });
  await lp.waitForTimeout(500);
  await canvasOf(lp).getByRole('tab', { name: T('canvas.tab.edit') }).click();
  const lexp = canvasOf(lp).locator('[data-edit-target="experience:exp1"]');
  const lbtn = lexp.getByRole('button', { name: T('resume.ai.improve') });
  check('(아-6) AI 잠김: 단추 꺼짐 + title + 보이는 까닭', (await lbtn.isDisabled()) && (await lbtn.getAttribute('title')) === T('launch.locked') && (await lexp.getByText(T('launch.locked')).first().isVisible()));
  await locked.close();
}

/* ══════════ E. 규칙 점검 문구 ko · en ══════════ */
console.log('\n\x1b[1mE. 규칙 점검 문구\x1b[0m');
for (const locale of ['ko', 'en']) {
  const D = locale === 'ko' ? T : E;
  const { page, context, errors } = await openPage({ doc: RULES, locale });
  await canvasOf(page).getByRole('tab', { name: D('canvas.tab.edit') }).click();
  const rc = canvasOf(page).locator('[data-rule-check]');
  await rc.locator('summary').click();
  await page.waitForTimeout(200);
  const text = await rc.innerText();
  const ok =
    locale === 'ko'
      ? text.includes(T('ats.rules.suggestions')) && text.includes('전화번호 또는 거주 지역') && text.includes('1인칭 대명사') && text.includes(T('ats.rules.weak')) && text.includes(WEAK)
      : text.includes(E('ats.rules.suggestions')) && text.includes('Add a phone number') && text.includes('first-person pronouns') && text.includes(E('ats.rules.weak')) && !/[가-힣]/.test(text);
  check(`(자) 규칙 점검 문구가 ${locale} 로 나옴`, ok, text.replace(/\s+/g, ' ').slice(0, 160));
  if (locale === 'ko') await shot(page, '13-rule-check-1440-dark');
  check(`E ${locale} 콘솔 오류 없음`, errors.length === 0, errors[0] ?? '');
  await context.close();
}

/* ══════════ F. 캡처: 라이트 · 1920 · 1280 · 폰 ══════════ */
console.log('\n\x1b[1mF. 캡처\x1b[0m');
{
  const light = await openPage({ theme: 'light' });
  await settled(light.page);
  await shot(light.page, '06-preview-1440-light');
  // 종이 안 대비(검정 글자 · 흰 바탕)
  const ratio = await light.page.evaluate(() => {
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
    const li = document.querySelector('#workspace-canvas .jake-li');
    const paper = document.querySelector('#workspace-canvas .jake');
    const [a, b] = [lum(rgb(getComputedStyle(li).color)), lum(rgb(getComputedStyle(paper).backgroundColor))];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  check('F1 라이트: 종이 글자 대비 (검정 · 흰 바탕)', ratio >= 20, ratio.toFixed(1));
  await light.context.close();

  for (const [w, name, want] of [[1920, '07-preview-1920-dark', 640], [1280, '08-preview-1280-dark', 440], [1440, null, 540]]) {
    const p = await openPage({ width: w, height: w === 1920 ? 1080 : 800 });
    await settled(p.page);
    if (name) await shot(p.page, name);
    const geo = await p.page.evaluate(() => ({
      main: document.querySelector('main')?.getBoundingClientRect().width ?? 0,
      canvas: document.getElementById('workspace-canvas')?.getBoundingClientRect().width ?? 0,
      scroll: document.documentElement.scrollWidth - window.innerWidth,
    }));
    check(`F ${w}: 가운데 열 ${Math.round(geo.main)}px · 캔버스 ${Math.round(geo.canvas)}px · 가로 스크롤 없음`, geo.scroll <= 1 && geo.main >= 600 && Math.round(geo.canvas) === want, JSON.stringify(geo));
    await p.context.close();
  }

  // 폰: 캔버스 dialog 의 미리보기 · 편집, 크게 보기 위에서 Escape 는 크게 보기만 닫음
  const m = await openPage({ width: 390, height: 844 });
  await m.page.getByRole('button', { name: T('resume.show') }).click();
  await m.page.waitForTimeout(400);
  await settled(m.page);
  await shot(m.page, '09-phone-canvas-preview-390');
  const pg = await m.page.evaluate(() => ({ scroll: document.documentElement.scrollWidth - window.innerWidth, paperW: document.querySelector('#workspace-canvas .canvas-paper')?.getBoundingClientRect().width ?? 0 }));
  check('F2 폰 캔버스 미리보기: 종이가 화면 폭 안, 가로 스크롤 없음', pg.scroll <= 1 && pg.paperW > 300 && pg.paperW <= 390, JSON.stringify(pg));
  const rows = await m.page.evaluate(() => {
    const btns = [...document.querySelectorAll('#workspace-canvas [data-export-bar] > div:first-child > button, #workspace-canvas [data-export-bar] > div:first-child > div > button')];
    return new Set(btns.map((b) => Math.round(b.getBoundingClientRect().top))).size;
  });
  check('F2b 폰: 내보내기 단추 셋이 한 줄', rows === 1, String(rows));
  await canvasOf(m.page).getByRole('button', { name: T('canvas.zoom') }).click();
  await m.page.waitForTimeout(400);
  const zw = await m.page.evaluate(() => document.querySelector('[role="dialog"][aria-modal="true"]:not(#workspace-canvas) .canvas-paper')?.getBoundingClientRect().width ?? 0);
  await shot(m.page, '14-phone-zoom-390');
  const zoomDialog = m.page.getByRole('dialog', { name: T('canvas.zoom.title') });
  await zoomDialog.getByRole('radio', { name: '100%' }).click();
  await m.page.waitForTimeout(300);
  const sc = await m.page.evaluate(() => {
    const body = document.querySelector('[role="dialog"][aria-modal="true"]:not(#workspace-canvas) .canvas-paper')?.closest('.overflow-auto');
    return body ? body.scrollWidth - body.clientWidth : -1;
  });
  check('F3 폰 크게 보기: 너비 맞춤이 기본, 100% 는 가로 스크롤', zw > 340 && zw <= 390 && sc > 300, `fitW=${Math.round(zw)} scroll=${sc}`);
  await m.page.keyboard.press('Escape');
  await m.page.waitForTimeout(300);
  const after = await m.page.evaluate(() => ({ canvasModal: document.getElementById('workspace-canvas')?.getAttribute('aria-modal'), overflow: document.body.style.overflow }));
  check('F4 폰: Escape 는 크게 보기만 닫고 캔버스 dialog 는 남음', (await zoomDialog.count()) === 0 && after.canvasModal === 'true' && after.overflow === 'hidden', JSON.stringify(after));
  await canvasOf(m.page).getByRole('tab', { name: T('canvas.tab.edit') }).click();
  await m.page.waitForTimeout(300);
  await shot(m.page, '10-phone-canvas-edit-390');
  // 폰에서 항목 작업을 보내면 캔버스가 닫힘
  posts = [];
  queue.push(R.improve);
  await canvasOf(m.page).locator('[data-edit-target="experience:exp1"]').getByRole('button', { name: T('resume.ai.improve') }).click();
  await m.page.waitForTimeout(500);
  check('F5 폰: [다듬기] 를 보내면 캔버스 dialog 가 닫혀 진행 목록이 보임', (await canvasOf(m.page).getAttribute('aria-modal')) === null && posts.length === 1);
  await idle(m.page);
  check('F 콘솔 오류 없음 · 예상 밖 POST 없음', m.errors.length === 0 && unexpected === 0, `${m.errors[0] ?? ''} unexpected=${unexpected}`);
  await m.context.close();
}

await browser.close();
const passed = results.filter((r) => r.pass).length;
console.log(`\n\x1b[1m캔버스 시험: ${passed}/${results.length} 통과\x1b[0m`);
console.log(`캡처 ${captures.length}장: ${OUT}`);
if (passed !== results.length) {
  results.filter((r) => !r.pass).forEach((r) => console.log(`  x ${r.name} ${r.detail}`));
  process.exitCode = 1;
}
