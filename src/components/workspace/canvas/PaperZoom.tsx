"use client";

/**
 * 미리보기 크게 보기 (전체 화면 대화 상자)
 * ------------------------------------------------------------------
 * 캔버스 칸에서는 종이가 60% 안팎으로 줄어 글자가 작습니다. 여기서는 [화면에 맞춤] 과 [100%] 를 고릅니다.
 *  - 화면에 맞춤: 데스크톱은 한 쪽이 화면 높이에 들어가게, 폰은 너비에 맞춥니다(폰에서 높이 맞춤은 너무 작음).
 *  - 100%: 실제 크기(8.5in = 816px). 화면이 좁으면 가로로 스크롤합니다.
 * 종이는 미리보기에 지금 적용된 밀도 하나로 그립니다(자동을 다시 재지 않음: 캔버스와 같은 판을 보여야 하므로).
 *
 * 폰에서는 캔버스 자체가 대화 상자라 그 위에 또 하나가 뜹니다. 두 `useModalOverlay` 가 같은 document 에
 * keydown 을 걸면 Escape 한 번에 둘 다 닫히므로, 이 창이 열린 동안 캔버스 쪽 오버레이는 꺼 둡니다(Canvas.tsx).
 * body 에 포털로 붙여 캔버스 열의 쌓임 맥락과 상관없이 화면 전체를 덮습니다.
 */

import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { useModalOverlay } from "@/lib/use-modal-overlay";
import type { ResumeDocument } from "@/lib/resume/schema";
import type { JakeDensity, PaperSection } from "@/lib/resume/render/jake-model";
import PaperFrame, { PAPER_H, PAPER_W } from "../paper/PaperFrame";
import Segmented from "./Segmented";

type ZoomMode = "fit" | "actual";

/** 종이 둘레 여백(px) */
const GUTTER = 24;

export default function PaperZoom({
  doc,
  density,
  aiFields,
  isMobile,
  onSelect,
  onClose,
}: {
  doc: ResumeDocument;
  density: JakeDensity;
  aiFields: ReadonlySet<string>;
  isMobile: boolean;
  onSelect: (section: PaperSection, id: string) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<ZoomMode>("fit");
  const [box, setBox] = useState({ w: 0, h: 0 });
  useModalOverlay(true, dialogRef, onClose);

  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const read = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const gutter = isMobile ? 12 : GUTTER;
  const availW = Math.max(0, box.w - gutter * 2);
  const availH = Math.max(0, box.h - gutter * 2);
  const fitW = isMobile ? availW : Math.min(availW, (availH * PAPER_W) / PAPER_H);
  const paperW = mode === "actual" ? PAPER_W : Math.max(160, Math.floor(fitW));

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("canvas.zoom.title")}
      className="fixed inset-0 z-50 flex flex-col bg-[oklch(0.08_0.004_285.82/0.96)] light:bg-[oklch(0.9_0.004_285.82/0.97)]"
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-surface-border bg-surface px-4 py-2.5 pt-[max(0.625rem,env(safe-area-inset-top))]">
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary">{t("canvas.zoom.title")}</h2>
        <Segmented<ZoomMode>
          label={t("canvas.zoom.mode")}
          value={mode}
          onChange={setMode}
          options={[
            { value: "fit", label: t(isMobile ? "canvas.zoom.fitWidth" : "canvas.zoom.fit") },
            { value: "actual", label: "100%" },
          ]}
        />
        <button
          type="button"
          onClick={onClose}
          aria-label={t("form.close")}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface-elevated hover:text-text-primary pointer-coarse:h-11 pointer-coarse:w-11"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
      <div
        ref={bodyRef}
        // 바깥(빈 곳)을 누르면 닫습니다. 종이 위 클릭은 항목 고르기라 막지 않습니다
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="custom-scrollbar min-h-0 flex-1 overflow-auto overscroll-contain"
        style={{ padding: gutter }}
      >
        {box.w > 0 && (
          <div style={{ width: paperW, margin: mode === "actual" && paperW > availW ? 0 : "0 auto" }}>
            <PaperFrame doc={doc} density={density} aiFields={aiFields} onSelect={onSelect} className="canvas-paper" />
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
