import 'server-only';
import { OpenAIProvider, Runner } from '@openai/agents';
import { getLlmConfig } from './llm-config';

/**
 * 공급자 설정으로 만든 Runner
 * ------------------------------------------------------------------
 * 예전에는 전역 `run()`이 OPENAI_API_KEY를 스스로 읽었습니다. 공급자를 바꿀 수 있게
 * 키 · base URL · 모델 · 추론 강도를 명시한 Runner를 씁니다. 에이전트 정의에는 `model`을
 * 두지 않습니다. SDK는 에이전트의 `model`을 Runner의 `model`보다 먼저 쓰므로(agents-core
 * `selectModel`), 정의에 적으면 모듈을 불러온 시점의 공급자 모델에 묶입니다.
 *
 * isolate가 살아 있는 동안 같은 설정이면 같은 Runner를 다시 씁니다. 키가 바뀌면
 * (시크릿 교체) 다음 요청에서 새로 만듭니다.
 */

/** 키가 없는 것 같은 설정 문제. 사용자 입력이 섞이지 않으므로 route 가 메시지까지 로그에 남깁니다. */
export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmConfigError';
  }
}

let cached: { signature: string; runner: Runner } | null = null;

export function getRunner(): Runner {
  const cfg = getLlmConfig();
  if (!cfg.apiKey) {
    throw new LlmConfigError(`${cfg.apiKeyEnv}가 설정되지 않았습니다`);
  }
  const signature = [cfg.provider, cfg.baseURL, cfg.apiKey, cfg.models.standard, cfg.agentReasoning ?? ''].join('|');
  if (cached?.signature === signature) return cached.runner;

  const runner = new Runner({
    modelProvider: new OpenAIProvider({ apiKey: cfg.apiKey, baseURL: cfg.baseURL, useResponses: true }),
    model: cfg.models.standard,
    ...(cfg.agentReasoning ? { modelSettings: { reasoning: { effort: cfg.agentReasoning } } } : {}),
    tracingDisabled: true,
  });
  cached = { signature, runner };
  return runner;
}
