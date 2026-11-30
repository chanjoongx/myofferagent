/**
 * 작업 공간 세션의 화면 기록 한 줄
 * ------------------------------------------------------------------
 * 채팅 말풍선 · 작업 알약 · 시스템 안내가 모두 이 모양입니다. 순수 함수(digest · next-steps)와
 * 훅(use-agent-session)이 함께 쓰므로 React 없는 파일에 둡니다.
 */

import type { PostingInput, RunUsage, StructuredData, TaskRequest } from '@/lib/types';

export interface TimelineMessage {
  /**
   * 안정적인 식별자.
   *
   * 스트리밍 대상 말풍선을 "배열의 마지막 요소"로 찾으면 안 됩니다.
   * 핸드오프가 일어나면 그 사이에 시스템 메시지가 배열에 끼어들어
   * 이후 델타가 전부 엉뚱한 곳을 향하거나 통째로 버려집니다.
   * (실제로 PDF 첨부 시 첫 프레임이 곧바로 에이전트 전환이라
   *  응답이 한 글자도 표시되지 않는 버그가 있었습니다.)
   */
  id: string;
  role: 'user' | 'assistant' | 'system';
  /** 사용자 작업 알약이면 보낸 순간의 언어로 쓴 요약 한 줄 */
  content: string;
  agentName?: string;
  structuredData?: StructuredData[];
  attachedFileName?: string;
  timestamp?: number;
  isError?: boolean;
  /** 오류 코드 원문(번역 전). 공고를 읽지 못한 오류면 화면이 양식을 다시 엽니다 */
  errorCode?: string;
  /** 스트리밍 중: 커서 표시용 */
  streaming?: boolean;
  /** 모델이 쓴 글인가. 화면이 붙인 고정 문구(작업 완료 한 줄 · 시스템 안내)는 false */
  aiGenerated?: boolean;
  /** 이 답에 쓴 토큰 · 웹 검색 수 */
  usage?: RunUsage;
  /** 사용자 쪽: 이 알약이 보낸 작업 (모델에게는 `[Action] …` 영어 한 줄로 갑니다) */
  task?: TaskRequest;
  /** 답 쪽: 어떤 작업의 답인가 (커버레터는 델타를 카드 본문으로 그립니다) */
  forTask?: TaskRequest;
  /**
   * 답 쪽: 이 답의 카드가 가리키는 공고를 다음 작업에 되돌려 보낼 입력.
   * 서버가 주소에서 읽은 본문이 있으면 `text` 를 담아, 같은 주소를 다시 읽지 않게 합니다.
   */
  postingInput?: PostingInput;
}
