"use client";

/**
 * ATS 점검 카드 (예전 `components/resume/ATSScoreCard.tsx` 를 옮김)
 * 예전 모양은 세로로 700px 가까이 되어 답 말풍선을 화면 밖으로 밀어냈습니다. 점수와 섹션을 나란히 두어 줄였고,
 * 키워드 25점을 무엇에 견줘 채점했는지(`target`)를 머리에 밝힙니다(같은 이력서라도 공고마다 점수가 다릅니다).
 */

import { useLanguage } from "@/lib/i18n-context";
import AiBadge from "@/components/ui/AiBadge";
import type { ATSAnalysis } from "@/lib/types";
import { CardHead, KeywordChips, ScoreBar } from "./parts";
import { panel, scoreText } from "../ui";

const SECTION_KEYS: { key: keyof ATSAnalysis["sections"]; i18nKey: string }[] = [
  { key: "formatCompatibility", i18nKey: "ats.formatCompatibility" },
  { key: "keywordOptimization", i18nKey: "ats.keywordOptimization" },
  { key: "achievementQuality", i18nKey: "ats.achievementQuality" },
  { key: "structuralCompleteness", i18nKey: "ats.structuralCompleteness" },
  { key: "readability", i18nKey: "ats.readability" },
  { key: "grammar", i18nKey: "ats.grammar" },
];

function ScoreRing({ score }: { score: number }) {
  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center" aria-hidden>
      <svg width="96" height="96" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={radius} fill="none" stroke="currentColor" strokeWidth="7" className="text-surface-border" />
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={`${scoreText(clamped / 100)} transition-[stroke-dashoffset] duration-700`}
          transform="rotate(-90 48 48)"
        />
      </svg>
      <span className="absolute font-mono text-2xl font-semibold tabular-nums tracking-[-0.04em]">{score}</span>
    </div>
  );
}

export function atsTargetLabel(analysis: ATSAnalysis, t: (k: string, p?: Record<string, string>) => string): string | null {
  const target = analysis.target;
  if (target?.kind === "posting") {
    const posting = [target.company, target.title].filter(Boolean).join(" · ");
    return posting ? t("ats.target.posting", { posting }) : null;
  }
  if (target?.kind === "role" && target.role) return t("ats.target.role", { role: target.role });
  return null;
}

export default function ATSScoreCard({ analysis }: { analysis: ATSAnalysis }) {
  const { t } = useLanguage();
  const target = atsTargetLabel(analysis, t);
  const missing = analysis.sections?.keywordOptimization?.missing ?? [];

  return (
    <section className={`${panel} space-y-5 p-4 sm:p-5`} aria-label={t("ats.title")}>
      {/* 규칙 65점 + 모델 35점이 섞인 결과라 "AI 활용" 표시 (기계 판독 속성은 감싸는 요소에) */}
      <CardHead label={t("card.ats")} aside={<AiBadge kind="composite" />} />

      <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
        <div className="flex items-center gap-4 sm:w-36 sm:flex-col sm:items-center sm:text-center">
          <ScoreRing score={analysis.overallScore} />
          <div>
            <p className="text-sm font-medium text-text-primary">
              {t("ats.title")}
              <span className="sr-only">: {analysis.overallScore}/100</span>
            </p>
            {target && <p className="mt-0.5 text-[13px] leading-snug text-text-secondary">{target}</p>}
          </div>
        </div>

        <div className="grid min-w-0 flex-1 gap-x-5 gap-y-3 sm:grid-cols-2">
          {SECTION_KEYS.map(({ key, i18nKey }) => {
            const sec = analysis.sections?.[key];
            if (!sec) return null;
            return <ScoreBar key={key} label={t(i18nKey)} score={sec.score ?? 0} max={sec.maxScore || 1} />;
          })}
        </div>
      </div>

      {missing.length > 0 && (
        <div>
          <h4 className="mb-2 text-[13px] font-medium text-text-secondary">{t("ats.missing")}</h4>
          <KeywordChips items={missing} tone="gap" />
        </div>
      )}

      {analysis.topStrengths?.length > 0 && (
        <div>
          <h4 className="mb-2 text-[13px] font-medium text-text-secondary">{t("ats.strengths")}</h4>
          <KeywordChips items={analysis.topStrengths} tone="good" />
        </div>
      )}

      {analysis.criticalImprovements?.length > 0 && (
        <div>
          <h4 className="mb-2 text-[13px] font-medium text-text-secondary">{t("ats.improvements")}</h4>
          <ul className="space-y-1.5 text-sm leading-relaxed text-text-primary">
            {analysis.criticalImprovements.map((item, i) => (
              <li key={`${item}-${i}`} className="flex gap-2">
                <span aria-hidden className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-orange-400 light:bg-orange-600" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
