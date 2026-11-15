import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Check } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { useInView, useReducedMotion } from "./hooks";

/*
 * 히어로 오른쪽 그림. 빈 이력서 → 채워진 이력서 → 오퍼 레터 → 다시 빈 이력서를 끝없이 되풀이합니다.
 * 영상으로 만들면 이력서 글자가 뭉개지고 단계 타이밍을 맞출 수 없어 코드로 그립니다
 * (받을 파일이 없고 글자가 선명합니다). 스타일은 globals.css 의 `.morph-*`.
 *
 * 화면 밖이거나 탭이 숨겨지면 멈춥니다. 동작 줄이기 설정이면 돌지 않고 채워진 이력서로 둡니다.
 * 카드 속 인물과 회사는 지어낸 예시입니다.
 *
 * 글자 크기 · 간격은 카드 너비 기준(cqw)이라 폰에서도 같은 비율로 줄어듭니다. 컨테이너는 각 면
 * (`.morph-paper`)이고 cqw 는 그 안쪽 폭 기준이므로, 패딩은 면이 아니라 안쪽 div 에 둡니다.
 */

/** 단계마다 머무는 시간(ms). 배열 인덱스가 단계 번호입니다(아래 S). 한 바퀴 약 11.6초 */
const STEP_MS = [1700, 400, 400, 420, 360, 360, 420, 420, 420, 1800, 800, 900, 2400, 700, 60];

const S = {
  blank: 0,
  name: 1,
  contact: 2,
  exp: 3,
  bullet2: 4,
  bullet3: 5,
  edu: 6,
  project: 7,
  skills: 8,
  ats: 9,
  flip: 10,
  offer: 11,
  seal: 12,
  exit: 13,
  /** 안 보이는 동안 전환 없이 처음 모습으로 되돌리는 단계 */
  reset: 14,
} as const;

const span = (from: number, to: number) => STEP_MS.slice(from, to + 1).reduce((a, b) => a + b, 0);

/** 아래 진행 표시의 세 구간. ms 는 그 구간이 화면에 머무는 시간 */
const STAGES = [
  { key: "lp.morph.blank", ms: STEP_MS[S.reset] + STEP_MS[S.blank] },
  { key: "lp.morph.filled", ms: span(S.name, S.ats) },
  { key: "lp.morph.offer", ms: span(S.flip, S.exit) },
];

function stageOf(step: number): number {
  if (step === S.blank || step === S.reset) return 0;
  return step <= S.ats ? 1 : 2;
}

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

const BULLETS = [
  "Cut API p95 latency 38% by caching hot queries",
  "Shipped an onboarding flow used by 12k students",
  "Wrote 140 integration tests; flaky CI runs fell to 0",
];
const PROJECT_BULLETS = ["Search over 2k postings with saved filters", "3k monthly users across two campuses"];
const SKILLS = ["TypeScript", "React", "Python", "SQL", "AWS"];

/** 빈 칸 막대 위에 글자가 왼쪽부터 써지는 한 줄 */
function Line({
  on,
  bar,
  className = "",
  delay = 0,
  children,
}: {
  on: boolean;
  /** 비어 있을 때 막대 길이 (%) */
  bar: number;
  className?: string;
  delay?: number;
  children: ReactNode;
}) {
  return (
    <span className={`relative block ${className}`}>
      <span className="morph-skel" data-on={on} style={{ width: `${bar}%` }} />
      <span className="morph-ink" data-on={on} style={delay ? { transitionDelay: `${delay}ms` } : undefined}>
        {children}
      </span>
    </span>
  );
}

function SectionLabel({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <Line
      on={on}
      bar={22}
      className="mb-[1.6cqw] text-[2.1cqw] font-semibold uppercase tracking-[0.16em] text-[var(--paper-accent)]"
    >
      {children}
    </Line>
  );
}

/** 제목 줄과 오른쪽 날짜 */
function Heading({ on, title, bar, side }: { on: boolean; title: string; bar: number; side: string }) {
  return (
    <div className="flex items-baseline justify-between gap-[2cqw]">
      <Line on={on} bar={bar} className="min-w-0 flex-1 text-[3cqw] font-semibold">
        {title}
      </Line>
      <Line on={on} bar={100} className="w-[15cqw] shrink-0 text-right text-[2.3cqw] text-[var(--paper-ink-3)]">
        {side}
      </Line>
    </div>
  );
}

function Bullet({ on, bar, delay = 80, children }: { on: boolean; bar: number; delay?: number; children: string }) {
  return (
    <li className="flex items-center gap-[1.6cqw] text-[2.6cqw] text-[var(--paper-ink-2)]">
      <span className="morph-dot" data-on={on} />
      <Line on={on} bar={bar} delay={delay} className="min-w-0 flex-1">
        {children}
      </Line>
    </li>
  );
}

export default function ResumeMorph({ className = "" }: { className?: string }) {
  const { t } = useLanguage();
  const reduce = useReducedMotion();
  const [wrapRef, inView] = useInView<HTMLDivElement>({ once: false, rootMargin: "0px" });
  const [step, setStep] = useState<number>(S.blank);
  const [cycle, setCycle] = useState(0);
  const stepRef = useRef<number>(S.blank);
  /** 지금 단계에 남은 시간. 멈췄다 다시 돌 때 남은 만큼만 기다려 아래 진행 막대(CSS)와 어긋나지 않게 합니다 */
  const leftRef = useRef<number>(STEP_MS[S.blank]);
  // 숨겨진 탭에서는 단계 타이머와 진행 막대를 함께 멈춥니다
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden, () => false);
  const running = inView && !reduce && !hidden;

  useEffect(() => {
    if (!running) return;
    let timer = 0;
    let raf = 0;
    let startedAt = 0;
    function wait(ms: number) {
      startedAt = performance.now();
      leftRef.current = ms;
      timer = window.setTimeout(() => {
        // 되돌리기 단계는 전환 없이 한 번 그려진 뒤에 넘어가야 합니다. 같은 프레임에 다음 단계까지
        // 반영되면 뒤집기 · 지우기 전환이 거꾸로 재생되므로 두 프레임을 기다립니다
        if (stepRef.current === S.reset) raf = requestAnimationFrame(() => (raf = requestAnimationFrame(advance)));
        else advance();
      }, ms);
    }
    function advance() {
      const next = (stepRef.current + 1) % STEP_MS.length;
      stepRef.current = next;
      setStep(next);
      if (next === S.reset) setCycle((c) => c + 1);
      wait(STEP_MS[next]);
    }
    wait(leftRef.current);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      leftRef.current = Math.max(0, leftRef.current - (performance.now() - startedAt));
    };
  }, [running]);

  const shown = reduce ? S.ats : step;
  const stage = stageOf(shown);
  /** 그 단계부터 사라짐 단계까지 보임 (되돌리기 단계에서 한꺼번에 비워짐) */
  const on = (k: number) => shown >= k && shown <= S.exit;
  const flipped = shown >= S.flip && shown <= S.exit;
  const gone = shown === S.exit || shown === S.reset;
  const instant = shown === S.reset;

  return (
    <div ref={wrapRef} role="img" aria-label={t("lp.morph.label")} className={`relative ${className}`}>
      {/* 카드 뒤 빛 */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[42%] h-[95%] w-[135%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklch,var(--color-accent)_24%,transparent),transparent)]"
      />

      <div aria-hidden="true" className="relative">
        <div className="morph-fade" data-gone={gone}>
          <div className="morph-float">
            <div className="morph-card aspect-[8.5/11] w-full" data-flipped={flipped} data-instant={instant}>
              {/* ── 앞면: 이력서 ── */}
              <div className="morph-face morph-paper leading-[1.5] text-[var(--paper-ink)]">
                <span className="morph-scan" data-on={shown === S.blank && !reduce} />
                <div className="relative p-[8cqw]">
                  <div className="flex items-start justify-between gap-[3cqw]">
                    <div className="min-w-0 flex-1">
                      <Line on={on(S.name)} bar={58} className="text-[7.2cqw] font-semibold leading-[1.2] tracking-[-0.02em]">
                        Jamie Park
                      </Line>
                      <Line
                        on={on(S.name)}
                        bar={50}
                        delay={120}
                        className="mt-[0.6cqw] text-[3.1cqw] font-medium text-[var(--paper-accent)]"
                      >
                        Software Engineer · New Grad 2027
                      </Line>
                      <Line on={on(S.contact)} bar={84} className="mt-[0.8cqw] text-[2.4cqw] text-[var(--paper-ink-3)]">
                        jamie@example.com · Seattle, WA · github.com/jamiepark
                      </Line>
                    </div>
                    <div className="morph-ats shrink-0" data-on={on(S.ats)}>
                      <span className="morph-ats-num" />
                      <span className="relative mt-[0.4cqw] text-[1.7cqw] font-semibold tracking-[0.12em] text-[var(--paper-ink-3)]">
                        ATS
                      </span>
                    </div>
                  </div>

                  <Line on={on(S.contact)} bar={92} delay={140} className="mt-[3cqw] text-[2.6cqw] text-[var(--paper-ink-2)]">
                    Full-stack engineer who ships student-facing products.
                  </Line>

                  <div className="my-[3.6cqw] h-px bg-[var(--paper-rule)]" />

                  <SectionLabel on={on(S.exp)}>Experience</SectionLabel>
                  <Heading on={on(S.exp)} bar={66} title="Software Engineer Intern · Northwind Labs" side="Summer 2026" />
                  <ul className="mt-[1cqw] space-y-[0.8cqw]">
                    {BULLETS.map((b, i) => (
                      <Bullet key={b} on={on(S.exp + i)} bar={[86, 78, 90][i]}>
                        {b}
                      </Bullet>
                    ))}
                  </ul>

                  <div className="mt-[4.8cqw]">
                    <SectionLabel on={on(S.edu)}>Education</SectionLabel>
                    <Heading on={on(S.edu)} bar={62} title="B.S. Computer Science · Westbrook University" side="2027" />
                  </div>

                  <div className="mt-[4.8cqw]">
                    <SectionLabel on={on(S.project)}>Projects</SectionLabel>
                    <Heading on={on(S.project)} bar={48} title="Campus Job Board · Next.js, Postgres" side="2025" />
                    <ul className="mt-[1cqw] space-y-[0.8cqw]">
                      {PROJECT_BULLETS.map((b, i) => (
                        <Bullet key={b} on={on(S.project)} bar={[70, 62][i]} delay={120 + i * 140}>
                          {b}
                        </Bullet>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-[4.8cqw]">
                    <SectionLabel on={on(S.skills)}>Skills</SectionLabel>
                    <div className="flex flex-wrap gap-[1.2cqw]">
                      {SKILLS.map((s, i) => (
                        <span
                          key={s}
                          className="morph-chip"
                          data-on={on(S.skills)}
                          style={{ transitionDelay: on(S.skills) ? `${i * 60}ms` : undefined }}
                        >
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* ── 뒷면: 오퍼 레터 ── */}
              <div className="morph-face morph-back morph-paper morph-letter leading-[1.55] text-[var(--paper-ink)]">
                <div className="relative p-[8cqw]">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-[1.6cqw] text-[3cqw] font-semibold">
                      <span className="grid h-[6cqw] w-[6cqw] place-items-center rounded-[1.4cqw] bg-[var(--paper-accent)] text-[3cqw] font-bold text-white">
                        N
                      </span>
                      Northwind Labs
                    </span>
                    <span className="text-[2.3cqw] text-[var(--paper-ink-3)]">Seattle, WA</span>
                  </div>
                  <div className="my-[4.4cqw] h-px bg-[var(--paper-rule)]" />

                  <p className="morph-rise text-[5.8cqw] font-semibold leading-[1.15] tracking-[-0.02em]" data-on={on(S.offer)}>
                    Offer of Employment
                  </p>
                  <p className="morph-rise mt-[3.6cqw] text-[3cqw]" data-on={on(S.offer)} style={{ transitionDelay: "90ms" }}>
                    Dear Jamie,
                  </p>
                  <p
                    className="morph-rise mt-[1.6cqw] text-[2.8cqw] text-[var(--paper-ink-2)]"
                    data-on={on(S.offer)}
                    style={{ transitionDelay: "180ms" }}
                  >
                    We are delighted to offer you the position of{" "}
                    <span className="font-semibold text-[var(--paper-ink)]">Software Engineer, New Grad</span> on our
                    Platform team.
                  </p>
                  <div
                    className="morph-rise mt-[3cqw] space-y-[2cqw]"
                    data-on={on(S.offer)}
                    style={{ transitionDelay: "270ms" }}
                  >
                    {[96, 90, 94, 58].map((w, i) => (
                      <span key={i} className="block h-[1.2cqw] rounded-full bg-[var(--paper-rule)]" style={{ width: `${w}%` }} />
                    ))}
                  </div>
                  <dl
                    className="morph-rise mt-[4.4cqw] grid grid-cols-[auto_1fr] gap-x-[3.4cqw] gap-y-[0.9cqw] text-[2.6cqw]"
                    data-on={on(S.offer)}
                    style={{ transitionDelay: "360ms" }}
                  >
                    <dt className="text-[var(--paper-ink-3)]">Start date</dt>
                    <dd className="font-medium">July 2027</dd>
                    <dt className="text-[var(--paper-ink-3)]">Location</dt>
                    <dd className="font-medium">Seattle, WA</dd>
                    <dt className="text-[var(--paper-ink-3)]">Team</dt>
                    <dd className="font-medium">Platform Engineering</dd>
                  </dl>
                  <div className="morph-rise mt-[4.4cqw]" data-on={on(S.offer)} style={{ transitionDelay: "450ms" }}>
                    <p className="text-[2.6cqw] text-[var(--paper-ink-2)]">Sincerely,</p>
                    <p className="mt-[2.4cqw] font-serif text-[4.8cqw] italic leading-none">Taylor Reed</p>
                    <p className="mt-[1.2cqw] text-[2.3cqw] text-[var(--paper-ink-3)]">Head of Engineering</p>
                  </div>
                </div>

                {/* 바닥글. 봉인이 이 줄 위에 찍힙니다 */}
                <p
                  className="morph-rise absolute inset-x-[8cqw] bottom-[7cqw] border-t border-[var(--paper-rule)] pt-[2cqw] text-[2cqw] text-[var(--paper-ink-3)]"
                  data-on={on(S.offer)}
                  style={{ transitionDelay: "540ms" }}
                >
                  Please sign and return by March 1, 2027.
                </p>

                <span className="morph-seal" data-on={on(S.seal)}>
                  {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
                    <span key={a} className="morph-spark" style={{ "--a": `${a}deg` } as CSSProperties} />
                  ))}
                  <Check className="relative h-[7cqw] w-[7cqw]" strokeWidth={3} />
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 바닥 그림자 */}
        <div className="morph-shadow mx-auto mt-[6%] h-5 w-[70%] rounded-[50%] bg-black/70 blur-xl" />

        {/* 진행 표시 */}
        <ol className="mt-6 grid grid-cols-3 gap-3 sm:gap-4">
          {STAGES.map((s, i) => {
            const state = reduce ? (i <= stage ? "done" : "todo") : i < stage ? "done" : i === stage ? "active" : "todo";
            return (
              <li key={s.key} className="min-w-0">
                <div className="h-[2px] overflow-hidden rounded-full bg-surface-border">
                  <div
                    key={`${cycle}-${i}`}
                    className="morph-bar h-full bg-accent"
                    data-state={state}
                    data-paused={!running}
                    style={{ "--ms": `${s.ms}ms` } as CSSProperties}
                  />
                </div>
                <p
                  className={`mt-2.5 text-[11px] leading-snug tracking-wide transition-colors duration-300 ${
                    i === stage ? "text-text-primary" : "text-text-secondary"
                  }`}
                >
                  {/* 번호는 위 줄. 좁은 폰에서 영어 라벨이 잘리지 않게 라벨은 줄바꿈을 허용합니다 */}
                  <span className="block font-mono tabular-nums text-accent">0{i + 1}</span>
                  {t(s.key)}
                </p>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
