/**
 * 이번 라운드에서 고친 것들의 실제 브라우저 검증
 *  - 핀치 줌 허용 (WCAG 1.4.4)
 *  - 첫 페인트 전 테마/언어 확정 (하이드레이션 깜빡임)
 *  - placeholder 대비 4.5:1
 *  - 모바일 이력서 패널의 모달 시맨틱 (dialog / 포커스 트랩 / Escape / 포커스 복귀)
 *  - 데스크톱에서는 모달이 **아니어야** 함
 *  - app-shell 레이아웃 (레일 · 본문 · 캔버스가 가로로 나란히)
 *  - 작업 공간의 양식 · 폰 서랍도 대화 상자 시맨틱 (dialog / 이름 / 포커스 트랩 / Escape / 포커스 복귀)
 *  - 캔버스 (2026-11-30): [미리보기] [편집] 탭 (tablist · 화살표 · 패널 연결), 글자 크기 radiogroup,
 *    내보내기 메뉴 (aria-expanded · 첫 항목 포커스 · Escape 복귀), 크게 보기 dialog, 두 테마의 대비
 *    (계측 줄 · 라디오 · 탭 · 메뉴 설명 글 · 종이 안 글자)
 */
import { chromium } from 'playwright';

const BASE = process.argv[2] || 'http://localhost:8787';
const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass, detail });
  console.log(
    `  ${pass ? '\x1b[32mPASS\x1b[0m' : '\x1b[31mFAIL\x1b[0m'}  ${name}${detail ? `\x1b[2m — ${detail}\x1b[0m` : ''}`,
  );
};

/* WCAG 상대 휘도 대비 */
function contrast(rgb1, rgb2) {
  const lum = ([r, g, b]) => {
    const f = (c) => {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const [a, b] = [lum(rgb1), lum(rgb2)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
const parseRgb = (s) => (s.match(/\d+(\.\d+)?/g) || []).slice(0, 3).map(Number);

const browser = await chromium.launch();

/* ════════ 1. 뷰포트 메타 — 줌 차단 해제 ════════ */
{
  const page = await browser.newPage({ locale: 'ko-KR' });
  await page.goto(`${BASE}/ko/agent`, { waitUntil: 'domcontentloaded' });
  const vp = await page.getAttribute('meta[name="viewport"]', 'content');
  check(
    '핀치 줌 허용 (user-scalable=no / maximum-scale 없음)',
    !/user-scalable\s*=\s*no/i.test(vp || '') && !/maximum-scale/i.test(vp || ''),
    vp,
  );
  await page.close();
}

/* ════════ 2. 첫 페인트 전 테마 확정 ════════
   Next의 JS 번들을 **전부 차단**하고 로드합니다.
   React가 아예 없으므로, html에 클래스를 붙일 수 있는 것은
   <head>의 인라인 스크립트뿐입니다. 이게 되면 깜빡임이 없다는 증명입니다. */
{
  const page = await browser.newPage({ locale: 'ko-KR' });
  await page.route('**/_next/static/**/*.js', (r) => r.abort());
  await page.addInitScript(() => {
    localStorage.setItem('theme', 'light');
  });
  await page.goto(`${BASE}/ko/agent`, { waitUntil: 'domcontentloaded' });
  const state = await page.evaluate(() => ({
    cls: document.documentElement.className,
    scheme: document.documentElement.style.colorScheme,
    lang: document.documentElement.lang,
  }));
  check(
    'JS 번들 없이도 라이트 테마 적용 (인라인 스크립트가 페인트 전 처리)',
    state.cls.includes('light') && !state.cls.includes('dark'),
    `class="${state.cls}" colorScheme=${state.scheme}`,
  );
  // 서버 HTML 은 루트 레이아웃 하나라 lang="en" 입니다. /ko 주소를 보고 ko 로 바꾸는 것은 인라인 스크립트뿐입니다
  check('JS 번들 없이도 주소의 언어 적용 (/ko → lang=ko)', state.lang === 'ko', `lang=${state.lang}`);
  await page.close();
}

/* ════════ 3. 하이드레이션 오류 없음 ════════ */
{
  const page = await browser.newPage({ locale: 'ko-KR' });
  const errs = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errs.push(m.text());
  });
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.addInitScript(() => localStorage.setItem('theme', 'light'));
  await page.goto(`${BASE}/ko/agent`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const hydration = errs.filter((e) =>
    /hydrat|did not match|Text content does not match|server rendered HTML/i.test(e),
  );
  check('하이드레이션 불일치 없음', hydration.length === 0, hydration[0]?.slice(0, 160) || '');

  const csp = errs.filter((e) => /Content Security Policy/i.test(e));
  check('CSP 위반 없음', csp.length === 0, csp[0]?.slice(0, 160) || '');
  await page.close();
}

/* ════════ 4. placeholder 대비 ════════ */
{
  const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: 1280, height: 900 } });
  await page.goto(`${BASE}/ko/agent`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  for (const theme of ['dark', 'light']) {
    await page.evaluate((t) => {
      const d = document.documentElement;
      d.classList.remove('light', 'dark');
      d.classList.add(t);
    }, theme);
    await page.waitForTimeout(200);

    const measured = await page.evaluate(() => {
      /* 이 앱의 색은 oklch()로 계산되어 나옵니다. 직접 파싱하면 안 되고
       * (숫자를 RGB로 오해합니다) 브라우저가 실제로 칠하는 sRGB 값을 봐야 합니다.
       * 1×1 캔버스에 칠하고 픽셀을 읽으면 그게 화면에 나가는 바로 그 값입니다. */
      const cv = document.createElement('canvas');
      cv.width = cv.height = 1;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      const toRgb = (css) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = '#000';
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const d = ctx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2]];
      };

      const el = document.querySelector('aside[aria-label="이력서"] input[placeholder]');
      if (!el) return null;
      const phCss = getComputedStyle(el, '::placeholder').color;
      // 실제 뒤 배경을 찾습니다 (투명한 조상은 건너뜁니다)
      let node = el, bgCss = 'rgba(0, 0, 0, 0)';
      while (node) {
        const c = getComputedStyle(node).backgroundColor;
        if (c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c)) { bgCss = c; break; }
        node = node.parentElement;
      }
      return { ph: toRgb(phCss), bg: toRgb(bgCss), phCss, bgCss };
    });

    if (!measured) { check(`placeholder 대비 (${theme})`, false, '입력 필드를 찾지 못함'); continue; }
    const ratio = contrast(measured.ph, measured.bg);
    check(
      `placeholder 대비 ≥ 4.5:1 (${theme})`,
      ratio >= 4.5,
      `${ratio.toFixed(2)}:1  ${measured.phCss} on ${measured.bgCss}`,
    );
  }
  await page.close();
}

/* ════════ 5. 데스크톱: 모달이 아니어야 함 + 레이아웃 ════════ */
{
  const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: 1280, height: 900 } });
  await page.goto(`${BASE}/ko/agent`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  const aside = page.locator('aside[aria-label="이력서"]');
  check('데스크톱: 이력서 패널이 dialog가 아님', (await aside.getAttribute('role')) === null);
  check('데스크톱: aria-modal 없음', (await aside.getAttribute('aria-modal')) === null);

  /* app-shell: 사이드바와 채팅이 가로로 나란히 (세로로 쌓이면 회귀) */
  const geo = await page.evaluate(() => {
    const nav = document.querySelector('aside, nav');
    const asideEl = document.querySelector('aside[aria-label="이력서"]');
    const main = document.querySelector('main') || asideEl?.previousElementSibling;
    return {
      panel: asideEl?.getBoundingClientRect().toJSON(),
      main: main?.getBoundingClientRect().toJSON(),
      docScrollW: document.documentElement.scrollWidth,
      winW: window.innerWidth,
    };
  });
  check(
    '데스크톱: 이력서 패널이 본문 오른쪽에 나란히',
    !!geo.panel && !!geo.main && geo.panel.left >= geo.main.right - 2,
    geo.panel ? `panel.left=${Math.round(geo.panel.left)} main.right=${Math.round(geo.main.right)}` : '',
  );
  check('가로 스크롤 없음', geo.docScrollW <= geo.winW + 1, `${geo.docScrollW} vs ${geo.winW}`);

  /* 진행 레일은 본문 왼쪽 열 (예전 에이전트 사이드바 자리) */
  const rail = await page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="진행 단계"]');
    const main = document.querySelector('main');
    const box = nav?.parentElement?.getBoundingClientRect();
    return box && main ? { right: box.right, mainLeft: main.getBoundingClientRect().left, stages: nav.querySelectorAll('ol > li').length } : null;
  });
  check(
    '데스크톱: 진행 레일 4단계가 본문 왼쪽에 나란히',
    !!rail && rail.stages === 4 && rail.right <= rail.mainLeft + 2,
    rail ? `rail.right=${Math.round(rail.right)} main.left=${Math.round(rail.mainLeft)} stages=${rail.stages}` : '레일 없음',
  );
  await page.close();
}

/* ════════ 6. 모바일: 진짜 모달 ════════ */
{
  const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: 390, height: 844 } });
  await page.goto(`${BASE}/ko/agent`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);

  const toggle = page.locator('button[aria-label="이력서 보기"]');
  check('모바일: 이력서 토글 버튼 존재', (await toggle.count()) > 0);

  if ((await toggle.count()) > 0) {
    await toggle.first().click();
    await page.waitForTimeout(400);

    const aside = page.locator('aside[aria-label="이력서"]');
    check('모바일: role="dialog"', (await aside.getAttribute('role')) === 'dialog');
    check('모바일: aria-modal="true"', (await aside.getAttribute('aria-modal')) === 'true');

    const focusInside = await page.evaluate(() => {
      const panel = document.querySelector('aside[aria-label="이력서"]');
      return !!panel && panel.contains(document.activeElement);
    });
    check('모바일: 열릴 때 포커스가 패널 안으로 이동', focusInside);

    const locked = await page.evaluate(() => document.body.style.overflow);
    check('모바일: 배경 스크롤 잠금', locked === 'hidden', `overflow=${locked}`);

    /* 포커스 트랩 — Tab을 많이 눌러도 패널 밖으로 못 나감 */
    let escaped = false;
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => {
        const panel = document.querySelector('aside[aria-label="이력서"]');
        return !!panel && panel.contains(document.activeElement);
      });
      if (!inside) { escaped = true; break; }
    }
    check('모바일: Tab 포커스 트랩 (40회 순회)', !escaped);

    /* 입력 필드 안에서 Escape → 패널은 닫히지 않고 블러만 */
    await page.locator('aside[aria-label="이력서"] input').first().focus();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    check(
      '모바일: 입력 중 Escape는 블러만 (패널 유지)',
      (await aside.getAttribute('aria-modal')) === 'true',
    );

    /* 패널 본체에서 Escape → 닫힘 + 포커스 복귀 */
    await page.locator('aside[aria-label="이력서"]').first().click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);

    const closed = await page.evaluate(() => {
      const panel = document.querySelector('aside[aria-label="이력서"]');
      return {
        modal: panel?.getAttribute('aria-modal'),
        overflow: document.body.style.overflow,
        activeLabel: document.activeElement?.getAttribute('aria-label'),
      };
    });
    check('모바일: Escape로 닫힘', closed.modal === null, `aria-modal=${closed.modal}`);
    check('모바일: 스크롤 잠금 해제', closed.overflow !== 'hidden', `overflow=${closed.overflow}`);
    check(
      '모바일: 닫은 뒤 포커스가 토글 버튼으로 복귀',
      closed.activeLabel === '이력서 보기',
      `activeElement aria-label=${closed.activeLabel}`,
    );
  }
  await page.close();
}

/* ════════ 7. 작업 공간 대화 상자: 검색 양식 (데스크톱 패널 · 폰 시트) · 폰 레일 서랍 ════════
   양식은 데스크톱에서도 입력창 위에 뜨는 대화 상자라 포커스를 가둡니다. 열기만 하고 보내지 않으므로
   모델 호출은 없지만, 실수로 보내도 과금이 나가지 않게 POST 는 막아 둡니다. */
/* POST 는 막고(과금 방지) 상태 조회는 열린 것으로 답합니다. 프로덕션은 운영자 키가 닫혀 있어 그대로 두면
 * AI 가 필요한 단추(검색 조건 고르기 등)가 잠겨, 양식 점검이 서버의 접근 상태에 따라 갈립니다. */
function mockAgent(page) {
  return page.route('**/api/agent', (r) =>
    r.request().method() === 'POST'
      ? r.abort()
      : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ access: 'open', byok: true }) }),
  );
}
async function dialogChecks(page, label) {
  const opener = page.locator('main').getByRole('button', { name: '검색 조건 고르기' });
  await opener.click();
  await page.waitForTimeout(300);
  const dialog = page.getByRole('dialog', { name: '공고 찾기' });
  const shown = await dialog.isVisible().catch(() => false);
  const modal = await dialog.getAttribute('aria-modal').catch(() => null);
  check(`${label}: 검색 양식이 이름 있는 dialog (aria-modal)`, shown && modal === 'true', `shown=${shown} aria-modal=${modal}`);

  let escaped = false;
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => !!document.querySelector('[role="dialog"]')?.contains(document.activeElement));
    if (!inside) { escaped = true; break; }
  }
  check(`${label}: 양식 Tab 포커스 트랩 (30회 순회)`, !escaped);

  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    open: !!document.querySelector('[role="dialog"]'),
    overflow: document.body.style.overflow,
  }));
  const back = await opener.evaluate((el) => el === document.activeElement);
  check(
    `${label}: Escape 로 닫히고 연 버튼으로 포커스 복귀`,
    !after.open && back && after.overflow !== 'hidden',
    `open=${after.open} back=${back} overflow=${after.overflow}`,
  );
}

for (const vp of [
  { label: '데스크톱', width: 1280, height: 900 },
  { label: '모바일', width: 390, height: 844 },
]) {
  const page = await browser.newPage({ locale: 'ko-KR', viewport: { width: vp.width, height: vp.height } });
  await mockAgent(page);
  await page.goto(`${BASE}/ko/agent`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await dialogChecks(page, vp.label);

  if (vp.label === '모바일') {
    /* 폰은 레일이 위 막대의 메뉴 서랍으로 들어갑니다 */
    const menu = page.locator('button[aria-label="메뉴"]');
    await menu.click();
    await page.waitForTimeout(300);
    const drawer = page.getByRole('dialog', { name: '진행 단계' });
    const stages = await drawer.locator('ol > li').count();
    const locked = await page.evaluate(() => document.body.style.overflow);
    check('모바일: 메뉴 서랍이 dialog, 4단계, 배경 스크롤 잠금', stages === 4 && locked === 'hidden', `stages=${stages} overflow=${locked}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const closedBack = await menu.evaluate((el) => el === document.activeElement);
    check('모바일: 서랍 Escape 로 닫히고 메뉴 버튼으로 복귀', (await drawer.count()) === 0 && closedBack, `back=${closedBack}`);
  }
  await page.close();
}

/* ════════ 8. 캔버스: [미리보기] [편집] 탭 · 글자 크기 라디오 · 내보내기 메뉴 · 크게 보기 ════════
   한 장짜리 이력서를 심어 두고 엽니다(내용이 있으면 미리보기 탭으로 열림). 대비는 두 테마 모두,
   반투명 배경은 조상의 배경 위에 겹쳐 칠한 실제 픽셀로 잽니다. POST 는 막습니다(모델 호출 없음). */
const SEED = {
  basics: { name: 'Jamie Park', email: 'jamie.park@example.com', phone: '(206) 555-0142', location: 'Seattle, WA', linkedin: '', github: '', website: '', summary: '' },
  targetRole: 'Software Engineer',
  education: [{ id: 'edu1', school: 'University of Washington', degree: 'B.S.', major: 'Computer Science', gpa: '', location: 'Seattle, WA', startDate: '2022', endDate: 'Jun 2026', highlights: [] }],
  experience: [{ id: 'exp1', company: 'Northwind Labs', title: 'Software Engineer Intern', location: 'Seattle, WA', startDate: 'Jun 2025', endDate: 'Aug 2025', current: false, bullets: ['Cut API p95 latency 38% by caching hot billing queries in Redis'] }],
  projects: [],
  skills: { languages: ['TypeScript', 'Go'], frameworks: ['React'], tools: ['Docker'], other: [] },
};

/** 글자색과 그 뒤의 실제 배경(반투명 조상까지 겹쳐 칠함)의 대비. 1×1 캔버스에 칠한 sRGB 픽셀로 잽니다 */
const textContrast = (page, selector) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const alphaOf = (css) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data[3];
    };
    const layers = [];
    for (let n = el; n; n = n.parentElement) {
      const c = getComputedStyle(n).backgroundColor;
      const a = alphaOf(c);
      if (a > 0) layers.unshift(c);
      if (a === 255) break;
    }
    const paint = (list) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 1, 1);
      for (const c of list) {
        ctx.fillStyle = '#000';
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, 1, 1);
      }
      const d = ctx.getImageData(0, 0, 1, 1).data;
      return [d[0], d[1], d[2]];
    };
    const fg = getComputedStyle(el).color;
    return { bg: paint(layers), fg: paint([...layers, fg]), css: `${fg} on ${layers.at(-1) ?? 'none'}` };
  }, selector);

/** 펼친 LaTeX 메뉴의 설명 글 둘: 포커스된 첫 항목(회색) · 외부 전송 안내(주황) */
async function menuDescContrast(page, theme) {
  for (const [label, sel] of [
    ['.tex 설명 (포커스된 항목)', '#workspace-canvas li:first-child > [data-menu-item] span span:last-child'],
    ['Overleaf 외부 전송 안내', '#workspace-canvas li:last-child > [data-menu-item] span span:last-child'],
  ]) {
    const m = await textContrast(page, sel);
    const ratio = m ? contrast(m.fg, m.bg) : 0;
    check(`내보내기 메뉴 대비 ≥ 4.5:1 (${theme}): ${label}`, ratio >= 4.5, m ? `${ratio.toFixed(2)}:1  ${m.css}` : '못 찾음');
  }
}

for (const theme of ['dark', 'light']) {
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 }, colorScheme: theme });
  await ctx.addInitScript(
    ({ theme, doc }) => {
      try {
        localStorage.setItem('theme', theme);
        if (!sessionStorage.getItem('__seeded')) {
          sessionStorage.setItem('__seeded', '1');
          localStorage.setItem('moa.resume.v1', JSON.stringify(doc));
          localStorage.removeItem('moa.resume.density.v1');
        }
      } catch {}
    },
    { theme, doc: SEED },
  );
  const page = await ctx.newPage();
  await mockAgent(page);
  await page.goto(`${BASE}/ko/agent`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => /%/.test(document.querySelector('#workspace-canvas [data-meter]')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
  const canvas = page.locator('#workspace-canvas');

  /* 대비: 계측 줄 · 고른 라디오 · 고르지 않은 라디오 · 종이 안 글자 */
  const targets = [
    ['계측 줄', '#workspace-canvas [data-meter]', 4.5],
    ['글자 크기: 고른 것', '#workspace-canvas [role="radio"][aria-checked="true"]', 4.5],
    ['글자 크기: 고르지 않은 것', '#workspace-canvas [role="radio"][aria-checked="false"]', 4.5],
    ['탭: 고르지 않은 탭', '#workspace-canvas [role="tab"][aria-selected="false"]', 4.5],
    ['종이 안 불릿', '#workspace-canvas .jake-li', 7],
  ];
  for (const [label, sel, min] of targets) {
    const m = await textContrast(page, sel);
    const ratio = m ? contrast(m.fg, m.bg) : 0;
    check(`캔버스 대비 ≥ ${min}:1 (${theme}): ${label}`, ratio >= min, m ? `${ratio.toFixed(2)}:1  ${m.css}` : '못 찾음');
  }

  if (theme === 'dark') {
    /* 탭: 이름 있는 tablist, 고른 탭만 Tab 순서에, 화살표로 옮기고, 패널이 탭과 이어짐 */
    const tabs = await page.evaluate(() => {
      const list = document.querySelector('#workspace-canvas [role="tablist"]');
      const all = [...(list?.querySelectorAll('[role="tab"]') ?? [])];
      return {
        name: list?.getAttribute('aria-label'),
        count: all.length,
        selected: all.filter((t) => t.getAttribute('aria-selected') === 'true').map((t) => t.textContent),
        tabbable: all.filter((t) => t.tabIndex === 0).length,
        linked: all.every((t) => {
          const p = document.getElementById(t.getAttribute('aria-controls') || '');
          return p?.getAttribute('role') === 'tabpanel' && p.getAttribute('aria-labelledby') === t.id;
        }),
      };
    });
    check(
      '캔버스 탭: 이름 있는 tablist, 둘, 내용이 있으면 미리보기 선택, 고른 탭만 Tab 순서, 패널과 이어짐',
      !!tabs.name && tabs.count === 2 && tabs.selected[0] === '미리보기' && tabs.tabbable === 1 && tabs.linked,
      JSON.stringify(tabs),
    );
    await canvas.getByRole('tab', { name: '미리보기' }).focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
    const moved = await page.evaluate(() => {
      const active = document.activeElement;
      const preview = document.querySelector('#workspace-canvas [role="tabpanel"]');
      return {
        focus: active?.getAttribute('role') === 'tab' ? active.textContent : null,
        selected: active?.getAttribute('aria-selected'),
        previewInert: preview?.hasAttribute('inert'),
        editShown: [...document.querySelectorAll('#workspace-canvas [role="tabpanel"]')].some((p) => !p.hidden && !p.hasAttribute('inert') && p.querySelector('input')),
      };
    });
    check('캔버스 탭: → 로 편집 탭 선택 + 포커스, 미리보기 판은 inert', moved.focus === '편집' && moved.selected === 'true' && moved.previewInert && moved.editShown, JSON.stringify(moved));
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(250);

    /* 글자 크기: 라디오 셋 가운데 하나만 고름, 하나만 Tab 순서 */
    const radio = await page.evaluate(() => {
      const g = document.querySelector('#workspace-canvas [role="radiogroup"]');
      const rs = [...(g?.querySelectorAll('[role="radio"]') ?? [])];
      return { name: g?.getAttribute('aria-label'), count: rs.length, checked: rs.filter((r) => r.getAttribute('aria-checked') === 'true').length, tabbable: rs.filter((r) => r.tabIndex === 0).length };
    });
    check('글자 크기: 이름 있는 radiogroup, 셋 가운데 하나만 고름 · Tab 순서', !!radio.name && radio.count === 3 && radio.checked === 1 && radio.tabbable === 1, JSON.stringify(radio));

    /* 내보내기 메뉴: aria-expanded 단추 + 목록, 첫 항목 포커스, Escape 로 닫히고 단추로 복귀 */
    const trigger = canvas.getByRole('button', { name: 'LaTeX', exact: true });
    const before = await trigger.getAttribute('aria-expanded');
    await trigger.click();
    await page.waitForTimeout(300);
    const menu = await page.evaluate(() => {
      const a = document.activeElement;
      return { focusItem: !!a?.hasAttribute('data-menu-item'), items: document.querySelectorAll('#workspace-canvas [data-menu-item]').length };
    });
    await menuDescContrast(page, theme);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    const back = await trigger.evaluate((el) => el === document.activeElement);
    check(
      '내보내기 메뉴: aria-expanded false → true, 첫 항목 포커스, Escape 로 닫히고 단추로 복귀',
      before === 'false' && menu.focusItem && menu.items === 2 && (await trigger.getAttribute('aria-expanded')) === 'false' && back,
      JSON.stringify({ before, ...menu, back }),
    );

    /* 크게 보기: 이름 있는 dialog, 포커스 트랩, Escape 로 닫히고 확대 단추로 복귀 */
    const zoomBtn = canvas.getByRole('button', { name: '크게 보기' });
    await zoomBtn.click();
    await page.waitForTimeout(400);
    const zoom = page.getByRole('dialog', { name: '이력서 크게 보기' });
    const zModal = await zoom.getAttribute('aria-modal').catch(() => null);
    let zEscaped = false;
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab');
      if (!(await page.evaluate(() => !!document.querySelector('[role="dialog"][aria-modal="true"]')?.contains(document.activeElement)))) {
        zEscaped = true;
        break;
      }
    }
    const zPaper = await textContrast(page, '[role="dialog"][aria-modal="true"] .jake-li');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const zBack = await zoomBtn.evaluate((el) => el === document.activeElement);
    check(
      '크게 보기: 이름 있는 dialog(aria-modal), Tab 포커스 트랩, Escape 로 닫히고 확대 단추로 복귀',
      zModal === 'true' && !zEscaped && (await zoom.count()) === 0 && zBack,
      `aria-modal=${zModal} escaped=${zEscaped} back=${zBack}`,
    );
    const zr = zPaper ? contrast(zPaper.fg, zPaper.bg) : 0;
    check('크게 보기: 종이 글자 대비 ≥ 7:1', zr >= 7, zPaper ? `${zr.toFixed(2)}:1` : '못 찾음');
  } else {
    /* 라이트에서도 메뉴 설명 글(외부 전송 안내는 주황) 대비 */
    await canvas.getByRole('button', { name: 'LaTeX', exact: true }).click();
    await page.waitForTimeout(300);
    await menuDescContrast(page, theme);
    await page.keyboard.press('Escape');
  }
  await ctx.close();
}

await browser.close();

const failed = results.filter((r) => !r.pass);
console.log(
  `\n${failed.length === 0 ? '\x1b[32m' : '\x1b[31m'}${results.length - failed.length}/${results.length} 통과\x1b[0m`,
);
process.exit(failed.length === 0 ? 0 : 1);
