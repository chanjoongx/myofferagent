/**
 * `/api/agent` SSE 클라이언트
 * ------------------------------------------------------------------
 * `EventSource`는 GET만 지원하므로 `fetch` + 수동 SSE 파싱을 씁니다.
 *
 * SSE 프레임은 빈 줄(`\n\n`)로 구분되며, 각 프레임은 `data: <JSON>` 한 줄입니다.
 * 청크 경계가 프레임 중간을 자를 수 있으므로 버퍼에 모았다가 완성된 프레임만
 * 처리합니다.
 */

import type { AgentRequest, AgentResponse, AgentStreamEvent, StructuredData } from './types';
import type { ResumeDocument } from './resume/schema';
import { detectKeyProvider } from './key-shape';

export interface StreamHandlers {
  /** 활성 에이전트 변경 (handoff 포함) */
  onAgent?: (name: string) => void;
  /** 도구 실행 시작/종료 — 진행 상황 표시용 */
  onTool?: (tool: string, phase: 'start' | 'end') => void;
  /** 응답 텍스트 조각 */
  onDelta?: (text: string) => void;
  /** 이력서 변경분 (오류로 끝나는 경우에도 도착할 수 있음) */
  onResume?: (doc: ResumeDocument) => void;
  /** 도구가 만든 카드. 오류로 끝나는 실행에서만 따로 옵니다(정상 종료면 onDone 의 structuredData) */
  onStructured?: (data: StructuredData[]) => void;
  /** 정상 종료 */
  onDone?: (payload: AgentResponse) => void;
  /** 오류 */
  onError?: (message: string) => void;
}

function dispatch(event: AgentStreamEvent, h: StreamHandlers): void {
  switch (event.type) {
    case 'agent':
      h.onAgent?.(event.name);
      break;
    case 'tool_start':
      h.onTool?.(event.tool, 'start');
      break;
    case 'tool_end':
      h.onTool?.(event.tool, 'end');
      break;
    case 'delta':
      h.onDelta?.(event.text);
      break;
    case 'resume':
      h.onResume?.(event.doc);
      break;
    case 'structured':
      h.onStructured?.(event.data);
      break;
    case 'done':
      h.onDone?.(event.payload);
      break;
    case 'error':
      h.onError?.(event.message);
      break;
  }
}

/* ────────────────────────────────────────────
   AI 사용 상태 · 초대 코드 · 방문자 키(BYOK)
   서버(`lib/access.ts`)가 최종 판정하고, 여기 값은 화면을 미리 잠그는 데만 씁니다.
   초대 코드와 키는 요청 **본문**으로 보냅니다(헤더 값은 Workers Logs 에 남습니다).
   ──────────────────────────────────────────── */

export type AgentAccessState = 'closed' | 'invite' | 'open' | 'unknown';

/** GET /api/agent 결과. byok 는 방문자 자기 키를 받는지입니다. */
export interface AgentStatus {
  access: AgentAccessState;
  byok: boolean;
}

const INVITE_STORAGE_KEY = 'moa-invite-code';

/**
 * 초대 코드는 공백 없는 ASCII(영문 · 숫자 · 기호)만 됩니다(서버의 AGENT_INVITE_CODE 규칙과 같음).
 * 한글이나 둥근 따옴표가 섞인 값은 맞을 수 없으므로 저장 전에 거르고, 이미 저장된 값도 다시 봅니다.
 */
export function isInviteCodeShape(code: string): boolean {
  return /^[\x21-\x7E]{1,256}$/.test(code);
}

/** 저장소가 막힌 브라우저에서도 이번 탭 동안은 코드를 쓸 수 있게 메모리에도 둡니다 */
let inviteInMemory: string | null = null;

export function getInviteCode(): string | null {
  try {
    const stored = localStorage.getItem(INVITE_STORAGE_KEY);
    if (stored && !isInviteCodeShape(stored)) {
      localStorage.removeItem(INVITE_STORAGE_KEY);
      return inviteInMemory;
    }
    return stored ?? inviteInMemory;
  } catch {
    return inviteInMemory;
  }
}

export function setInviteCode(code: string | null): void {
  inviteInMemory = code && isInviteCodeShape(code) ? code : null;
  try {
    if (code && isInviteCodeShape(code)) localStorage.setItem(INVITE_STORAGE_KEY, code);
    else localStorage.removeItem(INVITE_STORAGE_KEY);
  } catch {
    /* 저장소가 막힌 브라우저: 이번 탭에서만 못 씀 */
  }
}

/**
 * 방문자 자기 키(OpenAI · Anthropic · Google). 서버와 같은 모양 규칙(`lib/key-shape.ts`)을 씁니다.
 * 앞뒤 공백이 붙은 값은 받지 않습니다(입력 칸이 다듬어 넘기므로, 공백이 있으면 저장소가 손상된 값입니다).
 * 키는 이 탭의 sessionStorage 에만 둡니다. 탭을 닫으면 사라지고, 다른 탭이나 기기로 퍼지지 않습니다.
 */
export function isApiKeyShape(key: string): boolean {
  return key === key.trim() && detectKeyProvider(key) !== null;
}

/* 저장소 이름은 OpenAI 키만 받던 때 그대로 둡니다(바꾸면 열려 있던 탭의 키가 사라집니다) */
const KEY_STORAGE_KEY = 'moa-openai-key';
let keyInMemory: string | null = null;

export function getUserApiKey(): string | null {
  try {
    const stored = sessionStorage.getItem(KEY_STORAGE_KEY);
    if (stored && !isApiKeyShape(stored)) {
      sessionStorage.removeItem(KEY_STORAGE_KEY);
      return keyInMemory;
    }
    return stored ?? keyInMemory;
  } catch {
    return keyInMemory;
  }
}

export function setUserApiKey(key: string | null): void {
  keyInMemory = key && isApiKeyShape(key) ? key : null;
  try {
    if (keyInMemory) sessionStorage.setItem(KEY_STORAGE_KEY, keyInMemory);
    else sessionStorage.removeItem(KEY_STORAGE_KEY);
  } catch {
    /* 저장소가 막힌 브라우저: 메모리에만 두고 새로고침하면 다시 입력 */
  }
}

/** 화면에 보일 때는 앞뒤 몇 글자만 */
export function maskApiKey(key: string): string {
  return `${key.slice(0, 7)}…${key.slice(-4)}`;
}

/** 실패하면 access 는 'unknown'. 그때는 화면을 잠그지 않고 서버 판정에 맡깁니다. */
export async function fetchAgentStatus(signal?: AbortSignal): Promise<AgentStatus> {
  try {
    const res = await fetch('/api/agent', { method: 'GET', cache: 'no-store', signal });
    if (!res.ok) return { access: 'unknown', byok: false };
    const data = (await res.json()) as { access?: string; byok?: unknown };
    const access =
      data.access === 'open' || data.access === 'invite' || data.access === 'closed' ? data.access : 'unknown';
    return { access, byok: data.byok === true };
  } catch {
    return { access: 'unknown', byok: false };
  }
}

export async function streamAgent(
  body: AgentRequest,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  /* 방문자 키는 부르는 쪽이 body.apiKey 로 넘깁니다(서버가 BYOK 를 받는다고 알린 뒤에만).
   * 여기서 저장소를 직접 읽으면 상태 조회가 실패했거나 BYOK 가 꺼졌을 때도, 화면에
   * "키 사용 중" 이 없는데 탭에 남은 키가 나갑니다. */
  const inviteCode = body.apiKey ? null : getInviteCode();
  const payload: AgentRequest = {
    ...body,
    ...(inviteCode ? { inviteCode } : {}),
  };

  const res = await fetch('/api/agent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });

  /* 라우트는 자기 오류도 SSE로(비 200 상태) 돌려주므로 그건 계속 파싱합니다.
   * 하지만 워커 앞단(Cloudflare)이 413/429/5xx를 HTML로 돌려주면 SSE 프레임이
   * 없어, 끝까지 읽어도 done/error가 없어 STREAM_TRUNCATED로만 보입니다
   * (413에 "다시 시도"는 틀린 안내). content-type으로 엣지 오류를 구분해
   * 즉시 알립니다. */
  const contentType = res.headers.get('content-type') || '';
  if (!res.body || (!res.ok && !contentType.includes('text/event-stream'))) {
    handlers.onError?.(res.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'STREAM_TRUNCATED');
    return;
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  // 서버가 죽거나 프록시가 응답을 자르면 'done'도 'error'도 오지 않은 채 스트림이
  // 끝납니다. 그대로 resolve하면 말풍선이 영원히 스트리밍 상태로 남습니다.
  let terminated = false;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += value;

      // 완성된 프레임만 처리하고, 마지막 미완성 조각은 버퍼에 남깁니다.
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);

        const line = frame.split('\n').find((l) => l.startsWith('data:'));
        if (line) {
          let parsed: AgentStreamEvent | null = null;
          try {
            parsed = JSON.parse(line.slice(5).trim()) as AgentStreamEvent;
          } catch {
            // 손상된 프레임은 건너뜁니다 — 스트림 전체를 죽이지 않습니다.
          }
          if (parsed) {
            if (parsed.type === 'done' || parsed.type === 'error') terminated = true;
            /* dispatch는 parse try 밖입니다. 핸들러(onDone 등)가 던지면 손상 프레임처럼
             * 조용히 삼켜지는 대신 밖으로 전파돼(streamAgent 거부 → 호출자 catch),
             * 말풍선이 영원히 스트리밍 상태로 멈추는 것을 막습니다. */
            dispatch(parsed, handlers);
          }
        }
        boundary = buffer.indexOf('\n\n');
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (!terminated) {
    handlers.onError?.('STREAM_TRUNCATED');
  }
}
