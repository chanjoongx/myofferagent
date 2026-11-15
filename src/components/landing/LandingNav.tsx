import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type MouseEvent } from "react";
import { Languages } from "lucide-react";
import { BrandMark } from "@/components/ui/BrandMark";
import AppLink from "./AppLink";
import { useLanguage } from "@/lib/i18n-context";

const LINKS = [
  { href: "#how", key: "lp.nav.how" },
  { href: "#agents", key: "lp.nav.agents" },
  { href: "#demo", key: "lp.nav.demo" },
  { href: "#open-source", key: "lp.nav.open" },
];

export default function LandingNav() {
  const { locale, setLocale, href, t } = useLanguage();
  const [scrolled, setScrolled] = useState(false);
  const pathname = usePathname();

  /* 같은 주소의 링크는 Next 가 아무것도 하지 않으므로, 첫 화면에서 로고를 누르면 직접 맨 위로 올립니다.
     새 탭 열기(Ctrl · Cmd · 가운데 단추)는 브라우저에 그대로 맡깁니다 */
  const onLogoClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== href("/")) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    const id = requestAnimationFrame(onScroll); // 새로고침으로 중간에서 열렸을 때
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-[background-color,border-color] duration-300 ${
        scrolled
          ? "border-b border-surface-border bg-surface/90"
          : "border-b border-transparent"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-5 sm:gap-4 sm:px-8">
        <Link
          href={href("/")}
          prefetch={false}
          onClick={onLogoClick}
          className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[15px] font-semibold tracking-tight text-text-primary"
          aria-label={t("nav.home")}
        >
          <BrandMark className="h-7 w-7" />
          {/* 아주 좁은 폰에서는 로고만 둡니다 */}
          <span className="hidden min-[360px]:inline">
            My Offer <span className="text-accent">Agent</span>
          </span>
        </Link>

        <nav className="hidden items-center gap-8 text-sm text-text-secondary md:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="transition-colors hover:text-text-primary">
              {t(l.key)}
            </a>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            onClick={() => setLocale(locale === "ko" ? "en" : "ko")}
            className="flex h-9 items-center gap-1.5 rounded-full border border-surface-border px-2.5 text-xs text-text-secondary transition-colors hover:border-accent/40 hover:text-text-primary sm:px-3"
            aria-label={t("nav.switchLanguage")}
          >
            <Languages className="hidden h-3.5 w-3.5 sm:block" />
            {locale === "ko" ? "EN" : "KO"}
          </button>
          <AppLink
            href={href("/agent")}
            className="flex h-9 items-center whitespace-nowrap rounded-full bg-text-primary px-3.5 text-[13px] font-semibold text-surface transition hover:bg-accent sm:px-4 sm:text-sm"
          >
            {t("lp.nav.app")}
          </AppLink>
        </div>
      </div>
    </header>
  );
}
