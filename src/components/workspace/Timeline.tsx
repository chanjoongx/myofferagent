"use client";

/**
 * 진행 목록. 사용자 쪽은 채팅 말풍선 또는 작업 알약, 답 쪽은 짧은 말풍선 뒤에 카드가 옵니다.
 * 예전에는 카드가 말풍선보다 먼저 그려져, 700px 짜리 ATS 카드가 답 본문을 화면 밖으로 밀어냈습니다.
 */

import { FileText, FileUp, Gauge, KeyRound, ListChecks, Lock, PenLine, RotateCcw, Scale, Search, type LucideIcon } from "lucide-react";
import MessageBubble from "@/components/chat/MessageBubble";
import { useLanguage } from "@/lib/i18n-context";
import { MAX_RENDERED_MESSAGES } from "@/lib/session/use-agent-session";
import { taskTitleKey } from "@/lib/session/task-meta";
import type { TimelineMessage } from "@/lib/session/types";
import type { StructuredData, TaskKind } from "@/lib/types";
import StructuredBlock from "./cards/StructuredBlock";
import CoverLetterCard from "./cards/CoverLetterCard";

const TASK_ICON: Record<TaskKind, LucideIcon> = {
  import_resume: FileUp,
  ats_check: Gauge,
  job_search: Search,
  match: Scale,
  cover_letter: PenLine,
  improve_bullets: ListChecks,
  draft_bullets: ListChecks,
};

/** 공고 요약은 다른 카드의 머리 정보라 먼저 그립니다 */
function ordered(cards: StructuredData[]): StructuredData[] {
  return [...cards].sort((a, b) => Number(b?.type === "posting") - Number(a?.type === "posting"));
}

function TaskPill({ msg }: { msg: TimelineMessage }) {
  const { t } = useLanguage();
  if (!msg.task) return null;
  const Icon = TASK_ICON[msg.task.kind] ?? FileText;
  return (
    <div className="flex justify-end animate-in" data-task={msg.task.kind}>
      <div className="inline-flex max-w-[88%] items-start gap-3 rounded-2xl rounded-br-md border border-accent/30 bg-accent/10 px-4 py-2.5 sm:max-w-[75%]">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-medium text-text-primary">{t(taskTitleKey(msg.task.kind))}</p>
          {msg.content && <p className="mt-0.5 break-words text-[13px] leading-snug text-text-secondary">{msg.content}</p>}
        </div>
      </div>
    </div>
  );
}

/** 방문자 키 문제로 난 오류. 다시 시도만 두면 같은 실패를 되풀이하므로 [키 바꾸기] 를 함께 둡니다 */
const KEY_ERRORS: ReadonlySet<string> = new Set(["KEY_REJECTED", "KEY_INVALID", "KEY_QUOTA", "KEY_NO_MODEL"]);

export default function Timeline({
  messages,
  isLoading,
  statusKey,
  retryLockReason,
  onRetry,
  onChangeKey,
}: {
  messages: TimelineMessage[];
  isLoading: boolean;
  statusKey: string | null;
  /** 다시 시도를 누를 수 없는 이유의 i18n 키 (AI 잠김 · 이 키로는 채팅 불가). 없으면 null */
  retryLockReason: string | null;
  onRetry: () => void;
  /** 키를 지우고 키 입력 칸으로 (방문자 키를 받는 서버일 때만) */
  onChangeKey?: () => void;
}) {
  const { t } = useLanguage();
  const visible = messages.length > MAX_RENDERED_MESSAGES ? messages.slice(-MAX_RENDERED_MESSAGES) : messages;
  const lastId = messages[messages.length - 1]?.id;

  return (
    <div
      role="log"
      aria-live="polite"
      aria-label={t("chat.messageList")}
      className="mx-auto w-full max-w-3xl space-y-5 px-4 py-6 sm:px-6"
    >
      {messages.length > MAX_RENDERED_MESSAGES && (
        <div className="flex justify-center py-2">
          <span className="text-[12px] text-text-secondary">
            {t("chat.olderHidden", { count: String(messages.length - MAX_RENDERED_MESSAGES) })}
          </span>
        </div>
      )}

      {visible.map((msg) => {
        if (msg.role === "user" && msg.task) return <TaskPill key={msg.id} msg={msg} />;

        const cards = (msg.structuredData ?? []).filter(Boolean);
        const letterStreaming = msg.role === "assistant" && msg.streaming && msg.forTask?.kind === "cover_letter";
        const showBubble =
          !letterStreaming &&
          (msg.content || !msg.streaming) &&
          // 오류 경로에서 카드만 살린 답(내용 · 사용량 없음)은 말풍선 없이
          !(!msg.content && !msg.usage && cards.length);

        return (
          // data-answer: 자동 스크롤이 마지막 답의 머리에서 멈추는 기준 (use-agent-session.ts). 오류 줄도 답으로 셉니다:
          // 빼면 그 앞 답의 머리에서 멈춰 오류와 [다시 시도] · [키 바꾸기] 가 화면 아래로 잘렸습니다
          <div key={msg.id} className="space-y-3" data-answer={msg.role === "assistant" || msg.isError || undefined}>
            {msg.attachedFileName && msg.role === "user" && (
              <div className="flex justify-end">
                <div className="inline-flex items-center gap-2.5 rounded-2xl rounded-br-md border border-accent/20 bg-accent/10 px-4 py-2.5">
                  <FileText className="h-4 w-4 text-accent" aria-hidden />
                  <div className="flex flex-col">
                    <span className="text-[13px] font-medium text-accent">{msg.attachedFileName}</span>
                    <span className="text-[12px] text-text-secondary">{t("chat.pdfLabel")}</span>
                  </div>
                </div>
              </div>
            )}

            {showBubble && (
              <MessageBubble
                role={msg.role}
                content={msg.content}
                agentName={msg.agentName}
                isSystem={msg.role === "system"}
                timestamp={msg.timestamp}
                streaming={msg.streaming}
                aiGenerated={msg.aiGenerated}
                usage={msg.usage}
                isError={msg.isError}
              />
            )}

            {/* 커버레터 작업은 델타가 편지 본문이라 말풍선이 아니라 카드로 흘려 넣습니다 */}
            {letterStreaming && msg.forTask?.kind === "cover_letter" && (
              <div className="sm:pl-[38px]" {...(msg.content ? {} : { "aria-hidden": true })}>
                <CoverLetterCard streamingBody={msg.content} postingInput={msg.forTask.posting} />
              </div>
            )}

            {msg.role === "assistant" && cards.length > 0 && (
              <div className="space-y-3 sm:pl-[38px]">
                {ordered(cards).map((sd, i) => (
                  <StructuredBlock key={`${sd?.type}-${i}`} data={sd} message={msg} />
                ))}
              </div>
            )}

            {/* 재시도는 **가장 최근** 교환이 실패했을 때만 보여 줍니다. 예전에는 오래된
                오류 말풍선의 재시도가 계속 남아, 그 뒤 성공한 대화가 있는 상태에서 누르면
                마지막 사용자 메시지까지 잘라내 방금 성공한 답까지 지우고 엉뚱한 메시지를
                다시 보냈습니다. retry 의 전제(마지막 실패만 재시도)를 UI로 강제합니다. */}
            {msg.isError && msg.id === lastId && (
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={onRetry}
                  disabled={isLoading || !!retryLockReason}
                  title={retryLockReason ? t(retryLockReason) : undefined}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-surface-border bg-surface-elevated px-3.5 text-[13px] text-text-secondary transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-40"
                >
                  {retryLockReason ? <Lock className="h-3.5 w-3.5" aria-hidden /> : <RotateCcw className="h-3.5 w-3.5" aria-hidden />}
                  {t("chat.retry")}
                  {retryLockReason && <span className="sr-only"> ({t(retryLockReason)})</span>}
                </button>
                {onChangeKey && msg.errorCode && KEY_ERRORS.has(msg.errorCode) && (
                  <button
                    type="button"
                    onClick={onChangeKey}
                    disabled={isLoading}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-accent/40 bg-surface-elevated px-3.5 text-[13px] font-medium text-accent transition-colors hover:bg-accent/10 disabled:opacity-40 light:text-emerald-700"
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden />
                    {t("chat.changeKey")}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}

      {/* 진행 상태: 어떤 작업 중인지 알려줍니다 */}
      {isLoading && statusKey && (
        <div className="flex justify-start" role="status">
          <div className="inline-flex items-center gap-2 rounded-full border border-surface-border bg-surface-elevated px-3.5 py-1.5">
            <span className="flex gap-1" aria-hidden>
              <span className="h-1 w-1 animate-bounce rounded-full bg-accent/70" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-accent/70 [animation-delay:150ms]" />
              <span className="h-1 w-1 animate-bounce rounded-full bg-accent/70 [animation-delay:300ms]" />
            </span>
            <span className="text-[13px] text-text-secondary">{t(statusKey)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
