import { Crosshair, PenLine, BarChart3, Globe, Zap, FileEdit, type LucideIcon } from "lucide-react";
import type { VideoSource } from "./AmbientVideo";

/*
 * 랜딩 미디어 목록. 그림은 Meta Muse Image, 영상은 Runway(Kling)로 만들고
 * ffmpeg로 줄여 `public/media/`에 둡니다. 만든 과정 · 프롬프트 · 인코딩 명령은
 * `scripts/media/README.md` (public 아래 두면 사이트 파일로 같이 배포되므로 scripts 에 둡니다).
 */

const mp4 = (base: string): VideoSource[] => [
  { src: `${base}-720.mp4`, type: "video/mp4", media: "(max-width: 767px)" },
  { src: `${base}.mp4`, type: "video/mp4" },
];

export const CTA_MEDIA = {
  poster: "/media/cta-poster.webp",
  sources: mp4("/media/cta"),
};

export interface AgentMedia {
  id: string;
  icon: LucideIcon;
  nameKey: string;
  descKey: string;
  image: string;
  /** 짧은 반복 영상이 있으면 그림 대신 재생 */
  clip?: VideoSource[];
}

export const AGENT_MEDIA: AgentMedia[] = [
  { id: "triage", icon: Crosshair, nameKey: "step.triage", descKey: "lp.agent.triage", image: "/media/agents/triage.webp" },
  { id: "builder", icon: PenLine, nameKey: "step.builder", descKey: "lp.agent.builder", image: "/media/agents/builder.webp" },
  {
    id: "analyzer",
    icon: BarChart3,
    nameKey: "step.analyzer",
    descKey: "lp.agent.analyzer",
    image: "/media/agents/analyzer.webp",
    clip: [{ src: "/media/agents/analyzer.mp4", type: "video/mp4" }],
  },
  {
    id: "scout",
    icon: Globe,
    nameKey: "step.scout",
    descKey: "lp.agent.scout",
    image: "/media/agents/scout.webp",
    clip: [{ src: "/media/agents/scout.mp4", type: "video/mp4" }],
  },
  { id: "match", icon: Zap, nameKey: "step.match", descKey: "lp.agent.match", image: "/media/agents/match.webp" },
  { id: "writer", icon: FileEdit, nameKey: "step.writer", descKey: "lp.agent.writer", image: "/media/agents/writer.webp" },
];

export const GITHUB_URL = "https://github.com/chanjoongx/myofferagent";
