"use client";

/**
 * 불릿 대안 카드. 불릿마다 원문 유지와 대안들 가운데 하나를 고르고(라디오), 초안 모드는 넣을 문장을 체크합니다.
 * [고른 것 적용] 은 모델을 다시 부르지 않고 `locate.ts` 로 그 항목의 줄을 바꾸거나 끝에 더합니다.
 */

import { useId, useState } from "react";
import { Check } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { useToast } from "@/components/ui/Toast";
import AiBadge from "@/components/ui/AiBadge";
import { applyBulletChoices } from "@/lib/session/resume-edits";
import type { BulletSuggestions } from "@/lib/types";
import { CardHead } from "./parts";
import { btnSmallPrimary, panel } from "../ui";

function OptionText({ text, style, why }: { text: string; style: string; why: string }) {
  const { t } = useLanguage();
  return (
    <span className="min-w-0">
      <span className="block text-sm leading-relaxed text-text-primary">{text}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-text-secondary">
        <span className="rounded border border-surface-border px-1.5 leading-5">{t(`bullets.style.${style}`)}</span>
        {why && <span className="leading-snug">{why}</span>}
      </span>
    </span>
  );
}

export default function BulletSuggestionsCard({ data }: { data: BulletSuggestions }) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const baseId = useId();
  const draft = data.mode === "draft";
  /** improve: 불릿 번호 → 고른 대안 번호 (-1 은 원문 유지) */
  const [picks, setPicks] = useState<Record<number, number>>({});
  /** draft: "불릿:대안" 으로 체크한 것 */
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [appliedCount, setAppliedCount] = useState<number | null>(null);

  const items = Array.isArray(data.items) ? data.items : [];

  const apply = () => {
    const replacements = draft
      ? []
      : items.flatMap((it, i) => {
          const pick = picks[i] ?? -1;
          const opt = pick >= 0 ? it.options?.[pick] : undefined;
          return opt && it.original ? [{ original: it.original, text: opt.text }] : [];
        });
    const additions = draft
      ? items.flatMap((it, i) => (it.options ?? []).filter((_, j) => checked.has(`${i}:${j}`)).map((o) => o.text))
      : [];
    if (!replacements.length && !additions.length) {
      toast(t("bullets.nothing"), "info");
      return;
    }
    const n = applyBulletChoices({ section: data.section, id: data.id }, replacements, additions);
    setAppliedCount(n);
    if (n === 0) toast(t("match.applyFailed"), "error");
  };

  return (
    <section className={`${panel} space-y-4 p-4 sm:p-5`} aria-label={t("card.bullets")}>
      <CardHead label={t("card.bullets")} aside={<AiBadge kind="generated" />} />
      {data.entryLabel && <h3 className="text-base font-semibold tracking-[-0.01em] text-text-primary">{data.entryLabel}</h3>}

      <ol className="space-y-3">
        {items.map((it, i) => {
          const options = Array.isArray(it.options) ? it.options : [];
          const name = `${baseId}-b${i}`;
          return (
            <li key={i}>
              <fieldset className="rounded-xl border border-surface-border bg-surface p-3.5">
                <legend className="px-1 text-[12px] font-medium text-text-secondary">{t("bullets.line", { n: String(i + 1) })}</legend>
                {!draft && it.original && <p className="mb-3 text-sm leading-relaxed text-text-secondary">{it.original}</p>}
                {options.length === 0 ? (
                  <p className="text-[13px] text-text-secondary">{t("bullets.noOptions")}</p>
                ) : draft ? (
                  <div className="space-y-2">
                    {options.map((o, j) => {
                      const key = `${i}:${j}`;
                      return (
                        <label key={j} className="flex cursor-pointer items-start gap-3 rounded-lg p-1.5 hover:bg-surface-elevated">
                          <input
                            type="checkbox"
                            className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                            checked={checked.has(key)}
                            onChange={(e) =>
                              setChecked((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(key);
                                else next.delete(key);
                                return next;
                              })
                            }
                          />
                          <OptionText text={o.text} style={o.style} why={o.why} />
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <div className="space-y-2">
                    <label className="flex cursor-pointer items-start gap-3 rounded-lg p-1.5 hover:bg-surface-elevated">
                      <input
                        type="radio"
                        name={name}
                        className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                        checked={(picks[i] ?? -1) === -1}
                        onChange={() => setPicks((p) => ({ ...p, [i]: -1 }))}
                      />
                      <span className="text-sm text-text-primary">{t("bullets.keep")}</span>
                    </label>
                    {options.map((o, j) => (
                      <label key={j} className="flex cursor-pointer items-start gap-3 rounded-lg p-1.5 hover:bg-surface-elevated">
                        <input
                          type="radio"
                          name={name}
                          className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                          checked={picks[i] === j}
                          onChange={() => setPicks((p) => ({ ...p, [i]: j }))}
                        />
                        <OptionText text={o.text} style={o.style} why={o.why} />
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-3 border-t border-surface-border pt-4">
        <button type="button" className={btnSmallPrimary} onClick={apply}>
          <Check className="h-3.5 w-3.5" aria-hidden />
          {t("bullets.apply")}
        </button>
        {appliedCount !== null && appliedCount > 0 && (
          <span role="status" className="text-[13px] text-accent">
            {t("bullets.applied", { count: String(appliedCount) })}
          </span>
        )}
      </div>
    </section>
  );
}
