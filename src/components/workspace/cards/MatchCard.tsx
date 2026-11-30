"use client";

/**
 * 적합도 분석 카드 (예전 ChatInterface 안의 MatchResultCard 를 꺼냄)
 * 수정 제안에 서버가 찾아 둔 위치(`target`)가 있으면 [적용] 이 모델 호출 없이 그 줄을 바꿉니다.
 * 적용한 뒤에는 "적용됨" 과 [되돌리기] 를 보여 줍니다. 제안을 받은 뒤 사용자가 그 줄을 고쳤으면 덮어쓰지 않습니다.
 */

import { useState } from "react";
import { Check, FileText, Lock, Undo2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { useToast } from "@/components/ui/Toast";
import AiBadge from "@/components/ui/AiBadge";
import { applyBulletReplace, undoBulletReplace } from "@/lib/session/resume-edits";
import type { MatchAnalysis, PostingInput } from "@/lib/types";
import { useWorkspace } from "../context";
import { lockReason } from "../StageActions";
import { CardHead, FreshnessBadge, KeywordChips, ScoreBar } from "./parts";
import { btnSmall, btnSmallPrimary, panel, scoreText } from "../ui";

export default function MatchCard({
  data,
  postingInput,
  hideSummary = false,
}: {
  data: MatchAnalysis;
  /** 이 답이 가리키는 공고 (본문을 알면 `text` 포함). [커버레터 쓰기] 가 같은 공고로 보냅니다 */
  postingInput?: PostingInput;
  /** 말풍선이 이미 같은 요약을 보여 주면 카드에서는 빼서 두 번 읽히지 않게 합니다 */
  hideSummary?: boolean;
}) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const ws = useWorkspace();
  /** 적용한 제안 번호 → 적용 전 AI 표시 여부 */
  const [applied, setApplied] = useState<Record<number, { wasAi: boolean }>>({});

  const company = data.company || data.posting?.company || "";
  const title = data.role || data.posting?.title || "";
  const posting: PostingInput | null =
    postingInput ??
    (data.posting?.url ? { url: data.posting.url, ...(company ? { company } : {}), ...(title ? { role: title } : {}) } : null);

  const writeLetter = () => {
    if (posting) ws.runTask({ kind: "cover_letter", posting, tone: "concise", length: "standard" });
    else ws.openForm({ kind: "posting", mode: "cover", tab: "paste", company, role: title });
  };

  const lock = lockReason(ws, false);
  const req = data.skillMatch?.required?.percentage ?? 0;
  const pref = data.skillMatch?.preferred?.percentage ?? 0;

  return (
    <section className={`${panel} space-y-5 p-4 sm:p-5`} aria-label={t("card.match")}>
      <CardHead label={t("card.match")} aside={<AiBadge kind="generated" />} />

      <div className="flex items-start gap-4">
        <div className="shrink-0 text-center">
          <p className={`font-mono text-4xl font-semibold leading-none tabular-nums tracking-[-0.05em] ${scoreText(data.matchScore / 100)}`}>
            {data.matchScore}
          </p>
          <p className="mt-1 text-[12px] text-text-secondary">/100</p>
        </div>
        <div className="min-w-0 flex-1">
          {(company || title) && (
            <p className="text-base font-semibold tracking-[-0.01em] text-text-primary">
              {[company, title].filter(Boolean).join(" · ")}
            </p>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-text-secondary">{t("match.subtitle")}</span>
            {data.posting && <FreshnessBadge freshness={data.posting.freshness} />}
          </div>
        </div>
      </div>

      {!hideSummary && data.summary && <p className="text-sm leading-relaxed text-text-primary">{data.summary}</p>}

      <div className="grid gap-3 sm:grid-cols-2">
        <ScoreBar label={t("match.requiredSkills")} score={req} max={100} />
        <ScoreBar label={t("match.preferredSkills")} score={pref} max={100} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {data.keywordGap?.matched?.length > 0 && (
          <div>
            <h4 className="mb-2 text-[13px] font-medium text-text-secondary">{t("match.matchedKeywords")}</h4>
            <KeywordChips items={data.keywordGap.matched} tone="good" />
          </div>
        )}
        {data.keywordGap?.missing?.length > 0 && (
          <div>
            <h4 className="mb-2 text-[13px] font-medium text-text-secondary">{t("match.missingKeywords")}</h4>
            <KeywordChips items={data.keywordGap.missing} tone="gap" />
          </div>
        )}
      </div>

      {data.resumeEdits?.length > 0 && (
        <div>
          <h4 className="mb-2 text-[13px] font-medium text-text-secondary">{t("match.suggestedEdits")}</h4>
          <ol className="space-y-2">
            {data.resumeEdits.map((edit, i) => {
              const done = applied[i];
              return (
                <li key={i} className="rounded-xl border border-surface-border bg-surface p-3.5 text-sm">
                  <p className="text-[12px] font-medium text-accent">{edit.section}</p>
                  {/* 옛 문장은 적용한 뒤에도 취소선을 남기고 더 흐리게 둡니다(지우면 두 문장이 다 들어간 것처럼 읽혔습니다) */}
                  <p className={`mt-1.5 text-text-secondary ${done ? "opacity-60" : ""}`}>
                    <span className="sr-only">{t("match.before")}: </span>
                    <span className="line-through decoration-text-secondary/50">{edit.original}</span>
                  </p>
                  <p className="mt-1 text-text-primary">
                    <span className="sr-only">{t("match.after")}: </span>
                    {edit.suggested}
                  </p>
                  {edit.reason && <p className="mt-1.5 text-[13px] leading-snug text-text-secondary">{edit.reason}</p>}
                  {edit.target && (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {done ? (
                        <>
                          <span className="inline-flex items-center gap-1 text-[13px] font-medium text-accent" role="status">
                            <Check className="h-3.5 w-3.5" aria-hidden />
                            {t("match.applied")}
                          </span>
                          <button
                            type="button"
                            className={btnSmall}
                            onClick={() => {
                              const ok = undoBulletReplace(edit.target!, edit.original, edit.suggested, done.wasAi);
                              if (!ok) toast(t("match.undoFailed"), "error");
                              setApplied((prev) => {
                                const next = { ...prev };
                                delete next[i];
                                return next;
                              });
                            }}
                          >
                            <Undo2 className="h-3.5 w-3.5" aria-hidden />
                            {t("match.undo")}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className={btnSmallPrimary}
                          onClick={() => {
                            const res = applyBulletReplace(edit.target!, edit.suggested, edit.original);
                            if (!res.ok) {
                              toast(t("match.applyFailed"), "error");
                              return;
                            }
                            setApplied((prev) => ({ ...prev, [i]: { wasAi: res.wasAi } }));
                          }}
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden />
                          {t("match.apply")}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-t border-surface-border pt-4">
        <button type="button" className={btnSmallPrimary} disabled={ws.busy || !!lock} title={lock ? t(lock) : undefined} onClick={writeLetter}>
          {lock ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <FileText className="h-3.5 w-3.5" aria-hidden />}
          {t("match.writeLetter")}
          {lock && <span className="sr-only"> ({t(lock)})</span>}
        </button>
      </div>
    </section>
  );
}
