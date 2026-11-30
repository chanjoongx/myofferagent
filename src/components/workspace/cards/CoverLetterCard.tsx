"use client";

/**
 * 커버레터 카드. 작업이 도는 동안은 서버가 흘려 보내는 델타가 이 본문으로 흘러 들어오고(말풍선이 아니라),
 * 끝나면 최종 본문 · 단어 수 · 근거 없는 수치 경고가 붙습니다. 어조 칩은 같은 공고로 다시 씁니다:
 * 공고 본문을 알면 `text` 로 보내 서버가 주소를 다시 읽지 않게 합니다.
 */

import { useId, useState } from "react";
import { AlertTriangle, Check, Copy, Download, Lock } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import AiBadge from "@/components/ui/AiBadge";
import type { CoverLetter, LetterTone, PostingInput } from "@/lib/types";
import { useWorkspace } from "../context";
import { lockReason } from "../StageActions";
import { CardHead } from "./parts";
import { btnSmall, chip, chipOn, panel } from "../ui";

const TONES: LetterTone[] = ["concise", "warm", "formal"];

function fileSlug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "letter"
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 클립보드 API 미지원 또는 권한 거부 시 fallback
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }
}

export default function CoverLetterCard({
  data,
  streamingBody,
  postingInput,
}: {
  /** 끝난 편지. 스트리밍 중에는 없습니다 */
  data?: CoverLetter;
  /** 스트리밍 중인 본문 */
  streamingBody?: string;
  postingInput?: PostingInput;
}) {
  const { t } = useLanguage();
  const ws = useWorkspace();
  const lock = lockReason(ws, false);
  const [copied, setCopied] = useState(false);
  const toneLabelId = useId();
  const streaming = !data;
  const body = data?.body ?? streamingBody ?? "";
  const company = data?.company || postingInput?.company || "";
  const role = data?.role || postingInput?.role || "";
  const warnings = Array.isArray(data?.warnings) ? data.warnings : [];

  const download = () => {
    const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cover-letter-${fileSlug(company)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section className={`${panel} p-4 sm:p-5`} aria-label={t("card.letter")} aria-busy={streaming || undefined}>
      <CardHead
        label={t("card.letter")}
        aside={streaming ? <span className="text-[12px] text-text-secondary">{t("letter.writing")}</span> : <AiBadge kind="generated" />}
      />
      {(company || role) && (
        <h3 className="mt-3 text-base font-semibold tracking-[-0.01em] text-text-primary">{[company, role].filter(Boolean).join(" · ")}</h3>
      )}

      <div className="mt-4 whitespace-pre-wrap break-words rounded-xl border border-surface-border bg-surface px-4 py-3.5 text-[15px] leading-7 text-text-primary">
        {body}
        {streaming && <span aria-hidden className="ml-0.5 inline-block h-4 w-[2px] translate-y-[3px] animate-pulse bg-accent" />}
      </div>

      {data && (
        <>
          {warnings.length > 0 && (
            <p className="mt-3 flex items-start gap-2 text-[13px] leading-snug text-orange-400 light:text-orange-700">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {t("letter.warning", { items: warnings.join(", ") })}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 font-mono text-[13px] tabular-nums text-text-secondary">
              {t("letter.words", { count: String(data.wordCount) })}
            </span>
            <button
              type="button"
              className={btnSmall}
              onClick={async () => {
                if (await copyText(body)) {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-accent" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
              {copied ? t("letter.copied") : t("letter.copy")}
            </button>
            <button type="button" className={btnSmall} onClick={download}>
              <Download className="h-3.5 w-3.5" aria-hidden />
              {t("letter.download")}
            </button>
          </div>

          {postingInput && (
            <div className="mt-4 border-t border-surface-border pt-4">
              <p className="mb-2 text-[13px] text-text-secondary" id={toneLabelId}>
                {t("letter.rewrite")}
              </p>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby={toneLabelId}>
                {TONES.map((tone) => {
                  const current = tone === data.tone;
                  return (
                    <button
                      key={tone}
                      type="button"
                      aria-pressed={current}
                      disabled={current || ws.busy || !!lock}
                      title={lock && !current ? t(lock) : undefined}
                      className={`${chip} ${current ? chipOn : ""}`}
                      onClick={() =>
                        ws.runTask({ kind: "cover_letter", posting: postingInput, tone, length: data.length ?? "standard" })
                      }
                    >
                      {lock && !current && <Lock className="h-3.5 w-3.5" aria-hidden />}
                      {t(`tone.${tone}`)}
                      {lock && !current && <span className="sr-only"> ({t(lock)})</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
