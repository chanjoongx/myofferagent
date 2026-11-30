// ===== My Offer Agent — 공유 타입 정의 =====
// API 요청/응답 + 도메인 모델. 프론트·백 양쪽에서 import.

import type { ResumeDocument } from './resume/schema';

/**
 * 한 요청에 담는 대화 이력의 상한 (클라이언트·서버 공용).
 * 서버는 이 개수만 사용하므로, 클라이언트가 그 이상을 보내는 것은
 * 대역폭 낭비일 뿐 아니라 긴 세션에서 본문 1MB 상한(413)에 걸려
 * 이후 모든 전송이 실패하는 원인이 됩니다.
 */
export const MAX_HISTORY_MESSAGES = 50;

// ---------- API 요청 ----------
export interface AgentRequest {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  sessionId: string;
  resumeText?: string;        // 프론트에서 PDF 텍스트 추출 후 전달
  /**
   * 클라이언트가 보관 중인 이력서 정본.
   * 서버는 무상태이므로, 매 턴 클라이언트가 되돌려 보내고 서버가 패치해 되돌려줍니다.
   * (사용자가 편집 패널에서 고친 내용도 이 경로로 에이전트에게 전달됩니다.)
   */
  resumeDoc?: ResumeDocument;
  lastResponseId?: string;    // 이전 턴의 OpenAI response ID (대화 체인용)
  activeAgentName?: string;   // 현재 활성 에이전트 이름 (다음 턴 시작점)
  language?: 'ko' | 'en';    // 응답 언어 설정 (없으면 'en')
  /** 초대 코드(AGENT_ACCESS=invite). 헤더가 아니라 본문으로 보냅니다: Workers Logs 가 헤더 값을 저장합니다 */
  inviteCode?: string;
  /** 방문자 자기 OpenAI 키(BYOK). 서버는 이 요청에만 쓰고 저장하거나 기록하지 않습니다 */
  apiKey?: string;
  /**
   * 안내형 작업. 화면의 버튼 · 양식이 무엇을 할지 명시해 보냅니다.
   * 있으면 서버는 정규식 의도 감지와 Triage 를 건너뛰고 그 작업의 정해진 경로로 갑니다
   * (대부분 에이전트 루프 없이 모델 호출 한두 번). 없으면 예전처럼 자유 채팅입니다.
   * 작업 요청은 `messages` 가 비어도 됩니다.
   */
  task?: TaskRequest;
}

// ---------- 안내형 작업 ----------
/**
 * 자유 채팅은 사용자가 무엇을 치느냐에 따라 경로가 흔들립니다(의도 오판 · 불필요한 되묻기 ·
 * 핸드오프 왕복). 작업은 입력이 구조화돼 있어 서버가 모델에게 길을 묻지 않습니다.
 * 접근 판정 · 속도 제한 · 본문 상한 · 사용량 기록은 채팅과 같은 경로를 탑니다.
 */
export type LetterTone = 'concise' | 'warm' | 'formal';
export type LetterLength = 'short' | 'standard';
export type JobLevel = 'intern' | 'new_grad' | 'entry';
export type WorkMode = 'any' | 'remote' | 'hybrid' | 'onsite';
/** 불릿이 있는 리스트 섹션 */
export type BulletSection = 'experience' | 'projects';

/** 공고를 가리키는 입력. `text`(붙여넣은 본문)가 있으면 그것을 쓰고, 없으면 `url` 을 서버가 읽습니다 */
export interface PostingInput {
  url?: string;
  text?: string;
  company?: string;
  role?: string;
  /* 화면이 앞서 읽은 공고(posting 카드)를 본문과 함께 되돌려 보낼 때 싣는 값입니다. 서버는 같은
   * 주소를 다시 읽지 않고, 날짜가 있으면 신선도를 그 자리에서 다시 계산합니다(없으면 unknown). */
  location?: string;
  datePosted?: string;
  validThrough?: string;
}

export interface JobSearchFilters {
  role: string;
  level: JobLevel;
  /** 비어 있으면 미국 전역 */
  locations: string[];
  workMode: WorkMode;
  /** true 면 스폰서십 불가 공고를 빼고, 문구가 없는 공고는 표시합니다 */
  needsSponsorship: boolean;
  keywords?: string;
}

export type TaskRequest =
  /** 올린 이력서 원문(`resumeText`)을 정본으로 구조화하고 이어서 ATS 점검까지 */
  | { kind: 'import_resume' }
  /** ATS 점검. `posting` 이 있으면 키워드 25점을 그 공고 기준으로 채점 */
  | { kind: 'ats_check'; posting?: PostingInput }
  /** 공고 검색. 에이전트 루프(Job Scout)로 가는 유일한 작업 */
  | { kind: 'job_search'; filters: JobSearchFilters }
  | { kind: 'match'; posting: PostingInput }
  | { kind: 'cover_letter'; posting: PostingInput; tone: LetterTone; length: LetterLength }
  /** 한 항목의 불릿마다 대안을 받아 사용자가 고릅니다 */
  | { kind: 'improve_bullets'; section: BulletSection; id: string }
  /** 거친 메모(한국어 가능)를 영어 불릿 초안으로 */
  | { kind: 'draft_bullets'; section: BulletSection; id: string; notes: string };

export type TaskKind = TaskRequest['kind'];

/**
 * 작업이 실패했을 때 `error` 이벤트의 message 로 오는 코드. 화면이 자기 언어로 바꿔 보여 줍니다.
 * POSTING_BLOCKED_HOST · POSTING_UNREADABLE 은 "본문을 붙여 넣어 주세요" 로 이어집니다.
 */
export const TASK_ERROR_CODES = [
  'TASK_INVALID',
  'RESUME_REQUIRED',
  'IMPORT_EMPTY',
  'ENTRY_NOT_FOUND',
  'POSTING_REQUIRED',
  'POSTING_URL_INVALID',
  'POSTING_BLOCKED_HOST',
  'POSTING_UNREADABLE',
] as const;
export type TaskErrorCode = (typeof TASK_ERROR_CODES)[number];

// ---------- 공고 ----------
/** 본문을 어디서 얻었는가. 공급자 API(greenhouse · lever · ashby)와 JSON-LD 는 날짜가 구조화돼 옵니다 */
export type PostingSource = 'pasted' | 'greenhouse' | 'lever' | 'ashby' | 'jsonld' | 'html';
/** 게시일 · 마감일로 **코드가** 계산한 신선도. fresh 30일 이내 · aging 31~60일 · stale 60일 초과 · expired 마감 지남 */
export type PostingFreshness = 'fresh' | 'aging' | 'stale' | 'expired' | 'unknown';

/** 카드 머리에 보이는 공고 요약 (본문 제외) */
export interface PostingSummary {
  company: string;
  title: string;
  location: string;
  /** 읽어 온 주소. 붙여넣은 본문이면 빈 문자열 */
  url: string;
  /** ISO 날짜(YYYY-MM-DD) 또는 빈 문자열 */
  datePosted: string;
  validThrough: string;
  freshness: PostingFreshness;
  source: PostingSource;
}

/**
 * 서버가 읽어 정리한 공고. 화면이 들고 있다가 다음 작업(매칭 뒤 커버레터 등)에
 * `PostingInput.text` 로 되돌려 보내, 같은 주소를 다시 읽지 않습니다.
 */
export interface ResolvedPosting extends PostingSummary {
  /** 정리한 본문 평문 (최대 20,000자) */
  text: string;
}

// ---------- 선택지 ----------
/**
 * 에이전트가 `offer_choices` 도구로 낸 보기. 입력창 위에 버튼으로 보이고,
 * 고르면 그 라벨이 평범한 사용자 메시지로 갑니다. 타자 대신 고르게 해 입력의 변수를 줄입니다.
 */
export interface ChoicePrompt {
  question: string;
  /** 2~6개 */
  options: Array<{ label: string; description?: string }>;
  /** 여러 개 고를 수 있는가 */
  multiple: boolean;
  /** 보기 밖의 답을 직접 써도 되는가 */
  allowOther: boolean;
}

// ---------- 불릿 대안 ----------
/** 이력서 안의 불릿 한 줄 위치 */
export interface BulletTarget {
  section: BulletSection;
  id: string;
  index: number;
}

export interface BulletSuggestions {
  /** improve: 있는 불릿의 대안 · draft: 메모에서 만든 새 불릿 */
  mode: 'improve' | 'draft';
  section: BulletSection;
  id: string;
  /** 카드 제목에 쓰는 항목 이름 ("Software Engineer Intern, Northwind Labs") */
  entryLabel: string;
  items: Array<{
    /** draft 면 빈 문자열 */
    original: string;
    /** 날조 수치 검사를 통과한 대안만. 비어 있으면 원문 유지 */
    options: Array<{ text: string; style: 'impact' | 'concise' | 'draft'; why: string }>;
  }>;
}

// ---------- 커버레터 ----------
export interface CoverLetter {
  company: string;
  role: string;
  /** 평문 단락 (마크다운 없음) */
  body: string;
  tone: LetterTone;
  length: LetterLength;
  wordCount: number;
  /** 이력서 · 공고 어디에도 없는데 편지에 들어간 수치. 비어 있어야 정상 */
  warnings: string[];
  posting?: PostingSummary;
}

// ---------- API 응답 (스트림 종료 시 'done' 이벤트로 전달) ----------
export interface AgentResponse {
  output: string;
  activeAgent: string;
  /**
   * 이번 턴에 도구가 만들어 낸 구조화 데이터 **전부**.
   * 배열인 이유: Scout → Match 핸드오프가 한 번의 실행에서 일어나면
   * 공고 목록과 매칭 분석이 동시에 나옵니다. 단수였을 때는 한쪽이 조용히 버려졌습니다.
   */
  structuredData: StructuredData[];
  /**
   * 이번 턴에 **실제로 도구를 실행한** 에이전트 이름들.
   * 사이드바의 완료 체크에 씁니다 — 단순히 거쳐 간 것은 포함하지 않습니다.
   */
  completedAgents?: string[];
  /** 이번 턴에 이력서가 바뀐 경우에만 포함 */
  resumeDoc?: ResumeDocument;
  lastResponseId?: string;    // 이 턴의 response ID → 프론트가 다음 요청에 돌려보냄
  error?: string;             // 서버 에러 시 에러 메시지
  /** 이번 실행에서 쓴 토큰과 웹 검색 수. 말풍선 아래에 보이고, 같은 값이 서버 로그 한 줄로 남습니다 */
  usage?: RunUsage;
  /** 에이전트가 이번 턴 끝에 낸 보기 (`offer_choices`). 다음 사용자 입력 전까지만 유효합니다 */
  choices?: ChoicePrompt;
}

/**
 * 한 번의 실행(요청)에서 쓴 양. 에이전트 본체의 Responses 호출과 도구의 직접 호출
 * (analyze_ats · import_resume_text · improve_bullets)을 더한 값입니다(`lib/agents/usage.ts`).
 */
export interface RunUsage {
  /** 모델 요청 수 (에이전트 턴 + 도구 직접 호출) */
  requests: number;
  inputTokens: number;
  /** inputTokens 가운데 공급자 캐시에서 읽은 것 */
  cachedInputTokens: number;
  outputTokens: number;
  /** outputTokens 가운데 추론 토큰 */
  reasoningTokens: number;
  /** 호스티드 웹 검색 호출 수. 토큰과 따로 호출 단위로 과금됩니다 */
  webSearches: number;
}

// ---------- SSE 스트림 이벤트 ----------
/**
 * `/api/agent`는 SSE로 응답합니다. 각 줄은 `data: <JSON>\n\n` 형식이며
 * 페이로드는 아래 유니온 중 하나입니다.
 *
 * 기존에는 전체 실행이 끝날 때까지 기다렸다가 한 번에 JSON을 돌려줬습니다.
 * Job Scout가 웹 검색을 2~3회 수행하면 30~60초 동안 화면에는
 * 점 세 개만 튀는 상태였습니다.
 */
export type AgentStreamEvent =
  /** 활성 에이전트가 바뀜 (handoff 포함) */
  | { type: 'agent'; name: string }
  /** 도구 실행 시작 — 진행 상황 표시용 */
  | { type: 'tool_start'; tool: string }
  /** 도구 실행 완료 */
  | { type: 'tool_end'; tool: string }
  /** 응답 텍스트 조각 */
  | { type: 'delta'; text: string }
  /**
   * 이력서 변경분. 정상 종료 시에는 'done'에 실려 오지만,
   * **오류로 끝나는 경우에도** 편집분이 유실되지 않도록 별도로 먼저 보냅니다.
   */
  | { type: 'resume'; doc: ResumeDocument }
  /**
   * 도구가 만든 카드(ATS · 공고 · 매칭). 정상 종료 때는 'done' 에 실려 오고, 오류로 끝날 때만
   * error 직전에 따로 보냅니다. 유료 도구(analyze_ats)가 끝난 뒤 마지막 턴이 실패해도 카드를 살립니다.
   */
  | { type: 'structured'; data: StructuredData[] }
  /** 실행 완료 — 최종 페이로드 */
  | { type: 'done'; payload: AgentResponse }
  /** 복구 불가능한 오류 */
  | { type: 'error'; message: string };

// 구조화된 데이터 — discriminated union
export type StructuredData =
  | { type: 'ats_analysis'; data: ATSAnalysis }
  | { type: 'match_analysis'; data: MatchAnalysis }
  | { type: 'job_results'; data: JobSearchResult[] }
  /** 서버가 주소에서 읽어 온 공고. 화면이 본문을 들고 있다가 다음 작업에 되돌려 보냅니다 */
  | { type: 'posting'; data: ResolvedPosting }
  | { type: 'bullet_suggestions'; data: BulletSuggestions }
  | { type: 'cover_letter'; data: CoverLetter }
  | null;

// ---------- ATS 분석 ----------
export interface ATSSectionScore<MaxScore extends number = number> {
  score: number;
  maxScore: MaxScore;
}

export interface ATSAnalysis {
  overallScore: number; // 0–100
  sections: {
    formatCompatibility: ATSSectionScore<20> & {
      issues: string[];
      suggestions: string[];
    };
    keywordOptimization: ATSSectionScore<25> & {
      matched: string[];
      missing: string[];
    };
    achievementQuality: ATSSectionScore<20> & {
      weakBullets: string[];
      improved: string[];
    };
    structuralCompleteness: ATSSectionScore<15> & {
      present: string[];
      missing: string[];
    };
    readability: ATSSectionScore<10> & { issues: string[] };
    grammar: ATSSectionScore<10> & { errors: string[] };
  };
  topStrengths: string[];
  criticalImprovements: string[];
  /** 키워드 25점을 무엇에 견줘 채점했는가. 없으면 목표 직무(예전 응답) */
  target?: { kind: 'role'; role: string } | { kind: 'posting'; company: string; title: string };
}

// ---------- 매칭 분석 ----------
export interface MatchAnalysis {
  matchScore: number; // 0–100
  keywordGap: {
    matched: string[];
    missing: string[];
  };
  skillMatch: {
    required: { met: string[]; unmet: string[]; percentage: number };
    preferred: { met: string[]; unmet: string[]; percentage: number };
  };
  resumeEdits: Array<{
    section: string;
    original: string;
    suggested: string;
    reason: string;
    /**
     * `original` 이 이력서의 어느 불릿인지. 서버가 코드로 찾아 넣고(`locateBullet`),
     * 있으면 화면의 "적용" 버튼이 모델 호출 없이 그 줄을 바꿉니다.
     */
    target?: BulletTarget;
  }>;
  /** 대화 언어로 쓴 2~3문장 요약 (직행 파이프라인) */
  summary?: string;
  company?: string;
  role?: string;
  posting?: PostingSummary;
}

// ---------- 채용공고 검색 결과 ----------
export interface JobSearchResult {
  company: string;
  position: string;
  location: string;
  type: 'remote' | 'onsite' | 'hybrid';
  url: string;
  requirements: string[];
  estimatedMatch: number;
  /**
   * 스폰서십 가능 여부. 서버 도구 스키마(analysis-tools.ts)가 수집합니다.
   * 이 앱의 주 사용자는 미국 취업 자격이 없는 한국 국적자라,
   * "no-sponsorship" 공고는 매칭률과 무관하게 지원할 수 없습니다.
   */
  sponsorship?: 'sponsors' | 'no-sponsorship' | 'unknown';
  /**
   * 출처가 보여 준 게시일/게시 경과 원문 ("2026-07-15", "3 weeks ago").
   * 신선도 판단용 — 출처에 없으면 빈 문자열이며 카드에 표시하지 않습니다.
   */
  postedDate?: string;
  /**
   * 서버가 카드로 내기 전에 링크를 직접 열어 본 결과. 닫힌 링크(404 · 410 · 마감 지남)는
   * 카드에서 빠지므로 여기 오는 값은 둘뿐입니다. unverified 는 확인하지 못함(차단 · 시간 초과)입니다.
   */
  linkStatus?: 'live' | 'unverified';
}

// ---------- 파싱된 이력서 ----------
// 이전의 느슨한 `ParsedResume`는 `lib/resume/schema.ts`의 `ResumeDocument`로
// 대체되었습니다. 그쪽이 Zod 스키마이자 정본이며, 리스트 항목에 id가 있어
// 부분 수정이 가능합니다.
export type { ResumeDocument } from './resume/schema';
