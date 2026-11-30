"use client";

/**
 * 몇 개 가운데 하나를 고르는 알약 묶음 (role="radiogroup")
 * ------------------------------------------------------------------
 * 미리보기의 글자 크기([자동] [11pt] [10pt])와 크게 보기의 배율([화면에 맞춤] [100%])이 씁니다.
 * 탭 이동은 묶음에 한 번만 멈추고(고른 것에만 tabIndex 0), 화살표 · Home · End 로 옮기며 바로 고릅니다
 * (WAI-ARIA radio group). 터치 화면에서는 44px 높이입니다.
 */

import { useRef, type KeyboardEvent } from "react";

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** 마우스를 올렸을 때의 설명 */
  title?: string;
}

/** 화살표 · Home · End 로 옮겨 갈 번호. 다른 키면 null */
export function rovingIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowLeft":
    case "ArrowUp":
      return (current - 1 + count) % count;
    case "ArrowRight":
    case "ArrowDown":
      return (current + 1) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

export default function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  className = "",
}: {
  /** 묶음의 이름(보조 기술) */
  label: string;
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (next: T) => void;
  className?: string;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const current = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = rovingIndex(e.key, current, options.length);
    if (next === null) return;
    e.preventDefault();
    onChange(options[next].value);
    refs.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`inline-flex shrink-0 items-center rounded-full border border-surface-border p-0.5 ${className}`}
    >
      {options.map((o, i) => {
        const on = i === current;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={`inline-flex min-h-7 items-center justify-center rounded-full px-2.5 text-[12px] font-medium tabular-nums transition-colors pointer-coarse:min-h-11 pointer-coarse:px-3 ${
              // 라이트의 accent 는 옅은 accent 바탕 위에서 2.9:1 이라 고른 글자만 더 짙은 초록으로 (a11y 하네스 실측)
              on ? "bg-accent/15 text-accent light:text-emerald-800" : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
