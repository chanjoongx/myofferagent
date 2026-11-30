"use client";

/**
 * 단계마다의 행동 버튼. 런처 카드와 레일 단계가 같은 것을 씁니다(같은 일을 같은 이름으로).
 * 모델이 필요한 버튼은 AI 가 잠겨 있으면 자물쇠와 함께 꺼지고, 무료인 것(직접 채우기)은 그대로 됩니다.
 * 에이전트 루프가 필요한 버튼(공고 검색 · 대화로 만들기)은 버튼 작업만 되는 키(Anthropic · Google)에서도
 * 같은 모양으로 꺼지고, 이유는 "OpenAI 키가 필요합니다" 입니다.
 */

import { useId, useState, type ComponentType, type ReactNode } from "react";
import { ChevronDown, FileUp, Gauge, Loader2, Lock, MessageSquareText, PenLine, Search, ClipboardPaste, Link2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { useWorkspace, type WorkspaceApi } from "./context";
import { btnPrimary, btnSecondary, btnSmall, btnSmallPrimary } from "./ui";

/** PDF 를 읽는 동안 PDF 단추의 아이콘 */
function Spinner({ className }: { className?: string; "aria-hidden"?: boolean }) {
  return <Loader2 className={`${className ?? ""} animate-spin`} aria-hidden />;
}

export type Stage = 1 | 2 | 3 | 4;

/** 잠겼으면 그 이유의 i18n 키, 아니면 null. AI 닫힘이 먼저입니다(키를 넣으면 풀리는 쪽) */
export function lockReason(ws: Pick<WorkspaceApi, "aiLocked" | "tasksOnly">, needsLoop: boolean): string | null {
  if (ws.aiLocked) return "launch.locked";
  if (needsLoop && ws.tasksOnly) return "launch.needsOpenAI";
  return null;
}

function AiButton({
  primary,
  small,
  icon: Icon,
  disabled,
  needsLoop = false,
  onClick,
  children,
}: {
  primary?: boolean;
  small?: boolean;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  disabled?: boolean;
  /** 에이전트 루프(공고 검색 · 채팅)가 필요한 버튼 */
  needsLoop?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const ws = useWorkspace();
  const reason = lockReason(ws, needsLoop);
  const cls = small ? (primary ? btnSmallPrimary : btnSmall) : primary ? btnPrimary : btnSecondary;
  return (
    <button type="button" className={cls} disabled={!!reason || disabled} onClick={onClick} title={reason ? t(reason) : undefined}>
      {reason ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <Icon className="h-4 w-4" aria-hidden />}
      {children}
      {reason && <span className="sr-only"> ({t(reason)})</span>}
    </button>
  );
}

export default function StageActions({
  stage,
  small = false,
  primary = true,
}: {
  stage: Stage;
  small?: boolean;
  /** 이 단계의 첫 단추를 주 단추(초록)로 그릴지. 런처는 지금 단계에만 줍니다 */
  primary?: boolean;
}) {
  const { t } = useLanguage();
  const ws = useWorkspace();
  const [scratch, setScratch] = useState(false);
  const scratchId = useId();
  const chatLock = lockReason(ws, true);

  if (stage === 1) {
    const pdfLabel = ws.reading ? t("import.reading") : t("launch.1.pdf");
    /* AI 가 잠겼으면 키 없이 되는 "직접 채우기" 를 펼침 없이 맨 앞 주 단추로 두고, 가져오기 둘은 자물쇠 달린 보조 단추로 둡니다.
     * 펼침 안의 "대화로 만들기" 도 잠겨 있어 펼칠 까닭이 없습니다 */
    if (ws.aiLocked) {
      return (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={small ? (primary ? btnSmallPrimary : btnSmall) : primary ? btnPrimary : btnSecondary} onClick={ws.fillManually}>
            <PenLine className="h-4 w-4" aria-hidden />
            {t("launch.1.manual")}
          </button>
          <AiButton small={small} icon={FileUp} disabled={ws.busy} onClick={ws.pickPdf}>
            {pdfLabel}
          </AiButton>
          <AiButton small={small} icon={ClipboardPaste} disabled={ws.busy} onClick={() => ws.openForm({ kind: "import" })}>
            {t("launch.1.paste")}
          </AiButton>
        </div>
      );
    }
    return (
      <div>
        <div className="flex flex-wrap gap-2">
          <AiButton primary={primary} small={small} icon={ws.reading ? Spinner : FileUp} disabled={ws.busy} onClick={ws.pickPdf}>
            {pdfLabel}
          </AiButton>
          <AiButton small={small} icon={ClipboardPaste} disabled={ws.busy} onClick={() => ws.openForm({ kind: "import" })}>
            {t("launch.1.paste")}
          </AiButton>
          <button
            type="button"
            className={small ? btnSmall : btnSecondary}
            aria-expanded={scratch}
            aria-controls={scratchId}
            onClick={() => setScratch((v) => !v)}
          >
            {t("launch.1.scratch")}
            <ChevronDown className={`h-4 w-4 transition-transform ${scratch ? "rotate-180" : ""}`} aria-hidden />
          </button>
        </div>
        {scratch && (
          <div id={scratchId} className="mt-3 grid gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={ws.fillManually}
              className="flex items-start gap-3 rounded-xl border border-surface-border bg-surface px-3.5 py-3 text-left transition-colors hover:border-accent/50"
            >
              <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
              <span>
                <span className="block text-sm font-medium text-text-primary">{t("launch.1.manual")}</span>
                <span className="mt-0.5 block text-[13px] leading-snug text-text-secondary">{t("launch.1.manualHint")}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={ws.buildByChat}
              disabled={!!chatLock || ws.busy}
              title={chatLock ? t(chatLock) : undefined}
              className="flex items-start gap-3 rounded-xl border border-surface-border bg-surface px-3.5 py-3 text-left transition-colors hover:border-accent/50 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-surface-border"
            >
              {chatLock ? (
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" aria-hidden />
              ) : (
                <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
              )}
              <span>
                <span className="block text-sm font-medium text-text-primary">
                  {t("launch.1.chat")}
                  {chatLock && <span className="sr-only"> ({t(chatLock)})</span>}
                </span>
                <span className="mt-0.5 block text-[13px] leading-snug text-text-secondary">{t("launch.1.chatHint")}</span>
              </span>
            </button>
          </div>
        )}
      </div>
    );
  }

  /* 이력서가 비어 못 하는 단계의 안내는 오류가 아니라 먼저 할 일이라 보조 글자색으로 둡니다 */
  if (stage === 2) {
    return (
      <div className="space-y-2">
        <AiButton primary={primary} small={small} icon={Gauge} disabled={ws.busy || ws.resumeEmpty} onClick={() => ws.runTask({ kind: "ats_check" })}>
          {t("launch.2.run")}
        </AiButton>
        {ws.resumeEmpty && <p className="text-[13px] leading-snug text-text-secondary">{t("launch.2.needResume")}</p>}
        <p className="text-[13px] leading-snug text-text-secondary">{t("launch.2.free")}</p>
      </div>
    );
  }

  if (stage === 3) {
    return (
      <AiButton primary={primary} small={small} icon={Search} needsLoop disabled={ws.busy} onClick={() => ws.openForm({ kind: "search" })}>
        {t("launch.3.open")}
      </AiButton>
    );
  }

  return (
    <div className="space-y-2">
      <AiButton
        primary={primary}
        small={small}
        icon={Link2}
        disabled={ws.busy || ws.resumeEmpty}
        onClick={() => ws.openForm({ kind: "posting", mode: "match" })}
      >
        {t("launch.4.open")}
      </AiButton>
      {ws.resumeEmpty && <p className="text-[13px] leading-snug text-text-secondary">{t("launch.4.needResume")}</p>}
    </div>
  );
}
