"use client";

/**
 * 종이를 부모 너비에 맞춰 줄여 보여 주는 틀
 * ------------------------------------------------------------------
 * 종이는 늘 실제 크기(8.5in)로 그리고 `transform: scale` 로만 줄입니다. 폭을 바꾸면 줄바꿈이 화면마다 달라져
 * LaTeX 판과 맞춰 둔 것이 깨지기 때문입니다.
 *
 *  - 쪽 경계선: 내용이 한 쪽을 넘으면 종이를 쪽 수만큼 늘리고 11in 마다 선을 긋습니다(넘친 부분이 보이게).
 *  - 계측: `usePageFit` 결과(쪽 수 · 채움 · 폭을 넘는 줄)를 `onFit` 으로 올립니다. 문구 · 버튼은 여기서
 *    만들지 않습니다(부르는 쪽 몫).
 *  - `density: 'auto'`: normal 판을 보이지 않게 한 벌 더 그려 재고, 넘치면 compact 를 보여 줍니다.
 *    보이는 판을 바꿔 가며 재면 doc 이 바뀔 때마다 normal ↔ compact 를 오가며 깜박이기 때문입니다.
 *  - 틀(그림자 · 모서리)은 `className` 으로 바깥 상자에 줍니다. 바깥 상자가 줄인 종이와 크기가 같아
 *    (종이 폭을 넘지 않음) 그림자가 종이에 딱 붙습니다. 종이 안쪽 치수는 건드리지 않습니다.
 *  - 폭이 0 인 동안(조상이 display:none) 재지 않습니다. 0 으로 재면 빈 종이로 보고 자동 밀도가 11pt 로
 *    돌아가기 때문입니다. 다시 보이면 폭이 바뀌어 다시 잽니다.
 */

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { ResumeDocument } from "@/lib/resume/schema";
import { JAKE_PAGE } from "@/lib/resume/render/jake-css";
import type { JakeDensity, PaperSection } from "@/lib/resume/render/jake-model";
import ResumePaper from "./ResumePaper";
import { usePageFit, type PaperMeasure } from "./use-page-fit";

export interface PaperFit extends PaperMeasure {
  /** 실제로 보여 준 밀도(auto 일 때 고른 값) */
  density: JakeDensity;
}

export interface PaperFrameProps {
  doc: ResumeDocument;
  density: JakeDensity | "auto";
  aiFields?: ReadonlySet<string>;
  onSelect?: (section: PaperSection, id: string) => void;
  onFit?: (fit: PaperFit) => void;
  className?: string;
  now?: Date;
}

/** 종이 폭 · 높이(CSS px, 96dpi) */
export const PAPER_W = JAKE_PAGE.widthIn * 96;
export const PAPER_H = JAKE_PAGE.heightIn * 96;

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function PaperFrame({ doc, density, aiFields, onSelect, onFit, className, now }: PaperFrameProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  // 부모 너비를 따라 배율을 정합니다(종이보다 넓어도 키우지는 않음)
  useIsoLayoutEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const read = () => setWidth(el.clientWidth);
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const live = width > 0;
  const auto = density === "auto";
  const probe = usePageFit(probeRef, "normal", auto && live ? doc : null);
  const chosen: JakeDensity = auto ? (probe && probe.fill > 1 ? "compact" : "normal") : density;
  const fit = usePageFit(shownRef, chosen, live ? doc : null);

  // 부르는 쪽이 매번 새 함수를 넘겨도 같은 결과를 되풀이해 올리지 않도록 함수는 ref 로 들고 있습니다
  const onFitRef = useRef(onFit);
  useEffect(() => {
    onFitRef.current = onFit;
  }, [onFit]);
  useEffect(() => {
    // auto 는 probe 를 잰 뒤에야 보여 줄 판이 정해지므로 그 전 값은 올리지 않습니다
    if (fit && (!auto || probe)) onFitRef.current?.({ ...fit, density: chosen });
  }, [fit, chosen, auto, probe]);

  const scale = width > 0 ? Math.min(1, width / PAPER_W) : 1;
  const pages = Math.max(1, fit?.pages ?? 1);
  const sheet: CSSProperties = {
    position: "relative",
    width: PAPER_W,
    minHeight: PAPER_H * pages,
    transform: `scale(${scale})`,
    transformOrigin: "top left",
    background: "#fff",
  };

  return (
    <div
      ref={outerRef}
      className={className}
      style={{ position: "relative", width: "100%", maxWidth: PAPER_W, height: PAPER_H * pages * scale, overflow: "hidden" }}
    >
      <div ref={shownRef} style={sheet}>
        <ResumePaper doc={doc} density={chosen} aiFields={aiFields} onSelect={onSelect} now={now} />
        {Array.from({ length: pages - 1 }, (_, i) => (
          <div
            key={i}
            aria-hidden="true"
            data-page-break=""
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: PAPER_H * (i + 1),
              borderTop: "1px dashed rgba(0,0,0,0.45)",
              pointerEvents: "none",
            }}
          />
        ))}
      </div>
      {auto && (
        // 재기만 하는 normal 판: 화면 밖에 두고 보조 기술 · 탭 이동에서 뺍니다
        <div
          ref={probeRef}
          aria-hidden="true"
          inert
          style={{ position: "absolute", left: -10000, top: 0, width: PAPER_W, visibility: "hidden", pointerEvents: "none" }}
        >
          <ResumePaper doc={doc} density="normal" now={now} />
        </div>
      )}
    </div>
  );
}
