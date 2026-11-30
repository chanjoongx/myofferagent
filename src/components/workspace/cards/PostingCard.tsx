"use client";

/**
 * 서버가 읽어 온 공고의 머리 정보. 본문은 그리지 않습니다(작업 공간이 들고 있다가 다음 작업에 되돌려 보냄).
 * 모델이 만든 것이 아니라 공고 페이지 · 공급자 API 에서 읽은 것이므로 AI 표시를 달지 않습니다.
 */

import { CalendarDays, ExternalLink } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { isSafeUrl } from "@/lib/url-utils";
import type { ResolvedPosting } from "@/lib/types";
import { CardHead, FreshnessBadge } from "./parts";
import { btnSmall, panel } from "../ui";

export default function PostingCard({ data }: { data: ResolvedPosting }) {
  const { t } = useLanguage();
  const url = typeof data.url === "string" && isSafeUrl(data.url) ? data.url : "";
  const source = data.source ? t(`source.${data.source}`) : "";

  return (
    <section className={`${panel} p-4 sm:p-5`} aria-label={t("card.posting")}>
      <CardHead label={t("card.posting")} aside={source ? <span className="text-[12px] text-text-secondary">{source}</span> : undefined} />
      <h3 className="mt-3 text-base font-semibold tracking-[-0.01em] text-text-primary">{data.company || t("task.pasted")}</h3>
      {data.title && <p className="mt-0.5 text-sm text-text-secondary">{data.title}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-text-secondary">
        {data.location && <span>{data.location}</span>}
        {data.datePosted && (
          <span className="inline-flex items-center gap-1">
            <CalendarDays className="h-3.5 w-3.5" aria-hidden />
            {t("posting.posted", { date: data.datePosted })}
          </span>
        )}
        {data.validThrough && <span>{t("posting.closes", { date: data.validThrough })}</span>}
        <FreshnessBadge freshness={data.freshness} />
      </div>
      {url && (
        <a href={url} target="_blank" rel="noopener noreferrer" className={`${btnSmall} mt-4`}>
          {t("posting.open")}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
      )}
    </section>
  );
}
