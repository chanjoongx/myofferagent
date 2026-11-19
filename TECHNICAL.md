# My Offer Agent, Technical Documentation

Last verified against the code on 2026-07-21. Where this document and the code
disagree, the code wins; update this file in the same commit as the change.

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

My Offer Agent is a conversational career assistant for Korean students targeting
US jobs. Six agents built on the OpenAI Agents SDK share one canonical resume
document and hand off to each other inside a single chat.

### Key capabilities

- Conversational resume building; every user answer is persisted through patch tools
- 100-point ATS scoring: 65 points deterministic in code, 35 points model-judged
- Live job search through the SDK's hosted web search tool, date-grounded per turn,
  with visa sponsorship and posting freshness (`postedDate`) flagged
- Resume-to-posting match analysis and grounded cover letter drafting
- Export as PDF (browser print engine), DOCX, Markdown, and JSON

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
       ├─ decideAccess(body)        visitor's own key, else the AGENT_ACCESS gate (400 KEY_INVALID / 503 AGENT_CLOSED / 403 INVITE_REQUIRED)
       ├─ getLlmConfig()            per request: the visitor's OpenAI key, or the operator's provider and key
       ├─ message validation       max 50 messages, 12k chars each
       ├─ coerceResume()            client-held resumeDoc -> canonical document
       ├─ routeIntent()             first-turn regex pre-routing, else keep active agent
       └─ getRunner(llm).run(agent, items, { stream, maxTurns: 20, signal, previousResponseId? })
            (operator Runners are cached per configuration; a visitor-key Runner is built per request and dropped)
            └─ SSE events: agent | tool_start | tool_end | delta | resume | done | error
```

### Request lifecycle

1. The client sends the visible history (capped at 50 messages client-side too), the
   canonical `resumeDoc`, optional `resumeText` (freshly extracted from a PDF), the
   `lastResponseId` of the previous turn, and the active agent name.
2. The server never stores anything. It reconstructs execution context per request:
   `createContext({ resume, locale, signal, llm })`.
3. If `lastResponseId` is present, only the newest user message is sent to the model;
   prior context lives server-side at the model provider under that response chain
   (OpenAI, or Meta's OpenAI-compatible Responses API). Otherwise the
   full role-preserving history is sent.
4. `resumeText` is wrapped with `fence('RESUME_TEXT', ...)` before joining the prompt.
5. The run streams. Client aborts (stop button, tab close) propagate through an
   `AbortController` into the SDK run and into every tool's own OpenAI call.
6. `done` carries the final payload: output text, active agent, `completedAgents`
   (only agents that ran non-read-only tools), all structured data emitted by tools,
   the patched `resumeDoc` if it changed, and the new `lastResponseId`.

### Handoff graph

```
Triage ──> { Resume Builder, Resume Analyzer, Job Scout, Match Strategy, Application Writer }
Resume Builder  <──> Resume Analyzer ──> { Job Scout, Match Strategy }
Job Scout <──> Match Strategy ──> Application Writer
```

Triage reaches Match Strategy and Application Writer directly because first-turn
messages really do arrive with a pasted posting ("how well do I fit this?") or a
cover-letter ask; both agents collect their own missing prerequisites and can hand
back. Reverse edges exist everywhere a real user flow needs to go back (for example
Application Writer back to Job Scout). Cycles are fine; `maxTurns: 20` bounds any loop.

---

## 3. Tech Stack

| Layer | Technology | Notes |
|:------|:-----------|:------|
| Framework | Next.js 16.2 App Router | webpack build only; Turbopack chunks break OpenNext |
| UI | React 19.2 + React Compiler | `babel-plugin-react-compiler` |
| Language | TypeScript 5, strict | |
| Styling | Tailwind CSS v4 | CSS-first `@theme`, oklch color tokens |
| Agents | `@openai/agents` 0.6 | streaming runs, handoffs, hosted web search |
| Validation | Zod v4 | tool parameters and the canonical resume schema |
| PDF parsing | `pdfjs-dist` 5.x | bundled locally, browser-only dynamic import |
| DOCX | `docx` 9.x | dynamic import, only loaded on DOCX export |
| Markdown render | `react-markdown` + `remark-gfm` | raw HTML stays escaped, images never rendered |
| Hosting | Cloudflare Workers | `@opennextjs/cloudflare` 1.20 + wrangler 4 |
| Tests | vitest (377 unit tests) + 4 Playwright/live harnesses | see [Verification](#12-verification) |

Model provider (`src/lib/agents/llm-config.ts`, read from the environment on every
request). Both providers speak the OpenAI API, so only the base URL, key, and model names
change. `runner.ts` builds one Agents SDK `Runner` per configuration
(`OpenAIProvider` with that base URL, Responses API, tracing off), and the tools'
direct Chat Completions calls (`openai-client.ts`) get the same configuration through
the run context (`ctx.llm`). A visitor's own key always means OpenAI (see
[Visitor keys](#visitor-keys-byok)).
Agent definitions carry no `model`. The SDK prefers an agent's own model over the
Runner's (`selectModel` in agents-core), so a model written into a definition would be
fixed when the module loads; `definitions.test.ts` guards this.

| `LLM_PROVIDER` | Base URL | Key | `standard` | `fast` | Reasoning effort |
|:---------------|:---------|:----|:-----------|:-------|:-----------------|
| `openai` (default) | `https://api.openai.com/v1` | `OPENAI_API_KEY` | `gpt-5.5` | `gpt-5.4-mini` | provider default |
| `meta` | `https://api.meta.ai/v1` | `META_API_KEY` | `muse-spark-1.3` | `muse-spark-1.3` | agent loop `low`, tool calls `minimal` |

`standard` serves agent reasoning, ATS judging, resume import, and bullet rewriting;
`fast` is unused and kept as a cost lever. Overrides: `LLM_MODEL_STANDARD`,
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

Per-agent notes:

| Agent | Tools | Notable rules |
|:------|:------|:--------------|
| Triage | none | routes only; pasted-posting fit questions go to Match Strategy, cover-letter asks to Application Writer |
| Resume Builder | patch tools + `improve_bullets` | save first, improve second; never invent numbers |
| Resume Analyzer | `get_resume`, `import_resume_text`, `analyze_ats` | import replaces the document, confirm when one exists; pasted-posting fit questions hand off to Match Strategy |
| Job Scout | `webSearchTool()`, `get_resume`, `report_jobs` | prompt limit 3 searches (code breaker at 8); reads the resume first to shape queries; always constrain to early career; prefer postings ≤30 days old, treat past-cycle postings as closed, report `postedDate` only as literally seen; flag sponsorship |
| Match Strategy | `get_resume`, `report_match` | refuses to analyze without concrete posting details |
| Application Writer | `get_resume` | 250-400 word cover letter grounded in the resume |

### 4.2 Routing (`src/lib/agents/routing.ts`, `intent.ts`)

Principle: **pre-route on the first turn only; never force a switch mid-conversation.**

- Continuing session (`lastResponseId` present): keep the client-reported active agent.
  Mid-conversation switching is the model's job via handoffs.
- Manual sidebar switch: respected (the client clears `lastResponseId` first).
- New conversation: `detectIntent()` regex, ko/en, ordered cover_letter > search >
  analyze > build. Misses fall through to Triage (one cheap extra hop). The search
  pattern is deliberately narrow because a false positive lands in Job Scout, which
  performs paid web searches; the asymmetry (paid false positive vs one extra hop)
  is pinned by unit tests in `routing.test.ts`.

Why mid-conversation forced switching was removed: chained conversations replay prior
tool-call records server-side. If a different agent resumes the same chain and the model
re-calls a tool the new agent does not own, the SDK aborts the run with
`Tool ... not found in agent ...` (ModelBehaviorError). Not switching the chain owner
avoids the entire class.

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
  apiKey?: string;         // visitor's own OpenAI key (BYOK); never stored or logged
  inviteCode?: string;     // invite mode only
}
```

Response: `text/event-stream`. Every frame is `data: <JSON>\n\n` with one of:

| Event | Payload | Meaning |
|:------|:--------|:--------|
| `agent` | `{ name }` | active agent changed (includes handoffs) |
| `tool_start` / `tool_end` | `{ tool }` | tool execution progress |
| `delta` | `{ text }` | streamed answer text |
| `resume` | `{ doc }` | resume changes, sent separately **before** `error` so edits survive failures |
| `structured` | `{ data: StructuredData[] }` | cards made by tools (ATS, jobs, match), sent only **before** `error`, so a paid `analyze_ats` result survives a failed final turn |
| `done` | `{ payload: AgentResponse }` | terminal success |
| `error` | `{ message }` | terminal failure (also used for pre-stream 4xx/5xx bodies) |

`AgentResponse.structuredData` is an array because one run can emit several artifacts
(job results and a match analysis in the same run after a handoff).

`AgentResponse.usage` (`RunUsage`) is what the run consumed: model requests, input tokens
(and how many came from the provider's cache), output tokens (and how many were
reasoning), and hosted web search calls. It adds the Agents SDK's own count
(`streamed.state.usage`, Responses API) to the tools' direct Chat Completions calls,
which the SDK never sees (`analyze_ats`, `import_resume_text`, `improve_bullets` pass
`ctx.toolUsage` to `callJson`). Schema-repair retries and replies that ended without a
body are counted, because they are billed. See `src/lib/agents/usage.ts`.

`apiKey` and `inviteCode` travel in the body, not in headers, because Workers Logs
records request header values. See the access gate below.

### `GET /api/agent`

Returns `{ "access": "closed" | "invite" | "open", "byok": true | false }` with
`Cache-Control: no-store`.
It makes no model call. The landing badge and the chat input read it.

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

The gate runs after the rate limiter and the body-size cap and before message
validation, so a refused request never reaches a model. The client turns each code into
a localized notice; resume editing and export keep working because they never call the
API. Changing a secret takes effect on the next request, with no redeploy.

### Visitor keys (BYOK)

The source is public, so visitors may run the agents on their own OpenAI key.
`AGENT_BYOK=off` turns this off (`403 BYOK_DISABLED`); any other value, or none, leaves
it on.

- The key must match `^sk-[A-Za-z0-9_-]{20,300}$` (`400 KEY_INVALID` otherwise). The
  browser checks the same shape before storing it.
- The browser keeps it in `sessionStorage` (`moa-openai-key`), so it is gone when the
  tab closes. The chat sends it in the body of a request only after `GET /api/agent`
  has reported `byok: true`; if that lookup failed or BYOK is off, the stored key stays
  in the tab and nothing is billed to it. It never goes in a header, because Workers
  Logs records header values.
- `getLlmConfig(env, apiKey)` builds a per-request configuration: provider OpenAI, the
  OpenAI default models, and the `LLM_MODEL_*` / `LLM_REASONING_EFFORT` overrides only
  when the operator's own provider is OpenAI too (Meta model names would not exist on
  an OpenAI key). The Runner built from it is not cached, so the key lives only as long
  as the request.
- Provider errors on a visitor key become `error` codes the UI explains
  (`provider-errors.ts`): `KEY_REJECTED` (401 or an invalid key; the app forgets the
  key), `KEY_QUOTA` (`insufficient_quota`), `KEY_NO_MODEL` (the key's project cannot
  use the model).
- Logs go through `redactSecrets` (`src/lib/redact.ts`), which masks anything shaped
  like `sk-...` or `Bearer ...`. The start-of-run log records only `key=user|operator`.
- OpenAI bills the visitor's key for every call in the run, hosted web searches
  included. The response chain (`lastResponseId`) lives in the key owner's OpenAI
  project, so the app drops it when the key or invite code changes and sends the
  visible history instead. The remove-key button is disabled while a reply streams,
  because the closing `done` event would otherwise restore the removed key's chain.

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

A forced stop (search breaker or deadline) resolves via the normal `done` path and
appends a short "stopped early" notice to the output so the truncation is not silent.

---

## 6. Tool System

All tools live in `src/lib/agents/tools/` behind `import 'server-only'`. Tools receive
the shared `AppContext` (canonical resume, locale, abort signal, `emitted` slots) and
return compact JSON snapshots, never the whole document.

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

The model part runs as an **isolated** sub-call: the resume plain text is fenced
(`fence('RESUME', toPlainText(doc), { maxLength: 60_000 })`) and scored outside the
agent conversation. A hostile resume can therefore at most skew its own 35 model-judged
points; it cannot steer the agent's tools or conversation. That isolation is why the
tool structure stays this way even though inlining would save a round trip.
`combineScores()` sums the six sections, so `overallScore` is always the literal sum.

### `report_jobs` / `report_match`

Structured reporting is explicit: tools write to `ctx.emitted`, the route serializes
`ctx.emitted` into `done.structuredData`, and the client renders cards from it. There
is no output-string sniffing. `report_jobs` validates every URL with `isSafeUrl()`
(absolute http/https only) and counts no-sponsorship postings so the agent must
mention them. Each job also carries `postedDate`, a free-form string holding the
posting date or age exactly as the search source showed it ("2026-07-15", "3 weeks
ago") — free-form because forcing a date format makes the model fabricate one; empty
means unverified and the card shows nothing.

### `web_search`

The SDK's hosted tool. Costs real money per call. Bounded by prompt (3) and by the
route-level circuit breaker (8 per request, then the run is aborted and the user gets
the standard error; resume changes still round-trip via the `resume` event). Hosted
calls execute inside the model's response, so the breaker cannot undo a burst within
one response; its job is to stop search loops that span turns.

### Shared client (`openai-client.ts`)

`callText` / `callJson`: 45s timeout per attempt (`AbortSignal.any` with the caller's
signal), up to 2 retries on 429/5xx honoring `Retry-After` with jitter, allowlisted
parameter self-repair (`temperature`, `max_completion_tokens`, `response_format`,
`reasoning_effort` only), and one schema-repair retry where the Zod issues are appended
to the prompt.

The endpoint (`${baseURL}/chat/completions`) and key come from the request's
`LlmConfig`, which the tools pass as `ctx.llm`. A call without one throws instead of
reading the environment, so a tool that lost its run context can never bill the
operator's key during a visitor's request. When the provider sets a raw reasoning effort (Meta: `minimal`) it is sent
as `reasoning_effort`. An empty reply that ended on `finish_reason: "length"` throws
at once instead of retrying, because the same budget would fail the same way.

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
  parens/spaces cannot break the link syntax), `print-html.ts` (every value HTML-escaped,
  `javascript:` hrefs dropped, single-column ATS-safe layout, browser-print to PDF),
  `docx.ts` (tab-stop date alignment, explicit US Letter sizing).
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
  the same. The PDF comes from the browser's print dialog and carries no AI metadata:
  Chromium writes only `<title>` into the PDF (checked 2026-11-19 with `page.pdf()`;
  `description`, `keywords`, `author`, `generator` and `subject` meta tags were dropped).
- **Store** (`store.ts`): module-level external store consumed via
  `useSyncExternalStore` (separate server/client snapshots, no hydration mismatch),
  debounced 400ms localStorage writes, **cross-tab sync** via the `storage` event
  (last writer wins, both tabs converge), and a `pagehide` flush so closing the tab
  inside the debounce window does not lose the last edit.

---

## 8. Frontend Architecture

### ChatInterface

- SSE consumed by `agent-client.ts` (manual fetch parsing; frames can split across
  chunks; a stream that ends without `done`/`error` surfaces as `STREAM_TRUNCATED`).
- Streaming deltas buffer in a ref and flush once per animation frame; the streaming
  bubble is addressed **by id**, not by array position (handoffs insert system
  messages mid-stream).
- Send history is capped at 50 messages to mirror the server and avoid the 1 MB body
  limit in long sessions.
- Enter-to-send is IME-aware: `isComposing` / `keyCode 229` events are ignored so the
  Enter that commits Korean composition does not fire the message.
- Retry replays the exact previous send (text, attached resume text, file name) after
  slicing off the failed exchange.
- Stop aborts the fetch; the server's `ReadableStream.cancel` aborts the run and the
  tools' OpenAI calls. Stop and stream errors clear `lastResponseId` (see 4.3).
- On mount it reads `GET /api/agent`. Unless the operator's key is open to this visitor
  (open mode, or invite mode with a stored code) or a visitor key is stored, the
  textarea and the send and attach buttons are disabled and `AccessNotice` explains
  why. With BYOK on it shows a key field (a password input, with links to OpenAI's key
  page and to this repository); invite mode adds an invite-code field. A stored key
  shows as a masked line above the input (`sk-proj…abcd`) with a remove button. The
  invite code is kept in localStorage (`moa-invite-code`) and cleared when the server
  rejects it; a rejected key is cleared the same way.
- One line under the input tells the visitor they are chatting with AI agents
  (`chat.aiNotice`, linked to the textarea by `aria-describedby`). It shows from the
  first visit, whether or not AI is unlocked.
- A finished reply shows its usage under the bubble (`Tokens 11k in (4k cached) · 900 out
  · 2 web searches`; exact numbers in the `title`). When a run fails after a tool
  produced a card, the `structured` event keeps the card above the error message.
- The resume panel opens with a rule check: `scoreRules` from `lib/resume/ats.ts`, the
  same function `analyze_ats` uses for its 65 rule points, run in the browser on every
  edit. It needs no model and no key, so it works while the operator key is closed.
  The per-section issue texts exist only in Korean, so the panel shows scores only.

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
| Agent replies (cover letters are replies too) | "AI-generated" in the bubble footer | `data-ai-generated="true"` and IPTC `trainedAlgorithmicMedia` on the bubble |
| Job and match cards | "AI-generated" badge | same, on the card wrapper |
| ATS card (65 rule points + 35 model points) | "AI-assisted" badge | `compositeWithTrainedAlgorithmicMedia` on the card wrapper |
| Resume fields the agent wrote | "AI" chip on the entry, basics block, target role or skills heading | `compositeWithTrainedAlgorithmicMedia` on each marked input |
| Exports | | JSON, Markdown, DOCX metadata (section 7); none in PDF |

The welcome message and system notices are fixed text and carry no mark. Copying a reply
to the clipboard copies the text only, with no label.

### Accessibility

- The mobile resume panel is a true modal (`useModalOverlay`): dialog semantics, focus
  trap, Escape to close (unless typing in a field), focus return, scroll lock. On
  desktop it is a plain column and none of that applies.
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
  remount and the landing keeps its scroll position. The chat still resets and greets
  again in the new language; the resume is untouched.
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
importable by unit tests; `runner.ts` and `openai-client.ts`, which use the key, are
server-only.)

Visitor keys are the one key that arrives from outside: per request, in the body, never
stored. See [Visitor keys](#visitor-keys-byok).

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
- `language` allowlisted; unknown agent names fall back to Triage via `Object.hasOwn`
  lookup (prototype names like `__proto__` cannot resolve to agents)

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
  fabrication check), so a fabricated metric cannot reach a paste-ready suggestion

### Output safety

- Print HTML escapes every value and drops non-http(s)/mailto hrefs; the print iframe
  runs sandboxed without `allow-scripts`
- Chat markdown never renders images and validates link URLs

### Response headers (`next.config.ts`, applied to every worker-served route)

- CSP: `default-src 'self'`; scripts self + inline + Cloudflare Analytics, styles
  self + inline (Next bootstrap); images self/data/blob only; connect limited to
  self + Cloudflare Analytics;
  `frame-ancestors 'none'`; `object-src 'none'`; `base-uri`/`form-action 'self'`.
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
  `[usage] session=… outcome=done|aborted|search_limit|timeout|error provider=… model=…
  key=operator|user requests=… agent_requests=… tool_requests=… input=… cached=…
  output=… reasoning=… web_search=… ms=…`. Summing the `key=operator` lines gives the
  operator's cost per session once prices are applied. The line holds counts and
  configuration only, never message text, resume content, keys or invite codes.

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
| Conversation | provider response chain via `previousResponseId` | server-side at the provider (OpenAI keeps about 30 days); cleared client-side on stop/error/locale switch |
| Invite code | browser localStorage (`moa-invite-code`) | only in invite mode; cleared when the server rejects it |
| Visitor API key | browser sessionStorage (`moa-openai-key`) | only with BYOK; gone when the tab closes; the server uses it for one request and keeps nothing |
| Agent-written field paths | browser localStorage (`moa.resume.ai.v1`) | provenance for AI marks and export metadata (section 7); cleared with the resume |
| Preferences | localStorage (`theme`); language is the URL (`/ko`) | read pre-paint by the inline script |

The server reconstructs everything per request from the body. This is what lets the
worker scale to zero and deploy with no migrations.

---

## 12. Verification

Baseline (unit, browser and a11y counts as of 2026-11-19; the two model-calling
harnesses as of 2026-07-21):

| Layer | Command | Count |
|:------|:--------|:------|
| Types + unit + build | `npm run check` | 415 vitest tests |
| Real browser vs workerd | `node scripts/verify/browser.mjs <url> scripts/verify` | 16 checks (pdfjs origin, CSP, PDF round-trip, panel edit persistence, multi-tab sync, IME guard) |
| Accessibility | `node scripts/verify/verify-a11y.mjs <url>` | 21 checks |
| Sidebar completion truthfulness | `node scripts/verify/verify-checkmarks.mjs <url>` | 7 checks, calls the real model |
| Agent E2E | `node scripts/verify/e2e.mjs <url> all` | 33 checks across 5 scenarios, calls the real model |

`verify:local` runs all four against `cf:preview`; `verify:prod` runs the a11y and e2e
passes against production. The model-calling harnesses bill the real provider key: run
the full production e2e once per release, and iterate on single scenarios
(`node scripts/verify/e2e.mjs <url> analyzer`) while debugging.

The two model-calling harnesses first read `GET /api/agent` (`scripts/verify/access.mjs`).
When AI is closed, or in invite mode without `AGENT_INVITE_CODE` in the harness's own
environment, they record one free check (the POST is refused with the expected code)
and skip their scenarios. In invite mode with the code set they send it as the body's
`inviteCode`. With `AGENT_TEST_API_KEY` set they run on that OpenAI key (BYOK) in any
mode, and that key is billed. Local runs need `AGENT_ACCESS=open` in `.env.local`,
which `wrangler dev` reads.

The harnesses set `process.exitCode` and never call `process.exit()` after a fetch: on
Node 24.13 under Windows that aborts with a libuv assertion
(`UV_HANDLE_CLOSING`, exit code 127), which breaks the `&&` chain in `verify:local`.

Known nuance: a tool that fails through its `errorFunction` still streams as a normal
`tool_output` item, so its agent earns a sidebar checkmark despite doing nothing. The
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
- **Job links are checked for http/https only.** A page found by web search could try
  prompt injection to make Job Scout put the visitor's contact details into a listing
  URL. Accepting only the run's `url_citation` addresses in `report_jobs` would close
  it.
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
  board integration.
- The site is intentionally `noindex` (robots disallow all but LinkedInBot) while it
  remains a portfolio deployment; `sitemap.ts` exists for when indexing opens.
- **PDF exports carry no AI metadata.** The browser's print engine keeps only
  `<title>`. Writing XMP or an Info dictionary would need a PDF library (for example
  pdf-lib) and a generated PDF instead of the print dialog.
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
- Job board API integrations alongside web search
- Additional locales
