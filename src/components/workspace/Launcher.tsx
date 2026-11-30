"use client";

/**
 * 기록이 비었을 때의 가운데 화면 (예전 환영 말풍선을 대체)
 * ------------------------------------------------------------------
 * "채팅에 뭐든 치세요" 대신 할 일을 고르게 합니다. 번호는 실제 순서(가져오기 → 점검 → 공고 → 맞추기)라서 붙입니다.
 * 프로덕션의 기본 상태는 운영자 키가 닫힌 상태라, 잠긴 화면이 곧 첫인상입니다. 그래서 키 입력을 맨 위에 두고
 * 모델이 필요 없는 길(직접 채우기 · 캔버스 편집 · 내보내기)은 잠겨도 그대로 열어 둡니다.
 *
 * 주 단추(초록)는 레일이 가리키는 지금 단계에만 둡니다(넷 다 초록이면 어디서 시작할지 안 보입니다).
 * 끝난 단계는 번호 자리에 체크를 둡니다.
 */

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import StageActions, { type Stage } from "./StageActions";
import { useWorkspace } from "./context";

const STAGES: Stage[] = [1, 2, 3, 4];

export default function Launcher({
  notice,
  current,
  done,
}: {
  notice?: ReactNode;
  /** 레일이 가리키는 지금 단계 */
  current: Stage;
  /** 단계별로 끝났는가 (next-steps.ts 의 stageDone) */
  done: readonly boolean[];
}) {
  const { t } = useLanguage();
  const ws = useWorkspace();
  /* 이력서가 이미 있으면 01 은 "다시 가져오기" 입니다(대체 경고는 가져오기 시트가 보입니다) */
  const again = !ws.resumeEmpty;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-10 pt-8 sm:px-8 sm:pt-14 [&:lang(ko)]:break-keep">
      {notice && <div className="mb-8 sm:mb-10">{notice}</div>}
      <h1 className="text-[clamp(1.9rem,4.2vw,2.75rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-text-primary">
        {t("launch.title")}
      </h1>
      <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-text-secondary">{t("launch.sub")}</p>

      <ol className="mt-8 border-t border-surface-border sm:mt-10">
        {STAGES.map((stage) => {
          const isDone = !!done[stage - 1];
          const titleKey = stage === 1 && again ? "launch.1.titleAgain" : `launch.${stage}.title`;
          const descKey = stage === 1 && again ? "launch.1.descAgain" : `launch.${stage}.desc`;
          return (
            <li
              key={stage}
              className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 border-b border-surface-border py-6 sm:grid-cols-[3.25rem_minmax(0,1fr)] sm:gap-x-4"
            >
              {isDone ? (
                <span className="pt-1 text-accent">
                  <Check className="h-4 w-4" aria-hidden />
                  <span className="sr-only">{t("launch.done")}</span>
                </span>
              ) : (
                <span aria-hidden className="pt-1 font-mono text-sm tabular-nums text-accent">
                  {String(stage).padStart(2, "0")}
                </span>
              )}
              <div className="min-w-0">
                <h2 id={`launch-${stage}`} className="text-lg font-semibold tracking-[-0.02em] text-text-primary">
                  {t(titleKey)}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-text-secondary">
                  {t(descKey)}
                  {/* 잠겼을 때 왜 가져오기가 잠겼는지: PDF 는 브라우저에서 읽지만 칸 나누기는 모델이 합니다 */}
                  {stage === 1 && ws.aiLocked && <> {t("launch.1.lockedWhy")}</>}
                </p>
                <div className="mt-4">
                  <StageActions stage={stage} primary={stage === current} />
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
