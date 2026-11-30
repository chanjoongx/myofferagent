/**
 * 안내형 작업의 서버 쪽 점검 (모델 과금 없음)
 *
 * 가짜 방문자 키로 작업을 보내, 모델 호출 앞 단계(작업 파싱 · 주소 검사 · 공고 읽기)가 실제 workerd 에서
 * 도는지 봅니다. 본문에 키가 있으면 서버는 그 키만 쓰고 운영자 키로 넘어가지 않으며(lib/access.ts),
 * 가짜 키라 모델 호출은 401(KEY_REJECTED)로 끝납니다.
 *
 * 쓰기: node scripts/verify/probe-task.mjs [base] [공고 주소]
 *   base 기본값 http://127.0.0.1:8787. 공고 주소(공개 Greenhouse · Lever · Ashby 공고)를 주면 그 공고를
 *   실제로 읽습니다(공급자에게 나가는 외부 요청 한 번). 주지 않으면 그 한 건만 건너뜁니다.
 *   서버에 AGENT_BYOK=off 가 걸려 있으면 전부 BYOK_DISABLED 로 실패합니다.
 *
 * 가짜 Anthropic(`sk-ant-api03-...`) · Google(`AIza...`) 키도 봅니다. 직행 작업은 그 공급자로 요청 한 번이
 * 나가 키 거절(KEY_REJECTED)로 끝나고(Anthropic 401, Google 400 "Please pass a valid API key", 무료),
 * 자유 채팅 · 공고 검색은 에이전트 루프라 서버가 밖으로 요청하지 않고 400 KEY_TASKS_ONLY 로 끝납니다.
 */
import crypto from 'node:crypto';

const base = process.argv[2] ?? 'http://127.0.0.1:8787';
const postingUrl = process.argv[3];
const fakeKey = `sk-test${crypto.randomBytes(24).toString('hex')}`;
const fakeAnthropicKey = `sk-ant-api03-${crypto.randomBytes(20).toString('hex')}`;
const fakeGoogleKey = `AIza${crypto.randomBytes(18).toString('hex').slice(0, 35)}`;

const resumeDoc = {
  basics: { name: 'Jamie Park', email: 'jamie@example.com', location: 'Austin, TX' },
  targetRole: 'Software Engineer',
  education: [{ school: 'Lone Star State University', degree: 'B.S.', major: 'Computer Science', endDate: '2027-05' }],
  experience: [
    {
      company: 'Northwind Labs',
      title: 'Software Engineer Intern',
      startDate: '2026-06',
      endDate: '2026-08',
      bullets: ['Cut API p95 latency 38% by caching hot queries', 'Built a billing export used by 3 teams'],
    },
  ],
  skills: { languages: ['Python', 'TypeScript'], frameworks: ['React'], tools: ['Docker'], other: [] },
};

/**
 * `task` 가 null 이면 작업 없는 자유 채팅을 보냅니다. `apiKey` 를 주지 않으면 OpenAI 모양 가짜 키입니다.
 * 결과 줄의 keyEchoed 는 이번 요청에 쓴 키가 응답에 되돌아왔는지입니다.
 */
async function run(label, task, expect, apiKey = fakeKey) {
  const started = Date.now();
  const payload = task
    ? { task, resumeDoc, language: 'en', sessionId: 'probe', apiKey }
    : { messages: [{ role: 'user', content: 'hello' }], language: 'en', sessionId: 'probe', apiKey };
  const res = await fetch(`${base}/api/agent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  const events = [];
  for (const block of text.split('\n\n')) {
    const line = block.split('\n').find((l) => l.startsWith('data:'));
    if (!line) continue;
    try {
      events.push(JSON.parse(line.slice(5).trim()));
    } catch {
      /* 조각난 줄은 건너뜁니다 */
    }
  }
  const types = events.map((e) => e.type);
  const cards = events
    .filter((e) => e.type === 'structured')
    .flatMap((e) => (Array.isArray(e.data) ? e.data : [e.data]))
    .filter(Boolean);
  const posting = cards.find((c) => c.type === 'posting')?.data;
  const error = events.find((e) => e.type === 'error')?.message ?? null;
  const leaked = text.includes(apiKey);
  const summary = {
    label,
    status: res.status,
    ms: Date.now() - started,
    types: [...new Set(types)].join(','),
    error: error ?? (res.status !== 200 ? text.slice(0, 120) : null),
    posting: posting
      ? {
          company: posting.company,
          title: posting.title,
          source: posting.source,
          freshness: posting.freshness,
          datePosted: posting.datePosted,
          chars: (posting.text ?? '').length,
        }
      : null,
    keyEchoed: leaked,
  };
  const ok = expect(summary);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${JSON.stringify(summary)}`);
  return ok;
}

let pass = 0;
let total = 0;
const check = async (...args) => {
  total += 1;
  if (await run(...args)) pass += 1;
};

// 1. 공고 주소 → 서버가 공고를 읽고 모델 호출까지 가서 가짜 키로 거절된다(읽지 못했으면 POSTING_* 로 끝남).
//    모델이 답하지 않은 실행이므로 읽어 온 본문은 돌려주지 않아야 한다(임의 페이지 대리 읽기 방지).
if (postingUrl) {
  await check('match + posting url', { kind: 'match', posting: { url: postingUrl } }, (s) =>
    s.status === 200 && !s.posting && s.error === 'KEY_REJECTED' && !s.keyEchoed,
  );
}
// 2. 읽지 않는 호스트는 요청 없이 거절
await check('blocked host', { kind: 'match', posting: { url: 'https://www.linkedin.com/jobs/view/1234567890' } }, (s) =>
  s.error === 'POSTING_BLOCKED_HOST' && !s.posting,
);
// 3. 내부 주소 · http · IP 리터럴은 거절 (SSRF)
for (const bad of ['http://example.com/job', 'https://127.0.0.1/job', 'https://169.254.169.254/latest/meta-data', 'https://localhost/job', 'https://myofferagent.com/api/agent']) {
  await check(`url guard ${bad}`, { kind: 'match', posting: { url: bad } }, (s) => s.error === 'POSTING_URL_INVALID' && !s.posting);
}
// 4. 모양이 틀린 작업은 모델 호출 전에 400
await check('invalid task', { kind: 'nope' }, (s) => s.status === 400);
// 5. 붙여넣은 본문은 읽기 없이 곧바로 모델 단계로 가서 가짜 키 거절
await check(
  'match + pasted text',
  { kind: 'match', posting: { text: 'We are hiring a new grad software engineer to build payments infrastructure. '.repeat(4), company: 'Acme', role: 'SWE' } },
  (s) => s.status === 200 && s.error === 'KEY_REJECTED' && !s.keyEchoed,
);
// 6. 없는 항목 다듬기는 모델 호출 전에 거절
await check('entry not found', { kind: 'improve_bullets', section: 'experience', id: 'nope' }, (s) => s.error === 'ENTRY_NOT_FOUND');

// 7. 가짜 Anthropic · Google 키: 직행 작업은 그 공급자가 키를 거절(요청 한 번, 무료),
//    채팅 · 공고 검색은 서버가 밖으로 요청하지 않고 모델 전에 400 KEY_TASKS_ONLY
const searchTask = {
  kind: 'job_search',
  filters: { role: 'Software Engineer', level: 'new_grad', locations: ['Austin, TX'], workMode: 'any', needsSponsorship: false },
};
for (const [name, key] of [
  ['anthropic', fakeAnthropicKey],
  ['google', fakeGoogleKey],
]) {
  await check(`${name} key + ats_check`, { kind: 'ats_check' }, (s) => s.status === 200 && s.error === 'KEY_REJECTED' && !s.keyEchoed, key);
  await check(`${name} key + chat`, null, (s) => s.status === 400 && s.error === 'KEY_TASKS_ONLY' && !s.keyEchoed, key);
  await check(`${name} key + job_search`, searchTask, (s) => s.status === 400 && s.error === 'KEY_TASKS_ONLY' && !s.keyEchoed, key);
}

console.log(`probe ${pass}/${total}`);
process.exitCode = pass === total ? 0 : 1;
