"use client";

/**
 * 에이전트가 낸 보기(`offer_choices`). 타자 대신 고르게 해 입력의 변수를 줄입니다.
 * 단일 선택은 누르면 곧바로 그 라벨을 채팅으로 보냅니다(대화 사슬 유지). 복수 선택은 토글한 뒤 보냅니다.
 */

import { useState } from "react";
import { Send } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import type { ChoicePrompt } from "@/lib/types";
import { chip, chipOn, btnSmallPrimary } from "./ui";

export default function ChoiceBar({
  prompt,
  disabled,
  onSend,
}: {
  prompt: ChoicePrompt;
  disabled: boolean;
  onSend: (text: string) => void;
}) {
  const { t } = useLanguage();
  const [picked, setPicked] = useState<string[]>([]);

  return (
    <div role="group" aria-label={prompt.question} className="mb-2.5">
      <p className="mb-2 text-sm font-medium text-text-primary">{prompt.question}</p>
      <div className="flex flex-wrap items-center gap-2">
        {prompt.options.map((o) => {
          const on = picked.includes(o.label);
          return (
            <button
              key={o.label}
              type="button"
              disabled={disabled}
              title={o.description}
              {...(prompt.multiple ? { "aria-pressed": on } : {})}
              className={`${chip} ${on ? chipOn : ""} max-w-full text-left`}
              onClick={() => {
                if (!prompt.multiple) {
                  onSend(o.label);
                  return;
                }
                setPicked((prev) => (prev.includes(o.label) ? prev.filter((x) => x !== o.label) : [...prev, o.label]));
              }}
            >
              <span className="truncate">{o.label}</span>
              {o.description && <span className="sr-only">: {o.description}</span>}
            </button>
          );
        })}
        {prompt.multiple && (
          <button
            type="button"
            className={btnSmallPrimary}
            disabled={disabled || picked.length === 0}
            onClick={() => onSend(picked.join(", "))}
          >
            <Send className="h-3.5 w-3.5" aria-hidden />
            {t("choices.send")}
          </button>
        )}
      </div>
      {prompt.allowOther && <p className="mt-1.5 text-[12px] text-text-secondary">{t("choices.other")}</p>}
    </div>
  );
}
