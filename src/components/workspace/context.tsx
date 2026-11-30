"use client";

/**
 * 작업 공간의 행동을 깊은 카드까지 건네는 컨텍스트
 * ------------------------------------------------------------------
 * 공고 카드의 [적합도 분석], 커버레터 카드의 어조 칩, 레일 단계의 버튼이 모두 같은 행동(작업 실행 · 양식 열기)을
 * 부릅니다. props 로 몇 겹씩 내려 보내지 않고 여기서 꺼내 씁니다.
 */

import { createContext, useContext } from "react";
import type { JobSearchFilters, ResolvedPosting, TaskRequest } from "@/lib/types";
import type { PostingMode } from "@/lib/session/next-steps";

export type FormState =
  | { kind: "search"; filters?: JobSearchFilters }
  | {
      kind: "posting";
      mode: PostingMode;
      tab?: "link" | "paste";
      company?: string;
      role?: string;
      url?: string;
      /** 양식을 다시 연 까닭 (공고를 읽지 못함 등). 맨 위에 한 줄로 보입니다 */
      notice?: string;
    }
  | { kind: "import" };

export interface WorkspaceApi {
  runTask: (task: TaskRequest, opts?: { resumeText?: string | null; fileName?: string | null }) => boolean;
  sendChat: (text: string, opts?: { agent?: string }) => boolean;
  openForm: (form: FormState) => void;
  /** PDF 고르기 창을 열고, 고르면 곧바로 가져오기 작업을 돌립니다 */
  pickPdf: () => void;
  /** 캔버스를 열고 이름 칸에 포커스 (모델 없음) */
  fillManually: () => void;
  /** Resume Builder 에게 정해진 첫 메시지로 채팅 시작 */
  buildByChat: () => void;
  /** 요청이 진행 중이거나 PDF 를 읽는 중 (작업 단추를 잠급니다) */
  busy: boolean;
  /** 가져오기 PDF 에서 글자를 읽는 중 (PDF 단추에 진행 표시) */
  reading: boolean;
  aiLocked: boolean;
  /** 보낼 키가 버튼 작업만 됩니다(Anthropic · Google 키): 공고 검색 · 채팅으로 만들기를 이유와 함께 잠급니다 */
  tasksOnly: boolean;
  resumeEmpty: boolean;
  posting: ResolvedPosting | null;
}

const WorkspaceContext = createContext<WorkspaceApi | null>(null);

export const WorkspaceProvider = WorkspaceContext.Provider;

export function useWorkspace(): WorkspaceApi {
  const api = useContext(WorkspaceContext);
  if (!api) throw new Error("useWorkspace must be used inside <Workspace>");
  return api;
}
