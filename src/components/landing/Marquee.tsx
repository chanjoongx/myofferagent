import { Asterisk } from "lucide-react";
import { usePauseOffscreen } from "./hooks";

/* 직무와 도시 이름이 흐르는 띠. 장식이라 통째로 보조 기술에서 숨깁니다. */

const ROLES = [
  "Software Engineer",
  "Data Analyst",
  "Product Designer",
  "ML Engineer",
  "New Grad",
  "Product Manager",
  "Summer Internship",
  "Data Scientist",
];

const CITIES = ["New York", "San Francisco", "Seattle", "Austin", "Boston", "Chicago", "Los Angeles", "Remote"];

function Track({ items, reverse, className }: { items: string[]; reverse?: boolean; className: string }) {
  // 같은 줄을 두 번 이어 붙여 -50% 지점에서 처음과 똑같은 모양이 되게 합니다.
  const doubled = [...items, ...items];
  return (
    <div className={`marquee-track ${className}`} data-reverse={reverse ? "true" : undefined}>
      {doubled.map((word, i) => (
        <span key={i} className="flex shrink-0 items-center">
          {word}
          {/* 문자(✳)는 윈도에서 이모지 상자로 그려져 아이콘을 씁니다 */}
          <Asterisk className="mx-6 h-[0.6em] w-[0.6em] text-accent sm:mx-10" strokeWidth={2.5} />
        </span>
      ))}
    </div>
  );
}

export default function Marquee() {
  const ref = usePauseOffscreen<HTMLElement>();
  return (
    <section ref={ref} aria-hidden="true" className="relative select-none overflow-hidden border-y border-surface-border py-8 sm:py-10">
      <Track items={ROLES} className="text-3xl font-semibold tracking-tight sm:text-5xl lg:text-6xl" />
      <Track items={CITIES} reverse className="text-outline mt-4 text-3xl font-semibold tracking-tight sm:text-5xl lg:text-6xl" />
      <div className="pointer-events-none absolute inset-y-0 left-0 w-24 bg-gradient-to-r from-surface to-surface/0" />
      <div className="pointer-events-none absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-surface to-surface/0" />
    </section>
  );
}
