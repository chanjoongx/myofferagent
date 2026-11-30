import 'server-only';
import { OpenAIProvider, Runner } from '@openai/agents';
import { getLlmConfig, type LlmConfig } from './llm-config';

/**
 * 공급자 설정으로 만든 Runner
 * ------------------------------------------------------------------
 * 예전에는 전역 `run()`이 OPENAI_API_KEY를 스스로 읽었습니다. 공급자를 바꿀 수 있게
 * 키 · base URL · 모델 · 추론 강도를 명시한 Runner를 씁니다. 에이전트 정의에는 `model`을
 * 두지 않습니다. SDK는 에이전트의 `model`을 Runner의 `model`보다 먼저 쓰므로(agents-core
 * `selectModel`), 정의에 적으면 모듈을 불러온 시점의 공급자 모델에 묶입니다.
 *
 * 운영자 키는 isolate가 살아 있는 동안 같은 설정이면 같은 Runner를 다시 씁니다. 키가 바뀌면
 * (시크릿 교체) 다음 요청에서 새로 만듭니다. 방문자 키(BYOK)는 요청마다 새로 만들고 모듈에
 * 남기지 않습니다. 다른 방문자의 요청이 같은 isolate 에서 돌기 때문입니다.
 */

/** 키가 없는 것 같은 설정 문제. 사용자 입력이 섞이지 않으므로 route 가 메시지까지 로그에 남깁니다. */
export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LlmConfigError';
  }
}

let cached: { signature: string; runner: Runner } | null = null;

function buildRunner(cfg: LlmConfig & { apiKey: string }): Runner {
  return new Runner({
    modelProvider: new OpenAIProvider({ apiKey: cfg.apiKey, baseURL: cfg.baseURL, useResponses: true }),
    model: cfg.models.standard,
    ...(cfg.agentReasoning ? { modelSettings: { reasoning: { effort: cfg.agentReasoning } } } : {}),
    tracingDisabled: true,
  });
}

export function getRunner(cfg: LlmConfig = getLlmConfig()): Runner {
  /* 에이전트 루프는 OpenAI 호환 Responses API 위에서만 돕니다. Anthropic · Google 방문자 키는 route 가
   * 모델 호출 전에 KEY_TASKS_ONLY 로 거절하므로 여기 오면 길이 잘못 이어진 것입니다(키는 넣지 않음). */
  if (!cfg.agentLoop) {
    throw new LlmConfigError(`에이전트 루프는 ${cfg.provider} 공급자 설정으로 돌리지 않습니다`);
  }
  const { apiKey } = cfg;
  if (!apiKey) {
    throw new LlmConfigError(`${cfg.apiKeyEnv}가 설정되지 않았습니다`);
  }
  if (cfg.keySource === 'user') return buildRunner({ ...cfg, apiKey });

  const signature = [cfg.provider, cfg.baseURL, apiKey, cfg.models.standard, cfg.agentReasoning ?? ''].join('|');
  if (cached?.signature === signature) return cached.runner;
  const runner = buildRunner({ ...cfg, apiKey });
  cached = { signature, runner };
  return runner;
}
