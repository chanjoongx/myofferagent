'use client';

/**
 * 인라인 편집 필드
 * ------------------------------------------------------------------
 * "클릭하면 입력창으로 바뀌는" 방식 대신 **항상 입력 요소**를 렌더링하되
 * 평소에는 일반 텍스트처럼 보이게 했습니다.
 *
 * 이렇게 한 이유:
 *  - 모드 전환이 없어 상태 관리가 단순합니다
 *  - 키보드 사용자가 Tab만으로 모든 필드를 오갈 수 있습니다 (접근성)
 *  - 모바일에서 "정확히 눌러야 편집 모드 진입" 문제가 사라집니다
 */

import { useRef, useEffect, useCallback, type ChangeEvent, type KeyboardEvent } from 'react';
import { aiAttrs } from '@/lib/ai-label';

interface EditableTextProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  /** 표시용 추가 클래스 (크기·굵기 등) */
  className?: string;
  ariaLabel: string;
  /** 에이전트가 쓴 칸(`lib/resume/provenance.ts`). 기계 판독 속성만 붙이고, 보이는 표시는 항목 단위로 패널이 둡니다 */
  ai?: boolean;
}

const BASE =
  'w-full bg-transparent outline-none rounded px-1 -mx-1 transition-colors ' +
  'border border-transparent hover:border-surface-border ' +
  'focus:border-accent/50 focus:bg-surface/40 ' +
  /* placeholder는 장식이 아니라 **필드 설명**입니다 (이름/이메일/학교…).
   * /40은 대비 1.62:1로 WCAG AA(4.5:1)에 한참 못 미쳤습니다. */
  'placeholder:text-text-secondary placeholder:italic ' +
  /* 손가락으로 누를 때 20px 은 작아 위아래를 2px 씩 늘립니다(24px, 마우스 화면은 그대로) */
  'pointer-coarse:py-0.5';

export default function EditableText({
  value,
  onChange,
  placeholder,
  multiline = false,
  className = '',
  ariaLabel,
  ai = false,
}: EditableTextProps) {
  const marks = ai ? aiAttrs('composite') : {};
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  /** textarea 높이를 내용에 맞춰 조정. 숨은 상태(폰의 닫힌 서랍)에서는 scrollHeight 가 0 이라 재지 않습니다 */
  const autoSize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    if (el.scrollHeight > 0) el.style.height = `${el.scrollHeight}px`;
  }, []);

  useEffect(() => {
    if (multiline) autoSize();
  }, [value, multiline, autoSize]);

  /* 서랍이 열리거나 화면 너비가 바뀌면 줄바꿈이 달라지므로 다시 잽니다. 폰에서 닫힌 서랍 안에서 처음 재면
     높이가 0 으로 남아 기술 칸이 2px 로 접혔습니다(2026-11-16 기기 점검). 높이를 바꾸면 관찰이 다시 오므로
     너비가 바뀔 때만, 다음 프레임에 잽니다 */
  useEffect(() => {
    const el = textareaRef.current;
    if (!multiline || !el || typeof ResizeObserver === 'undefined') return;
    let lastWidth = el.clientWidth;
    let frame = 0;
    const ro = new ResizeObserver(() => {
      const width = el.clientWidth;
      if (width === lastWidth) return;
      lastWidth = width;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(autoSize);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [multiline, autoSize]);

  const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    onChange(e.target.value);
    if (multiline) autoSize();
  };

  // Escape로 포커스를 빠져나갈 수 있게 합니다 (모바일 키보드 닫기)
  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key !== 'Escape') return;
    /* 모바일에서 이 패널은 모달이라 Escape로 닫히지만, 편집 중일 때는
     * 닫지 않고 블러만 합니다. 그 판단은 useModalOverlay가 이벤트 대상을
     * 보고 내립니다 — 여기서 stopPropagation을 해도 소용없기 때문입니다
     * (React 리스너도 같은 document에 붙어 있어 서로를 막지 못합니다). */
    e.currentTarget.blur();
  };

  if (multiline) {
    return (
      <textarea
        ref={textareaRef}
        rows={1}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        aria-label={ariaLabel}
        {...marks}
        className={`${BASE} resize-none overflow-hidden ${className}`}
      />
    );
  }

  return (
    <input
      type="text"
      value={value}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      placeholder={placeholder}
      aria-label={ariaLabel}
      {...marks}
      className={`${BASE} ${className}`}
    />
  );
}
