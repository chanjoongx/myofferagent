"use client";

/** 구조화 데이터 → 카드. AI 표시 속성은 감싸는 요소에 답니다(`lib/ai-label.ts`) */

import { aiAttrs } from "@/lib/ai-label";
import type { StructuredData } from "@/lib/types";
import type { TimelineMessage } from "@/lib/session/types";
import ATSScoreCard from "./ATSScoreCard";
import JobResults from "./JobCard";
import MatchCard from "./MatchCard";
import PostingCard from "./PostingCard";
import BulletSuggestionsCard from "./BulletSuggestionsCard";
import CoverLetterCard from "./CoverLetterCard";

export default function StructuredBlock({ data, message }: { data: StructuredData; message: TimelineMessage }) {
  if (!data) return null;
  switch (data.type) {
    case "ats_analysis":
      // 규칙 65점 + 모델 35점이라 섞인 결과
      return (
        <div {...aiAttrs("composite")}>
          <ATSScoreCard analysis={data.data} />
        </div>
      );
    case "job_results":
      return Array.isArray(data.data) ? (
        <div {...aiAttrs("generated")}>
          <JobResults jobs={data.data} />
        </div>
      ) : null;
    case "match_analysis":
      return (
        <div {...aiAttrs("generated")}>
          <MatchCard
            data={data.data}
            postingInput={message.postingInput}
            hideSummary={!!data.data.summary && message.content.trim() === data.data.summary.trim()}
          />
        </div>
      );
    case "posting":
      // 공고 페이지에서 읽은 사실이라 AI 표시 없음
      return <PostingCard data={data.data} />;
    case "bullet_suggestions":
      return (
        <div {...aiAttrs("generated")}>
          <BulletSuggestionsCard data={data.data} />
        </div>
      );
    case "cover_letter":
      return (
        <div {...aiAttrs("generated")}>
          <CoverLetterCard data={data.data} postingInput={message.postingInput} />
        </div>
      );
    default:
      return null;
  }
}
