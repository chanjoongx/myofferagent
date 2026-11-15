import { useLanguage } from "@/lib/i18n-context";
import AmbientVideo from "./AmbientVideo";
import AppLink from "./AppLink";
import { Reveal } from "./hooks";
import { CTA_MEDIA, GITHUB_URL } from "./media";

export default function FinalCta() {
  const { t, href } = useLanguage();

  return (
    <>
      <section className="relative overflow-hidden border-t border-surface-border">
        <AmbientVideo sources={CTA_MEDIA.sources} poster={CTA_MEDIA.poster} className="absolute inset-0 opacity-70" />
        <div className="absolute inset-0 bg-gradient-to-b from-surface via-surface/50 to-surface" />

        <div className="relative mx-auto flex max-w-7xl flex-col items-center px-5 py-32 text-center sm:px-8 sm:py-44">
          <p
            aria-hidden="true"
            className="text-outline select-none whitespace-nowrap text-[clamp(4.5rem,17vw,16rem)] font-semibold leading-[0.82] tracking-[-0.06em]"
          >
            MY OFFER
          </p>
          <Reveal className="-mt-4 sm:-mt-10">
            <h2 className="text-balance text-3xl font-semibold tracking-[-0.03em] sm:text-5xl">{t("lp.cta.title")}</h2>
            <AppLink
              href={href("/agent")}
              className="mt-10 inline-flex items-center rounded-full bg-accent px-8 py-4 text-sm font-semibold text-surface transition hover:brightness-110 hover:shadow-[0_0_48px_-6px] hover:shadow-accent/60 active:scale-[0.98]"
            >
              {t("lp.hero.cta")}
            </AppLink>
          </Reveal>
        </div>
      </section>

      <footer data-landing-footer className="border-t border-surface-border">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-5 py-8 text-xs text-text-secondary sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <span>© 2026 My Offer Agent</span>
          <span className="flex gap-5">
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="hover:text-text-primary">
              GitHub
            </a>
            <span>{t("lp.footer.license")}</span>
          </span>
        </div>
      </footer>
    </>
  );
}
