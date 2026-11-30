"use client";

/**
 * 입력창. 위 한 줄은 에이전트가 낸 보기(있으면) 또는 다음 행동 칩입니다.
 * [작업] 메뉴는 런처의 네 행동을 대화 도중에도 한 번에 엽니다.
 * PDF 를 붙이고 글 없이 보내면 가져오기 작업, 글이 있으면 원문을 붙인 채팅입니다.
 * 버튼 작업만 되는 키(Anthropic · Google)면 글 칸이 잠기고 그 위에 이유 한 줄이 붙습니다. PDF 첨부는 가져오기
 * 작업이라 그대로 됩니다.
 */

import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from "react";
import { AlertTriangle, ArrowUp, ClipboardPaste, FileText, Gauge, LayoutList, Link2, Lock, Paperclip, Search, Square, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import type { AgentSession } from "@/lib/session/use-agent-session";
import type { NextStep } from "@/lib/session/next-steps";
import { keyLabel } from "@/lib/session/key-access";
import ChoiceBar from "./ChoiceBar";
import NextSteps from "./NextSteps";
import { lockReason } from "./StageActions";
import { useWorkspace } from "./context";

const MAX_TEXTAREA_HEIGHT = 160;
/** 입력창이 잠긴 이유 한 줄. 글 칸의 aria-describedby 가 가리킵니다(하네스도 이 id 로 찾습니다) */
const LOCK_REASON_ID = "chat-lock-reason";

function TaskMenu() {
  const { t } = useLanguage();
  const ws = useWorkspace();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>("[data-menu-item]:not([disabled])")?.focus();
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = (icon: ReactNode, label: string, onClick: () => void, disabled = false, needsLoop = false) => {
    const reason = lockReason(ws, needsLoop);
    return (
      <li>
        <button
          type="button"
          data-menu-item
          disabled={disabled || !!reason || ws.busy}
          title={reason ? t(reason) : undefined}
          onClick={() => {
            setOpen(false);
            onClick();
          }}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-text-primary transition-colors hover:bg-surface focus-visible:bg-surface disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-transparent"
        >
          {reason ? <Lock className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden /> : icon}
          {label}
          {reason && <span className="sr-only"> ({t(reason)})</span>}
        </button>
      </li>
    );
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      {/* data-focus-fallback: 포커스가 있던 곳이 사라졌을 때(메뉴 · 레일 펼침에서 연 양식을 닫음, 키를 넣음) 돌아올 자리.
          입력창 줄에 늘 있고 잠기지 않습니다 */}
      <button
        ref={buttonRef}
        type="button"
        data-focus-fallback
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((v) => !v)}
        className="flex h-11 items-center gap-1.5 rounded-full border border-surface-border px-3 text-[13px] text-text-secondary transition-colors hover:border-accent/40 hover:text-text-primary"
      >
        <LayoutList className="h-4 w-4" aria-hidden />
        <span className="max-sm:sr-only">{t("composer.tasks")}</span>
      </button>
      {open && (
        <ul
          id={menuId}
          className="absolute bottom-full left-0 z-30 mb-2 w-64 rounded-2xl border border-surface-border bg-surface-elevated p-1.5 shadow-xl shadow-black/30 animate-in"
        >
          {item(<ClipboardPaste className="h-4 w-4 shrink-0 text-accent" aria-hidden />, t("launch.1.title"), () => ws.openForm({ kind: "import" }))}
          {item(<Gauge className="h-4 w-4 shrink-0 text-accent" aria-hidden />, t("launch.2.run"), () => ws.runTask({ kind: "ats_check" }), ws.resumeEmpty)}
          {item(<Search className="h-4 w-4 shrink-0 text-accent" aria-hidden />, t("launch.3.title"), () => ws.openForm({ kind: "search" }), false, true)}
          {item(<Link2 className="h-4 w-4 shrink-0 text-accent" aria-hidden />, t("launch.4.title"), () => ws.openForm({ kind: "posting", mode: "match" }), ws.resumeEmpty)}
        </ul>
      )}
    </div>
  );
}

export default function Composer({
  session,
  steps,
  onPickStep,
  onReadPdf,
  reading = false,
  notice,
}: {
  session: AgentSession;
  steps: NextStep[];
  onPickStep: (step: NextStep) => void;
  /** PDF 에서 글자를 뽑습니다(실패하면 안내 후 null) */
  onReadPdf: (file: File) => Promise<string | null>;
  /** PDF 를 읽는 중: 보내기 · 첨부를 잠급니다(읽고 난 가져오기와 겹치지 않게) */
  reading?: boolean;
  /** AI 가 잠겼을 때 입력창 위에 보일 안내 (키 입력) */
  notice?: ReactNode;
}) {
  const { t } = useLanguage();
  const ws = useWorkspace();
  /* PDF 만 붙여 보내면 가져오기 작업이라 지금 이력서를 통째로 바꿉니다. 런처 · 메뉴의 가져오기처럼 이력서가 비어 있지
   * 않으면 "대체합니다" 를 먼저 보이고, 한 번 더 확인해야 보냅니다 */
  const [confirmReplace, setConfirmReplace] = useState(false);
  const {
    input,
    setInput,
    attachment,
    setAttachment,
    submitComposer,
    stop,
    isLoading,
    aiLocked,
    tasksOnly,
    keyProvider,
    forgetUserKey,
    textareaRef,
    choices,
    sendChat,
  } = session;
  /* 버튼 작업만 되는 키면 글 칸(자유 채팅)을 잠급니다. 보내기는 붙인 PDF(가져오기 작업)만 됩니다 */
  const chatLocked = aiLocked || tasksOnly;
  const canSubmit = !aiLocked && !reading && (tasksOnly ? !!attachment : !!input.trim() || !!attachment);
  /* 이번 보내기가 붙인 PDF 의 가져오기 작업인가 (use-agent-session.ts 의 submitComposer 와 같은 판정) */
  const importsPdf = !!attachment && (!input.trim() || tasksOnly);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resizeRafRef = useRef<number>(0);

  useEffect(() => () => cancelAnimationFrame(resizeRafRef.current), []);

  /* canSubmit 으로 막지 않습니다: 잠금 판정과 버튼 작업만 되는 키의 마지막 방어(blockedByKey)는 submitComposer 가
   * 합니다(잠금을 억지로 풀고 친 글도 거기서 안내 한 줄로 막힘). 여기는 PDF 를 읽는 중과 대체 확인만 봅니다 */
  const trySubmit = () => {
    if (reading) return;
    if (importsPdf && !aiLocked && !ws.resumeEmpty && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    setConfirmReplace(false);
    submitComposer();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      /* 한국어 IME 조합을 확정하는 Enter까지 전송으로 처리하면 안 됩니다.
       * 조합 중 Enter는 isComposing=true(크롬은 keyCode 229)로 오는데,
       * 이걸 그대로 보내면 조합 중이던 마지막 음절이 입력창에 남거나
       * 메시지가 두 번 전송됩니다: 한국어 입력의 고전적인 버그입니다. */
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      trySubmit();
    }
  };

  const onChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    cancelAnimationFrame(resizeRafRef.current);
    resizeRafRef.current = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT) + "px";
    });
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (!file) return;
    const text = await onReadPdf(file);
    if (text) {
      setAttachment({ name: file.name, text });
      setConfirmReplace(false);
    }
  };

  return (
    <div className="shrink-0 border-t border-surface-border bg-surface px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-4">
      <div className="mx-auto w-full max-w-3xl">
        {notice}
        {/* 보기는 고르면 채팅으로 가므로, 채팅이 안 되는 키로 바꾼 뒤에는 다음 행동 칩을 대신 보입니다 */}
        {choices && !tasksOnly ? (
          <ChoiceBar key={choices.question} prompt={choices} disabled={isLoading || reading || aiLocked} onSend={(text) => sendChat(text)} />
        ) : (
          <NextSteps steps={steps} disabled={isLoading || reading} onPick={onPickStep} />
        )}

        {tasksOnly && keyProvider && (
          <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-snug text-text-secondary">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span id={LOCK_REASON_ID}>{t("chat.tasksOnly", { name: keyLabel(keyProvider, t) })}</span>
            <button
              type="button"
              onClick={forgetUserKey}
              // 응답 중에 지우면 뒤이어 오는 done 이 지운 키 쪽 대화 사슬을 다시 넣습니다(레일의 같은 단추와 같은 까닭)
              disabled={isLoading}
              className="min-h-6 rounded px-1 underline underline-offset-2 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-text-secondary"
            >
              {t("access.removeKey")}
            </button>
          </div>
        )}

        {attachment && (
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-accent/30 bg-accent/10 py-1 pl-3 pr-1 text-[13px] text-accent">
            <FileText className="h-3.5 w-3.5" aria-hidden />
            <span className="font-medium">{attachment.name}</span>
            <button
              type="button"
              onClick={() => {
                setAttachment(null);
                setConfirmReplace(false);
              }}
              className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-accent/15"
              aria-label={t("chat.removeFile")}
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          </div>
        )}

        {confirmReplace && importsPdf && (
          <div role="alert" className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-orange-500/30 bg-orange-500/10 px-3.5 py-2.5 text-[13px] leading-snug text-orange-300 light:text-orange-800">
            <span className="flex min-w-0 flex-1 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {t("import.replace")}
            </span>
            <span className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={trySubmit}
                className="inline-flex min-h-8 items-center rounded-full bg-accent px-3 text-[13px] font-semibold text-surface transition hover:brightness-110"
              >
                {t("composer.replaceConfirm")}
              </button>
              <button
                type="button"
                onClick={() => setConfirmReplace(false)}
                className="inline-flex min-h-8 items-center rounded-full border border-surface-border px-3 text-[13px] text-text-primary transition-colors hover:border-text-secondary/60"
              >
                {t("form.cancel")}
              </button>
            </span>
          </div>
        )}

        <div className="flex items-end gap-2">
          <TaskMenu />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={aiLocked || reading}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-surface-border text-text-secondary transition-colors hover:border-accent/40 hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40"
            title={t("chat.pdfTooltip")}
            aria-label={t("chat.pdfTooltip")}
          >
            <Paperclip className="h-[18px] w-[18px]" aria-hidden />
          </button>
          <input ref={fileInputRef} type="file" name="attach-pdf" accept=".pdf" onChange={onFile} className="hidden" />

          <textarea
            ref={textareaRef}
            value={input}
            onChange={onChange}
            onKeyDown={onKeyDown}
            placeholder={t("chat.placeholder")}
            aria-label={t("chat.placeholder")}
            aria-describedby={tasksOnly ? `${LOCK_REASON_ID} chat-ai-notice` : "chat-ai-notice"}
            rows={1}
            disabled={chatLocked}
            className="min-h-11 min-w-0 flex-1 resize-none rounded-[22px] border border-surface-border bg-surface-elevated px-4 py-2.5 text-base text-text-primary outline-none transition-colors placeholder:text-text-secondary focus:border-accent/40 focus:ring-1 focus:ring-accent/20 disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm sm:leading-6"
          />

          {isLoading ? (
            <button
              type="button"
              onClick={stop}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-surface-border text-text-secondary transition-colors hover:border-accent/40 hover:text-accent"
              aria-label={t("chat.stop")}
              title={t("chat.stop")}
            >
              <Square className="h-4 w-4" fill="currentColor" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={trySubmit}
              disabled={!canSubmit}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-surface transition hover:brightness-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-30"
              aria-label={t("chat.send")}
            >
              <ArrowUp className="h-5 w-5" strokeWidth={2.5} aria-hidden />
            </button>
          )}
        </div>
        {/* AI 사전 고지: 첫 메시지를 보내기 전부터 입력창 바로 아래에 보입니다(lib/ai-label.ts) */}
        <p id="chat-ai-notice" className="mt-2 text-[12px] leading-snug text-text-secondary">
          {t("chat.aiNotice")}
        </p>
      </div>
    </div>
  );
}
