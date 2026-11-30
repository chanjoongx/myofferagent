import 'server-only';
import { detectKeyProvider, type KeyProvider } from '@/lib/key-shape';

/**
 * AI 사용 판정
 * ------------------------------------------------------------------
 * 모델 호출은 키 주인에게 과금됩니다. 운영자 키를 누가 쓸지는 AGENT_ACCESS 가 정하고,
 * 방문자가 자기 키(OpenAI · Anthropic · Google)를 보내면(BYOK) 운영자 비용이 없으므로 AGENT_ACCESS 와
 * 상관없이 허용합니다. 공급자는 키 모양으로 정하고(`lib/key-shape.ts`, 화면도 같은 규칙) 승인에 싣습니다.
 * 그 공급자로 무엇을 돌릴 수 있는지(버튼 작업만인지)는 route 가 공급자 설정(`agentLoop`)으로 가릅니다.
 *
 *   AGENT_ACCESS=closed  (기본) 운영자 키 사용을 503 AGENT_CLOSED 로 거절
 *   AGENT_ACCESS=invite  본문의 inviteCode 가 AGENT_INVITE_CODE 와 같을 때만 운영자 키 사용
 *   AGENT_ACCESS=open    누구나 운영자 키 사용 (레이트 리밋 등 기존 상한은 그대로)
 *   AGENT_BYOK=off       방문자 키 사용을 끔 (기본은 켜짐)
 *
 * 환경변수가 빠졌거나 오타가 나도 운영자 키가 열리지 않게, `open`/`invite` 가 정확히 적혔을 때만
 * 엽니다. 초대 코드와 방문자 키는 **헤더가 아니라 요청 본문**으로 받습니다. Workers Logs 는 요청
 * 헤더 값을 그대로 저장하기 때문입니다(2026-11-16 확인).
 *
 * 프로덕션 값은 `npx wrangler secret put AGENT_ACCESS`(그리고 AGENT_INVITE_CODE · AGENT_BYOK)로
 * 바꿉니다. 재배포 없이 다음 요청부터 적용됩니다. 로컬 workerd 검증은 `.env.local` 에
 * `AGENT_ACCESS=open` 을 둡니다.
 */

export type AgentAccess = 'closed' | 'invite' | 'open';

/** 공백 없는 ASCII(영문 · 숫자 · 기호) 12자 이상. 짧으면 추측할 수 있어 설정되지 않은 것으로 봅니다. */
const INVITE_SHAPE = /^[\x21-\x7E]{12,256}$/;
/** 비교는 늘 이 길이 이상을 돕니다. 걸린 시간으로 설정된 코드의 길이를 알 수 없게 합니다. */
const COMPARE_SPAN = 256;

function env(name: string): string | undefined {
  return typeof process !== 'undefined' ? process.env?.[name] : undefined;
}

export function getAgentAccess(): AgentAccess {
  const value = env('AGENT_ACCESS')?.trim().toLowerCase();
  return value === 'open' || value === 'invite' ? value : 'closed';
}

/** 방문자 키 사용. 운영자 비용이 없어 기본은 켜짐이고, 정확히 `off` 일 때만 끕니다. */
export function isByokEnabled(): boolean {
  return env('AGENT_BYOK')?.trim().toLowerCase() !== 'off';
}

/** 길이와 내용을 끝까지 비교해, 일치하는 앞부분이나 코드 길이를 시간으로 알아낼 수 없게 합니다. */
export function safeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(COMPARE_SPAN, ea.length, eb.length);
  for (let i = 0; i < n; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

export type AccessDenial = 'AGENT_CLOSED' | 'INVITE_REQUIRED' | 'BYOK_DISABLED' | 'KEY_INVALID';

export type AccessGrant = { keySource: 'operator' } | { keySource: 'user'; apiKey: string; provider: KeyProvider };

export type AccessDecision = { ok: true; grant: AccessGrant } | { ok: false; denial: AccessDenial };

/** 거절 코드별 HTTP 상태. 클라이언트는 상태가 아니라 코드를 보고 안내를 고릅니다. */
export const DENIAL_STATUS: Record<AccessDenial, number> = {
  AGENT_CLOSED: 503,
  INVITE_REQUIRED: 403,
  BYOK_DISABLED: 403,
  KEY_INVALID: 400,
};

/**
 * 요청 본문의 `apiKey` · `inviteCode` 로 판정합니다. 방문자 키가 있으면 그 키로만 돌리고,
 * 없으면 운영자 키를 쓸 수 있는지 AGENT_ACCESS 로 봅니다. 모델 호출 전에 부르므로 거절되면 비용이 없습니다.
 */
export function decideAccess(body: { apiKey?: unknown; inviteCode?: unknown }): AccessDecision {
  const userKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (userKey) {
    if (!isByokEnabled()) return { ok: false, denial: 'BYOK_DISABLED' };
    const provider = detectKeyProvider(userKey);
    if (!provider) return { ok: false, denial: 'KEY_INVALID' };
    return { ok: true, grant: { keySource: 'user', apiKey: userKey, provider } };
  }

  const access = getAgentAccess();
  if (access === 'open') return { ok: true, grant: { keySource: 'operator' } };
  if (access === 'closed') return { ok: false, denial: 'AGENT_CLOSED' };

  const expected = env('AGENT_INVITE_CODE')?.trim() ?? '';
  const given = typeof body.inviteCode === 'string' ? body.inviteCode.trim() : '';
  if (!INVITE_SHAPE.test(expected) || !given) return { ok: false, denial: 'INVITE_REQUIRED' };
  return safeEqual(given, expected)
    ? { ok: true, grant: { keySource: 'operator' } }
    : { ok: false, denial: 'INVITE_REQUIRED' };
}
