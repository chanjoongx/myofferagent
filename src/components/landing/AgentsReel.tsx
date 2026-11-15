/* eslint-disable @next/next/no-img-element -- 정적 webp를 그대로 씁니다. next/image 최적화는 Workers에서 따로 설정이 필요합니다. */
import { useLanguage } from "@/lib/i18n-context";
import AmbientVideo from "./AmbientVideo";
import SectionHeading from "./SectionHeading";
import { useCenterIndex } from "./hooks";
import { AGENT_MEDIA } from "./media";

/*
 * 에이전트 여섯을 스크롤로 넘겨 보는 구간(Plus X의 큰 번호 + 고정 화면).
 * 왼쪽 글은 평범하게 흐르고, 데스크톱에서는 오른쪽 그림 칸이 sticky로 붙어
 * 화면 가운데 선을 지나는 단계의 그림으로 바뀝니다. 모바일은 단계마다 그림을 위에 둡니다.
 */
export default function AgentsReel() {
  const { t } = useLanguage();
  const active = useCenterIndex("[data-agent-step]");

  return (
    <section id="agents" data-section-index={2} className="relative scroll-mt-16 border-t border-surface-border">
      <div className="mx-auto max-w-7xl px-5 pt-28 sm:px-8 sm:pt-36">
        <SectionHeading eyebrow={t("lp.agents.eyebrow")} title={t("lp.agents.title")} />

        <div className="mt-10 lg:grid lg:grid-cols-[1fr_1.05fr] lg:gap-20">
          <ol>
            {AGENT_MEDIA.map((a, i) => {
              const isActive = i === active;
              return (
                <li
                  key={a.id}
                  data-agent-step
                  data-step-index={i}
                  className="flex min-h-[64svh] flex-col justify-center py-14 lg:min-h-[78svh]"
                >
                  <img
                    src={a.image}
                    alt=""
                    loading="lazy"
                    className="mb-8 aspect-square w-full max-w-sm rounded-3xl border border-surface-border object-cover lg:hidden"
                  />
                  <span
                    aria-hidden="true"
                    className={`text-[clamp(5rem,11vw,9rem)] font-semibold leading-none tracking-[-0.06em] transition-colors duration-500 ${
                      isActive ? "text-accent" : "text-outline"
                    }`}
                  >
                    0{i + 1}
                  </span>
                  <h3 className="mt-5 flex items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
                    <a.icon className="h-6 w-6 text-accent" strokeWidth={1.8} aria-hidden="true" />
                    {t(a.nameKey)}
                  </h3>
                  <p className="mt-4 max-w-md text-base leading-relaxed text-text-secondary">{t(a.descKey)}</p>
                </li>
              );
            })}
          </ol>

          {/* 데스크톱 전용 고정 그림 칸 (장식) */}
          <div className="hidden lg:block" aria-hidden="true">
            <div className="sticky top-0 flex h-svh items-center">
              <div className="relative aspect-square w-full overflow-hidden rounded-[2.25rem] border border-surface-border bg-surface-elevated shadow-[0_0_140px_-40px] shadow-accent/40">
                {AGENT_MEDIA.map((a, i) =>
                  a.clip ? (
                    <AmbientVideo
                      key={a.id}
                      sources={a.clip}
                      poster={a.image}
                      active={i === active}
                      className={`absolute inset-0 transition-opacity duration-700 ${i === active ? "opacity-100" : "opacity-0"}`}
                    />
                  ) : (
                    <img
                      key={a.id}
                      src={a.image}
                      alt=""
                      loading="lazy"
                      className={`absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-700 ${
                        i === active ? "scale-100 opacity-100" : "scale-[1.04] opacity-0"
                      }`}
                    />
                  ),
                )}
                <div className="absolute inset-x-6 bottom-6 flex gap-1.5">
                  {AGENT_MEDIA.map((a, i) => (
                    <span
                      key={a.id}
                      className={`h-1 flex-1 rounded-full transition-colors duration-500 ${
                        i <= active ? "bg-accent" : "bg-text-primary/15"
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
