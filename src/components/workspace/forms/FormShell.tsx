"use client";

/**
 * 양식 틀. 데스크톱은 입력창 바로 위 패널, 폰은 아래에서 올라오는 시트입니다.
 * 둘 다 대화 상자라 `useModalOverlay` 로 포커스를 가두고 Escape 로 닫으며, 닫으면 연 버튼으로 포커스가 돌아갑니다.
 * 닫기 단추는 DOM 맨 뒤에 둡니다: 열릴 때 첫 포커스가 닫기가 아니라 첫 입력 칸에 가야 바로 칠 수 있습니다.
 *
 * 머리(제목) · 본문 · 바닥(실행 단추와 안내 줄) 셋으로 나눕니다(2026-12-01). 예전에는 틀 전체가 한 덩어리로 스크롤돼
 * 1440×900 에서 실행 단추가 접힌 아래로 숨었습니다. 이제 본문만 스크롤되고 머리와 바닥은 늘 보입니다.
 * 바닥의 제출 단추는 본문의 `<form>` 밖에 있으므로 `form={formId}` 로 그 양식에 묶습니다.
 */

import { useEffect, useId, useRef, type ReactNode, type KeyboardEvent } from "react";
import { X } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { useMediaQuery, useModalOverlay, MOBILE_QUERY } from "@/lib/use-modal-overlay";

export default function FormShell({
  title,
  onClose,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  /** 바닥에 고정할 실행 단추와 안내 줄 */
  footer?: ReactNode;
  children: (titleId: string) => ReactNode;
}) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  useModalOverlay(true, ref, onClose);

  /* 닫힌 뒤 포커스가 갈 곳이 없으면(연 단추가 작업 메뉴 · 레일 펼침 안에 있어 함께 사라짐) body 에 남습니다.
   * useModalOverlay 가 되돌리기를 마친 다음 프레임에 보고, 그때도 body 면 입력창 줄의 [작업] 단추로 보냅니다 */
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        const a = document.activeElement;
        if (!a || a === document.body) document.querySelector<HTMLElement>("[data-focus-fallback]")?.focus();
      });
    },
    [],
  );

  /* 입력 칸 안의 Escape 는 useModalOverlay 가 "칸에서 나가기" 로 보고 무시합니다. 그 뜻대로 칸을 벗어나게 해
   * 한 번 더 누르면 양식이 닫히게 합니다(EditableText 와 같은 동작). */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape") return;
    const el = e.target as HTMLElement;
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") el.blur();
  };

  return (
    <>
      {isMobile && <div className="fixed inset-0 z-40 bg-black/60" aria-hidden onClick={onClose} />}
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className="animate-in relative flex flex-col overflow-hidden border border-surface-border bg-surface-elevated max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-50 max-md:max-h-[88dvh] max-md:rounded-t-3xl md:mx-auto md:mb-3 md:max-h-[min(68vh,640px)] md:w-[calc(100%-2rem)] md:max-w-3xl md:rounded-2xl md:shadow-2xl md:shadow-black/30"
      >
        <div className="shrink-0 px-4 pb-1 pt-4 sm:px-6 sm:pt-5">
          <h2 id={titleId} className="pr-10 text-lg font-semibold tracking-[-0.02em] text-text-primary">
            {title}
          </h2>
        </div>
        <div data-form-body className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 sm:px-6">
          {children(titleId)}
        </div>
        {footer && (
          <div
            data-form-footer
            className="shrink-0 border-t border-surface-border bg-surface-elevated px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-6"
          >
            {footer}
          </div>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("form.close")}
          className="absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-surface hover:text-text-primary sm:right-4 sm:top-4"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </>
  );
}
