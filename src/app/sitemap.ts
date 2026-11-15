import type { MetadataRoute } from "next";

const SITE = "https://myofferagent.com";

/** 영어(기본, 접두사 없음)와 한국어(`/ko`) 주소의 짝. 둘 다 같은 hreflang 짝을 알립니다 */
const PAIRS = [
  { en: "/", ko: "/ko", enPriority: 1, koPriority: 0.9 },
  { en: "/agent", ko: "/ko/agent", enPriority: 0.8, koPriority: 0.7 },
];

/**
 * robots.ts와 한 쌍입니다. 현재 정책은 LinkedInBot 외 전체 비허용이라
 * 검색 노출용은 아니지만, 사이트의 공개 경로를 표준 위치에 선언해
 * 두면 이후 인덱싱을 열 때 이 파일만 그대로 쓰면 됩니다.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return PAIRS.flatMap(({ en, ko, enPriority, koPriority }) => {
    const alternates = { languages: { en: SITE + en, ko: SITE + ko } };
    return [
      { url: SITE + en, changeFrequency: "monthly" as const, priority: enPriority, alternates },
      { url: SITE + ko, changeFrequency: "monthly" as const, priority: koPriority, alternates },
    ];
  });
}
