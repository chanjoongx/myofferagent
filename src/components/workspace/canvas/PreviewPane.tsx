"use client";

/**
 * 캔버스의 [미리보기] 탭: 한 장 계측 줄 + Jake's Resume 종이
 * ------------------------------------------------------------------
 * 계측 줄은 "1쪽 · 87%" 또는 "2쪽 · 1쪽을 12% 넘음" 과 글자 크기 고르기([자동] [11pt] [10pt]),
 * 크게 보기 단추입니다. 자동은 11pt 판이 한 장을 넘으면 10pt 로 내려갑니다(`PaperFrame`).
 * 종이는 실제 Letter 크기로 그려 칸 너비에 맞춰 줄이고, 넘친 부분은 쪽 경계선 아래로 그대로 보입니다.
 *
 * 계측 값(`fit`)은 캔버스가 들고 있습니다. PDF · .tex 가 "지금 미리보기에 적용된 밀도" 를 써야 해서입니다.
 * 이 판은 편집 탭에서도 보이지 않게 그려 두어(캔버스가 visibility 로 숨김) 값이 늘 지금 문서 기준입니다.
 */

import { AlertTriangle, Maximize2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import type { ResumeDocument } from "@/lib/resume/schema";
import type { PaperSection } from "@/lib/resume/render/jake-model";
import PaperFrame, { type PaperFit } from "../paper/PaperFrame";
import Segmented from "./Segmented";
import type { DensityChoice } from "./density";

export const DENSITY_PT = { normal: "11pt", compact: "10pt" } as const;

/** 계측 문구. 비었거나 아직 재지 못했으면 null */
export function meterText(fit: PaperFit | null, t: (key: string, params?: Record<string, string>) => string): string | null {
  if (!fit) return null;
  const size = DENSITY_PT[fit.density];
  if (fit.pages <= 1) return t("canvas.meter.one", { fill: String(Math.round(fit.fill * 100)), size });
  return t("canvas.meter.over", {
    pages: String(fit.pages),
    over: String(Math.max(1, Math.round((fit.fill - 1) * 100))),
    size,
  });
}

export default function PreviewPane({
  doc,
  aiFields,
  empty,
  choice,
  onChoice,
  fit,
  onFit,
  onSelect,
  onZoom,
}: {
  doc: ResumeDocument;
  aiFields: ReadonlySet<string>;
  empty: boolean;
  choice: DensityChoice;
  onChoice: (next: DensityChoice) => void;
  fit: PaperFit | null;
  onFit: (fit: PaperFit) => void;
  onSelect: (section: PaperSection, id: string) => void;
  onZoom: () => void;
}) {
  const { t } = useLanguage();
  const over = !empty && !!fit && fit.pages > 1;
  const wide = empty || !fit ? [] : fit.wide;
  const firstWide = wide.find((w) => w.section !== null);
  const meter = empty ? t("canvas.empty") : meterText(fit, t);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* ── 한 장 계측 줄 ── */}
      <div className="shrink-0 space-y-1.5 border-b border-surface-border px-4 py-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <p
            role="status"
            data-meter=""
            className={`min-w-0 flex-1 basis-40 text-[12px] leading-snug tabular-nums ${
              empty ? "text-text-secondary" : over ? "font-medium text-orange-400 light:text-orange-700" : "text-text-primary"
            }`}
          >
            {!empty && fit && (
              <span aria-hidden className="mr-2 inline-block h-1.5 w-10 overflow-hidden rounded-full bg-surface-border align-middle">
                <span
                  className={`block h-full rounded-full ${over ? "bg-orange-400 light:bg-orange-600" : "bg-accent"}`}
                  style={{ width: `${Math.min(100, Math.round(fit.fill * 100))}%` }}
                />
              </span>
            )}
            {meter ?? <>&nbsp;</>}
          </p>
          <div className="flex items-center gap-1.5">
            <Segmented<DensityChoice>
              label={t("canvas.density.label")}
              value={choice}
              onChange={onChoice}
              options={[
                { value: "auto", label: t("canvas.density.auto"), title: t("canvas.density.autoHint") },
                { value: "normal", label: DENSITY_PT.normal },
                { value: "compact", label: DENSITY_PT.compact },
              ]}
            />
            <button
              type="button"
              onClick={onZoom}
              aria-label={t("canvas.zoom")}
              title={t("canvas.zoom")}
              aria-haspopup="dialog"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-surface-border text-text-secondary transition-colors hover:border-accent/50 hover:text-accent pointer-coarse:h-11 pointer-coarse:w-11"
            >
              <Maximize2 className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        </div>
        {over && (
          <p className="text-[12px] leading-snug text-text-secondary">
            {fit?.density === "compact" ? t("canvas.trim") : t("canvas.trim11")}
          </p>
        )}
        {wide.length > 0 && (
          <p data-wide-warning="" className="flex items-start gap-1.5 text-[12px] leading-snug text-orange-400 light:text-orange-700">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="min-w-0">
              {t("canvas.wide")}
              {firstWide && firstWide.section && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => firstWide.section && onSelect(firstWide.section, firstWide.id)}
                    className="font-medium underline underline-offset-2 hover:text-text-primary pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center"
                  >
                    {t("canvas.wideFix")}
                  </button>
                </>
              )}
            </span>
          </p>
        )}
      </div>

      {/* ── 종이 ── */}
      <div className="canvas-desk custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5">
        <div role="group" aria-label={t("canvas.paperLabel")} className="mx-auto w-full max-w-[816px]">
          <PaperFrame
            doc={doc}
            density={choice}
            aiFields={aiFields}
            onSelect={onSelect}
            onFit={onFit}
            className="canvas-paper mx-auto"
          />
        </div>
      </div>
    </div>
  );
}
