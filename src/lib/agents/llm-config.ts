/**
 * 모델 공급자 설정
 * ------------------------------------------------------------------
 * 에이전트 루프(Responses API)와 도구 안의 원시 호출(Chat Completions)이 같은
 * 공급자를 보도록 한 곳에서 정합니다. 두 공급자 모두 OpenAI 호환 API라 base URL ·
 * 키 · 모델 이름만 바뀝니다. 값은 **호출 시점에** 환경에서 읽습니다(Workers는 요청마다
 * env를 채우므로 모듈 로드 시점 값에 기대지 않습니다).
 *
 *   LLM_PROVIDER=openai (기본) | meta
 *   OPENAI_API_KEY / META_API_KEY     공급자별 키 (Worker 시크릿)
 *   LLM_MODEL_STANDARD, LLM_MODEL_FAST  모델 재정의 (openai는 예전 OPENAI_MODEL_* 도 읽음)
 *   LLM_REASONING_EFFORT              에이전트 루프 추론 강도 재정의 (minimal|low|medium|high)
 *
 * Meta 호환 실측 (2026-11-15, muse-spark-1.3, 시험 비용 약 $0.09):
 *  - Agents SDK의 스트리밍 · 함수 도구(strict Zod) · 핸드오프 · webSearchTool ·
 *    previousResponseId가 모두 그대로 동작. SDK가 보내는 파라미터를 거절하지 않음.
 *  - 원시 Chat Completions는 추론 토큰이 max_completion_tokens를 먼저 다 써서
 *    `content: null, finish_reason: "length"`로 끝남 → reasoning_effort를 minimal로 보냄.
 *    (`none`은 400. minimal부터 받음)
 *  - 에이전트 루프는 기본 추론이 짧은 답에도 출력 토큰 약 770개를 써서 low로 낮춤.
 *
 * 방문자 키(BYOK, `lib/access.ts`)는 OpenAI · Anthropic · Google 키를 받고, 키 모양으로 정한 공급자
 * (`lib/key-shape.ts`)의 기본값으로 갑니다. 운영자가 Meta 로 돌리고 있어도 방문자 OpenAI 키는 OpenAI
 * 기본값으로 가고, 운영자의 모델 · 추론 재정의는 같은 공급자일 때만 따라갑니다. 운영자 쪽
 * `LLM_PROVIDER` 는 지금처럼 openai · meta 만 받습니다(운영자 키로 Claude · Gemini 를 돌리지 않습니다).
 *
 * Anthropic · Google 은 버튼 작업(모델 호출 1~2번)만 돕니다(`agentLoop: false`). 에이전트 루프는
 * Responses API · 호스팅 웹 검색 · 서버에 남는 대화 사슬을 쓰므로 route 가 모델 호출 전에 거절합니다.
 *  - anthropic: 공식 SDK 로 부릅니다(`anthropic-client.ts`). `rawReasoning` 을 `output_config.effort`
 *    로 보냅니다(Opus 5.5 는 thinking 을 끌 수 없고 effort 가 유일한 조절, 기본 medium).
 *  - google: Gemini API 의 OpenAI 호환 엔드포인트(공식 문서 기준 베타)를 Chat Completions 경로 그대로
 *    탑니다. Gemini 4 는 추론을 끌 수 없어 `reasoning_effort` 를 low 로 보냅니다(Meta 때처럼 추론이
 *    출력 상한을 먼저 쓰는 일을 줄이려는 값, 실제 호출로는 아직 확인하지 않음).
 *
 * `server-only`를 import하지 않습니다: 단위 테스트가 이 파일을 직접 읽습니다
 * (fabrication.ts와 같은 이유). 키 값은 이 모듈 밖으로 로그하지 않습니다.
 */

import type { KeyProvider } from '@/lib/key-shape';

export type LlmProvider = 'openai' | 'meta' | 'anthropic' | 'google';
export type ReasoningEffort = 'minimal' | 'low' | 'medium' | 'high';

export interface LlmConfig {
  provider: LlmProvider;
  baseURL: string;
  apiKey: string | undefined;
  /** 누구의 키인가. 'user' 면 방문자 키라 붙잡아 두지 않고, 키 문제를 사용자에게 알립니다 */
  keySource: 'operator' | 'user';
  /** 키가 없을 때 오류 문구에 쓰는 환경변수 이름 */
  apiKeyEnv: string;
  models: { standard: string; fast: string };
  /** 에이전트 루프 추론 강도. undefined면 보내지 않습니다(공급자 기본값). */
  agentReasoning?: ReasoningEffort;
  /**
   * 원시 호출의 추론 강도. Chat Completions 는 `reasoning_effort`, Anthropic 은 `output_config.effort`
   * 로 보냅니다. undefined면 보내지 않습니다.
   */
  rawReasoning?: ReasoningEffort;
  /** 에이전트 루프(자유 채팅 · 공고 검색)를 이 설정으로 돌릴 수 있는가. false 면 버튼 작업만 됩니다 */
  agentLoop: boolean;
}

type ProviderDefaults = Omit<LlmConfig, 'provider' | 'apiKey' | 'keySource' | 'models'> & {
  standard: string;
  fast: string;
};

const DEFAULTS: Record<LlmProvider, ProviderDefaults> = {
  openai: {
    baseURL: 'https://api.openai.com/v1',
    apiKeyEnv: 'OPENAI_API_KEY',
    standard: 'gpt-5.5',
    fast: 'gpt-5.4-mini',
    agentLoop: true,
  },
  meta: {
    baseURL: 'https://api.meta.ai/v1',
    apiKeyEnv: 'META_API_KEY',
    standard: 'muse-spark-1.3',
    fast: 'muse-spark-1.3',
    agentReasoning: 'low',
    rawReasoning: 'minimal',
    agentLoop: true,
  },
  /* 방문자 키 전용. 주소를 명시해 두면 SDK 가 환경의 ANTHROPIC_BASE_URL 을 읽지 않습니다 */
  anthropic: {
    baseURL: 'https://api.anthropic.com',
    apiKeyEnv: 'ANTHROPIC_API_KEY',
    standard: 'claude-opus-5-5',
    fast: 'claude-haiku-5-5',
    rawReasoning: 'medium',
    agentLoop: false,
  },
  /* 방문자 키 전용. 인증은 Chat Completions 경로와 같은 `Authorization: Bearer` 입니다 */
  google: {
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    apiKeyEnv: 'GEMINI_API_KEY',
    standard: 'gemini-4-hydrogen',
    fast: 'gemini-3.8-flash',
    rawReasoning: 'low',
    agentLoop: false,
  },
};

const EFFORTS = new Set<ReasoningEffort>(['minimal', 'low', 'medium', 'high']);

type Env = Record<string, string | undefined>;

function clean(value: string | undefined): string | undefined {
  const v = value?.trim();
  return v ? v : undefined;
}

function currentEnv(): Env {
  return typeof process !== 'undefined' && process.env ? process.env : {};
}

/** 방문자 키와 그 키 모양으로 정한 공급자(`lib/access.ts` 의 승인에서 옵니다) */
export interface UserKey {
  apiKey: string;
  provider: KeyProvider;
}

export function getLlmConfig(env: Env = currentEnv(), user?: UserKey): LlmConfig {
  const envProvider: LlmProvider = clean(env.LLM_PROVIDER)?.toLowerCase() === 'meta' ? 'meta' : 'openai';
  const provider: LlmProvider = user ? user.provider : envProvider;
  const d = DEFAULTS[provider];
  const legacy = provider === 'openai';
  /* 운영자의 모델 · 추론 재정의는 운영자가 고른 공급자 기준이라, 공급자가 같을 때만 씁니다.
   * 운영자 공급자는 openai · meta 뿐이라 방문자의 Anthropic · Google 키에는 넘어가지 않습니다. */
  const envApplies = provider === envProvider;
  const pick = (name: string) => (envApplies ? clean(env[name]) : undefined);

  const effort = pick('LLM_REASONING_EFFORT')?.toLowerCase() as ReasoningEffort | undefined;

  return {
    provider,
    baseURL: d.baseURL,
    apiKeyEnv: d.apiKeyEnv,
    apiKey: user ? user.apiKey : clean(env[d.apiKeyEnv]),
    keySource: user ? 'user' : 'operator',
    models: {
      standard:
        pick('LLM_MODEL_STANDARD') ?? (legacy ? pick('OPENAI_MODEL_STANDARD') : undefined) ?? d.standard,
      fast: pick('LLM_MODEL_FAST') ?? (legacy ? pick('OPENAI_MODEL_FAST') : undefined) ?? d.fast,
    },
    agentReasoning: effort && EFFORTS.has(effort) ? effort : d.agentReasoning,
    rawReasoning: d.rawReasoning,
    agentLoop: d.agentLoop,
  };
}
