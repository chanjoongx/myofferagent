/**
 * 중앙 모델 설정
 * ------------------------------------------------------------------
 * 모델 이름은 공급자 설정(`llm-config.ts`)에서 옵니다. 여기 값은 **getter**라서
 * 도구가 호출될 때마다 그 시점의 환경(LLM_PROVIDER, LLM_MODEL_*)을 읽습니다.
 * 에이전트 정의에는 `model`을 두지 않고, 실행 모델은 `runner.ts`의 Runner가 요청마다
 * 공급자 설정에서 정합니다(정의에 적으면 SDK가 그 값을 먼저 써서 모듈 로드 시점에 묶입니다).
 *
 * 검증 메모 (2026-07-20): OpenAI 기본값은 `npm run check:models`로 목록 존재와 실제
 * 추론 호출까지 확인했습니다 (gpt-5.4-mini 1180ms, gpt-5.5 1347ms).
 * Meta(muse-spark-1.3) 실측은 llm-config.ts 머리말 참고.
 */
import { getLlmConfig } from './llm-config';

/** `/v1/models`에서 존재를 확인한 OpenAI 대안들. 필요하면 LLM_MODEL_*로 교체하세요. */
export const KNOWN_MODELS = {
  /** 최신 계열. luna/sol/terra의 포지셔닝은 공개 문서로 확인하지 못했습니다. */
  newest: ['gpt-5.6-terra', 'gpt-5.6-sol', 'gpt-5.6-luna'],
  /** 메인라인 (기본값) */
  mainline: ['gpt-5.5', 'gpt-5.4'],
  /** 경량 계열 */
  small: ['gpt-5.4-mini', 'gpt-5.4-nano'],
} as const;

export const MODEL_CONFIG = {
  /**
   * 저렴한 계층. **현재 코드에서 쓰는 곳이 없습니다.** 이력서 파싱과 불릿 개선은
   * 결과 품질이 그대로 사용자에게 가는 지점이라 standard로 올렸고, 비용이 문제가 되면
   * 다시 붙일 수 있도록 계층만 남겨 둡니다.
   */
  get fast(): string {
    return getLlmConfig().models.fast;
  },

  /** 에이전트 추론, ATS 분석, 매칭 등 품질이 중요한 작업 */
  get standard(): string {
    return getLlmConfig().models.standard;
  },
};

export type ModelKey = keyof typeof MODEL_CONFIG;
