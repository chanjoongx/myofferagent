"use client";

/**
 * 종이가 몇 쪽인지, 한 쪽 글자 영역을 얼마나 채웠는지 잽니다.
 * ------------------------------------------------------------------
 * LaTeX 판과 줄바꿈 · 세로 길이를 맞춘 HTML(`jake-css.ts`)이라, 그려진 높이를 재면 LaTeX 로 컴파일했을 때
 * 한 장에 들어가는지를 서버 없이 알 수 있습니다.
 *
 *  - fill: 첫 줄 위(글자 영역 위)에서 마지막 기준선까지 / 글자 영역 높이(720pt). TeX 는 마지막 기준선이
 *    글자 영역 안에 있으면 한 쪽에 넣으므로 1 이하면 한 장입니다. 1.12 면 12% 넘침.
 *  - pages: 인쇄 때처럼 나눠 본 쪽 수. 항목 한 줄(불릿 · 표 행 · 기술 줄)은 쪽 사이에서 자르지 않고,
 *    섹션 제목과 표 행은 다음 것과 같은 쪽에 둡니다(`jake-css.ts` 의 break 규칙과 같음).
 *
 *  - wide: 종이 폭을 넘는 표 행(직함 줄 · 프로젝트 줄)이 속한 항목. LaTeX 의 `tabular*` 처럼 줄을 바꾸지
 *    않아(`jake-css.ts` 의 `.jake-row`) 오른쪽 여백으로 넘쳐 PDF 에서 잘립니다. 양식 그대로 두고 알려만 줍니다.
 *
 * 계산은 순수 함수(`paginate`)로 떼어 테스트하고, 훅은 DOM 에서 값을 모아 넘기기만 합니다.
 */

import { useEffect, useState, type RefObject } from "react";
import { JAKE_PAGE, jakeFontChecks, jakeTailPt } from "@/lib/resume/render/jake-css";
import type { JakeDensity, PaperSection } from "@/lib/resume/render/jake-model";

export interface PageFit {
  pages: number;
  fill: number;
}

/** 폭을 넘는 줄이 속한 항목(`ResumePaper` 가 고를 수 있는 요소에 단 data-section · data-id). 모르면 section 이 null */
export interface WideRow {
  section: PaperSection | null;
  id: string;
}

export interface PaperMeasure extends PageFit {
  wide: WideRow[];
}

/** 쪽 나눔의 단위 하나(종이 위쪽 끝에서 잰 pt) */
export interface FitUnit {
  top: number;
  bottom: number;
  /** 다음 단위와 같은 쪽에 둠(섹션 제목, 표 행) */
  keepNext?: boolean;
}

export interface FitOptions {
  /** 글자 영역 위 끝(종이 위 여백) */
  contentTop: number;
  /** 글자 영역 높이 */
  textHeight: number;
  /** 마지막 줄의 기준선 아래 몫. 줄 상자 아래 끝에서 이만큼 위가 기준선입니다 */
  tail: number;
}

/**
 * 단위들을 쪽에 나눠 담고 첫 쪽 대비 채움 비율을 냅니다.
 * 새 쪽은 넘친 단위의 위 끝에서 시작합니다(쪽 경계의 여백은 사라짐: TeX 도 쪽 머리의 간격을 버립니다).
 */
export function paginate(units: readonly FitUnit[], opts: FitOptions): PageFit {
  const { contentTop, textHeight, tail } = opts;
  if (units.length === 0) return { pages: 1, fill: 0 };
  const lastBottom = Math.max(...units.map((u) => u.bottom));
  const fill = Math.max(0, (lastBottom - tail - contentTop) / textHeight);

  let pages = 1;
  let pageTop = contentTop;
  // 이번 쪽에 처음 놓인 단위의 번호
  let first = 0;
  for (let i = 0; i < units.length; i++) {
    if (units[i].bottom - tail - pageTop <= textHeight + 0.01) continue;
    // 쪽 머리에 놓인 단위가 한 쪽보다 크면 넘겨도 소용이 없어 그대로 둡니다(브라우저도 그 안에서 자름)
    if (i === first) continue;
    // 넘침: 앞의 "다음과 함께" 사슬을 거슬러 올라가 그 시작에서 새 쪽을 엽니다
    let start = i;
    while (start - 1 > first && units[start - 1].keepNext) start--;
    pages++;
    pageTop = units[start].top;
    first = start;
    // 옮겨 간 단위들(start 다음부터)이 새 쪽에서 또 넘치는지 이어서 봅니다
    i = start;
  }
  return { pages, fill };
}

/** 쪽 나눔 단위가 되는 요소들(`jake-tree.ts` 의 class) */
const UNIT_SELECTOR = ".jake-name,.jake-contact,.jake-summary,.jake-h,.jake-rows,.jake-li,.jake-skill";
const KEEP_NEXT = new Set(["jake-h", "jake-rows"]);

const PAPER_SECTIONS = new Set<string>(["basics", "education", "experience", "projects", "skills"]);

/**
 * 폭을 넘는 표 행을 찾습니다. 종이가 transform 으로 줄어 있어 getBoundingClientRect 가 아니라 레이아웃 값
 * (scrollWidth · clientWidth, transform 과 상관없음)으로 봅니다. 1px 은 반올림 몫이라 넘침으로 치지 않습니다.
 */
export function wideRows(paper: HTMLElement): WideRow[] {
  const out: WideRow[] = [];
  const seen = new Set<string>();
  paper.querySelectorAll<HTMLElement>(".jake-row").forEach((row) => {
    if (row.clientWidth === 0 || row.scrollWidth <= row.clientWidth + 1) return;
    const owner = row.closest<HTMLElement>("[data-section][data-id]");
    const section = owner?.dataset.section ?? "";
    const id = owner?.dataset.id ?? "";
    const key = `${section}:${id}`;
    if (seen.has(key)) return;
    seen.add(key);
    // 항목을 모르면 section 을 null 로 둡니다. 경고는 띄우고 이동만 못 합니다
    out.push({ section: PAPER_SECTIONS.has(section) ? (section as PaperSection) : null, id });
  });
  return out;
}

/** 그려진 종이(`.jake` 요소)를 재서 쪽 수와 채움 비율을 냅니다. transform 으로 줄인 종이도 됩니다 */
export function measurePaper(paper: HTMLElement, density: JakeDensity): PageFit {
  const box = paper.getBoundingClientRect();
  // 화면에서 줄인 배율. 종이의 실제 폭은 8.5in = 612pt 입니다
  const ptPerPx = (JAKE_PAGE.widthIn * 72) / (box.width || 1);
  const units: FitUnit[] = [];
  paper.querySelectorAll<HTMLElement>(UNIT_SELECTOR).forEach((node) => {
    const r = node.getBoundingClientRect();
    if (r.height === 0 && r.width === 0) return;
    units.push({
      top: (r.top - box.top) * ptPerPx,
      bottom: (r.bottom - box.top) * ptPerPx,
      keepNext: [...node.classList].some((c) => KEEP_NEXT.has(c)),
    });
  });
  units.sort((a, b) => a.top - b.top);
  return paginate(units, {
    contentTop: JAKE_PAGE.marginPt,
    textHeight: JAKE_PAGE.textHeightPt,
    tail: jakeTailPt(density),
  });
}

/** 이 밀도의 글꼴을 모두 받은 뒤 끝나는 약속. 글꼴 전에 재면 대체 글꼴 폭으로 잽니다 */
export function jakeFontsReady(density: JakeDensity): Promise<unknown> {
  if (typeof document === "undefined" || !document.fonts) return Promise.resolve();
  return Promise.all(jakeFontChecks(density).map((f) => document.fonts.load(f))).then(() => document.fonts.ready);
}

const sameWide = (a: readonly WideRow[], b: readonly WideRow[]) =>
  a.length === b.length && a.every((w, i) => w.section === b[i].section && w.id === b[i].id);

/**
 * `ref` 가 가리키는 요소 안의 `.jake` 종이를 잽니다. 글꼴이 다 뜬 뒤와 `key`(doc 등) · 밀도가 바뀔 때 다시 잽니다.
 * 재기 전에는 null. 종이가 그려지지 않은 동안(조상이 display:none, 폰에서 닫힌 캔버스)은 0 으로 재지 않고
 * 앞 값을 둡니다. 다시 보일 때 다시 재려면 부르는 쪽이 `key` 를 바꿉니다(`PaperFrame` 은 폭이 0 이면 null).
 */
export function usePageFit(
  ref: RefObject<HTMLElement | null>,
  density: JakeDensity,
  key: unknown,
): PaperMeasure | null {
  const [fit, setFit] = useState<PaperMeasure | null>(null);
  useEffect(() => {
    let alive = true;
    const run = () => {
      const paper = ref.current?.querySelector<HTMLElement>(".jake");
      if (!alive || !paper || paper.offsetWidth === 0) return;
      const next: PaperMeasure = { ...measurePaper(paper, density), wide: wideRows(paper) };
      setFit((prev) =>
        prev && prev.pages === next.pages && Math.abs(prev.fill - next.fill) < 1e-4 && sameWide(prev.wide, next.wide)
          ? prev
          : next,
      );
    };
    // 그린 직후 한 번(글꼴이 이미 있으면 이것으로 끝), 글꼴을 받은 뒤 한 번 더
    const frame = requestAnimationFrame(run);
    jakeFontsReady(density).then(run, run);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
    };
  }, [ref, density, key]);
  return fit;
}
