import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";

/* 랜딩 전용 작은 훅들. 라이브러리 없이 IntersectionObserver와 matchMedia만 씁니다. */

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";

/** 동작 줄이기 설정. 서버 스냅샷은 false라 하이드레이션 불일치가 없습니다. */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia(REDUCE_QUERY);
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia(REDUCE_QUERY).matches,
    () => false,
  );
}

/** 요소가 화면에 들어왔는가. once면 한 번 true가 된 뒤 관찰을 멈춥니다. */
/**
 * 요소가 화면 밖에 있는 동안 `data-offscreen="true"` 를 붙입니다. globals.css 가 그 안의 끝없는
 * 애니메이션을 멈춥니다. React 상태를 거치지 않아 스크롤 중에 다시 그리지 않습니다.
 */
export function usePauseOffscreen<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry.isIntersecting) el.removeAttribute("data-offscreen");
      else el.setAttribute("data-offscreen", "true");
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return ref;
}

export function useInView<T extends Element>(
  { once = true, rootMargin = "0px 0px -12% 0px" }: { once?: boolean; rootMargin?: string } = {},
): [RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        // 한 콜백에 같은 요소의 항목이 둘 올 수 있습니다(빠른 앵커 이동 등). 마지막 것이 지금 상태입니다
        const entry = entries[entries.length - 1];
        if (entry.isIntersecting) {
          setInView(true);
          if (once) io.disconnect();
        } else if (!once) {
          setInView(false);
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [once, rootMargin]);
  return [ref, inView];
}

/** 스크롤로 아래에서 떠오르는 블록. 스타일은 globals.css의 .reveal */
export function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
}) {
  const [ref, inView] = useInView<HTMLDivElement>();
  return (
    <div
      ref={ref}
      data-inview={inView}
      className={`reveal ${className}`}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}

/**
 * 화면 세로 가운데 선을 지나는 요소의 번호. 스크롤 연출(에이전트 순서, 섹션 번호)에 씁니다.
 * 요소는 번호를 `data-*` 속성으로 가져야 합니다(기본 `data-step-index`, dataset 이름으로 지정).
 */
export function useCenterIndex(selector: string, attr = "stepIndex", initial = 0): number {
  const [active, setActive] = useState(initial);
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>(selector));
    if (els.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = Number((entry.target as HTMLElement).dataset[attr]);
          if (Number.isFinite(idx)) setActive(idx);
        }
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [selector, attr]);
  return active;
}
