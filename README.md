<div align="center">

<img src="https://raw.githubusercontent.com/chanjoongx/myofferagent/main/public/brand/logo.svg" alt="My Offer Agent logo" width="90" height="90" />

<br />
<br />

# My Offer Agent

**AI career agent for the US job hunt.** Guided actions and six specialized agents cover
resume building, ATS analysis, job search, posting match, and cover letters in one workspace.

Built for the **2026 Global PBL 1st Hackathon** in Irvine, CA · Live at [myofferagent.com](https://myofferagent.com)

Solo project · 6 AI agents

<a href="https://myofferagent.com">Website</a> · <a href="#getting-started">Getting Started</a>

<br />

![Next.js](https://img.shields.io/badge/Next.js_16-000000?style=flat-square&logo=next.js&logoColor=white)
![React](https://img.shields.io/badge/React_19-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI_Agents_SDK-412991?style=flat-square&logo=openai&logoColor=white)
![Claude](https://img.shields.io/badge/Built_with_Claude-D97706?style=flat-square&logo=anthropic&logoColor=white)
![Cloudflare](https://img.shields.io/badge/Cloudflare_Workers-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-22c55e?style=flat-square)

</div>

<br />

<div align="center">
<img src="https://raw.githubusercontent.com/chanjoongx/myofferagent/main/public/screenshots/home.png" alt="Landing page of My Offer Agent" width="960" />
</div>

<br />

## About

Job seekers juggle separate tools for resumes, job boards, ATS checks, and cover letters.
My Offer Agent puts those steps into one workspace built around a single resume document.

The common steps are buttons and short forms: import a resume PDF, run the 100-point ATS
check, paste a job posting or its link, match the resume to that posting, rewrite or draft
bullets, and write a cover letter. Most of these run on a fixed server path with one or two
model calls and come back as a card. A suggested bullet goes into the resume only when you
press Apply. Job search hands the request to the Job Scout agent. Anything else goes to
chat, where six agents built on the
[OpenAI Agents SDK](https://github.com/openai/openai-agents-js) each own one domain and
hand off to the next when the conversation calls for it.

The resume is laid out as a one-page Jake's Resume (Jake Gutierrez, MIT license), a LaTeX
template common among US CS applicants. You can download the `.tex`, open it in
Overleaf, or print a PDF from the in-app preview, which uses the same fonts and
dimensions as the compiled LaTeX.

> **Live site status (December 2026):** on myofferagent.com the app runs on your own API
> key from OpenAI, Anthropic (Claude) or Google (Gemini). Paste it into the app and it
> shows which company the key belongs to and what it can run. An OpenAI key runs
> everything. A Claude or Gemini key runs the six guided actions (import, ATS check,
> match, bullet rewrites, bullet drafts and cover letters); chat and job search rely on
> the OpenAI agent loop and its hosted web search, so they stay locked with those keys.
> The key stays in that browser tab and leaves it only with your requests, which go to
> the company that issued the key along with the resume and posting text they carry. The
> server neither stores nor logs it, and the key's owner pays for every call, OpenAI web
> searches included. The operator's own key is switched off until there is a plan for
> who pays. The landing page, the resume editor and all exports work without a key, and
> you can also run the project locally ([Getting Started](#getting-started)).

<br />

<div align="center">
<img src="https://raw.githubusercontent.com/chanjoongx/myofferagent/main/public/screenshots/chat_interface.png" alt="Chat interface with the agent sidebar and resume panel" width="960" />
</div>

<br />

## Demo

### Conversation and agent handoff

<div align="center">
<img src="https://raw.githubusercontent.com/chanjoongx/myofferagent/main/public/screenshots/chat_demo.png" alt="Chat demo: greeting, capabilities, and automatic handoff to Job Scout" width="960" />
</div>

> The Triage agent greets users, explains what the service can do, and hands off to the
> right specialist (here, Job Scout) as soon as it detects intent.

<br />

### ATS resume analysis

<div align="center">
<img src="https://raw.githubusercontent.com/chanjoongx/myofferagent/main/public/screenshots/resume_demo.png" alt="Resume demo: PDF upload, ATS scoring, and detailed feedback" width="960" />
</div>

> Upload a PDF resume and get a 100-point ATS compatibility score. 65 points are computed
> deterministically in code (format, structure, achievements, readability), 35 by the model
> (keywords, grammar), so the same resume gets the same score twice. The 65 rule points
> also show live in the resume panel as you edit, with no model call and no API key.

<br />

### Job search and match strategy

<div align="center">
<img src="https://raw.githubusercontent.com/chanjoongx/myofferagent/main/public/screenshots/job_demo_blurred.png" alt="Job demo: live web search results and a personalized match analysis" width="960" />
</div>

> Job Scout searches the live web, reports postings as cards (with visa sponsorship
> flagged), and Match Strategy compares your resume against the posting you pick.

These screenshots predate the guided workspace (November 2026) and show the earlier chat screen.

<br />

## Architecture

<div align="center">
<img src="https://raw.githubusercontent.com/chanjoongx/myofferagent/main/public/brand/architecture.svg" alt="Agent architecture diagram" width="960" />
</div>

<br />

The diagram shows the chat path. Every `POST /api/agent` first passes the same gates: rate
limit, JSON only, a 1 MB body cap, and the access check. Then the request takes one of two
paths.

- **Guided action** (a typed `task` in the body). There is no routing. Six of the seven
  kinds run in `src/lib/agents/pipelines/` with one or two direct model calls each. The
  seventh, `job_search`, turns the search form into a message and starts Job Scout.
- **Chat message.** First-turn routing picks an agent, and the agent loop runs with
  handoffs between the six agents.

Both paths stream the same server-sent events and put their results on the same cards.
See [TECHNICAL.md §2](TECHNICAL.md#2-architecture) for the request lifecycle.

## Agents

| Agent | Description |
|:------|:------------|
| **Triage** | Reads intent and routes to the right specialist. Has no tools of its own |
| **Resume Builder** | Builds a resume conversationally; every answer is saved to the canonical document through patch tools |
| **Resume Analyzer** | Imports raw resume text and produces the 100-point ATS score |
| **Job Scout** | Live web search for postings, grounded in today's date; reports structured job cards with sponsorship status and the posting date as seen at the source |
| **Match Strategy** | Scores resume-to-posting fit: keyword gap, met and unmet skills, concrete edit suggestions. Reads the posting from a link when given one |
| **Application Writer** | Writes a 250~400 word cover letter grounded only in what the resume actually says. Reads the posting from a link when given one |

Every agent except Triage can put two to six quick-answer buttons above the input
(`offer_choices`) when a question has a short list of answers. The guided actions do not go
through these agents, except job search, which starts at Job Scout.

<br />

## Key Features

**Guided actions**
- Seven actions go to the server as a typed `task`: import resume, ATS check, job search, match, cover letter, improve bullets, draft bullets. Six skip the agent loop and run one or two model calls on a fixed path; job search starts Job Scout
- Inputs are trimmed to fixed lengths instead of rejected. Problems the user can fix (no resume yet, a posting that cannot be read, a blocked site) come back as error codes, and the screen offers the next step for each
- Match percentages are recomputed in code from the met and unmet lists, and suggested edits that add numbers the resume does not contain are reverted
- The next-step chips under each card come from pure rules over the last card and the resume, with no model call
- Cover letters stream as they are written, with a short (150~220 words) or standard (250~400) length and a warning when the letter cites a number found in neither the resume nor the posting

**Job postings**
- Reads a posting from its link: Greenhouse, Lever and Ashby through their public APIs, other pages through JobPosting JSON-LD or the page text. Pasted text works for any site
- LinkedIn, Indeed and Glassdoor links are not fetched, because their terms forbid automated collection; the screen asks for the posting text instead
- Posting age is computed in code from the date the source gives (fresh up to 30 days, then aging, stale, or expired)
- Before job search cards are shown, the server checks up to 10 links against the Greenhouse, Lever and Ashby board APIs and drops a posting the board no longer lists or whose stated deadline has passed. Links on other sites are marked unverified and never opened by the server
- The server only opens a posting link the user supplied. An agent cannot fetch an address of its own choosing, which keeps a planted instruction from sending resume content out in a URL
- A job card's fit and cover letter buttons run at once only when the board API confirmed the link. Any other link opens the posting form with the address filled in, so you see it before the server opens it

**Agent system**
- 6-agent pipeline with automatic handoff (OpenAI Agents SDK), SSE streaming from the first token
- First-turn regex pre-routing skips one LLM round trip when intent is unambiguous; the routing logic is unit-tested against known false positives
- Conversation continuity via OpenAI response chaining; the resume document itself is client-held, so the server stays stateless

**Resume**
- PDF text extraction runs entirely in the browser (pdfjs); the file never leaves the device, only extracted text is sent
- One canonical resume document (zod schema) shared by the agents, the pipelines, the ATS scorer, the live editor, and every exporter; limits clamp instead of reject, so partial data survives
- Server edits merge 3-way with whatever you typed in the editor while the answer was streaming
- Suggested bullets apply to the exact bullet they target, and only if that line still reads as it did when the suggestion arrived
- One-page Jake's Resume as LaTeX: the `.tex` targets pdfLaTeX, and switches to XeLaTeX (with `kotex` for Korean, Chinese or Japanese) when the resume has letters pdfLaTeX cannot set; every value is escaped, so typed text never becomes a TeX command
- Open in Overleaf posts the `.tex` to a new Overleaf project in a new tab, only when you click it
- The in-app preview and PDF use an HTML copy of the same layout with the same Latin Modern fonts. On 19 test resumes at two densities in Chromium (2026-11-30), its line breaks and page counts matched LaTeX compiled with tectonic (XeTeX). A pdfLaTeX compile, Safari and Firefox have not been checked yet
- Export as PDF (browser print of that copy), `.tex`, DOCX, Markdown, or JSON
- Fields the agent wrote carry an "AI" mark in the editor, and DOCX, Markdown and JSON exports record it as metadata (IPTC digital source type); a marked `.tex` writes it into the PDF info of whatever compiles it

**Transparency**
- A line under the input says you are talking to AI agents before you send anything; replies and the job, match, bullet and cover letter cards say "AI-generated" and the ATS card says "AI-assisted", with `data-ai-generated` and IPTC `digitalSourceType` attributes for machines
- Each reply shows the tokens it used (input, cached, output) and its web search count; the server logs the same numbers as one line per run, without message or resume content

**Security**
- Edge rate limiting with Cloudflare's native rate limiting binding (20 requests/min per IP, shared across isolates and counted per Cloudflare location)
- Prompt injection defenses: untrusted text (resume, posting, notes) is fenced with marker folding, ATS scoring runs in an isolated model call, and a code-level check rejects rewritten bullets that invent numbers
- Posting fetches go through one guard: https on the default port, no IP literals or internal names, redirects followed by hand and checked again on every hop, 8 seconds and 1.5 MB per page, no cookies
- JSON-only POSTs (415 otherwise), and request caps enforced while reading: 1 MB body, 50 messages (48k chars in aggregate), 12k per message, 60k of resume text, 20k of posting text, 20 agent turns, 8 paid web searches, and a 5-minute run deadline
- Strict CSP with no external script or connect origins besides Cloudflare Analytics and no outside form target besides Overleaf, plus HSTS and Cross-Origin-Opener-Policy; markdown images are never rendered (blocks zero-click data exfiltration)

**Landing**
- The hero card is drawn in code rather than filmed. A blank resume fills in line by line, gets an ATS score and turns into an offer letter, then starts over. It pauses off screen and in background tabs and holds still under reduced motion
- Video loops play only while visible and never under reduced motion; phones get smaller files or stills

**Interface**
- A four-step rail (resume, ATS check, jobs, application) whose progress comes from the resume and the cards already shown, a launcher when the conversation is empty, and one timeline for replies, action progress and cards
- The resume sits in a canvas beside the timeline on desktop and opens full screen on phones
- English at `/`, Korean at `/ko`, each rendered on the server in its own language. Switching language keeps your resume
- Dark / light / system theme settled before first paint (no flash)
- On phones the resume canvas and the rail drawer are real modals: focus trap, Escape, focus return, scroll lock
- IME-aware input: the Enter that commits Korean composition does not send the message

<br />

## Tech Stack

| Layer | Technology |
|:------|:-----------|
| Framework | Next.js 16 (App Router, webpack build) + React 19 with React Compiler |
| Agent SDK | @openai/agents 0.6 (TypeScript) |
| LLM | OpenAI gpt-5.5 by default (gpt-5.4-mini kept as a cost lever). `LLM_PROVIDER=meta` switches agents and tools to Meta's OpenAI-compatible API (muse-spark-1.3). Visitors' own keys can also be Anthropic (claude-opus-5-5) or Google (gemini-4-hydrogen through its OpenAI-compatible endpoint) for the guided actions |
| Anthropic SDK | @anthropic-ai/sdk 1.x, used only for visitors' Anthropic keys |
| Styling | Tailwind CSS v4 (CSS-first `@theme`, oklch palette) |
| Validation | Zod v4 |
| PDF parsing | pdfjs-dist 5.x, bundled locally and lazy-loaded in the browser (the CSP blocks CDNs) |
| Deployment | Cloudflare Workers via @opennextjs/cloudflare + Workers Builds |
| Landing media | Hero animated in code (CSS 3D, container-query type). Stills from Meta Muse Image and 5-second loops from Runway (Kling 4), encoded with ffmpeg ([`scripts/media/README.md`](scripts/media/README.md)) |

<br />

## Verification

`npm run check` runs typecheck, 733 unit tests, and the production build. The guided
actions, the pipelines and the posting reader are covered there with a fake model and fake
fetches; they have not yet been run against a real model. Because none of that exercises
the real Workers runtime, `scripts/verify/` adds harnesses that run against a real
browser and a real workerd:

| Harness | What it proves |
|:--------|:---------------|
| `browser.mjs` | pdfjs loads from our origin (no CDN), CSP holds, a printed PDF round-trips through our parser (the fixture still comes from the earlier print layout), panel edits persist, multi-tab sync, IME Enter guard |
| `verify-a11y.mjs` | Pinch zoom allowed, theme and language settle before first paint, placeholder contrast is at least 4.5:1, the mobile panel behaves as a true modal |
| `verify-checkmarks.mjs` | Written for the old sidebar: completion checks appear only for agents that actually did work. Needs a rewrite for the workspace |
| `e2e.mjs` | Full agent scenarios over live SSE: routing, tool calls, resume round-trip, English locale, prompt injection resistance. No guided action scenarios yet |
| `flows.mjs` | The guided workspace against a mocked stream: launcher, PDF import, ATS card, posting form, match suggestions with apply and undo, cover letter streaming, choices, retry after an error, job cards with unverified links, phone layout, and what a Claude, Gemini or OpenAI key unlocks. The request never leaves the browser, so nothing is billed |
| `canvas.mjs` | The resume canvas against a mocked stream: Latin Modern loads, the one-page meter and font size switch work, clicking the page jumps to its field, `.tex` downloads, the Overleaf form is intercepted and read, the print document is built |
| `probe-task.mjs` | The server side of guided actions with fake OpenAI, Anthropic and Google keys: task parsing, the URL guard, blocked hosts, a real posting link that the server reads but does not hand back because no model answered, and chat or job search refused before any model call for an Anthropic or Google key. The provider rejects each fake key, so nothing is billed |

```bash
npm run verify:free    # the five that never call a model: browser, a11y, flows, canvas, probe
npm run verify:local   # browser, a11y, checkmarks and e2e against a local workerd (cf:preview)
npm run verify:prod    # a11y + e2e against production (calls the real model, costs money)
```

The two model-calling harnesses check `GET /api/agent` first. If AI access is closed they
confirm the API refuses the request and skip their scenarios, so nothing is billed. Set
`AGENT_TEST_API_KEY` to run them on your own OpenAI key instead.

<br />

## Getting Started

### Prerequisites

- Node.js 22+
- An [OpenAI API key](https://platform.openai.com/api-keys), or a Meta API key with `LLM_PROVIDER=meta`

### Setup

```bash
git clone https://github.com/chanjoongx/myofferagent.git
cd myofferagent
npm install
cp .env.example .env.local
```

Add your OpenAI API key to `.env.local`, and open AI access for your own machine:

```
OPENAI_API_KEY=sk-proj-...
AGENT_ACCESS=open
```

`AGENT_ACCESS` is the switch for who may use the server's key, because every call bills
the key owner. It is `closed` unless set, so a fresh deploy never spends money by
accident. `invite` lets through only requests that carry `AGENT_INVITE_CODE` (12+
printable ASCII characters), which users type into the app. Visitors can always bring
their own OpenAI, Anthropic or Google key instead, unless `AGENT_BYOK=off`; Anthropic and
Google keys run the guided actions only. Resume editing and export work in every mode.

### Run

```bash
npm run dev
```

The app will be available at `http://localhost:3000`.

<br />

## Project Structure

```
src/
├── app/
│   ├── page.tsx                  # Landing page
│   ├── agent/page.tsx            # Workspace app shell
│   ├── ko/                       # Korean routes (/ko, /ko/agent) that re-export the pages above
│   ├── api/agent/route.ts        # SSE endpoint: rate limit, access gate, task parsing, input caps, abort propagation
│   └── robots.ts, sitemap.ts     # Crawler policy
├── lib/
│   ├── agents/
│   │   ├── definitions.ts        # 6 agents, per-locale instructions, handoff graph
│   │   ├── routing.ts, intent.ts # First-turn pre-routing for chat (unit-tested)
│   │   ├── pipelines/            # Guided actions without the agent loop: import, ATS, match, cover letter, bullets
│   │   ├── sanitize.ts           # Fencing for untrusted text, linear-time marker folding
│   │   ├── fabrication.ts        # Finds invented numbers in rewrites, matches and letters
│   │   ├── llm-config.ts         # Provider (OpenAI or Meta; visitor keys add Anthropic and Google), base URL, models, reasoning effort
│   │   ├── anthropic-client.ts   # Calls for visitors' Anthropic keys through the official SDK
│   │   ├── provider-errors.ts    # Visitor-key errors: rejected key, no quota, no model access
│   │   ├── runner.ts             # Agents SDK Runner bound to that provider
│   │   ├── model-config.ts       # Active model names
│   │   ├── openai-client.ts      # Timeouts, retries, schema-repair JSON calls, streamed text
│   │   ├── usage.ts              # Tokens and web searches per run (shown per reply, one log line)
│   │   └── tools/                # Resume patch tools, ATS analysis, posting fetch, job/match reporting, choices
│   ├── tasks/                    # Guided action requests: parsing with length limits, error codes
│   ├── postings/                 # Posting reader: URL guard, guarded fetch, Greenhouse/Lever/Ashby, JSON-LD, freshness, link checks
│   ├── session/                  # Workspace session hook, card digest for history, next-step rules, job card actions
│   ├── resume/
│   │   ├── schema.ts             # Canonical resume document (zod, clamp not reject)
│   │   ├── store.ts              # localStorage persistence + cross-tab sync
│   │   ├── ats.ts                # The deterministic 65 points of the ATS score
│   │   ├── locate.ts             # Find, replace and append bullets (shared by server and client)
│   │   ├── provenance.ts         # Which fields the agent wrote
│   │   ├── ai-metadata.ts        # AI metadata for JSON / Markdown / DOCX exports
│   │   ├── export.ts             # PDF / .tex / DOCX / MD / JSON downloads, Open in Overleaf
│   │   └── render/               # latex.ts, overleaf.ts, jake-*.ts + print-jake.ts (HTML twin), markdown.ts, docx.ts
│   ├── rate-limit.ts             # Cloudflare rate limiting binding, in-memory fallback
│   ├── access.ts                 # who runs on which key: visitor key (BYOK), or AGENT_ACCESS
│   ├── key-shape.ts              # which company a visitor key belongs to, from its prefix
│   ├── redact.ts                 # masks key-shaped strings in logs
│   ├── ai-label.ts               # AI labels: data attributes and IPTC source types
│   ├── read-body.ts              # JSON-only check, body read with a byte cap
│   ├── i18n.ts                   # ko/en dictionary (parity-tested)
│   ├── locale-path.ts            # URL to language: English by default, Korean under /ko
│   └── types.ts                  # Shared API and domain types
├── components/
│   ├── landing/                  # Scroll landing: resume-to-offer hero, agents reel, demo window
│   ├── workspace/                # Rail, launcher, timeline, composer, choices, next steps, canvas
│   │   ├── cards/                # ATS, job, match, posting, bullet suggestion and cover letter cards
│   │   ├── forms/                # Resume import, posting, and job search forms
│   │   └── paper/                # The Jake's Resume page drawn in HTML, scaling and page count
│   ├── chat/                     # MessageBubble, AccessNotice
│   ├── resume/                   # ResumePanel, EditableText
│   └── ui/                       # Toast, BrandMark (the logo, same drawing as the favicon), AiBadge
public/fonts/lm/                  # Latin Modern fonts for the resume page, with their licenses
scripts/
├── verify/                       # Real-browser and workerd verification harnesses
└── media/README.md               # Where the landing images and videos came from
```

<br />

## Deploy

Pushing to `main` deploys automatically: Cloudflare **Workers Builds** runs the OpenNext
build and publishes the worker, typically in 2 to 4 minutes. See
[`wrangler.toml`](wrangler.toml) and [`open-next.config.ts`](open-next.config.ts).

```bash
npm run cf:preview     # local workerd preview at http://localhost:8787
npm run cf:deploy      # manual deploy, emergency use only (bypasses Workers Builds)
```

Runtime settings live in the worker's encrypted variables
(`npx wrangler secret put <NAME>`), never in the build environment:

| Name | Value |
|:-----|:------|
| `AGENT_ACCESS` | `closed` (default), `invite`, or `open` |
| `AGENT_INVITE_CODE` | invite code, 12+ printable ASCII characters without spaces, used only with `invite` |
| `AGENT_BYOK` | `off` refuses visitors' own keys; on otherwise |
| `LLM_PROVIDER` | `openai` (default) or `meta` |
| `OPENAI_API_KEY` / `META_API_KEY` | key for the chosen provider |

<br />

## Documentation

| File | What it covers |
|:-----|:---------------|
| [`TECHNICAL.md`](TECHNICAL.md) | Full technical documentation: request lifecycle, agent and tool system, security model, deployment, verification |
| [`PROJECT.md`](PROJECT.md) | Architecture rules and specs that code changes must follow (reference for AI coding tools, Korean) |
| [`CLAUDE.md`](CLAUDE.md) | Session working rules: cost and deploy gates, environment pitfalls (Korean) |
| [`scripts/verify/README.md`](scripts/verify/README.md) | How to run the verification harnesses (Korean) |

<br />

## License

This project is licensed under the [MIT License](LICENSE).
