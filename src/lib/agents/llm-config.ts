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
 * 방문자 키(BYOK, `lib/access.ts`)는 OpenAI 키만 받습니다. 그 요청은 운영자가 Meta 로 돌리고 있어도
 * OpenAI 기본값으로 가고, 운영자의 모델 · 추론 재정의는 같은 공급자일 때만 따라갑니다.
 *
 * `server-only`를 import하지 않습니다: 단위 테스트가 이 파일을 직접 읽습니다
 * (fabrication.ts와 같은 이유). 키 값은 이 모듈 밖으로 로그하지 않습니다.
 */

export type LlmProvider = 'openai' | 'meta';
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
  /** 원시 Chat Completions 호출의 reasoning_effort. undefined면 보내지 않습니다. */
  rawReasoning?: ReasoningEffort;
}

const DEFAULTS: Record<
  LlmProvider,
  Omit<LlmConfig, 'provider' | 'apiKey' | 'keySource' | 'models'> & { standard: string; fast: string }
> = {
  openai: {
    baseURL: 'https://api.openai.com/v1',
    apiKeyEnv: 'OPENAI_API_KEY',
    standard: 'gpt-5.5',
    fast: 'gpt-5.4-mini',
  },
  meta: {
    baseURL: 'https://api.meta.ai/v1',
    apiKeyEnv: 'META_API_KEY',
    standard: 'muse-spark-1.3',
    fast: 'muse-spark-1.3',
    agentReasoning: 'low',
    rawReasoning: 'minimal',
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

export function getLlmConfig(env: Env = currentEnv(), userApiKey?: string): LlmConfig {
  const envProvider: LlmProvider = clean(env.LLM_PROVIDER)?.toLowerCase() === 'meta' ? 'meta' : 'openai';
  const provider: LlmProvider = userApiKey ? 'openai' : envProvider;
  const d = DEFAULTS[provider];
  const legacy = provider === 'openai';
  /* 운영자의 모델 · 추론 재정의는 운영자가 고른 공급자 기준이라, 공급자가 같을 때만 씁니다 */
  const envApplies = provider === envProvider;
  const pick = (name: string) => (envApplies ? clean(env[name]) : undefined);

  const effort = pick('LLM_REASONING_EFFORT')?.toLowerCase() as ReasoningEffort | undefined;

  return {
    provider,
    baseURL: d.baseURL,
    apiKeyEnv: d.apiKeyEnv,
    apiKey: userApiKey ?? clean(env[d.apiKeyEnv]),
    keySource: userApiKey ? 'user' : 'operator',
    models: {
      standard:
        pick('LLM_MODEL_STANDARD') ?? (legacy ? pick('OPENAI_MODEL_STANDARD') : undefined) ?? d.standard,
      fast: pick('LLM_MODEL_FAST') ?? (legacy ? pick('OPENAI_MODEL_FAST') : undefined) ?? d.fast,
    },
    agentReasoning: effort && EFFORTS.has(effort) ? effort : d.agentReasoning,
    rawReasoning: d.rawReasoning,
  };
}
