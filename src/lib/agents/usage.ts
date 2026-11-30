/**
 * 실행 한 번의 사용량 집계
 * ------------------------------------------------------------------
 * 한 요청은 두 갈래로 모델을 부릅니다.
 *  1. 에이전트 본체: Agents SDK 가 Responses API 를 부르고 `RunState.usage` 에 모읍니다.
 *  2. 도구의 직접 호출: analyze_ats · import_resume_text · improve_bullets 가 `callJson` 으로
 *     Chat Completions 를 부릅니다. SDK 는 이 호출을 모르므로 `AppContext.toolUsage` 에 따로 모읍니다.
 * 웹 검색은 토큰과 따로 호출 단위로 과금되므로 횟수를 함께 셉니다.
 *
 * 화면(`done` 의 usage)과 서버 로그 한 줄(`usageLogLine`)이 같은 값을 씁니다. 로그에는 수치와
 * 공급자 · 모델 · 키 출처만 남기고 본문 · 이력서 · 키 · 초대 코드는 넣지 않습니다(`lib/redact.ts` 규칙).
 *
 * `server-only` 를 import 하지 않습니다: 단위 테스트가 이 파일을 직접 읽습니다.
 */

import type { RunUsage } from '@/lib/types';

export interface UsageTally {
  requests: number;
  inputTokens: number;
  /** inputTokens 가운데 공급자 캐시에서 읽은 것 */
  cachedInputTokens: number;
  outputTokens: number;
  /** outputTokens 가운데 추론 토큰 */
  reasoningTokens: number;
}

export function emptyTally(): UsageTally {
  return { requests: 0, inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, reasoningTokens: 0 };
}

/** 음수 · NaN · 문자열 같은 이상한 값은 0 으로 봅니다(공급자 응답은 믿지 않습니다) */
function count(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

/**
 * Chat Completions 응답의 `usage` 를 더합니다. 응답을 받은 요청이면 usage 가 없어도 요청 수는 셉니다.
 * Meta(OpenAI 호환)도 같은 이름을 쓰지만 세부 항목이 빠질 수 있어 있는 값만 더합니다.
 */
export function addChatUsage(tally: UsageTally, raw: unknown): void {
  tally.requests += 1;
  if (!raw || typeof raw !== 'object') return;
  const u = raw as {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    prompt_tokens_details?: { cached_tokens?: unknown } | null;
    completion_tokens_details?: { reasoning_tokens?: unknown } | null;
  };
  tally.inputTokens += count(u.prompt_tokens);
  tally.outputTokens += count(u.completion_tokens);
  tally.cachedInputTokens += count(u.prompt_tokens_details?.cached_tokens);
  tally.reasoningTokens += count(u.completion_tokens_details?.reasoning_tokens);
}

interface AnthropicUsagePart {
  type?: unknown;
  input_tokens?: unknown;
  cache_read_input_tokens?: unknown;
  cache_creation_input_tokens?: unknown;
  output_tokens?: unknown;
}

/**
 * Anthropic Messages 응답의 `usage` 를 Chat Completions 와 같은 뜻으로 더합니다.
 * Anthropic 의 `input_tokens` 는 캐시에서 읽거나 캐시에 쓴 토큰을 빼고 세므로, OpenAI 의
 * `prompt_tokens`(캐시 포함 전체)와 맞추려고 셋을 더하고 캐시에서 읽은 것만 따로 둡니다.
 * 서버 쪽 폴백이 돈 응답은 위쪽 `usage` 가 마지막 시도만 담고 `usage.iterations` 가 시도마다의
 * 정본이라(claude-api 스킬 문서), iterations 에 `message` · `fallback_message` 가 있으면 그것을 더합니다.
 * 추론 토큰은 `output_tokens_details.thinking_tokens` 입니다(output_tokens 안에 이미 들어 있음).
 * 응답을 받은 요청이면 usage 가 없어도 요청 수는 셉니다.
 */
export function addAnthropicUsage(tally: UsageTally, raw: unknown): void {
  tally.requests += 1;
  if (!raw || typeof raw !== 'object') return;
  const u = raw as AnthropicUsagePart & {
    iterations?: unknown;
    output_tokens_details?: { thinking_tokens?: unknown } | null;
  };
  const attempts = Array.isArray(u.iterations)
    ? (u.iterations as AnthropicUsagePart[]).filter(
        (it) => !!it && typeof it === 'object' && (it.type === 'message' || it.type === 'fallback_message'),
      )
    : [];
  for (const part of attempts.length > 0 ? attempts : [u]) {
    const cacheRead = count(part.cache_read_input_tokens);
    tally.inputTokens += count(part.input_tokens) + cacheRead + count(part.cache_creation_input_tokens);
    tally.cachedInputTokens += cacheRead;
    tally.outputTokens += count(part.output_tokens);
  }
  tally.reasoningTokens += count(u.output_tokens_details?.thinking_tokens);
}

/** Agents SDK `Usage` 의 필요한 부분. 세부 항목은 요청마다 하나씩 쌓인 배열입니다 */
export interface AgentUsageLike {
  requests?: number;
  inputTokens?: number;
  outputTokens?: number;
  inputTokensDetails?: Array<Record<string, number>> | Record<string, number>;
  outputTokensDetails?: Array<Record<string, number>> | Record<string, number>;
}

function sumDetail(details: AgentUsageLike['inputTokensDetails'], key: string): number {
  if (!details) return 0;
  const list = Array.isArray(details) ? details : [details];
  return list.reduce((n, d) => n + count(d?.[key]), 0);
}

export function fromAgentUsage(u: AgentUsageLike | null | undefined): UsageTally {
  if (!u) return emptyTally();
  return {
    requests: count(u.requests),
    inputTokens: count(u.inputTokens),
    cachedInputTokens: sumDetail(u.inputTokensDetails, 'cached_tokens'),
    outputTokens: count(u.outputTokens),
    reasoningTokens: sumDetail(u.outputTokensDetails, 'reasoning_tokens'),
  };
}

export function toRunUsage(agent: UsageTally, tools: UsageTally, webSearches: number): RunUsage {
  return {
    requests: agent.requests + tools.requests,
    inputTokens: agent.inputTokens + tools.inputTokens,
    cachedInputTokens: agent.cachedInputTokens + tools.cachedInputTokens,
    outputTokens: agent.outputTokens + tools.outputTokens,
    reasoningTokens: agent.reasoningTokens + tools.reasoningTokens,
    webSearches: count(webSearches),
  };
}

/** 로그에 넣어도 되는 값만 받습니다. 자유 문자열은 공백 · 줄바꿈을 걷어 한 줄을 지킵니다 */
export interface UsageLogFields {
  session: string;
  outcome: 'done' | 'error' | 'aborted' | 'search_limit' | 'timeout';
  /** 안내형 작업의 종류(`import_resume` 등). 자유 채팅이면 비우고 줄에는 `task=chat` 으로 남습니다 */
  task?: string;
  provider: string;
  model: string;
  keySource: string;
  agent: UsageTally;
  tools: UsageTally;
  webSearches: number;
  ms: number;
}

const token = (s: string, max = 64) => s.replace(/\s+/g, '_').slice(0, max) || '-';

/**
 * 실행 한 번의 사용량을 `key=value` 한 줄로 만듭니다. 나중에 원가를 셀 때 Workers Logs 에서
 * `[usage]` 로 걸러 key=operator 줄만 더하면 운영자 키의 비용이 나옵니다.
 */
export function usageLogLine(f: UsageLogFields): string {
  const total = toRunUsage(f.agent, f.tools, f.webSearches);
  return [
    '[usage]',
    `session=${token(f.session)}`,
    `outcome=${f.outcome}`,
    `task=${token(f.task || 'chat', 24)}`,
    `provider=${token(f.provider, 16)}`,
    `model=${token(f.model)}`,
    `key=${token(f.keySource, 16)}`,
    `requests=${total.requests}`,
    `agent_requests=${f.agent.requests}`,
    `tool_requests=${f.tools.requests}`,
    `input=${total.inputTokens}`,
    `cached=${total.cachedInputTokens}`,
    `output=${total.outputTokens}`,
    `reasoning=${total.reasoningTokens}`,
    `web_search=${total.webSearches}`,
    `ms=${count(f.ms)}`,
  ].join(' ');
}
