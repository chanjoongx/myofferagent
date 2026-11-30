"use client";

/**
 * 공고 검색 결과 (예전 `components/jobs/JobCard.tsx` 를 옮김)
 * 카드마다 [적합도 분석] [커버레터] 가 그 공고로 작업을 엽니다. 서버가 게시 중임을 확인한 주소(live)만 곧바로
 * 돌리고, 확인하지 못한 주소는 공고 양식의 링크 탭에 채워 사용자가 보고 보내게 합니다(모델이 고른 주소라서,
 * lib/session/job-action.ts). 주소가 없거나 안전하지 않으면 붙여넣기 탭으로 엽니다.
 */

import { CalendarDays, CircleCheck, ExternalLink, FileText, Lock, Scale } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { isSafeUrl } from "@/lib/url-utils";
import { jobCardAction, type JobCardMode } from "@/lib/session/job-action";
import type { JobSearchResult } from "@/lib/types";
import AiBadge from "@/components/ui/AiBadge";
import { useWorkspace } from "../context";
import { lockReason } from "../StageActions";
import { CardHead } from "./parts";
import { btnSmall, btnSmallPrimary } from "../ui";

/* ── 근무 형태 스타일 (모듈 최상위에서 1회 생성) ── */
const TYPE_STYLES: Record<JobSearchResult["type"], { labelKey: string; className: string }> = {
  remote: { labelKey: "job.remote", className: "bg-emerald-500/15 text-emerald-400 light:text-emerald-700" },
  onsite: { labelKey: "job.onsite", className: "bg-blue-500/15 text-blue-400 light:text-blue-700" },
  hybrid: { labelKey: "job.hybrid", className: "bg-purple-500/15 text-purple-400 light:text-purple-700" },
};

const TYPE_FALLBACK = { labelKey: "job.onsite", className: "bg-gray-500/15 text-gray-400 light:text-gray-600" };

function MiniMatchRing({ value }: { value: number }) {
  const { t } = useLanguage();
  const r = 19;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, value));
  const offset = c - (clamped / 100) * c;

  return (
    <div className="flex shrink-0 flex-col items-center gap-0.5">
      <div className="relative flex items-center justify-center" role="img" aria-label={t("job.matchLabel", { value: String(value) })}>
        <svg width="48" height="48" viewBox="0 0 48 48" aria-hidden>
          <circle cx="24" cy="24" r={r} fill="none" stroke="currentColor" strokeWidth="3" className="text-surface-border" />
          <circle
            cx="24"
            cy="24"
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className="text-accent"
            transform="rotate(-90 24 24)"
          />
        </svg>
        <span aria-hidden className="absolute font-mono text-[12px] font-semibold tabular-nums">
          {value}
        </span>
      </div>
      {/* 보이는 라벨: 모델이 검색 결과만 보고 낸 추정치라 "예상" 을 붙입니다(정식 분석은 [적합도 분석]) */}
      <span aria-hidden className="whitespace-nowrap text-[12px] leading-none text-text-secondary">
        {t("job.matchCaption")}
      </span>
    </div>
  );
}

function badge(cls: string) {
  return `inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] font-medium ${cls}`;
}

export function JobCard({ job }: { job: JobSearchResult }) {
  const { t } = useLanguage();
  const ws = useWorkspace();
  const typeInfo = TYPE_STYLES[job.type] ?? TYPE_FALLBACK;
  const url = typeof job.url === "string" && isSafeUrl(job.url) ? job.url : "";
  const reason = lockReason(ws, false);
  const blocked = ws.busy || !!reason;

  const run = (mode: JobCardMode) => {
    const action = jobCardAction(job, mode);
    if (action.type === "run") {
      ws.runTask(action.task);
      return;
    }
    ws.openForm({
      kind: "posting",
      mode: action.mode,
      tab: action.tab,
      company: action.company,
      role: action.role,
      ...(action.url ? { url: action.url } : {}),
      ...(action.confirmLink ? { notice: t("job.linkConfirm") } : {}),
    });
  };

  return (
    <article className="rounded-2xl border border-surface-border bg-surface p-4 transition-colors hover:border-text-secondary/40">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-base font-semibold tracking-[-0.01em]">{job.company}</h3>
          <p className="mt-0.5 line-clamp-2 text-sm text-text-secondary">{job.position}</p>
        </div>
        <MiniMatchRing value={job.estimatedMatch} />
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {job.location && <span className="mr-1 text-[13px] text-text-secondary">{job.location}</span>}
        <span className={badge(typeInfo.className)}>{t(typeInfo.labelKey)}</span>
        {/* 스폰서십 여부: 이 앱의 주 사용자는 미국 취업 자격이 없어서, "불가"는 매칭률보다 먼저 봐야 하는 정보입니다. */}
        {job.sponsorship === "no-sponsorship" && (
          <span className={badge("bg-red-500/15 text-red-400 light:text-red-600")}>{t("job.noSponsorship")}</span>
        )}
        {job.sponsorship === "sponsors" && (
          <span className={badge("bg-emerald-500/15 text-emerald-400 light:text-emerald-700")}>{t("job.sponsors")}</span>
        )}
        {/* 게시일: Scout이 검색 결과에서 실제로 본 문자열만 옵니다 (추측 금지 규칙). 라벨은 sr-only 로 붙입니다:
            일반 span의 aria-label은 ARIA에서 금지라 스크린리더 대부분이 무시합니다. */}
        {job.postedDate && (
          <span className="inline-flex items-center gap-1 text-[12px] text-text-secondary">
            <CalendarDays className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">{t("job.posted")}: </span>
            {job.postedDate}
          </span>
        )}
        {/* 서버가 공급자 보드(Greenhouse · Lever · Ashby) API 로 게시 중임을 확인한 공고에만 표시합니다.
            그 밖의 주소는 서버가 열지 않으므로(postings/verify-links.ts) 표시가 없는 것이 보통이고,
            "확인 못 함" 을 카드마다 붙이면 대부분의 카드에 경고처럼 보여 뺐습니다. 닫힌 공고는 이미 빠져 있습니다 */}
        {job.linkStatus === "live" && (
          <span className={badge("bg-emerald-500/10 text-emerald-400 light:text-emerald-700")}>
            <CircleCheck className="h-3.5 w-3.5" aria-hidden />
            {t("job.linkLive")}
          </span>
        )}
      </div>

      {job.requirements?.length > 0 && (
        <p className="mt-3 line-clamp-2 text-[13px] leading-relaxed text-text-secondary">
          {job.requirements.slice(0, 4).join(", ")}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className={btnSmallPrimary} disabled={blocked} title={reason ? t(reason) : undefined} onClick={() => run("match")}>
          {reason ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <Scale className="h-3.5 w-3.5" aria-hidden />}
          {t("job.analyze")}
          <span className="sr-only">: {job.company}</span>
          {reason && <span className="sr-only"> ({t(reason)})</span>}
        </button>
        <button type="button" className={btnSmall} disabled={blocked} title={reason ? t(reason) : undefined} onClick={() => run("cover")}>
          {reason ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <FileText className="h-3.5 w-3.5" aria-hidden />}
          {t("job.coverLetter")}
          <span className="sr-only">: {job.company}</span>
          {reason && <span className="sr-only"> ({t(reason)})</span>}
        </button>
        {url && (
          <a href={url} target="_blank" rel="noopener noreferrer" className={btnSmall}>
            {t("job.viewPosting")}
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">: {job.company}</span>
          </a>
        )}
      </div>
    </article>
  );
}

/** 검색 결과 묶음: 한 열 목록. 공고 카드는 모델이 모은 결과라 "AI 생성" 표시를 묶음에 답니다 */
export default function JobResults({ jobs }: { jobs: JobSearchResult[] }) {
  const { t } = useLanguage();
  return (
    <section className="space-y-3" aria-label={t("card.jobs", { count: String(jobs.length) })}>
      <CardHead label={t("card.jobs", { count: String(jobs.length) })} aside={<AiBadge kind="generated" />} />
      <ul className="space-y-3">
        {jobs.map((job, idx) => (
          <li key={`${job.company}-${idx}`}>
            <JobCard job={job} />
          </li>
        ))}
      </ul>
    </section>
  );
}
