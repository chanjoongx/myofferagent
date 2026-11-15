/**
 * 모델을 부르는 하네스(e2e · checkmarks)가 서버의 AI 사용 상태에 맞춰 준비하는 곳.
 *
 * 서버의 AGENT_ACCESS 는 closed(기본) · invite · open 중 하나입니다 (src/lib/access.ts).
 *  - open: 그대로 실행합니다.
 *  - invite: 환경변수 AGENT_INVITE_CODE 가 있으면 x-invite-code 헤더로 붙여 실행합니다.
 *  - closed, 또는 invite 인데 코드가 없을 때: POST 가 실제로 막히는지만 확인하고
 *    (막힘은 본문을 읽기 전에 나므로 모델 호출 없음, 무료) `skip: true` 를 돌려줍니다.
 *    하네스는 그 확인 결과(`probe`)를 자기 결과에 넣고 시나리오를 건너뜁니다.
 *
 * ⚠️ 하네스에서 fetch 를 쓴 뒤 process.exit() 를 부르지 않습니다. 이 컴퓨터의 Node 24.13
 *    (Windows)은 그때 libuv 단언(UV_HANDLE_CLOSING)으로 죽어 종료 코드 127 이 됩니다
 *    (2026-11-15 실측). process.exitCode 를 쓰고 스크립트가 스스로 끝나게 둡니다.
 */

const EXPECTED_DENIAL = {
  closed: { status: 503, message: 'AGENT_CLOSED' },
  invite: { status: 403, message: 'INVITE_REQUIRED' },
};

/** @returns {Promise<{ access: string, headers: Record<string, string>, skip: boolean, probe?: { name: string, pass: boolean, detail: string } }>} */
export async function prepareAgentAccess(base, label) {
  let access = 'unknown';
  try {
    const res = await fetch(`${base}/api/agent`, { cache: 'no-store' });
    if (res.ok) access = (await res.json()).access ?? 'unknown';
  } catch {
    /* 아래에서 unknown 으로 처리 */
  }

  const code = process.env.AGENT_INVITE_CODE;
  if (access === 'open' || access === 'unknown') {
    // unknown: GET 이 없던 옛 배포는 늘 열려 있었습니다.
    console.log(`\x1b[2m[${label}] AI 사용 상태: ${access}\x1b[0m`);
    return { access, headers: {}, skip: false };
  }
  if (access === 'invite' && code) {
    console.log(`\x1b[2m[${label}] AI 사용 상태: invite (AGENT_INVITE_CODE 사용)\x1b[0m`);
    return { access, headers: { 'x-invite-code': code }, skip: false };
  }

  const expected = EXPECTED_DENIAL[access] ?? EXPECTED_DENIAL.closed;
  const probe = await fetch(`${base}/api/agent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'ping' }], sessionId: 'verify-access-probe', language: 'ko' }),
  });
  const text = await probe.text();
  const blocked = probe.status === expected.status && text.includes(expected.message);
  console.log(
    access === 'invite'
      ? `[33m[${label}] 초대 코드가 없어 모델을 부르는 시나리오는 건너뜁니다. AGENT_INVITE_CODE 를 환경변수로 주면 실행합니다.[0m`
      : `[33m[${label}] AI 가 닫혀 있어 모델을 부르는 시나리오는 건너뜁니다.[0m`,
  );
  return {
    access,
    headers: {},
    skip: true,
    probe: {
      name: `AI 사용 상태 ${access}: POST 가 ${expected.status} ${expected.message} 로 막힘`,
      pass: blocked,
      detail: `받은 값 ${probe.status}`,
    },
  };
}
