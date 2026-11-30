"use client";

/**
 * AI 결과 옆의 짧은 표시 (`lib/ai-label.ts`)
 *  - 기본: "AI 생성" / "AI 활용" 글자 표시. 채팅 카드에 씁니다.
 *  - compact: "AI" 두 글자와 화면 낭독기용 설명. 이력서 패널처럼 자리가 좁은 곳에 씁니다.
 * 색은 보조 글자색 그대로입니다(투명도를 낮추면 대비 4.5:1 을 못 넘깁니다).
 */

import { useLanguage } from "@/lib/i18n-context";
import type { AiKind } from "@/lib/ai-label";

export default function AiBadge({
  kind = "generated",
  compact = false,
  className = "",
}: {
  kind?: AiKind;
  compact?: boolean;
  className?: string;
}) {
  const { t } = useLanguage();

  if (compact) {
    const hint = t("ai.fieldsHint");
    return (
      <span
        title={hint}
        className={`inline-flex shrink-0 items-center rounded border border-surface-border px-1 text-[11px] font-semibold uppercase leading-[14px] tracking-[0.04em] text-text-secondary ${className}`}
      >
        AI
        <span className="sr-only">: {hint}</span>
      </span>
    );
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded border border-surface-border px-1.5 text-[12px] font-medium leading-5 text-text-secondary ${className}`}
    >
      {t(kind === "generated" ? "ai.generated" : "ai.assisted")}
    </span>
  );
}
