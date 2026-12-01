# CLAUDE.md

myofferagent.com의 작업 기준 문서. **새 세션은 이 파일만 읽으면** 무엇이 돌아가고
있고, 어디를 보고, 어떻게 배포하고, 무엇을 조심할지 알 수 있어야 한다.

## 이 프로젝트

미국 취업을 준비하는 학생을 위한 AI 커리어 에이전트. 이력서 작성·ATS 분석·실시간
채용 검색·매칭·커버레터를 6개 에이전트가 한 채팅에서 처리한다.

- **스택**: Next.js 16 (App Router, React 19, React Compiler) + OpenAI Agents SDK
  + Anthropic SDK(방문자 Claude 키) + Zod v4 + Tailwind v4, Cloudflare Workers 배포.
- **프로덕션**: https://myofferagent.com (main 푸시 = 자동 배포).
- **저장소**: chanjoongx/myofferagent (public).

## 문서 지도 (역할이 겹치지 않게 유지할 것)

| 파일 | 역할 | 언어 |
|------|------|------|
| `CLAUDE.md` | **세션 시작점.** 현재 상태·배포·규칙·함정 | ko |
| `PROJECT.md` | 아키텍처 규칙·스펙의 정본, 폴더 구조 트리. 코드 생성 시 따를 제약 | ko |
| `TECHNICAL.md` | 시스템 전체 기술 문서 (요청 수명주기·도구·보안·배포·검증) | en |
| `README.md` | 공개 소개 (GitHub 첫 화면) | en |
| `scripts/verify/README.md` | 검증 하네스 4종 사용법 | ko |

**코드와 문서가 다르면 코드가 옳다.** 코드를 바꾸면 위 문서를 같은 커밋에서 고친다.

## 현재 상태

돌아왔을 때 실제 상태는 아래로 **직접 확인**한다 (이 절의 숫자는 스냅샷이라 낡을 수 있다):

```bash
git log --oneline -8            # 최근 작업
git status                      # 워킹 트리 (깨끗해야 정상)
git rev-parse HEAD origin/main  # 로컬 == 원격 이어야 함
```

배포된 버전이 최신 커밋인지 확인 (배포 실패는 조용하다 → 배포 절 참고):

```bash
curl -sS -D - -o /dev/null https://myofferagent.com/ | grep -i strict-transport
# 새 빌드의 헤더/경로가 보이면 라이브. 안 보이면 이전 버전이 계속 서빙 중일 수 있음.
```

### 안내형 작업 공간 (2026-11-30 · 12-01 · `feat/guided-workspace` 가지 → 12-01 main · 모델 호출 없음)

`prep/pre-ads` 위에서 만든 가지이고 2026-12-01 에 한 커밋으로 묶어 main 에 올렸다(배포 확인은 아래 이어하기 절).
자유 채팅 한 화면을 안내형 작업 공간으로 바꿨다.
- **안내형 작업** `body.task`(`TaskRequest` 7종, `lib/tasks/parse.ts`): 화면의 버튼 · 양식이 작업을 보내면 서버가 정규식 ·
  Triage 없이 정해진 길로 간다. 관문(속도 제한 → JSON → 본문 상한 → 접근 판정)은 채팅과 같다. TECHNICAL.md §2 · §5.
- **직행 파이프라인** `lib/agents/pipelines/`: `job_search` 를 뺀 여섯 가지가 에이전트 루프 없이 모델 호출 1~2번(`runTask`),
  `job_search` 만 Job Scout 루프. 매칭 마무리 `finalizeMatch`(충족률 재계산 · 날조 수치 되돌림 · 적용 위치 `target`)는
  `report_match` 도 같이 쓴다. §6.
- **공고 읽기** `lib/postings/`: 링크에서 공고를 읽는다(Greenhouse · Lever · Ashby 공개 API, JSON-LD, 본문). 주소 검사를 홉마다
  다시 하고 신선도는 코드가 계산, LinkedIn · Indeed · Glassdoor 는 읽지 않는다. `report_jobs` 는 카드 전에 공급자 보드 API 로
  링크를 확인해 닫힌 공고를 뺀다. 서버가 여는 주소는 사용자가 준 것뿐이다(`fetch_posting` 은 사용자가 대화에 적은 주소만,
  링크 확인은 다시 조립한 공급자 API 주소만. 모델이 고른 주소를 임의의 호스트로 열면 이력서 내용이 주소에 실려 나간다). §6 · §10.
  공고 카드의 [적합도 분석] · [커버레터] 는 서버가 확인한 링크(`linkStatus: 'live'`)만 곧바로 보내고, 나머지는 사용자가 주소를
  보고 보내는 공고 양식으로 간다(`lib/session/job-action.ts`). 모델이 한 번도 답하지 않은 직행 작업에는 읽어 온 공고를 돌려주지
  않는다(가짜 키로 임의의 공개 페이지를 대신 읽어 주던 길).
- **선택지 도구** `offer_choices`(Triage 뺀 다섯 에이전트)와 `fetch_posting`(Match · Writer). §4.1 · §6.
- **작업 공간 화면** `components/workspace/` · `lib/session/`: 레일 · 런처 · 진행 목록 · 입력창 · 카드 · 양식 · 캔버스. 다음
  행동 칩은 순수 규칙(`next-steps.ts`). 옛 `ChatInterface` · `AgentStatusPanel` · `ATSScoreCard` · `JobCard` 는 지웠다. §8.
- **캔버스** `workspace/Canvas.tsx` · `canvas/`: [미리보기] [편집] 탭, 한 장 계측(`N쪽 · X%`)과 글자 크기(자동 · 11pt ·
  10pt), 종이 폭을 넘는 줄 경고, 크게 보기, 항목별 [다듬기] · [초안], 내보내기 줄(PDF · `.tex` · Overleaf · DOCX · MD · JSON).
  PDF 는 Jake 판 HTML 을 브라우저가 인쇄한다(옛 `print-html.ts` 는 지웠다). §8.
- **한 장짜리 LaTeX 이력서(Jake's Resume)** 두 갈래: `.tex` 와 Overleaf 열기(`render/latex.ts` · `overleaf.ts`, CSP
  `form-action` 에 overleaf.com), 앱 안의 같은 모양 HTML(`render/jake-*.ts` · `print-jake.ts` · `workspace/paper/`, 글꼴
  `public/fonts/lm/`). LaTeX 결과와 줄바꿈 769/769 일치. 원본 양식과 다른 곳 하나: 불릿 끝의 공백을 없앴다(원본은 한 줄을
  거의 채운 불릿 아래에 빈 줄을 만든다, tectonic 컴파일로 확인). §7.
- **방문자 키 세 회사**(2026-12-01): BYOK 가 OpenAI 말고 Anthropic(Claude) · Google(Gemini) 키도 받는다. 키 앞머리로
  공급자를 정하고(`lib/key-shape.ts`: `sk-ant-` · `AIza` · 그 밖의 `sk-`, `API_KEY_SHAPE` 는 없어짐) `decideAccess` 가 승인에
  `provider` 를 싣는다. 버튼 작업 여섯 가지는 세 회사 모두, 자유 채팅 · `job_search` · 채팅으로 만들기는 에이전트 루프라
  OpenAI 키(또는 열린 운영자 키)만 된다. 서버는 작업 파싱 뒤 모델 호출 · 스트림 전에 400 `KEY_TASKS_ONLY`, 화면
  (`lib/session/key-access.ts`)은 실제로 보내질 키를 기준으로 입력창 글 칸 · 공고 찾기 · 대화로 만들기 · 공고 칩 · 보기 막대 ·
  다시 시도를 잠근다. Anthropic 은 공식 SDK(`anthropic-client.ts`, `claude-opus-5-5`, effort `medium`, Opus 서버 쪽 폴백 켬,
  JSON 은 지시 한 줄 + `json-extract.ts`), Google 은 OpenAI 호환 주소(Google 문서상 베타, `gemini-4-hydrogen`,
  `reasoning_effort: low`)로 기존 Chat Completions 경로. 운영자 `LLM_PROVIDER` 는 그대로 openai · meta. 의존성
  `@anthropic-ai/sdk ^1.14.0` 하나(전이 7개, zod 4.3.6 그대로, `npm@10.9.2 ci --dry-run` 통과, 서버 번들 `handler.mjs`
  6.08 → 6.58MB · gzip 1.92MB, SDK 는 workerd 에서 돎). TECHNICAL.md §3 · §5 Visitor keys · §8 · §14.
- 검증(2026-12-01 푸시 전 검토 수리 뒤, workerd `127.0.0.1:8787`, 모델 호출 없음): `npm run check` 종료 코드 0(유닛 733,
  파일 46 · next build) · `npx npm@10.9.2 ci --dry-run` 통과(zod 4.3.6 그대로) · browser 21 · a11y 50 · 모의 SSE 화면 흐름
  110(`flows.mjs`, Claude · Gemini · OpenAI 키 묶음 20건과 화면 수리 30건 포함) · 캔버스 54(`canvas.mjs`) · 가짜 방문자 키
  서버 점검 16(`probe-task.mjs`, 공고 주소 없이 15. 공개 Greenhouse 공고 하나를 실제로 읽되 모델이 답하지 않았으니 공고가
  돌아오지 않아야 통과, 가짜 Anthropic · Google 키 6건은 직행 작업이 `KEY_REJECTED`, 채팅 · `job_search` 가 `KEY_TASKS_ONLY`).
  eslint 오류 0(경고 4 는 예전부터 있던 것). 과금 없는 이 다섯을 `npm run verify:free` 로 묶었다.
  probe-task 는 OpenAI · Anthropic · Google 에 가짜 키 요청을 보낸다(키 거절이라 무료). 서버 로그: 운영자 키 사용 0 ·
  모델 요청 0 · 가려지지 않은 키 0. checkmarks 7 · e2e 33 은 2026-07-21 값이고 이번에 안 돌렸다.
- **실제 호출로만 확인되는 것**(CJ 승인 필요): OpenAI · Meta 스트림 형식(Meta 가 `stream_options` · 스트림 중
  `reasoning_effort` 를 받는지), 새 도구 스키마(기본값 있는 칸)가 strict 모드를 지나는지, 프롬프트 품질(매칭 요약 · 불릿
  대안 · 편지 길이와 어조 · 공고 기준 키워드), 에이전트가 `offer_choices` · `fetch_posting` 지시를 따르는지, 링크 확인
  (최대 6초)이 늘리는 지연. 방문자 키 두 회사는 실제 Claude · Gemini 키가 있어야 한다. Anthropic: `output_config.effort` ·
  `fallbacks: 'default'` 를 그 계정이 받는지, 구조화 출력 없이 JSON 지시만으로 스키마를 지키는지, 응답 전체 240초 · 16000
  토큰이 충분한지, `usage.iterations` 와 거절 · 폴백이 실제로 어떻게 오는지. Google: `gemini-4-hydrogen` 이 그 키로 열리는지,
  `response_format: json_object` · `max_completion_tokens` · `reasoning_effort` · `stream_options` 를 받는지, 인자 자가
  복구가 Gemini 의 400 본문에서 인자 이름을 읽는지, 추론 토큰이 출력 상한을 먼저 쓰지 않는지, 스트림 끝과 사용량 청크
  모양(모델 이름은 2026-12-01 Google 문서로 대조함. 그 문서에 `response_format: json_object` · `max_completion_tokens` 언급은
  없다). 한도 · 잔액 · 모델 없음 오류의 분류는 두 회사 모두 문서 기준이고 실제 응답으로 보지 못했다. 올린 작업별 출력 상한
  (가져오기 16,000 등)을 추론이 실제로 얼마나 쓰는지, 공고에 심은 주입 문구가 어디까지 가는지(Match · Writer 가 Resume Builder
  로 넘길 수 있음, 직행 매칭의 `summary` 는 말풍선에 그대로)도 실제 호출로만 본다.
- **함정**(2026-12-01): npm 11 의 `npm install` 도 락에서 optional peer `hono` 항목을 지워 `npm@10.9.2 ci` 가 실패했다
  (그 줄만 되살림, 2026-07-21 `uninstall` 과 같은 경로). Opus 요청은 안전 분류로 거절되면 Anthropic 이 다른 모델로 답하고
  그 모델 요금이 방문자 키에 붙는데, `[usage]` 의 `model=` 은 설정한 모델이라 그때도 `claude-opus-5-5` 로 찍힌다. 키
  sessionStorage 이름은 그대로 `moa-openai-key`(바꾸면 열린 탭의 키가 사라진다). `fast` 모델 값(`claude-haiku-5-5` ·
  `gemini-3.8-flash`)은 설정에만 있고 부르는 곳이 없다.
- **확인 못 한 것**: pdfLaTeX 실컴파일(Overleaf 기본 엔진)과 Overleaf 실제 제출, Safari · Firefox 에서의 종이 계측, 화면의
  PDF 단추가 여는 실제 인쇄 대화 상자(하네스는 `print()` 를 가로채 넘겨받은 문서만 본다), PDF 를 읽는 동안의 표시(픽스처
  PDF 가 너무 빨리 읽혀 화면으로 못 잡음, 코드만 확인).
- **남긴 것**: 연락처가 다섯 개쯤이면 11pt 에서 줄이 바뀌며 첫 줄 끝에 구분자 `|` 가 남는다(원본 양식도 같고, 고치려면
  `.tex` 와 HTML 판을 함께 바꾼 뒤 대조를 다시 한다). 공급자 보드 밖의 공고 링크는 닫혔는지 미리 거르지 못한다.
  2026-12-01 검토에서 고치지 않은 것(TECHNICAL.md §14): Latin Modern · UnBatang 에 없는 글자(키릴 · 간체 한자 · 아랍 ·
  히브리 · 데바나가리 · 태국 글자 등)는 `.tex` · Overleaf PDF 에서 소리 없이 빠진다(미리보기와 앱 PDF 에는 보여 경고 없음,
  한글 · 가나 · 베트남어는 정상). 띄어쓰기 없는 긴 토큰은 LaTeX 판에서만 오른쪽 여백을 넘고 긴 줄 경고는 머리 줄만 본다.
  한글 문서는 HTML 판과 LaTeX 판의 글꼴이 달라 한 장 계측이 다를 수 있다. ✓ 같은 장식 기호는 `.tex` 에서 지운다. 가짜 키로도
  공고 GET 한 번은 나간다(본문은 안 돌려줌). `report_jobs` 링크 확인이 같은 Ashby 보드를 공고 수만큼 받는다(건당 최대 4MB).
  방문자 키의 끊긴 호출은 `[usage]` requests 에 안 잡힌다. 날조 검사는 "38%" 와 "38 percent" 를 다른 수로 본다. 레일의
  규칙 점수는 정수, 캔버스 규칙 점검은 소수 한 자리라 57 과 57.4 처럼 달리 보인다. UX 다음 라운드: 1440 폭 종이 글자
  약 8px, 768 · 1024 폭에서 레일 폭, 직행 작업의 긴 대기 동안 진행 표시, 폰 터치 대상 일부 44px 미만, 빈 편집 탭 가독성,
  답마다 붙는 토큰 줄 접기.

### 이어하기 (2026-12-01 · 안내형 작업 공간을 main 에 올림)

- **목표**: 안내형 작업 공간을 프로덕션에 올린 상태에서 Phase 2 실제 호출 검증, Phase 3 데이터 기반 공고 검색, Phase 4 수익화로 간다.
- **끝난 것**: 위 절 전부와 푸시 전 네 갈래 검토(서버 · 보안과 AI 파이프라인, 화면 · 세션, 이력서 출력, 시각 · UX)의 수리.
  차단급 결함은 없었다. 이 기록이 든 커밋을 `main` 에 빨리 감기로 합쳐 푸시했다(= 배포. 2026-12-01 CJ 지시 "문제 없으면 커밋
  푸시 배포까지"). `prep/pre-ads` 의 AI 표시 커밋 `d5a7ec6` 도 이때 함께 main 에 들어갔다(그 가지의 기록용 문서 커밋은 이
  커밋에 합쳤다). 검토에서 고친 것:
  - 모델이 한 번도 답하지 않은 실행에는 서버가 읽어 온 공고를 돌려주지 않는다(가짜 키로 임의의 공개 페이지를 대신 읽어 주던 길).
  - 공고 카드의 [적합도 분석] · [커버레터] 는 서버가 확인한 링크(`linkStatus: 'live'`)만 곧바로 열고, 나머지는 주소를 채운 양식을
    열어 사용자가 보고 보낸다(`lib/session/job-action.ts`. 카드의 주소는 모델이 웹 검색에서 고른 값이다).
  - 출력 한도에 걸려 잘린 응답은 본문이 있어도 오류(`OUTPUT_LIMIT`), 작업별 출력 상한을 올림(가져오기 4,000 → 16,000 등),
    한 번에 받는 호출의 시도당 상한 90초, Claude 호출은 전부 스트림으로 받음(응답 전체 240초).
  - 빈 가져오기는 기존 이력서를 지우지 않고 `IMPORT_EMPTY`, 불릿 작업의 항목 id 64자, 매칭 프롬프트에 요건 길이 지시.
  - `.tex` 에서 통화 기호(₩ 등) · 첨자 숫자를 지우지 않고 옮김(tectonic 컴파일 2건, 빠진 글자 0), 인쇄가 빈 문서에 `print()` 를 부르지 않음.
  - 화면: PDF 를 읽는 동안 작업 단추를 잠그고 읽은 뒤 최신 `runTask` 를 부름(진행 중인 요청은 새 요청이 끊지 않는다), 키 없는
    첫 화면(안내 한 줄 + 자세히, [직접 채우기] 가 주 단추), 양식의 실행 단추를 바닥에 고정, 오류 말풍선과 [키 바꾸기],
    이름을 "적합도 분석" 으로 통일, 에이전트 전환 안내 줄을 없앰.
  - 같은 날 오전 CJ 지시로 키 안내 본문을 고쳤다: "키는 내 브라우저에만 저장됩니다. 저희 서버는 저장도 기록도 하지 않고, 요청할 때
    발급한 회사로 전달만 합니다." 와 바로 뒤의 [오픈소스 보기] 링크(아래 줄에 있던 "코드 보기" 를 옮김). 예전 한 줄은 키가 요청마다
    서버를 거친다는 것을 빠뜨렸다. 진입 팝업은 넣지 않기로 했고, OpenAI 키 대화가 그 계정에 약 30일 남는다는 안내는 CJ 가 이번에는
    넣지 않기로 했다.
- **진행 중**: 없음(미커밋 변경 · 배경 작업 · 띄워 둔 서버 없음).
- **배포 확인**(2026-12-01 06:02): 푸시 약 3분 30초 뒤 `/fonts/lm/lmroman10-regular.otf` 가 200(배포 전 404), `/api/agent` 는
  `{"access":"closed","byok":true}`. 프로덕션 무료 점검은 가짜 키 `probe-task.mjs` 16/16(Anthropic · Google 가짜 키가
  `KEY_REJECTED` 까지 가고, 공고 주소를 줘도 본문이 돌아오지 않음) · `verify-a11y.mjs` 50/50 · `flows.mjs` 110/110 ·
  `canvas.mjs` 54/54. a11y 는 처음에 막혔다: 운영자 키가 닫힌 프로덕션에서는 AI 가 필요한 단추가 잠기는데 하네스가 열린 상태를
  가정했다. 하네스가 상태 조회를 열린 것으로 모의하게 고쳐 마무리 커밋으로 올렸다(제품 쪽 변경 없음). 다음 배포 때도 이 넷에
  주소만 프로덕션으로 주면 된다(빌드 실패는 조용하니 글꼴 경로 같은 새 마커로 먼저 확인한다).
- **다음 할 일** (순서는 CJ 가 정함):
  1. Phase 2 실제 호출 검증과 튜닝(승인 · 예산 필요): 위 "실제 호출로만 확인되는 것"(실제 Claude · Gemini 키 포함), 작업당 원가
     측정, `resumeState` 를 입력 쪽으로 옮겨 캐시 보존, strict structured outputs, `verify-checkmarks.mjs` 재작성(화면이
     `completedAgents` 를 더는 안 씀), `e2e.mjs` 에 task 시나리오.
  2. Phase 3 데이터 기반 공고 검색: 공급자 보드 API, H-1B 스폰서 데이터, `report_jobs` 를 `url_citation` 주소로 제한.
  3. Phase 4 수익화(사업자 등록과 법률 확인 뒤). 녹화 데모 · README 채팅 스크린샷 교체도 모델 호출이라 승인 뒤.
  4. UX 다음 라운드(TECHNICAL.md §14): 1440 폭의 종이 미리보기 글자 크기, 768 · 1024 폭의 레일, 긴 대기 동안의 진행 표시,
     폰의 터치 대상 44px, 레일(정수)과 캔버스(소수 한 자리)의 규칙 점수 표기.
- **결정 대기(CJ)**: Phase 2 호출 승인과 예산(실제 Claude · Gemini 키 포함) · Claude 키의 서버 쪽 폴백을 기본으로 켜 둘지와 그
  요금 고지 · 수익화 방향(권고 초안은 메모리 `monetization-recommendation-2026-11` 에 있고 미결) · AI 표시의 법률 검토 · 이력서
  출력물의 줄표(기간 표기의 en dash, `docx.ts` 의 em dash) · 앱 안 LaTeX 직접 컴파일을 나중에 할지(WASM 은 AGPL, 컨테이너는
  요금 미확인) · 공고 읽기에 더 낮은 속도 제한을 둘지 · 운영자 키 재개방(열면 방문자 대화가 그 키의 OpenAI 계정에 약 30일
  남으니 그 전에 고지하거나 보관을 끈다) · 모델 선택 · SEO/GEO.
- **함정**: 로컬 `.env.local` 은 AI 를 열어 두고 실제 키가 있어 화면에서 실제로 보내면 과금된다(시험은 POST 를 가로채
  모의 SSE 로). PowerShell 에서 환경 변수를 빈 문자열로 두면 변수가 지워져 `.env.local` 의 실제 키가 살아난다(키를 무력화하려면
  가짜 값을 넣는다). 공고 읽기와 링크 확인은 실제 외부 요청이다. Overleaf 열기는 이력서 내용을 overleaf.com 으로 보낸다.
  종이 치수(`jake-css.ts` 등)는 LaTeX 결과와 줄 단위로 맞춘 값이라 고치면 대조를 다시 해야 한다(대조 하네스는 세션 임시
  폴더에 있었고 저장소에 없다. 소스 사본과 다시 돌리는 순서는 `~/.claude/backups/myofferagent-latex-compare-2026-11-30/`.
  모의 화면 흐름 · 캔버스 · 서버 점검 스크립트는 `scripts/verify/` 로 옮겼다). 파일 쓰기 도구가 소스의 `\uXXXX` 이스케이프를
  실제 글자로 바꿔 저장한 적이 여러 번 있다(줄표가 섞임, 쓴 뒤 줄표를 정규식으로 센다). 소스 파일마다 줄 끝(CRLF · LF)이 달라
  스크립트로 고칠 때 섞지 않는다. 이 컴퓨터에는 tectonic(XeLaTeX 계열)만 있어 pdfLaTeX 갈래를 못 돌린다.

### main 스냅샷 (2026-11-15 · 11-16)

공개 AI 사용을 임시로 막고 첫 화면과 파이프라인을 고도화했다
(운영자 개인 키로 과금되는 비용을 누가 부담할지 정하기 전까지 닫아 두기로 한 결정).
- **AI 사용 스위치** `AGENT_ACCESS`(`src/lib/access.ts`): 기본 closed(503 `AGENT_CLOSED`),
  invite(본문 `inviteCode` == `AGENT_INVITE_CODE`, 공백 없는 ASCII 12자 이상), open. `GET /api/agent` 가
  상태를 돌려주고 채팅 입력창 · 보내기 · 첨부 · 다시 시도 버튼이 잠긴다(`AccessNotice`).
  **배포하면 시크릿을 넣기 전까지 운영자 키는 닫힌 채로 나간다.**
- **방문자 키 BYOK (2026-11-16)**: 본문 `apiKey`(OpenAI 키)가 있으면 `AGENT_ACCESS` 와 상관없이 그 키로
  돈다(과금은 키 주인). 키는 브라우저 sessionStorage 에만 두고 서버는 저장 · 기록하지 않는다(`lib/redact.ts`).
  `AGENT_BYOK=off` 로 끈다. 그래서 지금 프로덕션은 운영자 키 닫힘 + 방문자 키 받음. 초대 코드와 키를
  헤더가 아니라 본문으로 받는 이유는 Workers Logs 가 헤더 값을 저장하기 때문(2026-11-16 실측).
- **모델 공급자 전환** `LLM_PROVIDER=openai|meta`(`llm-config.ts` · `runner.ts`). Meta 는 OpenAI 호환
  (`https://api.meta.ai/v1`, muse-spark-1.3). 실측과 기본 추론 강도는 TECHNICAL.md §3.
- **랜딩 개편**: 스크롤형 다크 랜딩(`components/landing/`). 히어로는 코드로 그린 카드
  (`ResumeMorph`, 빈 이력서 → 채워진 이력서 → 오퍼 레터를 되풀이). 영상 3편(Runway Kling 4, CTA ·
  에이전트 둘) · 그림(Meta Muse Image). 출처 · 프롬프트 · ffmpeg 명령은 `scripts/media/README.md`.
- **언어 주소 · 브랜드 (2026-11-16)**: 기본 영어(`/` · `/agent`), 한국어는 `/ko` · `/ko/agent`
  (`lib/locale-path.ts`, `app/ko/*` 는 영어 페이지를 다시 내보냄). 언어는 localStorage 에 두지 않는다.
  내부 링크는 `useLanguage().href()`. 로고는 번개에서 이력서 + 초록 체크로 바꿨다
  (`components/ui/BrandMark.tsx`, 파비콘 · apple-icon · OG 이미지가 같은 그림).
- 검증: 유닛 **377** · browser **16** · a11y **21** (workerd, 2026-11-16). checkmarks **7** · e2e **33**
  은 2026-07-21 값(모델 호출이라 이번에 안 돌림). 두 하네스는 AI 가 닫혀 있으면 막힘 1건만
  보고 건너뛴다(`scripts/verify/access.mjs`).
- 같은 날 전체 검토(서버 · 랜딩 두 갈래 리뷰) 반영: 초대 코드는 공백 없는 ASCII 만, 에이전트 정의에서 `model` 을
  빼 Runner 가 공급자 모델을 정함(`definitions.test.ts`), 빌드 검사가 구워진 `AGENT_ACCESS` 도 막음, 히어로
  카드는 숨은 탭에서 진행 막대와 함께 멈춤.
- 운영자 키를 다시 열기 전에 볼 것: 전체 하루 상한(D1 · Durable Object), Turnstile, 대화 사슬 길이 상한,
  유료화(TECHNICAL.md §14).
  녹화 데모와 대화당 비용 측정은 기능을 더 고도화한 뒤에 한다(2026-11-16 CJ 결정, 모델 호출이라 그때 승인).
- 기기 · 성능 점검(2026-11-16): 폰 서랍 기술 칸 2px, 터치에서 안 보이던 복사 단추, 1920 이상 제목 4줄,
  1600 미만에서 구역 번호가 본문을 가림, Firefox CSP eval 경고를 고쳤다. 랜딩 성능 규칙은
  TECHNICAL.md §8 Landing page(키프레임 안 `var()` 금지 · 블러 금지 · 화면 밖 애니메이션 멈춤 ·
  `/agent` 링크는 `AppLink`).

### `prep/pre-ads` 가지 (2026-11-19 · 커밋 `d5a7ec6` · 2026-12-01 안내형 작업 공간과 함께 main 에 올라감)

광고 · 결제를 붙이기 전 준비. `main` 에서 `prep/pre-ads` 가지를 만들어 로컬 커밋으로 두었고, 맨 위 절의
`feat/guided-workspace` 가 그 위에 얹혀 2026-12-01 에 함께 main 으로 갔다(아래는 11-19 의 기록이다). 결제는 사업자 등록 뒤다.
모델을 부르는 검증(checkmarks · e2e · `check:models` · `verify:prod`)은 돌리지 않았다.
- **AI 표시**(법률 검토 전의 합리적 구현): 채팅 입력창 아래 사전 고지 한 줄(`chat.aiNotice`), 답 말풍선과
  공고 · 매칭 카드에 "AI 생성", ATS 카드에 "AI 활용"(규칙 65 + 모델 35), 에이전트가 쓴 이력서 칸에 "AI".
  모두 `data-ai-generated` 와 IPTC `digitalSourceType` 속성을 단다(`lib/ai-label.ts`). 에이전트가 쓴 칸은
  칸 단위로 가려 localStorage `moa.resume.ai.v1` 에 둔다(`lib/resume/provenance.ts`). JSON · MD · DOCX
  내보내기에 메타데이터가 들어가고 PDF 는 브라우저 인쇄라 못 넣는다. 클립보드 복사에는 표시가 없다. 규칙과
  한계는 TECHNICAL.md §7 Provenance · §8 AI disclosure · §14.
- **무료 기능**: 이력서 패널 맨 위 규칙 점검(`scoreRules` 65점, 모델 · 키 없이), 답마다 토큰 · 웹 검색 수
  (`done.usage`), 오류로 끝난 실행의 ATS 카드 보존(SSE `structured` 이벤트).
- **계측**: 실행마다 Workers Logs 에 `[usage] session=… outcome=… key=operator|user requests=… input=…
  cached=… output=… web_search=…` 한 줄(`lib/agents/usage.ts`). 수치와 설정만 남기고 본문 · 이력서 · 키 ·
  초대 코드는 넣지 않는다.
- 검증: 유닛 415(새 38) · `npm run check` 빌드 통과 · browser 16/16 · a11y 21/21(workerd `127.0.0.1:8787`).
  POST 를 가로채 모의 SSE 를 돌려주는 화면 점검 79/79 로 고지 · 규칙 점검 · AI 표시 · 사용량 · 오류 뒤 카드 ·
  JSON/MD 내보내기를 확인했다(스크립트는 세션 임시 폴더에만 있음).
- **남은 것**: 공고 링크 제한(§14, `url_citation` 이 `report_jobs` 보다 먼저 오는지 실제 호출로 봐야 해서
  손대지 않음) · PDF 메타데이터(pdf-lib 같은 PDF 생성기가 필요) · 이력서 서식의 줄표(`render/` 와 `docx.ts`
  가 직함 뒤 회사 앞에 U+2014 를 넣음, 출력물 모양이라 CJ 결정) · 법률 검토 · 모델 선택(과금 시험 필요).
- **배포 때 주의**: 새 SSE 이벤트 `structured` 는 옛 클라이언트가 무시하므로 순서 문제 없음. 로그 줄이
  하나 늘어 Workers Logs 양이 실행당 한 줄 는다.

### 이전 이어하기 (2026-11-16)

- **목표**: 방문자 키(BYOK)로 연 상태에서 기능을 고도화한다. 녹화 데모와 대화당 비용 측정은 그 뒤.
- **끝난 것**: `d367e13`(랜딩 개편 · `/ko` · 브랜드 · README), `9ec719f`(BYOK · 기기 점검 수리 · 랜딩 성능),
  그 뒤 사후 검토와 이 기록 커밋. 라이브 확인: `curl -s https://myofferagent.com/api/agent` 가
  `{"access":"closed","byok":true}`. `verify:prod` 는 a11y 21/21 · e2e 1/1(막힘 확인, 과금 없음).
  가짜 키(`sk-test` + 무작위)로 `KEY_REJECTED` 와 서버 로그에 키가 남지 않음을 프로덕션에서 확인.
- **사후 검토(`9ec719f` 대상)에서 고친 셋**: 방문자 키는 서버가 `byok: true` 를 알린 뒤에만 보냄(전에는
  `streamAgent` 가 저장소를 직접 읽어 상태 조회 실패 · BYOK 꺼짐에도 나감), 응답 중에는 키 지우기 잠금과
  초대 코드 입력 때 대화 사슬 비우기, `callText` 는 `llm` 이 없으면 환경(운영자 키)으로 가지 않고 오류
  (`openai-client.test.ts`). 남긴 것: `AGENT_BYOK` 는 정확히 `off` 만 끔, 이 엔드포인트로 키가 유효한지
  떠볼 수 있음(속도 제한 20/60s 만), 키 칸이 `type="password"` 라 브라우저가 저장을 물을 수 있음(미확인).
- **보안 최종 검토(2026-11-16)**: 이력 · 배포 JS · 서버 로그 7일치에 키 없음, 닫힌 동안 운영자 키를 쓰는 길 ·
  키 유출 · SSRF · XSS 없음. Next 16.2.10 · zod 권고는 이 앱이 쓰지 않는 기능이라 해당 없음(TECHNICAL.md §14).
  고친 것: chunked 본문을 읽으며 세어 1MB 에서 끊음(`lib/read-body.ts`), POST 는 JSON 만(415, CSRF),
  `x-powered-by` 끔, `.dev.vars*` 무시, 레이트 리밋 설명(위치마다 집계). 미룬 것은 §14.
- **성능(프로덕션 배포 전후, 같은 컴퓨터 headless Chromium)**: 폰(CPU 4배) LCP 7.1 → 1.8초 ·
  스크롤 31 → 42fps, 데스크톱 LCP 2.6 → 0.9초 · 스크롤 38 → 57fps.
- **진행 중**: 없음(미커밋 변경 · 배경 작업 · 띄워 둔 서버 없음).
- **다음 할 일** (순서는 CJ 가 정함, 후보와 이유는 메모리 `agent-access-closed-2026-11` 의 설계 문서):
  1. ATS 규칙 점수 65점을 이력서 패널에 바로 표시(`lib/resume/ats.ts` 의 `scoreRules`, 모델 호출 없음).
     2026-11-19 `prep/pre-ads` 작업 트리에서 함.
  2. 응답별 사용량 표시: `RunContext.usage` 와 도구 직접 호출의 usage 를 `done` 이벤트에 실어 보여 줌.
     2026-11-19 `prep/pre-ads` 작업 트리에서 함.
  3. 모델 선택(OpenAI 안에서 `gpt-5.5` 기본 · `gpt-5.4-mini`). 작은 모델의 도구 호출 · 구조화 출력은
     실제 호출로 확인해야 해서(`npm run check:models`, 과금) 승인 뒤에 한다. 지금 방문자는 모델을 못 고른다.
  4. 오류 경로에서 ATS 카드 보존(TECHNICAL.md §14, 새 SSE 이벤트 필요). 2026-11-19 작업 트리에서 함.
     같은 §14 의 공고 링크 제한(`report_jobs` 는 이번 실행의 `url_citation` 주소만)은 남음.
  5. 고도화가 끝나면 녹화 데모 · 비용 측정 · README 채팅 스크린샷 3장(예전 화면) 교체. 모두 모델 호출이라 승인.
- **결정 대기(CJ)**: 고도화 순서, 모델 선택을 넣을지, 운영자 키를 초대 · 상한으로 다시 열지.
- **함정**: headless 성능 측정은 소프트웨어 합성이라 절대값이 실제 기기보다 나쁘다(전후 비교만 믿는다).
  로컬은 `.env.local` 이 open 이라 히어로 안내 줄이 상태를 받은 뒤 빠져 CLS 가 잡히지만 프로덕션(closed)은 0.
  로컬에서 실제 키로 BYOK 를 시험하면 그 키에 과금된다(가짜 키 401 은 무료). 화면 시험에서 1초 안에
  두 번 보내면 `SEND_COOLDOWN_MS` 에 막혀 요청이 안 나간다. 기기 · 성능 · BYOK 점검 스크립트는
  세션 임시 폴더에만 있어 남지 않았다(POST 를 가로채 SSE 를 돌려주면 과금 없이 화면 흐름을 시험할 수 있다).

**이전 스냅샷 (2026-07-21):** 감사 + 수리에 이어 제품 개선 라운드 반영:
랜딩 한 화면 리디자인, 전 에이전트 날짜 그라운딩(dateRule) + Job Scout 신선도
규칙 + postedDate 파이프라인, PDF 추출 줄바꿈 보존, Triage→Match/Writer·
Analyzer→Match 핸드오프 확장, Scout에 get_resume.
이후 전 저장소 심층 검토(4-영역 병렬 리뷰)로 30건 검증·수리: get_resume full 뷰,
임포트 프로젝트 날짜 유실, Expected 월 단위 판정, US 대명사 오탐, 라이트 모드
칩 대비(light: 변형), 마크다운 다중 행 이스케이프, CLEAR 혼합 배열 등.
검증 기준선(회귀 감지용): 유닛 **334** · browser **16** · a11y **21** ·
checkmarks **7** · e2e **33**. 프로덕션에 HSTS·COOP 헤더, workers.dev 비활성화 반영됨.
의도적으로 남긴 것(다음에 볼 만한 것)은 `TECHNICAL.md` §14와 memory 참고: 정적 자산
보안 헤더(`public/_headers` 필요), 오류 경로의 구조화 데이터 유실(신규 SSE 이벤트 필요),
incremental cache "dummy"(성능).

## 배포: GitHub → Cloudflare (전체 그림)

**푸시가 곧 배포다.** 별도 배포 명령을 사람이 칠 필요 없다.

```
git push origin main
  └─ Cloudflare Workers Builds (저장소에 연결됨, 트리거: main 브랜치)
       ├─ npm ci            (CF는 npm 10.9.2 사용, 의존성 규칙 참고)
       ├─ 빌드 명령: npm run cf:build
       │    └─ scripts/cf-build.mjs: .env* 4종을 잠시 치우고 OpenNext 빌드 →
       │       산출물에 시크릿이 구워졌는지 스캔(있으면 빌드 실패)
       ├─ 배포 명령: npx wrangler deploy
       └─ 커스텀 도메인 myofferagent.com이 새 버전을 서빙 (대시보드 관리)
```

- 정상 소요 **2~4분**. `wrangler deploy` 로그의 **"No targets deployed"는 정상**이다
  (workers.dev 비활성화 + 커스텀 도메인은 별도 반영). HSTS 등 새 마커로 라이브 확인.
- **런타임 시크릿**: 키와 설정은 Worker 시크릿에만 산다(`npx wrangler secret put <이름>`).
  빌드 환경변수에는 절대 두지 않는다. 바꾸면 재배포 없이 다음 요청부터 적용된다.
  - `AGENT_ACCESS` (closed 기본 · invite · open) · `AGENT_INVITE_CODE` (invite 일 때, 공백 없는 ASCII 12자 이상)
  - `AGENT_BYOK` (빈 값이면 방문자 키 받음 · off 면 거절)
  - `LLM_PROVIDER` (openai 기본 · meta) · `OPENAI_API_KEY` / `META_API_KEY`
  - 선택: `LLM_MODEL_STANDARD` · `LLM_MODEL_FAST` · `LLM_REASONING_EFFORT`
  - **2026-12-01 현재 워커에 걸린 시크릿은 없다.** 하나 있던 `OPENAI_API_KEY` 를 CJ 가 대시보드에서 지웠다(닫혀 있어 쓰이지
    않았고, 어느 계정의 키인지 확인할 수 없었다). `AGENT_ACCESS` · `META_API_KEY` 는 원래 없었다. 운영자 키를 다시 열려면 키와
    `AGENT_ACCESS` 를 둘 다 넣는다. 키 없이 열면 요청이 모델 전에 500 설정 오류로 끝난다. 방문자 키 경로는 이 시크릿을 쓰지
    않는다(삭제 뒤 프로덕션에서 가짜 키 `probe-task.mjs` 15/15).
  - 로컬(`.env.local`)에는 검증용으로 `AGENT_ACCESS=open` 을 둔다. `cf-build.mjs` 가 빌드 동안
    `.env*` 를 치우므로 프로덕션에 구워지지 않는다.
- **바인딩**(`wrangler.toml`): `RATE_LIMITER`(20/60s) · `ASSETS` · `[observability]`(Workers Logs)
  · `workers_dev=false` · `preview_urls=false`.
- **빌드 실패는 프로덕션에 흔적이 없다.** 이전 버전이 조용히 계속 서빙된다.
  푸시했는데 라이브가 안 바뀌면 폴링을 늘리지 말고 **Cloudflare Builds API로 상태·로그를
  직접 조회**한다 (cloudflare MCP, 워커 script `myofferagent`; 계정·식별자는 memory 참고).
- **비상 수동 배포**: `npm run cf:deploy` (로컬 build+deploy). Workers Builds와 **동시에
  쓰면 이중 배포**되니 평상시엔 쓰지 않는다.
- 대시보드 빌드 명령은 반드시 `npm run cf:build` (raw `npx @opennextjs/cloudflare build`
  금지: 시크릿 스캔 게이트가 빠진다).

### 푸시 전 필수 게이트 (순서대로)

```bash
npm run check          # typecheck + vitest 733 + next build (webpack). workerd는 검증 못 함
npm run cf:preview     # 실제 workerd, http://localhost:8787 (다른 터미널에서 유지)
npm run verify:free    # 과금 없는 다섯: browser 21 / a11y 50 / flows 110 / canvas 54 / probe-task 15 (공고 주소를 주면 16)
npm run verify:local   # 하네스 4종: browser 21 / a11y 50 / checkmarks 7 / e2e 33 (.env.local 에 AGENT_ACCESS=open 필요)
                       # checkmarks 는 화면의 completedAgents 가 사라져 다시 써야 함(Phase 2). checkmarks · e2e 는 실과금
# 의존성을 바꿨다면:
npx npm@10.9.2 ci --dry-run    # CF의 npm ci가 받아들이는지 (아래 의존성 규칙)
git push origin main   # 게이트 통과 후 1회
npm run verify:prod    # 배포 후 프로덕션 a11y + e2e (실과금, 최종 1회. AI 가 닫혀 있으면 e2e 는 막힘 1건만 보고 끝)
```

## 절대 규칙

### 비용 (운영자 개인 키, 실제 과금: OpenAI 또는 Meta)
- `e2e.mjs`·`verify-checkmarks.mjs`·`check:models`는 실제 모델을 호출한다.
  **로컬 workerd에서 먼저** 통과시키고, 프로덕션 풀 E2E는 배포 후 최종 1회만.
- 하네스 디버깅은 단일 시나리오로: `node scripts/verify/e2e.mjs <url> analyzer`.
- Job Scout 시나리오는 턴당 유료 웹 검색을 여러 번 태운다. 불필요하게 반복 금지.

### 의존성
- 추가·제거하면 푸시 전에 `npx npm@10.9.2 ci --dry-run`으로 락파일 동기화를 확인한다.
  CF는 npm 10.9.2의 `npm ci`를 쓰는데, 로컬 npm 11의 `uninstall`이 optional 전이
  의존성 항목을 락에서 빼먹어도 로컬은 무증상이다 (실측 2026-07-21: hono 제거가
  이 경로로 배포를 조용히 막았다. 2026-12-01 에는 `install` 도 같은 hono 항목을 지웠다).
- **락파일 통째 재생성 금지.** zod는 락에서 4.3.6 고정인데 `^4.3.6` 최신은 preprocess
  동작이 달라져 스키마 테스트 100건이 깨진다. 재생성이 불가피하면 zod를 4.3.6으로
  되돌리고 전체 테스트를 다시 확인한다.

## 이 환경의 함정 (전부 실측)
- 빌드는 반드시 `--webpack`. Turbopack 산출물은 OpenNext와 비호환 (배포 후 500으로 발현).
- wrangler를 죽여도 **workerd 자식은 살아남아** `.open-next` EPERM을 낸다.
  빌드 전 `Get-Process workerd` 확인, `Stop-Process -Name workerd -Force`로 정리.
- PowerShell 5.1: `&&` 없음, here-string은 큰따옴표에서 깨진다. 큰따옴표 있는
  커밋 메시지는 파일로 쓰고 `git commit -F <file>`.
- `browser.mjs`는 세 번째 인자로 픽스처 디렉터리(`scripts/verify`)가 필요하다.
- App Router는 `hydrateRoot(document)`라 전역 키 핸들러는 `e.target` 검사로 분기
  (stopPropagation으로는 같은 document의 React 리스너를 못 막는다).
- 색 대비 측정은 문자열 파싱이 아니라 1×1 canvas에 칠해 sRGB 픽셀을 읽는다.
- Node 24.13(Windows)에서 fetch 를 쓴 스크립트가 `process.exit()` 하면 libuv 단언
  (`UV_HANDLE_CLOSING`)으로 죽고 종료 코드 127 이 된다. 하네스는 `process.exitCode` 를 쓴다.
- `npx next start` 를 멈춰도 **node 자식이 포트를 잡은 채 옛 빌드를 계속 내준다**(새 빌드 뒤
  CSS · JS 가 404 · text/plain 으로 깨져 보임). `Get-NetTCPConnection -LocalPort <포트>` 로
  주인을 찾아 정리한다.
- Git Bash 에서 node 스크립트에 `/` 로 시작하는 인자를 주면 `C:/Program Files/Git/...` 로 바뀐다.
  `MSYS_NO_PATHCONV=1` 을 앞에 붙인다(2026-11-16 성능 스크립트에서 실측).
- 랜딩의 IntersectionObserver 연출은 `next dev` 에서 CSP `unsafe-eval` 위반으로 하이드레이션이
  안 돼 멈춰 보인다. 화면 확인은 `next build` 뒤 `next start` 나 `cf:preview` 로 한다.

## 이어서 작업할 때 (처음 5분)
1. 위 **현재 상태**의 명령으로 시작점과 라이브 버전을 확인한다.
2. 시스템 이해가 필요하면 `TECHNICAL.md`, 코드 제약·폴더 구조는 `PROJECT.md`.
3. 코드를 고쳤으면 위 **푸시 전 필수 게이트**를 순서대로. 푸시는 통과 후 1회.
4. 문서를 바꾸는 변경이라도 코드와의 정합을 먼저 확인한다 (코드가 옳다).
