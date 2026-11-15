import type { Locale } from './i18n';

/**
 * 언어는 주소로 정합니다 (2026-11-16)
 * ------------------------------------------------------------------
 * 영어가 기본이라 접두사가 없고(`/`, `/agent`), 한국어는 앞에 `/ko`가 붙습니다
 * (`/ko`, `/ko/agent`). 서버가 주소만 보고 그 언어로 미리 그릴 수 있어 첫 화면이
 * 바뀌지 않습니다. 예전에는 localStorage와 navigator.language로 정해서 서버가 알 수 없었습니다.
 *
 * `layout.tsx` 앞머리의 인라인 스크립트(`PREFS_INIT_SCRIPT`)가 같은 규칙으로 html의
 * lang을 맞추므로, 여기를 바꾸면 그 스크립트도 같이 고칩니다.
 */

export const DEFAULT_LOCALE: Locale = 'en';

const KO_PREFIX = '/ko';

export function localeFromPath(pathname: string | null | undefined): Locale {
  if (!pathname) return DEFAULT_LOCALE;
  return pathname === KO_PREFIX || pathname.startsWith(`${KO_PREFIX}/`) ? 'ko' : DEFAULT_LOCALE;
}

/** 언어 접두사를 뗀 경로. `/ko/agent` → `/agent`, `/ko` → `/` */
export function stripLocale(pathname: string): string {
  if (pathname === KO_PREFIX || pathname === `${KO_PREFIX}/`) return '/';
  return pathname.startsWith(`${KO_PREFIX}/`) ? pathname.slice(KO_PREFIX.length) : pathname;
}

/** 그 언어의 내부 경로. `localePath('ko', '/agent')` → `/ko/agent` */
export function localePath(locale: Locale, path: string): string {
  const p = path.startsWith('/') ? path : `/${path}`;
  if (locale === DEFAULT_LOCALE) return p;
  return p === '/' ? KO_PREFIX : `${KO_PREFIX}${p}`;
}
