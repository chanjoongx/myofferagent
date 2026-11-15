import type { Metadata } from "next";

/*
 * 한국어 경로(`/ko`, `/ko/agent`). 화면은 영어 경로와 같은 컴포넌트를 다시 내보내고,
 * 글자는 LanguageProvider 가 주소(`/ko`)를 보고 한국어로 그립니다. 여기서는 메타데이터만
 * 바꿉니다. html 의 lang 은 루트 레이아웃의 인라인 스크립트가 페인트 전에 `ko` 로 맞춥니다.
 */

const DESCRIPTION =
  "미국 취업을 준비하는 학생을 위한 AI 커리어 에이전트. 이력서 작성, ATS 분석, 채용 검색, 커버레터를 한 대화에서 처리합니다.";

export const metadata: Metadata = {
  description: DESCRIPTION,
  openGraph: {
    title: "My Offer Agent",
    description: DESCRIPTION,
    type: "website",
    siteName: "My Offer Agent",
    locale: "ko_KR",
    url: "https://myofferagent.com/ko",
  },
  twitter: {
    card: "summary_large_image",
    title: "My Offer Agent",
    description: DESCRIPTION,
  },
};

export default function KoLayout({ children }: { children: React.ReactNode }) {
  return children;
}
