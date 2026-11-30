"use client";

/**
 * 오른쪽 캔버스: [미리보기] [편집] 두 탭 + 내보내기
 * ------------------------------------------------------------------
 * 데스크톱은 나란히 놓인 열(lg 440px · 1400px 부터 540px · 2xl 640px)이라 포커스 트랩 · 스크롤 잠금을 걸지 않고,
 * (xl 1280 에서 바로 540 으로 넓히면 레일 240 과 함께 가운데 열이 500px 로 좁아져 런처 단추가 줄을 바꿉니다.
 * 1400px 은 rem 으로 씁니다. Tailwind v4 는 px 로 쓴 min-[] 을 rem 단위 lg · 2xl 보다 앞에 내보내 lg 가 이겨 버립니다)
 * 폰은 위 막대의 [이력서] 로 여는 전체 화면 대화 상자입니다.
 *
 *  - 미리보기: Jake's Resume 모양의 종이와 한 장 계측(`canvas/PreviewPane.tsx`). 종이의 항목을 누르면
 *    편집 탭의 그 항목으로 가서 첫 칸에 포커스합니다.
 *  - 편집: 이력서 양식(`resume/ResumePanel.tsx`).
 *  - 바닥: 내보내기(`canvas/ExportBar.tsx`). 두 탭 모두에서 보입니다.
 *
 * 기본 탭: 이력서가 비었으면 편집, 내용이 있으면 미리보기. 비어 있던 문서를 에이전트가 처음 채우면(빈 문서 →
 * 내용 있음, 에이전트가 쓴 칸이 생김) 한 번 미리보기로 넘깁니다. 사용자가 빈 양식에 직접 치기 시작한 경우는
 * 편집에 머뭅니다(치는 도중 탭이 바뀌지 않게). 그 밖에는 사용자가 고른 탭을 따릅니다.
 * 새로고침 때는 서버 스냅샷(빈 문서)에서 저장본으로 바뀌는 첫 렌더가 "채워짐" 으로 보이지 않도록
 * 하이드레이션이 끝난 뒤의 값부터 비교합니다.
 *
 * 미리보기 판은 편집 탭에서도 보이지 않게(visibility) 그려 둡니다. 계측(쪽 수 · 자동 밀도)이 늘 지금 문서
 * 기준이어야 바닥의 PDF · .tex 가 "미리보기에 적용된 밀도" 를 바로 쓸 수 있기 때문입니다.
 */

import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import ResumePanel, { focusEditTarget } from "@/components/resume/ResumePanel";
import { useLanguage } from "@/lib/i18n-context";
import { useResume } from "@/lib/resume/use-resume";
import { isEmptyResume } from "@/lib/resume/schema";
import type { JakeDensity } from "@/lib/resume/render/jake-model";
import { useModalOverlay } from "@/lib/use-modal-overlay";
import type { PaperFit } from "./paper/PaperFrame";
import PreviewPane from "./canvas/PreviewPane";
import ExportBar from "./canvas/ExportBar";
import PaperZoom from "./canvas/PaperZoom";
import { setDensityChoice, useDensityChoice } from "./canvas/density";

export const CANVAS_ID = "workspace-canvas";

export interface CanvasHandle {
  /** 편집 탭으로 바꾸고 이름 칸에 포커스 ("직접 채우기") */
  focusName: () => void;
}

type CanvasTab = "preview" | "edit";
const TABS: CanvasTab[] = ["preview", "edit"];

const subscribeNothing = () => () => {};
/** 하이드레이션이 끝났는가. 서버 · 하이드레이션 렌더는 false, 그 뒤는 true */
function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
}

/* ────────────────────────────────────────────
   완성도 게이지
   ──────────────────────────────────────────── */

function CompletenessBar({ percent }: { percent: number }) {
  const tone =
    percent >= 80 ? "bg-accent" : percent >= 50 ? "bg-yellow-400 light:bg-yellow-600" : "bg-orange-400 light:bg-orange-600";

  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-10 overflow-hidden rounded-full bg-surface-border xl:w-16">
        <div className={`h-full rounded-full transition-all duration-500 ${tone}`} style={{ width: `${percent}%` }} />
      </div>
      <span className="font-mono text-[12px] tabular-nums text-text-secondary">{percent}%</span>
    </div>
  );
}

const Canvas = forwardRef<CanvasHandle, { open: boolean; isMobile: boolean; onClose: () => void }>(function Canvas(
  { open, isMobile, onClose },
  ref,
) {
  const { t } = useLanguage();
  const resume = useResume();
  const panelRef = useRef<HTMLElement>(null);
  const editRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<CanvasTab, HTMLButtonElement | null>>>({});
  const baseId = useId();
  const isModal = open && isMobile;
  const empty = isEmptyResume(resume.doc);
  const hydrated = useHydrated();

  const choice = useDensityChoice();
  const [fit, setFit] = useState<PaperFit | null>(null);
  const [zoom, setZoom] = useState(false);
  /** 미리보기에 지금 적용된 밀도. 자동이면 PaperFrame 이 고른 값(재기 전에는 11pt) */
  const applied: JakeDensity = choice === "auto" ? (fit?.density ?? "normal") : choice;

  /* ── 탭 ── */
  const [picked, setPicked] = useState<CanvasTab | null>(null);
  const [seen, setSeen] = useState({ hydrated: false, empty: true });
  if (hydrated && (!seen.hydrated || seen.empty !== empty)) {
    setSeen({ hydrated: true, empty });
    if (seen.hydrated && seen.empty && !empty) {
      // 빈 문서가 채워짐: 에이전트가 채웠으면 미리보기로, 사용자가 치기 시작했으면 지금 탭(편집)에 고정
      setPicked(resume.aiFields.size > 0 ? "preview" : (picked ?? "edit"));
    }
  }
  const tab: CanvasTab = picked ?? (empty ? "edit" : "preview");

  /* 패널은 모바일에서만 오버레이입니다. 데스크톱에서는 나란히 놓인 컬럼이라 포커스 트랩 · Escape 닫기 ·
   * 스크롤 잠금을 걸면 오히려 방해가 됩니다. 크게 보기가 열린 동안은 그쪽이 Escape · 포커스를 맡습니다
   * (둘 다 document 에 keydown 을 걸어 Escape 한 번에 둘 다 닫히는 것을 막음) */
  useModalOverlay(isModal && !zoom, panelRef, onClose);

  /* ── 편집 탭의 항목으로 가기 ──
   * 탭을 바꾸는 렌더가 끝난 뒤 포커스해야 하므로 요청을 ref 에 두고 effect 에서 처리합니다. 이 effect 는
   * 위 useModalOverlay 뒤에 선언되어, 크게 보기를 닫으며 폰 캔버스가 첫 칸에 포커스를 돌려놓은 다음에 돕니다 */
  const focusReq = useRef<{ section: string; id: string } | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const goEdit = (section: string, id: string) => {
    focusReq.current = { section, id };
    setZoom(false);
    setPicked("edit");
    setFocusTick((n) => n + 1);
  };
  useEffect(() => {
    const req = focusReq.current;
    if (!req) return;
    focusReq.current = null;
    focusEditTarget(editRef.current, req.section, req.id);
  }, [focusTick]);

  useImperativeHandle(ref, () => ({
    focusName: () => goEdit("basics", "basics"),
  }));

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.indexOf(tab);
    const next =
      e.key === "ArrowRight" ? (i + 1) % TABS.length
      : e.key === "ArrowLeft" ? (i - 1 + TABS.length) % TABS.length
      : e.key === "Home" ? 0
      : e.key === "End" ? TABS.length - 1
      : null;
    if (next === null) return;
    e.preventDefault();
    setPicked(TABS[next]);
    tabRefs.current[TABS[next]]?.focus();
  };

  const tabId = (k: CanvasTab) => `${baseId}-tab-${k}`;
  const panelId = (k: CanvasTab) => `${baseId}-panel-${k}`;

  return (
    <aside
      ref={panelRef}
      id={CANVAS_ID}
      className={`border-surface-border bg-surface ${
        open ? "fixed inset-0 z-40 flex flex-col" : "hidden"
      } md:static md:z-auto md:flex md:w-80 md:shrink-0 md:flex-col md:border-l lg:w-[440px] min-[87.5rem]:w-[540px] 2xl:w-[640px]`}
      role={isModal ? "dialog" : undefined}
      aria-modal={isModal || undefined}
      aria-label={t("resume.title")}
    >
      {/* ── 머리: 제목 · 탭 · 완성도 · (폰) 닫기 ── */}
      <div className="flex shrink-0 items-center gap-2 border-b border-surface-border px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] md:pt-2">
        <h2 className="text-sm font-semibold max-md:sr-only">{t("resume.title")}</h2>
        <div
          role="tablist"
          aria-label={t("canvas.tabs")}
          onKeyDown={onTabKey}
          className="inline-flex items-center rounded-full border border-surface-border p-0.5 md:ml-1"
        >
          {TABS.map((k) => {
            const on = tab === k;
            return (
              <button
                key={k}
                ref={(el) => {
                  tabRefs.current[k] = el;
                }}
                type="button"
                role="tab"
                id={tabId(k)}
                aria-selected={on}
                aria-controls={panelId(k)}
                tabIndex={on ? 0 : -1}
                onClick={() => setPicked(k)}
                className={`inline-flex min-h-8 items-center rounded-full px-3 text-[13px] font-medium transition-colors pointer-coarse:min-h-11 pointer-coarse:px-4 ${
                  on
                    ? "bg-surface-elevated text-text-primary shadow-sm ring-1 ring-surface-border"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {t(`canvas.tab.${k}`)}
              </button>
            );
          })}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <CompletenessBar percent={resume.completeness.percent} />
          {isModal && (
            <button
              type="button"
              onClick={onClose}
              className="-mr-1.5 flex h-11 w-11 items-center justify-center rounded-full text-text-secondary hover:bg-surface-elevated md:hidden"
              aria-label={t("resume.hide")}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
      </div>

      {/* ── 탭 본문 ── */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {/* 미리보기는 편집 탭에서도 보이지 않게 그려 둡니다(맨 위 주석). 그동안은 inert 라 탭 이동 · 낭독기에서 빠집니다 */}
        <div
          role="tabpanel"
          id={panelId("preview")}
          aria-labelledby={tabId("preview")}
          inert={tab !== "preview"}
          className={tab === "preview" ? "flex h-full flex-col" : "invisible absolute inset-0 flex flex-col"}
        >
          <PreviewPane
            doc={resume.doc}
            aiFields={resume.aiFields}
            empty={empty}
            choice={choice}
            onChoice={setDensityChoice}
            fit={fit}
            onFit={setFit}
            onSelect={goEdit}
            onZoom={() => setZoom(true)}
          />
        </div>
        <div ref={editRef} role="tabpanel" id={panelId("edit")} aria-labelledby={tabId("edit")} hidden={tab !== "edit"} className="h-full">
          <ResumePanel
            doc={resume.doc}
            completeness={resume.completeness}
            setBasicsField={resume.setBasicsField}
            patch={resume.patch}
            upsertItem={resume.upsertItem}
            removeItem={resume.removeItem}
            aiFields={resume.aiFields}
            // 폰에서는 작업을 보내면 캔버스를 닫아 진행 목록이 보이게 합니다
            onTaskStarted={() => {
              if (isModal) onClose();
            }}
          />
        </div>
      </div>

      {/* ── 바닥: 내보내기 ── */}
      <ExportBar
        doc={resume.doc}
        aiFields={resume.aiFields}
        density={applied}
        exportable={resume.completeness.isExportable}
        onClear={resume.reset}
      />

      {zoom && (
        <PaperZoom
          doc={resume.doc}
          density={applied}
          aiFields={resume.aiFields}
          isMobile={isMobile}
          onSelect={goEdit}
          onClose={() => setZoom(false)}
        />
      )}
    </aside>
  );
});

export default Canvas;
