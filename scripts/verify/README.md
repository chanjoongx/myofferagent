# 검증 하네스

`npm run check`(타입·유닛·next build)로는 잡히지 않는 것들을 **실제 브라우저와
실제 workerd**에서 확인합니다. `npm run check`는 workerd를 전혀 검증하지 않고,
과거에 그 틈으로 프로덕션 장애가 한 번 났습니다.

## 실행 순서

```bash
# 1) 실제 workerd 띄우기 (다른 터미널)
npm run cf:preview                    # cf:build + wrangler dev

# 2-a) 과금 없는 것만 (모델 호출 없음, 2026-11-30 · 12-01): browser · a11y · flows · canvas · probe-task
npm run verify:free

# 2-b) 로컬 workerd 대상으로 4종 전부 (checkmarks · e2e 는 실제 모델 호출)
npm run verify:local

# 3) 배포 후 프로덕션 최종 확인 (풀 E2E는 1회만, 실제 과금)
npm run verify:prod
```

개별 실행이 필요하면:

```bash
node scripts/verify/browser.mjs          http://localhost:8787 scripts/verify
node scripts/verify/verify-a11y.mjs      http://localhost:8787
node scripts/verify/verify-checkmarks.mjs http://localhost:8787
node scripts/verify/e2e.mjs              http://localhost:8787 all   # 시나리오 하나만: all 대신 이름
node scripts/verify/flows.mjs            http://localhost:8787 [캡처 폴더]
node scripts/verify/canvas.mjs           http://localhost:8787 [캡처 폴더]
node scripts/verify/probe-task.mjs       http://127.0.0.1:8787 [공개 공고 주소]
```

## 각각 무엇을 보는가

| 스크립트 | 검증 항목 | 기준선 |
|---|---|---|
| `browser.mjs` | pdfjs 로컬 로딩(CDN 금지), CSP 위반, PDF 왕복(우리가 만든 PDF를 우리가 파싱), 패널 편집·영속화·내보내기(내용이 있으면 캔버스가 [미리보기] 탭으로 열림, 편집은 [편집] 탭, MD 는 [다른 형식] 메뉴 안), IME 조합 Enter 가드, 다중 탭 동기화, 런처 · 진행 레일 · 직접 채우기 포커스(미리보기 탭에서도 편집 탭으로 바뀜) · 검색 양식 열고 닫기 (POST 는 막아 둠) | 21건 |
| `verify-a11y.mjs` | 핀치 줌, 첫 페인트 전 테마/언어 확정, placeholder 대비, 모바일 모달 시맨틱(포커스 트랩·Escape·포커스 복귀), 레일 · 본문 · 캔버스 배치, 작업 양식과 폰 서랍의 대화 상자 시맨틱, 캔버스(2026-11-30: 이력서를 심고 엶. [미리보기] [편집] tablist · 화살표 · 패널 연결, 글자 크기 radiogroup, 내보내기 메뉴 aria-expanded · Escape 복귀, 크게 보기 dialog 포커스 트랩, 두 테마의 대비: 계측 줄 · 라디오 · 탭 · 메뉴 설명 글 · 종이 안 글자) | 50건 |
| `verify-checkmarks.mjs` | 사이드바 완료 체크가 **실제로 일한** 에이전트에만 찍히는지 | 7건 |
| `e2e.mjs` | 에이전트 라우팅·도구 호출·이력서 정본 왕복·영어 로케일·프롬프트 인젝션 저항 | 33건 |
| `flows.mjs` | 안내형 작업 공간의 화면 흐름을 모의 SSE 로: 런처 · PDF 가져오기 · ATS 카드 · 공고 양식과 공고 카드 · 매칭 제안 [적용] · [되돌리기] · 커버레터 스트리밍 · 불릿 대안 · 선택지 막대 · 다음 행동 칩 · 오류 뒤 카드 보존과 다시 시도 · 폰 배치 · 방문자 키 세 회사(2026-12-01, 20건: Claude · Gemini 키는 넣는 순간 읽힌 회사와 되는 일 안내, 레일의 "키 사용 중", 입력창 잠김과 이유 줄(두 테마 대비 4.5:1), 런처의 공고 찾기 · 대화로 만들기와 작업 메뉴의 공고 찾기 잠김(PDF 올리기 · 가져오기는 켜짐), 공고 찾기 칩 없음, 버튼 작업 POST 에 그 키, 잠금을 억지로 풀어도 채팅 POST 없음. OpenAI 키는 다 열리고 채팅 POST 에 그 키) · 푸시 전 화면 수리(2026-12-01, 30건: 키 없는 첫 화면 1h~1n, 종이 밖 keep-all 과 종이의 normal 2f, 주 단추 하나 2g, 공고 카드 3h(확인 안 된 링크는 POST 없이 링크 탭 · 주소 · 까닭 한 줄) · 3i(주소 없으면 붙여넣기 탭) · 3k(예상 적합도 라벨), 양식 바닥 고정 3j · 4g · M7(폰 시트), [적용] 뒤 취소선 4h, 전환 안내 없음 6d, 오류 말풍선 8d(role=alert · 대비) · 11v~11y([키 바꾸기] · 잠긴 다시 시도의 이유 · 라이트 대비), 10d~10h(클립 PDF 대체 확인 · Escape 뒤 포커스 · 이력서 있는 런처), 키를 넣은 뒤 포커스 11u, 서랍 [새 대화] 한 줄 M8, 폰 키 안내 높이 40% 미만과 01 주 단추가 첫 화면 안 M9. 기존 1d 는 잠긴 런처에서 직접 채우기가 펼침 없는 01 의 주 단추인지를 보도록 바꿈) | 110건 |
| `canvas.mjs` | 캔버스: Latin Modern 글꼴 로딩, 한 장 계측과 글자 크기 자동 내림, 종이 항목 클릭 → 편집 칸 포커스, `.tex` 내려받기, Overleaf 폼(가로채서 본문만 확인), PDF 인쇄 문서, 항목별 다듬기 · 초안, 규칙 점검 문구(ko · en), 종이 폭을 넘는 줄 경고 | 54건 |
| `probe-task.mjs` | 서버 쪽: 작업 파싱(400), 주소 검사(http · IP 리터럴 · 내부 이름 · 자기 도메인 거절), 읽지 않는 호스트, 없는 항목, 공고 주소를 주면 서버가 공고를 실제로 읽되 응답에 공고가 **없어야** 통과(2026-12-01 부터. 모델이 한 번도 답하지 않은 실행에는 읽어 온 공고를 돌려주지 않음), 가짜 Anthropic · Google 키(2026-12-01, 6건: 직행 작업은 `KEY_REJECTED`, 채팅 · `job_search` 는 모델 전에 400 `KEY_TASKS_ONLY`). 가짜 방문자 키라 모델 호출은 키 거절로 끝남(OpenAI · Anthropic 401, Google 400) | 16건 (주소 없이 15건) |

## 주의

- **`flows.mjs` · `canvas.mjs` 는 POST 를 서버에 보내지 않습니다.** 페이지의 fetch 를 감싸 `/api/agent` POST 를
  스크립트 안의 모의 응답기로 돌리고, 감싸기를 지나친 POST 는 `page.route` 가 끊고 실패로 셉니다. 그래서
  `.env.local` 이 AI 를 열어 두고 실제 키가 있어도 과금이 없습니다. Overleaf 로 가는 폼도 가로채서 본문만
  봅니다. 화면 문구는 `src/lib/i18n.ts` 에서 읽으므로 문안을 바꿔도 따라갑니다. 캡처는 둘째 인자 폴더에
  쓰고, 없으면 OS 임시 폴더(`moa-verify-flows` · `moa-verify-canvas`)입니다.
- **`probe-task.mjs` 는 가짜 방문자 키를 본문에 넣습니다.** 본문에 키가 있으면 서버는 그 키만 쓰고 운영자
  키로 넘어가지 않습니다(`lib/access.ts`). 가짜 키 요청은 OpenAI · Anthropic · Google 에 실제로 나가고 키 거절로
  끝나 과금이 없습니다(채팅 · `job_search` 를 Anthropic · Google 키로 보낸 4건은 서버가 밖으로 요청하지 않습니다).
  공고 주소를 주면 그 공급자(Greenhouse 등)에게 실제 요청이 한 번 나갑니다. 주소는 지금 게시 중인 공개 공고여야
  합니다(내려간 공고면 그 한 건이 실패). 그 실행의 모델 호출은 가짜 키라 `KEY_REJECTED` 로 끝나므로, 서버는 읽은
  공고를 돌려주지 않아야 하고 하네스는 그것을 봅니다(가짜 키로 임의의 페이지를 대신 읽어 주는 길을 막았는지).
  가짜 Anthropic 키 직행 작업이 401 까지 가는 것으로, Anthropic SDK 를 들인 서버 번들이 workerd 에서 도는 것도 함께 봅니다.
- 세 스크립트는 2026-11-30 에 세션 임시 폴더에서 옮겨 왔습니다. 그 전 세션들에서는 이런 스크립트가 남지 않아
  매번 다시 만들었습니다.

- **`e2e.mjs`와 `verify-checkmarks.mjs`는 실제 모델을 호출합니다.** 개인 OpenAI 키에
  과금됩니다. 하네스를 고치는 중이면 시나리오 하나만 지정해 반복하세요.
- 이 둘은 먼저 `GET /api/agent` 로 AI 사용 상태를 봅니다(`access.mjs`, 2026-11-15).
  `closed` 이거나 `invite` 인데 하네스 쪽 환경변수 `AGENT_INVITE_CODE` 가 없으면,
  POST 가 기대한 코드(503 `AGENT_CLOSED` · 403 `INVITE_REQUIRED`)로 막히는지 한 건만
  확인하고(모델 호출 없음) 시나리오는 건너뜁니다. 코드가 있으면 요청 본문의 `inviteCode` 로
  붙여 그대로 돌립니다. 환경변수 `AGENT_TEST_API_KEY`(OpenAI 키)가 있으면 상태와 상관없이
  그 키로(BYOK) 돌리고, 과금은 그 키에 갑니다. 두 하네스는 채팅을 보내므로 Anthropic · Google 키를 넣으면
  `KEY_TASKS_ONLY` 로 막힙니다. 그래서 AI 가 닫힌 프로덕션에서 `verify:prod` 의 e2e 는 1/1 로 끝납니다.
- 로컬 workerd 에서 전부 돌리려면 `.env.local` 에 `AGENT_ACCESS=open` 이 있어야 합니다
  (`wrangler dev` 가 `.env.local` 을 읽습니다). 없으면 기본값 closed 라 위처럼 건너뜁니다.
  `browser.mjs` 와 `verify-a11y.mjs` 는 모델을 부르지 않아 상태와 상관없이 돕니다
  (2026-11-15 closed 서버에서 browser 16/16 확인). `verify-a11y.mjs` 의 양식 · 캔버스 점검은 상태 조회
  (`GET /api/agent`)를 열린 것으로 모의하고 POST 를 막습니다. 닫힌 서버에서는 AI 가 필요한 단추가 잠겨 양식을
  열 수 없기 때문입니다(2026-12-01 닫힌 프로덕션에서 50/50 확인).
- 하네스에서 fetch 를 쓴 뒤 `process.exit()` 를 부르지 않습니다. 이 컴퓨터의 Node 24.13
  (Windows)은 그때 libuv 단언(`UV_HANDLE_CLOSING`)으로 죽고 종료 코드가 127 이 되어
  `verify:local` 의 `&&` 사슬이 끊깁니다. `process.exitCode` 를 쓰세요.
- `browser.mjs` 와 `verify-a11y.mjs` 는 한국어 문구로 화면을 찾으므로 `/ko/agent` 를 엽니다
  (2026-11-16 부터 `/agent` 는 영어). 언어는 주소로 정해져 localStorage 를 건드리지 않습니다.
- `browser.mjs`는 세 번째 인자로 픽스처 디렉터리가 필요합니다(`fixture-resume.html`을
  읽고 `fixture-resume.pdf`를 생성). 위 예시처럼 `scripts/verify`를 넘기세요.
- 색상 대비는 `oklch()`로 계산되어 나오므로 문자열 파싱이 아니라 1×1 캔버스에 칠해
  sRGB 픽셀을 읽습니다. 직접 숫자를 파싱하면 엉뚱한 값이 나옵니다.
