/**
 * `/api/agent` SSE 클라이언트
 * ------------------------------------------------------------------
 * `EventSource`는 GET만 지원하므로 `fetch` + 수동 SSE 파싱을 씁니다.
 *
 * SSE 프레임은 빈 줄(`\n\n`)로 구분되며, 각 프레임은 `data: <JSON>` 한 줄입니다.
 * 청크 경계가 프레임 중간을 자를 수 있으므로 버퍼에 모았다가 완성된 프레임만
 * 처리합니다.
 */

import type { AgentRequest, AgentResponse, AgentStreamEvent } from './types';
import type { ResumeDocument } from './resume/schema';

export interface StreamHandlers {
  /** 활성 에이전트 변경 (handoff 포함) */
  onAgent?: (name: string) => void;
  /** 도구 실행 시작/종료 — 진행 상황 표시용 */
  onTool?: (tool: string, phase: 'start' | 'end') => void;
  /** 응답 텍스트 조각 */
  onDelta?: (text: string) => void;
  /** 이력서 변경분 (오류로 끝나는 경우에도 도착할 수 있음) */
  onResume?: (doc: ResumeDocument) => void;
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
    case 'done':
      h.onDone?.(event.payload);
      break;
    case 'error':
      h.onError?.(event.message);
      break;
  }
}

/* ────────────────────────────────────────────
   AI 사용 상태 · 초대 코드
   서버(`lib/access.ts`)가 최종 판정하고, 여기 값은 화면을 미리 잠그는 데만 씁니다.
   ──────────────────────────────────────────── */

export type AgentAccessState = 'closed' | 'invite' | 'open' | 'unknown';

const INVITE_STORAGE_KEY = 'moa-invite-code';

/**
 * 초대 코드는 `x-invite-code` 헤더로 보내므로 공백 없는 ASCII(영문 · 숫자 · 기호)만 됩니다.
 * 한글이나 둥근 따옴표가 섞이면 fetch 가 요청을 보내기 전에 예외를 내고, 서버가 403 을 줄 일도
 * 없어 저장된 코드가 지워지지 않습니다. 그래서 저장 전에 거르고, 이미 저장된 값도 다시 봅니다.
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

/** 실패하면 'unknown'. 그때는 화면을 잠그지 않고 서버 판정에 맡깁니다. */
export async function fetchAgentAccess(signal?: AbortSignal): Promise<AgentAccessState> {
  try {
    const res = await fetch('/api/agent', { method: 'GET', cache: 'no-store', signal });
    if (!res.ok) return 'unknown';
    const data = (await res.json()) as { access?: string };
    return data.access === 'open' || data.access === 'invite' || data.access === 'closed'
      ? data.access
      : 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function streamAgent(
  body: AgentRequest,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const invite = getInviteCode();
  if (invite) headers['x-invite-code'] = invite;

  const res = await fetch('/api/agent', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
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
