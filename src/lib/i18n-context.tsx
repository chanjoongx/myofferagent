"use client";

import { createContext, useContext, useCallback, useEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { type Locale, t as translate } from "./i18n";
import { DEFAULT_LOCALE, localeFromPath, localePath, stripLocale } from "./locale-path";

interface I18nContextType {
  locale: Locale;
  /** 같은 화면을 다른 언어 주소로 바꿉니다(영어 `/…`, 한국어 `/ko/…`) */
  setLocale: (l: Locale) => void;
  /** 지금 언어의 내부 링크. 한국어 화면에서 `href("/agent")` 는 `/ko/agent` */
  href: (path: string) => string;
  t: (key: string, params?: Record<string, string>) => string;
}

const I18nContext = createContext<I18nContextType>({
  locale: DEFAULT_LOCALE,
  setLocale: () => {},
  href: (path) => path,
  t: (key) => key,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  /* 언어는 주소에서 옵니다(`locale-path.ts`). 서버도 같은 주소를 보므로 미리 그린 화면과
   * 하이드레이션 결과가 같습니다. html의 lang은 layout.tsx의 인라인 스크립트가 페인트 전에
   * 맞추고, 아래 effect는 언어를 바꿨을 때 따라갑니다. */
  const pathname = usePathname();
  const locale = localeFromPath(pathname);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const tFn = useCallback(
    (key: string, params?: Record<string, string>) => translate(locale, key, params),
    [locale],
  );

  const href = useCallback((path: string) => localePath(locale, path), [locale]);

  /* 주소만 바꾸고 화면은 다시 마운트하지 않습니다. Next 는 replaceState 를 usePathname 에
   * 이어 주므로(공식 문서의 언어 전환 예) 위 locale 이 바뀌어 글자만 다시 그려지고 스크롤 위치가
   * 남습니다. 작업 공간은 useAgentSession 이 언어 변경을 보고 새 대화로 시작합니다(이력서는 그대로).
   * 새로고침하면 그 주소의 언어로 처음부터 그려집니다. */
  const setLocale = useCallback(
    (next: Locale) => {
      if (next === locale) return;
      const { pathname: current, search, hash } = window.location;
      window.history.replaceState(null, "", localePath(next, stripLocale(current)) + search + hash);
    },
    [locale],
  );

  return (
    <I18nContext.Provider value={{ locale, setLocale, href, t: tFn }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useLanguage() {
  return useContext(I18nContext);
}
