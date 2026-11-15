import { useEffect, useState, type CSSProperties } from "react";
import { ArrowDown } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { fetchAgentStatus, type AgentStatus } from "@/lib/agent-client";
import ResumeMorph from "./ResumeMorph";
import AppLink from "./AppLink";
import { usePauseOffscreen } from "./hooks";

/* 배지와 안내 한 줄. 운영자 키가 닫혀 있어도 방문자 키(BYOK)를 받으면 그쪽을 알립니다 */
function badgeKey({ access, byok }: AgentStatus): string {
  if (access === "open") return "lp.badge.open";
  if (access === "unknown") return "lp.badge.default";
  if (byok) return "lp.badge.byok";
  return access === "invite" ? "lp.badge.invite" : "lp.badge.closed";
}

function noticeKey({ access, byok }: AgentStatus): string | null {
  if (access === "open" || access === "unknown") return null;
  if (byok) return "lp.hero.byok";
  return access === "invite" ? "lp.hero.invite" : "lp.hero.closed";
}

/* 배경의 빛 알갱이. 서버와 브라우저가 같은 값을 그리도록 정수 난수(LCG)로 한 번만 만듭니다
 * (Math.random 이나 Math.sin 은 렌더마다 · 엔진마다 값이 달라 하이드레이션이 어긋납니다). */
function makeParticles(n: number) {
  let seed = 20261115;
  const rnd = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: n }, () => ({
    left: (32 + rnd() * 66).toFixed(2),
    top: (16 + rnd() * 78).toFixed(2),
    size: (1 + rnd() * 2.2).toFixed(2),
    dur: (8 + rnd() * 10).toFixed(2),
    delay: (-rnd() * 18).toFixed(2),
    left2right: rnd() > 0.5,
    violet: rnd() > 0.7,
  }));
}
const PARTICLES = makeParticles(30);

function Backdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute -right-[12%] top-[2%] h-[90%] w-[72%] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklch,var(--color-accent)_14%,transparent),transparent)]" />
      <div className="absolute right-[16%] -top-[14%] h-[60%] w-[48%] rounded-full bg-[radial-gradient(closest-side,oklch(0.55_0.17_300/0.16),transparent)]" />
      {PARTICLES.map((p, i) => (
        <span
          key={i}
          /* 폰에서는 절반만 */
          className={`lp-particle${i % 2 ? " max-sm:hidden" : ""}`}
          data-drift={p.left2right ? undefined : "l"}
          style={
            {
              left: `${p.left}%`,
              top: `${p.top}%`,
              width: `${p.size}px`,
              height: `${p.size}px`,
              color: p.violet ? "oklch(0.72 0.15 300)" : "var(--color-accent)",
              background: "currentColor",
              "--dur": `${p.dur}s`,
              "--delay": `${p.delay}s`,
            } as CSSProperties
          }
        />
      ))}
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-surface to-surface/0" />
    </div>
  );
}

export default function Hero() {
  const { t, href } = useLanguage();
  const [status, setStatus] = useState<AgentStatus>({ access: "unknown", byok: false });

  useEffect(() => {
    const ac = new AbortController();
    fetchAgentStatus(ac.signal).then((next) => {
      if (!ac.signal.aborted) setStatus(next);
    });
    return () => ac.abort();
  }, []);

  const notice = noticeKey(status);
  const sectionRef = usePauseOffscreen<HTMLElement>();

  return (
    <section ref={sectionRef} id="top" data-section-index={0} className="relative flex min-h-svh flex-col overflow-hidden">
      <Backdrop />

      <div className="relative z-10 mx-auto grid w-full max-w-7xl flex-1 items-center gap-14 px-5 pb-12 pt-28 sm:px-8 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)] lg:gap-10 lg:pb-16">
        <div>
          <div className="animate-rise inline-flex w-fit items-center gap-2 rounded-full border border-surface-border bg-surface/80 px-3.5 py-1.5 text-xs text-text-secondary">
            <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" aria-hidden="true" />
            {t(badgeKey(status))}
          </div>

          <h1 className="animate-rise-move mt-7 whitespace-pre-line text-[clamp(2.2rem,10vw,2.6rem)] font-semibold leading-[0.98] tracking-[-0.045em] [animation-delay:80ms] sm:text-[clamp(2.6rem,7.4vw,4.4rem)] lg:text-[clamp(3.4rem,5.2vw,4.7rem)]">
            {t("lp.hero.title")}
          </h1>

          <p className="animate-rise-move mt-7 max-w-xl text-base leading-relaxed text-text-secondary sm:text-lg [animation-delay:160ms]">
            {t("lp.hero.sub")}
          </p>

          <div className="animate-rise mt-10 flex flex-wrap items-center gap-3 [animation-delay:240ms]">
            <AppLink
              href={href("/agent")}
              className="inline-flex items-center rounded-full bg-accent px-7 py-3.5 text-sm font-semibold text-surface transition hover:brightness-110 hover:shadow-[0_0_40px_-6px] hover:shadow-accent/60 active:scale-[0.98]"
            >
              {t("lp.hero.cta")}
            </AppLink>
            <a
              href="#how"
              className="inline-flex items-center gap-2 rounded-full border border-surface-border bg-surface/70 px-6 py-3.5 text-sm text-text-primary transition-colors hover:border-text-secondary/60"
            >
              {t("lp.hero.cta2")}
            </a>
          </div>

          {/* 상태를 받기 전에는 기본값(운영자 키 닫힘 + 내 키 받음)의 문구를 그대로 보여 줍니다. 서버 HTML 에
              처음부터 있는 글이라 폰에서 아래가 밀리지 않습니다. 열려 있을 때만 뺍니다 */}
          {status.access !== "open" && (
            <p className="animate-rise mt-5 max-w-xl text-sm text-text-secondary [animation-delay:300ms]">
              {t(notice ?? "lp.hero.byok")}
            </p>
          )}
        </div>

        {/* 빈 이력서 → 채워진 이력서 → 오퍼 레터 (무한 반복). 높이가 낮은 화면에서도 한 화면에 들어가게
            카드 너비를 화면 높이로도 묶습니다(종이 비율 8.5:11). */}
        <ResumeMorph className="animate-rise mx-auto w-full max-w-[min(300px,78vw)] [animation-delay:200ms] sm:max-w-[360px] lg:max-w-[min(430px,calc((100svh-17rem)*0.773))]" />
      </div>

      <div className="relative z-10 mx-auto flex w-full max-w-7xl items-center px-5 pb-7 text-[11px] uppercase tracking-[0.24em] text-text-secondary sm:px-8 [&:lang(ko)]:tracking-[0.06em]">
        <a href="#how" className="flex min-h-6 items-center gap-2 transition-colors hover:text-text-primary">
          <ArrowDown className="h-3.5 w-3.5 motion-safe:animate-bounce" aria-hidden="true" />
          {t("lp.hero.scroll")}
        </a>
      </div>
    </section>
  );
}
