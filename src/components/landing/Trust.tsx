import { ArrowUpRight, Code2, FileLock2, UserX } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import SectionHeading from "./SectionHeading";
import { Reveal } from "./hooks";
import { GITHUB_URL } from "./media";

const ITEMS = [
  { icon: UserX, title: "lp.trust.1.title", desc: "lp.trust.1.desc" },
  { icon: FileLock2, title: "lp.trust.2.title", desc: "lp.trust.2.desc" },
  { icon: Code2, title: "lp.trust.3.title", desc: "lp.trust.3.desc" },
];

export default function Trust() {
  const { t } = useLanguage();

  return (
    <section id="open-source" data-section-index={4} className="relative mx-auto max-w-7xl scroll-mt-16 border-t border-surface-border px-5 py-28 sm:px-8 sm:py-36">
      <div className="grid gap-14 lg:grid-cols-[1fr_1.2fr] lg:gap-20">
        <div>
          <SectionHeading eyebrow={t("lp.trust.eyebrow")} title={t("lp.trust.title")} />
          <Reveal delay={120}>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-10 inline-flex items-center gap-2 rounded-full border border-surface-border px-5 py-3 text-sm text-text-primary transition-colors hover:border-accent/50 hover:text-accent"
            >
              {t("lp.trust.github")}
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </Reveal>
        </div>

        <ul className="divide-y divide-surface-border border-y border-surface-border">
          {ITEMS.map((item, i) => (
            <li key={item.title}>
              <Reveal delay={i * 90} className="flex gap-5 py-8">
                <item.icon className="mt-1 h-6 w-6 shrink-0 text-accent" strokeWidth={1.6} aria-hidden="true" />
                <div>
                  <h3 className="text-xl font-semibold tracking-tight">{t(item.title)}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-text-secondary sm:text-base">{t(item.desc)}</p>
                </div>
              </Reveal>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
