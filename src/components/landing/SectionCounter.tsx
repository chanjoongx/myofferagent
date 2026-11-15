import { useEffect, useState } from "react";
import { useLanguage } from "@/lib/i18n-context";
import { useCenterIndex } from "./hooks";

/* 오른쪽 아래 섹션 번호 (Plus X의 01/10 표시). 장식이라 데스크톱에서만, 보조 기술에서는 숨깁니다.
 * 푸터가 보이면 링크와 겹치므로 숨깁니다. */

const LABELS = ["lp.counter.top", "lp.nav.how", "lp.nav.agents", "lp.nav.demo", "lp.nav.open"];

export default function SectionCounter() {
  const { t } = useLanguage();
  const active = useCenterIndex("[data-section-index]", "sectionIndex");
  const [atFooter, setAtFooter] = useState(false);
  const pad = (n: number) => String(n).padStart(2, "0");

  useEffect(() => {
    const footer = document.querySelector("[data-landing-footer]");
    if (!footer) return;
    const io = new IntersectionObserver(([entry]) => setAtFooter(entry.isIntersecting));
    io.observe(footer);
    return () => io.disconnect();
  }, []);

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed bottom-7 right-8 z-40 hidden items-center gap-3 font-mono text-[11px] text-text-secondary transition-opacity duration-300 min-[1600px]:flex ${
        atFooter ? "opacity-0" : "opacity-100"
      }`}
    >
      <span className="uppercase tracking-[0.2em] [&:lang(ko)]:tracking-[0.06em]">{t(LABELS[active] ?? LABELS[0])}</span>
      <span className="h-px w-10 bg-surface-border" />
      <span className="tabular-nums">
        <span className="text-text-primary">{pad(active + 1)}</span> / {pad(LABELS.length)}
      </span>
    </div>
  );
}
