/**
 * 방문자 키로 화면에서 무엇을 열고 잠글지
 * ------------------------------------------------------------------
 * 기준은 **실제로 보내질 키**입니다. 서버가 방문자 키를 받는다고 알렸고(byok) 탭에 키가 있으면 그 키가 실리고,
 * 아니면 운영자 키로 돌므로 잠그지 않습니다(운영자 키가 닫혀 있으면 `aiLocked` 가 따로 잠급니다).
 *
 * Anthropic · Google 키는 버튼 작업 여섯 가지만 됩니다. 자유 채팅 · 공고 검색 · 채팅으로 만들기는 에이전트
 * 루프가 필요해 OpenAI 키에서만 됩니다(`lib/key-shape.ts`). 화면이 먼저 잠그고, 서버도 같은 경우를
 * `KEY_TASKS_ONLY` 로 거절합니다.
 */

import { detectKeyProvider, keySupportsAgentLoop, KEY_PROVIDER_NAME, type KeyProvider } from '@/lib/key-shape';
import type { TaskRequest } from '@/lib/types';

type Translate = (key: string, params?: Record<string, string>) => string;

export interface KeyAccess {
  /** 이번 요청에 실릴 방문자 키의 공급자. 운영자 키로 도는 요청이면 null */
  provider: KeyProvider | null;
  /** 이 키로는 버튼 작업만 됩니다(자유 채팅 · 공고 검색 · 채팅으로 만들기를 잠급니다) */
  tasksOnly: boolean;
}

export function keyAccess(byok: boolean, userKey: string | null): KeyAccess {
  const provider = byok && userKey ? detectKeyProvider(userKey) : null;
  return { provider, tasksOnly: !!provider && !keySupportsAgentLoop(provider) };
}

/** 보내기 가운데 에이전트 루프가 필요한 것: 자유 채팅(에이전트를 지정한 채팅 포함)과 공고 검색 */
export function needsAgentLoop(send: { kind: 'chat' } | { kind: 'task'; task: TaskRequest }): boolean {
  return send.kind === 'chat' || send.task.kind === 'job_search';
}

/** 화면에 보일 키 이름. 예: "Anthropic(Claude) 키" */
export function keyLabel(provider: KeyProvider, t: Translate): string {
  const { vendor, model } = KEY_PROVIDER_NAME[provider];
  return t('access.keyName', { vendor, model });
}
