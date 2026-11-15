import 'server-only';

/**
 * AI 사용 스위치
 * ------------------------------------------------------------------
 * 모델 호출은 운영자 키로 과금됩니다. 공개 사이트에서 그 비용을 누가 언제
 * 부담할지 정하기 전까지는 **기본값이 닫힘**이어야 합니다. 환경변수가 빠졌거나
 * 오타가 나도 열리지 않게, `open`/`invite`가 정확히 적혔을 때만 엽니다.
 *
 *   AGENT_ACCESS=closed  (기본) 모든 AI 요청을 503 AGENT_CLOSED로 거절
 *   AGENT_ACCESS=invite  x-invite-code 헤더가 AGENT_INVITE_CODE와 같을 때만 허용
 *   AGENT_ACCESS=open    누구나 (레이트 리밋 등 기존 상한은 그대로)
 *
 * 프로덕션 값은 `npx wrangler secret put AGENT_ACCESS`(그리고 AGENT_INVITE_CODE)로
 * 바꿉니다. 재배포 없이 다음 요청부터 적용됩니다. 로컬 workerd 검증은
 * `.env.local`에 `AGENT_ACCESS=open`을 둡니다.
 */

export type AgentAccess = 'closed' | 'invite' | 'open';

export const INVITE_HEADER = 'x-invite-code';

/**
 * 초대 코드는 헤더로 오가므로 공백 없는 ASCII(영문 · 숫자 · 기호)만 받습니다. 브라우저 fetch 는
 * 그 밖의 글자가 든 헤더를 보내지 못합니다. 12자보다 짧으면 추측할 수 있어 설정되지 않은 것으로 봅니다.
 */
const INVITE_SHAPE = /^[\x21-\x7E]{12,256}$/;
/** 비교는 늘 이 길이 이상을 돕니다. 걸린 시간으로 설정된 코드의 길이를 알 수 없게 합니다. */
const COMPARE_SPAN = 256;

export function getAgentAccess(): AgentAccess {
  const raw = typeof process !== 'undefined' ? process.env?.AGENT_ACCESS : undefined;
  const value = raw?.trim().toLowerCase();
  return value === 'open' || value === 'invite' ? value : 'closed';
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

export type AccessDenial = 'AGENT_CLOSED' | 'INVITE_REQUIRED';

/** 허용이면 null, 거절이면 클라이언트가 번역할 코드를 돌려줍니다. */
export function checkAgentAccess(req: Request): AccessDenial | null {
  const access = getAgentAccess();
  if (access === 'open') return null;
  if (access === 'closed') return 'AGENT_CLOSED';

  const expected = process.env.AGENT_INVITE_CODE?.trim() ?? '';
  const given = req.headers.get(INVITE_HEADER)?.trim() ?? '';
  if (!INVITE_SHAPE.test(expected) || !given) return 'INVITE_REQUIRED';
  return safeEqual(given, expected) ? null : 'INVITE_REQUIRED';
}
