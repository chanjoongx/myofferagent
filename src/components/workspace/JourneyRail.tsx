"use client";

/**
 * 진행 단계 레일 (예전 에이전트 여섯 개 목록을 대체)
 * ------------------------------------------------------------------
 * 사용자가 떠올리는 것은 에이전트 이름이 아니라 "지금 어디까지 했나" 입니다. 네 단계를 번호와 함께 보여 주고,
 * 값은 모두 실제 데이터에서 계산합니다(완성도 · ATS 점수 · 받은 공고 수 · 매칭 점수). 단계를 누르면 런처 카드와
 * 같은 행동이 열립니다. 에이전트를 손으로 고르는 기능은 없앴습니다(작업이 알맞은 에이전트를 부릅니다).
 *
 * md ~ xl 사이는 번호만 보이는 좁은 레일이고, 행동은 오른쪽으로 펼쳐지는 패널로 엽니다. 폰은 위 막대의 메뉴 안에
 * 같은 내용을 서랍(`variant="drawer"`)으로 그립니다.
 */

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { KeyRound, Languages, Lock, Monitor, Moon, Plus, Sun } from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";
import { useLanguage } from "@/lib/i18n-context";
import { useTheme, type Theme } from "@/lib/theme-context";
import { maskApiKey } from "@/lib/agent-client";
import type { KeyProvider } from "@/lib/key-shape";
import { keyLabel } from "@/lib/session/key-access";
import { stageDone, currentStage, type JourneyStats } from "@/lib/session/next-steps";
import StageActions, { type Stage } from "./StageActions";
import { smallLabel } from "./ui";

const THEME_OPTIONS: { value: Theme; icon: typeof Sun; labelKey: string }[] = [
  { value: "light", icon: Sun, labelKey: "theme.light" },
  { value: "dark", icon: Moon, labelKey: "theme.dark" },
  { value: "system", icon: Monitor, labelKey: "theme.system" },
];

const STAGES: Stage[] = [1, 2, 3, 4];

/** 단계 옆에 보일 값. 없으면 "아직 없음" */
export function stageValue(stage: Stage, stats: JourneyStats, t: (k: string, p?: Record<string, string>) => string): string {
  switch (stage) {
    case 1:
      return t("ws.stage.1.value", { percent: String(stats.resumePercent) });
    case 2:
      return stats.atsScore !== null
        ? t("ws.stage.2.ats", { score: String(stats.atsScore) })
        : t("ws.stage.2.rules", { score: String(Math.round(stats.rulesScore)) }); // 레일은 한눈에 보는 값이라 정수로(자세한 값은 편집 탭의 규칙 점검)
    case 3:
      return stats.jobsCount > 0 ? t("ws.stage.3.count", { count: String(stats.jobsCount) }) : t("ws.stage.none");
    case 4:
      if (stats.matchScore !== null) return t("ws.stage.4.match", { score: String(stats.matchScore) });
      return stats.letterReady ? t("ws.stage.4.letter") : t("ws.stage.none");
  }
}

export interface RailControls {
  onNewConversation: () => void;
  busy: boolean;
  aiLocked: boolean;
  usingOwnKey: boolean;
  userKey: string | null;
  /** 그 키의 공급자 (화면에 "Anthropic(Claude) 키" 처럼 보입니다) */
  keyProvider: KeyProvider | null;
  onForgetKey: () => void;
}

export default function JourneyRail({
  stats,
  controls,
  variant = "rail",
  onAction,
}: {
  stats: JourneyStats;
  controls: RailControls;
  variant?: "rail" | "drawer";
  /** 서랍에서 행동을 고르면 서랍을 닫도록 */
  onAction?: () => void;
}) {
  const { locale, setLocale, href, t } = useLanguage();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState<Stage | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const drawer = variant === "drawer";
  const done = stageDone(stats);
  const current = currentStage(stats);

  /* 좁은 레일의 펼침 패널은 본문 위에 뜨므로 바깥을 누르거나 Escape 로 닫습니다 */
  useEffect(() => {
    if (open === null || drawer) return;
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, drawer]);

  return (
    <div
      ref={rootRef}
      className={
        drawer
          ? "flex flex-col bg-surface"
          : "relative z-20 hidden shrink-0 flex-col border-r border-surface-border bg-surface md:flex md:w-[76px] xl:w-60"
      }
    >
      {!drawer && (
        <Link
          href={href("/")}
          className="flex items-center gap-2 px-5 pb-3 pt-5 text-sm font-semibold tracking-tight text-text-primary transition-colors hover:text-accent"
          aria-label={t("nav.home")}
        >
          <BrandMark className="h-7 w-7 shrink-0" />
          <span className="hidden whitespace-nowrap xl:inline">
            My Offer <span className="text-accent">Agent</span>
          </span>
        </Link>
      )}

      <nav aria-label={t("ws.rail.label")} className={drawer ? "px-3 pt-3" : "flex-1 px-2 pt-4 xl:px-3"}>
        <p className={`${smallLabel} mb-2 px-2 ${drawer ? "" : "hidden xl:block"}`}>{t("ws.rail.label")}</p>
        <ol className="space-y-1">
          {STAGES.map((stage) => {
            const name = t(`ws.stage.${stage}`);
            const value = stageValue(stage, stats, t);
            const isDone = done[stage - 1];
            const isCurrent = stage === current;
            const isOpen = open === stage;
            const panelId = `${baseId}-stage-${stage}`;
            return (
              <li key={stage} className="relative">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  aria-current={isCurrent ? "step" : undefined}
                  onClick={() => setOpen(isOpen ? null : stage)}
                  title={drawer ? undefined : `${name}: ${value}`}
                  className={`flex w-full items-center gap-3 rounded-xl py-2 text-left transition-colors hover:bg-surface-elevated ${
                    isOpen ? "bg-surface-elevated" : ""
                  } ${drawer ? "justify-start px-2" : "justify-center px-0 xl:justify-start xl:px-2"}`}
                >
                  <span
                    aria-hidden
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border font-mono text-[13px] tabular-nums ${
                      isDone
                        ? "border-accent bg-accent text-surface"
                        : isCurrent
                          ? "border-accent/70 text-accent"
                          : "border-surface-border text-text-secondary"
                    }`}
                  >
                    {String(stage).padStart(2, "0")}
                  </span>
                  <span className={`min-w-0 flex-1 ${drawer ? "block" : "sr-only xl:not-sr-only xl:block"}`}>
                    <span className="block text-sm font-medium text-text-primary">{name}</span>
                    <span className="block truncate text-[12px] tabular-nums text-text-secondary">{value}</span>
                  </span>
                </button>
                {isOpen && (
                  <div
                    id={panelId}
                    className={
                      drawer
                        ? "pb-3 pl-14 pr-1 pt-1"
                        : "absolute left-full top-0 z-30 ml-2 w-80 rounded-2xl border border-surface-border bg-surface-elevated p-4 shadow-xl shadow-black/30 xl:static xl:ml-0 xl:w-auto xl:rounded-none xl:border-0 xl:bg-transparent xl:p-0 xl:pb-3 xl:pl-14 xl:pr-1 xl:pt-1 xl:shadow-none"
                    }
                    onClick={(e) => {
                      // 행동 버튼을 누르면 펼침을 닫습니다(양식 · 작업이 열리므로). "처음부터 만들기" 펼침은 제외
                      if ((e.target as HTMLElement).closest("button:not([aria-expanded])")) {
                        setOpen(null);
                        onAction?.();
                      }
                    }}
                  >
                    {!drawer && <p className="mb-3 text-sm font-semibold text-text-primary xl:hidden">{name}</p>}
                    <StageActions stage={stage} small />
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {/* ── 새 대화 · 키 상태 · 테마 · 언어 ── */}
      <div className={drawer ? "mt-2 space-y-3 border-t border-surface-border px-4 py-4" : "space-y-2 border-t border-surface-border px-3 py-3 xl:px-4"}>
        {controls.usingOwnKey && controls.userKey && controls.keyProvider ? (
          <div className={`flex items-center gap-2 text-[12px] text-text-secondary ${drawer ? "flex-wrap justify-start" : "justify-center xl:flex-wrap xl:justify-start"}`}>
            <KeyRound className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
            <span className={drawer ? "" : "hidden xl:inline"}>
              {t("access.usingKey", { name: keyLabel(controls.keyProvider, t), key: maskApiKey(controls.userKey) })}
            </span>
            <button
              type="button"
              onClick={controls.onForgetKey}
              // 응답 중에 지우면 뒤이어 오는 done 이 지운 키 쪽 대화 사슬을 다시 넣습니다.
              disabled={controls.busy}
              className={`min-h-6 rounded px-1 underline-offset-2 hover:text-accent hover:underline disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-text-secondary disabled:hover:no-underline ${drawer ? "" : "sr-only focus:not-sr-only xl:not-sr-only"}`}
            >
              {t("access.removeKey")}
            </button>
          </div>
        ) : controls.aiLocked ? (
          <p className={`flex items-center gap-2 text-[12px] leading-snug text-text-secondary ${drawer ? "justify-start" : "justify-center xl:justify-start"}`} title={t("ws.ai.locked")}>
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className={drawer ? "" : "sr-only xl:not-sr-only"}>{t("ws.ai.locked")}</span>
          </p>
        ) : null}

        <div className={drawer ? "flex flex-wrap items-center gap-2" : "flex flex-col gap-2"}>
          <button
            type="button"
            onClick={() => {
              controls.onNewConversation();
              onAction?.();
            }}
            disabled={controls.busy}
            title={t("sidebar.newChat")}
            // 서랍에서는 flex-1 이 글자 폭보다 줄어 "새/대/화" 처럼 세로로 깨졌습니다. 줄바꿈을 막고 글자 폭 아래로 줄지 않게 합니다
            className={`flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-surface-border px-3 text-[13px] text-text-primary transition-colors hover:border-accent/50 hover:text-accent disabled:opacity-40 ${drawer ? "min-w-fit flex-1" : "w-full"}`}
          >
            <Plus className="h-4 w-4" aria-hidden />
            <span className={drawer ? "" : "sr-only xl:not-sr-only"}>{t("sidebar.newChat")}</span>
          </button>

          <div
            role="group"
            aria-label={t("ws.theme")}
            className={`flex overflow-hidden rounded-full border border-surface-border ${drawer ? "" : "flex-col xl:flex-row"}`}
          >
            {THEME_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = theme === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTheme(opt.value)}
                  aria-pressed={active}
                  aria-label={t(opt.labelKey)}
                  title={t(opt.labelKey)}
                  className={`flex min-h-8 flex-1 items-center justify-center px-3 transition-colors ${
                    active ? "bg-accent/15 text-accent" : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setLocale(locale === "ko" ? "en" : "ko")}
            aria-label={t("nav.switchLanguage")}
            className={`flex min-h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-surface-border px-3 text-[13px] text-text-secondary transition-colors hover:border-accent/50 hover:text-text-primary ${drawer ? "" : "w-full"}`}
          >
            <Languages className="h-4 w-4" aria-hidden />
            <span className={drawer ? "" : "hidden xl:inline"}>{locale === "ko" ? "English" : "한국어"}</span>
            {!drawer && <span className="xl:hidden">{locale === "ko" ? "EN" : "한"}</span>}
          </button>
        </div>
      </div>
    </div>
  );
}
