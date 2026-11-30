/**
 * 방문자 키(BYOK)의 모양과 공급자
 * ------------------------------------------------------------------
 * 서버(`lib/access.ts`)와 화면(`lib/agent-client.ts`)이 같은 규칙을 쓰도록 한 곳에 둡니다.
 * 키의 앞머리로 공급자를 정하고, 그 공급자의 키로 할 수 있는 일을 여기서 답합니다.
 *
 *   sk-ant-...   Anthropic (Claude)
 *   AIza...      Google (Gemini API)
 *   sk-...       OpenAI
 *
 * `sk-ant-` 는 `sk-` 로도 시작하므로 Anthropic 을 먼저 봅니다.
 *
 * 버튼 작업 여섯 가지(가져오기 · ATS · 매칭 · 불릿 다듬기 · 불릿 초안 · 커버레터)는 모델 호출 1~2번이라
 * 세 공급자 모두 됩니다. 자유 채팅 · 공고 검색 · 채팅으로 만들기는 에이전트 루프(Responses API, 호스팅 웹
 * 검색, 서버에 남는 대화 사슬)를 쓰므로 OpenAI 키에서만 됩니다.
 *
 * 순수 모듈입니다(`server-only` 를 import 하지 않습니다: 화면과 단위 테스트가 직접 읽습니다).
 */

export type KeyProvider = 'openai' | 'anthropic' | 'google';

const SHAPES: ReadonlyArray<readonly [KeyProvider, RegExp]> = [
  ['anthropic', /^sk-ant-[A-Za-z0-9_-]{20,300}$/],
  ['google', /^AIza[A-Za-z0-9_-]{30,60}$/],
  ['openai', /^sk-[A-Za-z0-9_-]{20,300}$/],
];

/** 키 모양으로 공급자를 정합니다. 어느 모양도 아니면 null (서버는 `KEY_INVALID` 로 거절합니다). */
export function detectKeyProvider(key: string): KeyProvider | null {
  const trimmed = key.trim();
  for (const [provider, shape] of SHAPES) {
    if (shape.test(trimmed)) return provider;
  }
  return null;
}

/** 자유 채팅 · 공고 검색 · 채팅으로 만들기(에이전트 루프)를 이 공급자의 키로 돌릴 수 있는가 */
export function keySupportsAgentLoop(provider: KeyProvider): boolean {
  return provider === 'openai';
}

/** 화면에 보이는 이름. 키를 발급하는 회사(데이터가 가는 곳)와 모델 이름을 함께 씁니다. */
export const KEY_PROVIDER_NAME: Record<KeyProvider, { vendor: string; model: string }> = {
  openai: { vendor: 'OpenAI', model: 'GPT' },
  anthropic: { vendor: 'Anthropic', model: 'Claude' },
  google: { vendor: 'Google', model: 'Gemini' },
};

/**
 * 에이전트 루프를 못 돌리는 키로 채팅이나 공고 검색을 보냈을 때 서버가 돌려주는 거절 코드.
 * 모델을 부르기 전에 거절하므로 비용이 없습니다. 화면은 이 코드를 받아도 키를 지우지 않습니다.
 */
export const KEY_TASKS_ONLY = 'KEY_TASKS_ONLY';
