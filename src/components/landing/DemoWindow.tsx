import { useEffect, useState } from "react";
import { useLanguage } from "@/lib/i18n-context";
import SectionHeading from "./SectionHeading";
import { useInView, useReducedMotion } from "./hooks";
import { AGENT_MEDIA } from "./media";

/*
 * 앱 창 모양의 예시 대화(JigJoy의 제품 화면 방식). 화면에 들어오면 질문, 에이전트 전환,
 * 답, 점수 순서로 재생합니다. 모델을 부르지 않는 고정 예시이고 캡션으로 그렇게 밝힙니다.
 */

const MATCHED = ["React", "TypeScript", "Node.js", "AWS", "REST APIs", "SQL", "CI/CD"];
const MISSING = ["GraphQL", "Kubernetes", "Go"];
const SCORE = 78;
const RING_R = 34;
const RING_C = 2 * Math.PI * RING_R;
const MATCH_INDEX = AGENT_MEDIA.findIndex((a) => a.id === "match");

export default function DemoWindow() {
  const { t } = useLanguage();
  const [ref, inView] = useInView<HTMLDivElement>({ rootMargin: "0px 0px -25% 0px" });
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!inView || reduce) return;
    const timers = [400, 1500, 2700].map((ms, i) => setTimeout(() => setStep(i + 1), ms));
    return () => timers.forEach(clearTimeout);
  }, [inView, reduce]);

  const shown = reduce ? 3 : step;

  return (
    <section id="demo" data-section-index={3} className="relative scroll-mt-16 overflow-hidden border-t border-surface-border px-5 py-28 sm:px-8 sm:py-36">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-[60rem] w-[60rem] -translate-x-1/2 -translate-y-1/3 rounded-full bg-[radial-gradient(closest-side,oklch(0.765_0.177_163.22/0.14),transparent)]"
      />
      <div className="relative mx-auto max-w-7xl">
        <SectionHeading eyebrow={t("lp.demo.eyebrow")} title={t("lp.demo.title")} align="center" />

        <div
          ref={ref}
          className="mx-auto mt-16 max-w-5xl overflow-hidden rounded-[1.75rem] border border-surface-border bg-surface-elevated/80 shadow-[0_40px_160px_-40px] shadow-accent/30 backdrop-blur"
        >
          {/* 창 머리 */}
          <div className="flex items-center gap-2 border-b border-surface-border px-5 py-3.5">
            <span className="h-3 w-3 rounded-full bg-[#ff5f57]" />
            <span className="h-3 w-3 rounded-full bg-[#febc2e]" />
            <span className="h-3 w-3 rounded-full bg-[#28c840]" />
            <span className="ml-4 font-mono text-[11px] text-text-secondary">myofferagent.com/agent</span>
          </div>

          <div className="grid md:grid-cols-[13rem_1fr]">
            {/* 에이전트 목록 */}
            <ul className="hidden space-y-1 border-r border-surface-border p-3 md:block">
              {AGENT_MEDIA.map((a, i) => {
                const on = shown >= 2 ? i === MATCH_INDEX : i === 0;
                return (
                  <li
                    key={a.id}
                    className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors duration-500 ${
                      on ? "bg-accent/12 text-text-primary" : "text-text-secondary"
                    }`}
                  >
                    <a.icon className={`h-4 w-4 ${on ? "text-accent" : ""}`} strokeWidth={1.8} aria-hidden="true" />
                    {t(a.nameKey)}
                  </li>
                );
              })}
            </ul>

            {/* 대화 */}
            <div className="flex min-h-[26rem] flex-col gap-5 p-5 sm:p-7">
              <div
                className={`ml-auto max-w-sm rounded-2xl rounded-br-md bg-accent px-4 py-3 text-sm text-surface transition-all duration-500 ${
                  shown >= 1 ? "opacity-100" : "translate-y-2 opacity-0"
                }`}
              >
                {t("lp.demo.user")}
              </div>

              <div className={`transition-all duration-500 ${shown >= 2 ? "opacity-100" : "translate-y-2 opacity-0"}`}>
                <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.18em] text-accent [&:lang(ko)]:tracking-[0.06em]">{t("step.match")}</p>
                <div className="max-w-xl rounded-2xl rounded-tl-md border border-surface-border bg-surface px-4 py-3 text-sm leading-relaxed text-text-primary">
                  {t("lp.demo.reply")}
                </div>
              </div>

              <div
                className={`grid gap-5 rounded-2xl border border-surface-border bg-surface p-5 transition-all duration-700 sm:grid-cols-[auto_1fr] ${
                  shown >= 3 ? "opacity-100" : "translate-y-3 opacity-0"
                }`}
              >
                <div className="flex items-center gap-4 sm:flex-col sm:justify-center">
                  <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90" aria-hidden="true">
                    <circle cx="40" cy="40" r={RING_R} fill="none" strokeWidth="6" className="stroke-surface-border" />
                    <circle
                      cx="40"
                      cy="40"
                      r={RING_R}
                      fill="none"
                      strokeWidth="6"
                      strokeLinecap="round"
                      className="stroke-accent transition-[stroke-dashoffset] duration-[1400ms] ease-out"
                      strokeDasharray={RING_C}
                      strokeDashoffset={shown >= 3 ? RING_C * (1 - SCORE / 100) : RING_C}
                    />
                  </svg>
                  <p className="text-center">
                    <span className="block text-2xl font-semibold tabular-nums">{SCORE}</span>
                    <span className="text-[11px] text-text-secondary">{t("lp.demo.score")}</span>
                  </p>
                </div>
                <div className="space-y-4">
                  <div>
                    <p className="mb-2 text-[11px] text-text-secondary">{t("lp.demo.matched")}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {MATCHED.map((k) => (
                        <span key={k} className="rounded-full bg-accent/12 px-2.5 py-1 text-xs text-accent">
                          {k}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="mb-2 text-[11px] text-text-secondary">{t("lp.demo.missing")}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {MISSING.map((k) => (
                        <span key={k} className="rounded-full border border-dashed border-surface-border px-2.5 py-1 text-xs text-text-secondary">
                          {k}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <p className="mx-auto mt-6 max-w-5xl text-center text-xs text-text-secondary">{t("lp.demo.caption")}</p>
      </div>
    </section>
  );
}
