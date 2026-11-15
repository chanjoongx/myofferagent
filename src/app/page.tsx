"use client";

import LandingNav from "@/components/landing/LandingNav";
import Hero from "@/components/landing/Hero";
import Marquee from "@/components/landing/Marquee";
import HowItWorks from "@/components/landing/HowItWorks";
import AgentsReel from "@/components/landing/AgentsReel";
import DemoWindow from "@/components/landing/DemoWindow";
import Trust from "@/components/landing/Trust";
import FinalCta from "@/components/landing/FinalCta";
import SectionCounter from "@/components/landing/SectionCounter";

/* ── 랜딩 ──
 * 2026-11 개편: 한 화면 랜딩을 스크롤 페이지로 바꿨습니다. 레퍼런스는 plus-ex.com
 * (화면을 채우는 영상 · 큰 외곽선 글자 · 흐르는 띠 · 섹션 번호)과 jigjoy.ai
 * (자간을 좁힌 큰 제목 · 단계 카드 · 제품 화면). 테마와 상관없이 다크로 고정합니다
 * (`.landing`, globals.css). 미디어 목록은 components/landing/media.ts. */
export default function Home() {
  return (
    <div className="landing relative min-h-dvh overflow-x-clip">
      <LandingNav />
      <main>
        <Hero />
        <Marquee />
        <HowItWorks />
        <AgentsReel />
        <DemoWindow />
        <Trust />
      </main>
      <FinalCta />
      <SectionCounter />
    </div>
  );
}
