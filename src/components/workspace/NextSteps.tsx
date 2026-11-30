"use client";

/** 다음 행동 칩 (`lib/session/next-steps.ts` 가 정한 것). 모델 호출 없이 정해지고, AI 가 잠기면 자물쇠와 함께 꺼집니다 */

import { ArrowRight, Lock } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import type { NextStep } from "@/lib/session/next-steps";
import { chip } from "./ui";

export default function NextSteps({
  steps,
  disabled,
  onPick,
}: {
  steps: NextStep[];
  disabled: boolean;
  onPick: (step: NextStep) => void;
}) {
  const { t } = useLanguage();
  if (!steps.length) return null;
  return (
    <div role="group" aria-label={t("next.label")} className="mb-2.5 flex flex-wrap items-center gap-2">
      {steps.map((s) => (
        <button
          key={s.id}
          type="button"
          disabled={disabled || s.locked}
          title={s.locked ? t("next.locked") : undefined}
          className={`${chip} hover:text-accent`}
          onClick={() => onPick(s)}
        >
          {s.locked ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <ArrowRight className="h-3.5 w-3.5 text-accent" aria-hidden />}
          {t(`next.${s.id}`)}
          {s.locked && <span className="sr-only"> ({t("next.locked")})</span>}
        </button>
      ))}
    </div>
  );
}
