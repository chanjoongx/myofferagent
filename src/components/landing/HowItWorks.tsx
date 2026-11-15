import { FileText, ShieldCheck } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { Reveal } from "./hooks";
import SectionHeading from "./SectionHeading";

/* 단계마다 실제 화면의 한 조각을 작게 그려 붙입니다(JigJoy의 단계 카드 방식). 값은 예시입니다. */

function Bar({ label, value, max }: { label: string; value: number; max: number }) {
  return (
    <div>
      <div className="flex justify-between text-[11px] text-text-secondary">
        <span>{label}</span>
        <span className="tabular-nums text-text-primary">
          {value}/{max}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-border">
        <div className="h-full rounded-full bg-accent" style={{ width: `${(value / max) * 100}%` }} />
      </div>
    </div>
  );
}

export default function HowItWorks() {
  const { t } = useLanguage();

  const steps = [
    {
      title: t("lp.how.1.title"),
      desc: t("lp.how.1.desc"),
      ui: (
        <div className="flex items-center justify-between rounded-xl border border-surface-border bg-surface px-4 py-3">
          <span className="flex items-center gap-2.5 text-sm text-text-primary">
            <FileText className="h-4 w-4 text-text-secondary" aria-hidden="true" />
            resume.pdf
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-accent">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {t("lp.how.1.chip")}
          </span>
        </div>
      ),
    },
    {
      title: t("lp.how.2.title"),
      desc: t("lp.how.2.desc"),
      ui: (
        <div className="flex items-center gap-5 rounded-xl border border-surface-border bg-surface px-4 py-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-[3px] border-accent text-lg font-semibold tabular-nums">
            82
          </div>
          <div className="flex-1 space-y-2.5">
            <Bar label={t("lp.how.2.k")} value={21} max={25} />
            <Bar label={t("lp.how.2.f")} value={18} max={20} />
          </div>
        </div>
      ),
    },
    {
      title: t("lp.how.3.title"),
      desc: t("lp.how.3.desc"),
      ui: (
        <div className="rounded-xl border border-surface-border bg-surface px-4 py-3">
          <p className="text-sm font-medium text-text-primary">New Grad Software Engineer</p>
          <div className="mt-1 flex items-center justify-between text-[11px] text-text-secondary">
            <span>{t("lp.how.3.meta")}</span>
            <span className="rounded-full bg-accent/15 px-2 py-0.5 font-medium text-accent">
              {t("lp.how.3.fit")} 78
            </span>
          </div>
        </div>
      ),
    },
  ];

  return (
    <section id="how" data-section-index={1} className="relative mx-auto max-w-7xl scroll-mt-16 px-5 py-28 sm:px-8 sm:py-36">
      <SectionHeading eyebrow={t("lp.how.eyebrow")} title={t("lp.how.title")} />

      <div className="mt-16 grid gap-4 md:grid-cols-3">
        {steps.map((s, i) => (
          <Reveal key={i} delay={i * 110} className="h-full">
            <article className="flex h-full flex-col justify-between gap-10 rounded-3xl border border-surface-border bg-surface-elevated/60 p-7 transition-colors hover:border-accent/30">
              <div>
                <span className="font-mono text-xs text-text-secondary">0{i + 1}</span>
                <h3 className="mt-4 text-xl font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-text-secondary">{s.desc}</p>
              </div>
              {s.ui}
            </article>
          </Reveal>
        ))}
      </div>
    </section>
  );
}
