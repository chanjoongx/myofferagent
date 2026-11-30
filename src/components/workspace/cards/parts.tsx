"use client";

/** 카드들이 함께 쓰는 작은 조각: 머리 줄 · 신선도 배지 · 점수 막대 */

import type { ReactNode } from "react";
import { useLanguage } from "@/lib/i18n-context";
import type { PostingFreshness } from "@/lib/types";
import { scoreTone, smallLabel } from "../ui";

export function CardHead({ label, aside }: { label: string; aside?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className={smallLabel}>{label}</p>
      {aside}
    </div>
  );
}

const FRESH_STYLE: Record<PostingFreshness, string> = {
  fresh: "bg-emerald-500/15 text-emerald-400 light:text-emerald-700",
  aging: "bg-yellow-500/15 text-yellow-400 light:text-yellow-700",
  stale: "bg-orange-500/15 text-orange-400 light:text-orange-700",
  expired: "bg-red-500/15 text-red-400 light:text-red-600",
  unknown: "bg-surface-border/60 text-text-secondary",
};

/** 게시일 신선도. 색만으로 뜻을 전하지 않도록 글자 라벨을 늘 함께 씁니다 */
export function FreshnessBadge({ freshness }: { freshness: PostingFreshness | undefined }) {
  const { t } = useLanguage();
  const key: PostingFreshness = freshness && freshness in FRESH_STYLE ? freshness : "unknown";
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-medium ${FRESH_STYLE[key]}`}>
      {t(`fresh.${key}`)}
    </span>
  );
}

/** 이름 · 점수 · 막대 한 줄. 막대 색은 점수 비율로(낮으면 주황) */
export function ScoreBar({ label, score, max }: { label: string; score: number; max: number }) {
  const safeMax = max > 0 ? max : 1;
  const ratio = Math.max(0, Math.min(1, score / safeMax));
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
        <span className="text-text-primary">{label}</span>
        <span className="font-mono tabular-nums text-text-secondary">
          {score}/{max}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-border">
        <div className={`h-full rounded-full transition-[width] duration-500 ${scoreTone(ratio)}`} style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}

export function KeywordChips({ items, tone }: { items: string[]; tone: "good" | "gap" }) {
  if (!items.length) return null;
  const cls =
    tone === "good"
      ? "bg-emerald-500/15 text-emerald-400 light:text-emerald-700"
      : "bg-orange-500/15 text-orange-400 light:text-orange-700";
  return (
    <ul className="flex flex-wrap gap-1.5">
      {items.map((kw, i) => (
        <li key={`${kw}-${i}`} className={`rounded-full px-2.5 py-0.5 text-[12px] ${cls}`}>
          {kw}
        </li>
      ))}
    </ul>
  );
}
