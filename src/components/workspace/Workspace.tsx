"use client";

/**
 * /agent 안내형 작업 공간 (예전 ChatInterface 를 대체)
 * ------------------------------------------------------------------
 * 왼쪽 진행 레일 · 가운데 진행 목록과 입력창 · 오른쪽 이력서 캔버스. 폰은 위 막대(브랜드 · 지금 단계 · [이력서])와
 * 서랍 · 전체 화면 캔버스로 바뀝니다.
 *
 * 대화 · 작업의 상태와 스트리밍은 `lib/session/use-agent-session.ts` 가 들고 있고, 여기는 배치와
 * 화면 쪽 일(양식 열고 닫기 · PDF 읽기 · 캔버스 열기 · 알림)만 합니다.
 */

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import Link from "next/link";
import { FileText, Menu, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { useToast } from "@/components/ui/Toast";
import { BrandMark } from "@/components/ui/BrandMark";
import AccessNotice from "@/components/chat/AccessNotice";
import { extractTextFromPDF, preloadPdfJs } from "@/components/pdf-loader";
import { useMediaQuery, useModalOverlay, MOBILE_QUERY } from "@/lib/use-modal-overlay";
import { useResume } from "@/lib/resume/use-resume";
import { isEmptyResume } from "@/lib/resume/schema";
import { AGENT_NAMES } from "@/lib/agents/constants";
import { useAgentSession } from "@/lib/session/use-agent-session";
import { currentStage, journeyStats, nextSteps, stageDone, type NextStep, type PostingMode } from "@/lib/session/next-steps";
import { errorText } from "@/lib/session/task-meta";
import type { TaskRequest } from "@/lib/types";
import { WorkspaceProvider, type FormState, type WorkspaceApi } from "./context";
import JourneyRail, { stageValue, type RailControls } from "./JourneyRail";
import Launcher from "./Launcher";
import Timeline from "./Timeline";
import Composer from "./Composer";
import Canvas, { CANVAS_ID, type CanvasHandle } from "./Canvas";
import SearchForm from "./forms/SearchForm";
import PostingForm from "./forms/PostingForm";
import ImportSheet from "./forms/ImportSheet";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

function modeOf(task: TaskRequest): PostingMode {
  if (task.kind === "match") return "match";
  if (task.kind === "cover_letter") return "cover";
  return "ats";
}

/** 폰의 레일 서랍. 위 막대의 메뉴로 엽니다 */
function RailDrawer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDivElement>(null);
  useModalOverlay(true, ref, onClose);
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/60 md:hidden" aria-hidden onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={t("ws.rail.label")}
        className="custom-scrollbar animate-in fixed inset-y-0 left-0 z-50 w-[min(20rem,86vw)] overflow-y-auto border-r border-surface-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="flex h-14 items-center justify-between border-b border-surface-border px-4">
          <span className="text-sm font-semibold tracking-tight text-text-primary">
            My Offer <span className="text-accent">Agent</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("form.close")}
            className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary hover:bg-surface-elevated hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </>
  );
}

export default function Workspace() {
  const { t, href } = useLanguage();
  const { toast } = useToast();
  const isMobile = useMediaQuery(MOBILE_QUERY);
  const { doc } = useResume();
  const [form, setForm] = useState<FormState | null>(null);
  const [canvasState, setCanvasOpen] = useState(false);
  const canvasOpen = canvasState && isMobile;
  const [drawerState, setDrawerOpen] = useState(false);
  /* 폰 캔버스 · 서랍은 폰 너비에서만 열린 것으로 봅니다(데스크톱의 캔버스는 늘 보이는 열이고, 서랍은 없습니다) */
  const drawerOpen = drawerState && isMobile;
  const canvasRef = useRef<CanvasHandle>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const session = useAgentSession({
    /* 서버가 공고 주소를 읽지 못했으면 같은 작업의 양식을 붙여넣기 탭으로 다시 열고 까닭을 맨 위에 보입니다 */
    onPostingUnreadable: (code, task) => {
      const posting = "posting" in task ? task.posting : undefined;
      setForm({
        kind: "posting",
        mode: modeOf(task),
        tab: "paste",
        ...(posting?.company ? { company: posting.company } : {}),
        ...(posting?.role ? { role: posting.role } : {}),
        notice: errorText(code, t, { sentInvite: false }),
      });
    },
  });

  /* ref 는 따로 꺼내 둡니다. JSX 의 ref 로 `session.scrollRef` 를 넘기면 컴파일러가 session 전체를 ref 로 보고
   * 그 뒤의 `session.isLoading` 같은 읽기를 렌더 중 ref 접근으로 막습니다 */
  const { scrollRef } = session;
  const resumeEmpty = isEmptyResume(doc);
  const stats = journeyStats(session.messages, doc);
  const stage = currentStage(stats);
  const last = session.messages[session.messages.length - 1] ?? null;
  const steps = nextSteps({ last, doc, aiLocked: session.aiLocked, lastSearch: session.lastSearch, tasksOnly: session.tasksOnly });

  useEffect(() => {
    preloadPdfJs();
  }, []);

  /* PDF 를 읽는 동안(await) 세션이 바뀔 수 있습니다(키 지우기 · 새 대화 · 언어 전환). 클릭한 렌더의 runTask 는 그때의
   * 키와 기록을 들고 있으므로, 읽고 난 뒤에는 이 ref 로 지금의 runTask 를 부릅니다. 렌더 중에 ref 를 쓰면
   * React Compiler 린트가 막으므로 effect 에서 갱신합니다. */
  const runTaskRef = useRef(session.runTask);
  useEffect(() => {
    runTaskRef.current = session.runTask;
  });

  /** 가져오기 · 첨부할 PDF 에서 글자를 읽는 중. 그동안 작업 단추를 잠가 다른 요청이 끼어들지 않게 합니다 */
  const [reading, setReading] = useState(false);

  /** PDF → 글자. 실패하면 알리고 null */
  const readPdf = useCallback(
    async (file: File): Promise<string | null> => {
      if (file.size > MAX_FILE_SIZE) {
        toast(t("chat.fileSizeError"), "error");
        return null;
      }
      setReading(true);
      try {
        return await extractTextFromPDF(file);
      } catch (err) {
        console.error("PDF parse failed:", err);
        toast(t("chat.pdfError"), "error");
        return null;
      } finally {
        setReading(false);
      }
    },
    [t, toast],
  );

  const importText = (text: string, fileName: string | null) =>
    runTaskRef.current({ kind: "import_resume" }, { resumeText: text, fileName });

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (importInputRef.current) importInputRef.current.value = "";
    if (!file) return;
    const text = await readPdf(file);
    // 읽는 동안 다른 요청이 시작됐으면(입력창 등) 보내지 않고 알립니다. 조용히 버리면 올린 파일이 사라진 것처럼 보입니다
    if (text && !importText(text, file.name)) toast(t("import.notSent"), "error");
  };

  /* 키 문제로 실패했을 때의 [키 바꾸기]: 키를 지우고 키 입력 칸(잠김 안내 안)으로 포커스를 옮깁니다.
   * 틀린 키(KEY_REJECTED · KEY_INVALID)는 이미 지워져 칸이 떠 있고, 한도 · 모델 권한 문제는 키가 남아 있어 여기서 지웁니다 */
  const changeKey = () => {
    session.forgetUserKey();
    requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById("api-key")?.focus()));
  };

  const api: WorkspaceApi = {
    runTask: session.runTask,
    sendChat: (text, opts) => session.sendChat(text, opts),
    openForm: (next) => {
      setDrawerOpen(false);
      setForm(next);
    },
    /* 이력서가 비었으면 곧바로 파일 고르기, 내용이 있으면 대체 경고가 있는 가져오기 시트 */
    pickPdf: () => {
      setDrawerOpen(false);
      if (resumeEmpty) importInputRef.current?.click();
      else setForm({ kind: "import" });
    },
    fillManually: () => {
      setDrawerOpen(false);
      if (isMobile) setCanvasOpen(true);
      // 폰 캔버스가 그려진 다음 프레임에 포커스
      requestAnimationFrame(() => requestAnimationFrame(() => canvasRef.current?.focusName()));
    },
    buildByChat: () => {
      setDrawerOpen(false);
      session.sendChat(t("launch.1.chatPrompt"), { agent: AGENT_NAMES.BUILDER });
    },
    busy: session.isLoading || reading,
    reading,
    aiLocked: session.aiLocked,
    tasksOnly: session.tasksOnly,
    resumeEmpty,
    posting: session.posting,
  };

  const onPickStep = (s: NextStep) => {
    const a = s.action;
    if (a.type === "task") session.runTask(a.task);
    else if (a.type === "search") setForm({ kind: "search", ...(a.filters ? { filters: a.filters } : {}) });
    else setForm({ kind: "posting", mode: a.mode });
  };

  const railControls: RailControls = {
    onNewConversation: () => {
      setForm(null);
      session.newConversation();
    },
    busy: session.isLoading,
    aiLocked: session.aiLocked,
    usingOwnKey: session.usingOwnKey,
    userKey: session.userKey,
    keyProvider: session.keyProvider,
    onForgetKey: session.forgetUserKey,
  };

  const accessNotice = session.aiLocked ? (
    <AccessNotice
      access={session.access === "invite" ? "invite" : "closed"}
      byok={session.byok}
      onInvite={session.applyInvite}
      onKey={session.applyKey}
      onManual={api.fillManually}
    />
  ) : null;

  const closeForm = () => setForm(null);
  const empty = session.messages.length === 0;

  return (
    <WorkspaceProvider value={api}>
      {/* .workspace: 한국어 낱말 단위 줄바꿈(globals.css, 종이 .jake 안은 되돌림) */}
      <div className="workspace flex min-h-0 flex-1 flex-col md:flex-row">
        {/* ── 폰 위 막대 ── */}
        <header
          className={`flex h-14 shrink-0 items-center gap-1 border-b border-surface-border bg-surface px-2 md:hidden ${
            session.keyboardOpen ? "hidden" : ""
          }`}
        >
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label={t("ws.menu")}
            aria-expanded={drawerOpen}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:text-text-primary"
          >
            <Menu className="h-5 w-5" aria-hidden />
          </button>
          <Link href={href("/")} aria-label={t("nav.home")} className="flex h-11 w-9 shrink-0 items-center justify-center">
            <BrandMark className="h-7 w-7" />
          </Link>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex min-w-0 flex-1 items-baseline gap-2 rounded-lg px-2 py-1 text-left"
          >
            <span className="font-mono text-[13px] tabular-nums text-accent">{String(stage).padStart(2, "0")}</span>
            <span className="truncate text-sm font-medium text-text-primary">{t(`ws.stage.${stage}`)}</span>
            <span className="truncate text-[12px] tabular-nums text-text-secondary">{stageValue(stage, stats, t)}</span>
          </button>
          <button
            type="button"
            onClick={() => setCanvasOpen(!canvasOpen)}
            aria-label={canvasOpen ? t("resume.hide") : t("resume.show")}
            aria-expanded={canvasOpen}
            aria-controls={CANVAS_ID}
            className="flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-surface-border px-3.5 text-[13px] font-medium text-text-primary transition-colors hover:border-accent/50 hover:text-accent"
          >
            <FileText className="h-4 w-4 text-accent" aria-hidden />
            {t("resume.title")}
          </button>
        </header>

        {drawerOpen && (
          <RailDrawer onClose={() => setDrawerOpen(false)}>
            <JourneyRail stats={stats} controls={railControls} variant="drawer" onAction={() => setDrawerOpen(false)} />
          </RailDrawer>
        )}

        {/* ── 왼쪽 레일 ── */}
        <JourneyRail stats={stats} controls={railControls} />

        {/* ── 가운데: 런처 또는 진행 목록 + 입력창 ── */}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div ref={scrollRef} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {empty ? (
              <Launcher notice={accessNotice} current={stage} done={stageDone(stats)} />
            ) : (
              <Timeline
                messages={session.messages}
                isLoading={session.isLoading}
                statusKey={session.statusKey}
                retryLockReason={session.aiLocked ? "launch.locked" : session.retryLocked ? "launch.needsOpenAI" : null}
                onRetry={session.retry}
                onChangeKey={session.byok ? changeKey : undefined}
              />
            )}
          </div>

          {/* 버튼 작업만 되는 키면 검색 양식을 그리지 않습니다(여는 단추가 모두 잠겨 있지만, 다른 길로 열려도 보이지 않게) */}
          {form?.kind === "search" && !session.tasksOnly && (
            <SearchForm
              initial={form.filters ?? session.lastSearch ?? undefined}
              targetRole={doc.targetRole}
              busy={session.isLoading}
              onSubmit={(filters) => session.runTask({ kind: "job_search", filters })}
              onClose={closeForm}
            />
          )}
          {form?.kind === "posting" && (
            <PostingForm
              // 다시 열 때(공고를 읽지 못함 · 다른 공고 카드) 안의 상태를 새로 시작하도록
              key={`${form.mode}-${form.tab ?? ""}-${form.url ?? ""}-${form.company ?? ""}-${form.notice ?? ""}`}
              mode={form.mode}
              tab={form.tab}
              company={form.company}
              role={form.role}
              url={form.url}
              notice={form.notice}
              saved={session.posting}
              resumeEmpty={resumeEmpty}
              busy={session.isLoading}
              onSubmit={(task) => session.runTask(task)}
              onClose={closeForm}
            />
          )}
          {form?.kind === "import" && (
            <ImportSheet
              replaces={!resumeEmpty}
              busy={session.isLoading || reading}
              readPdf={readPdf}
              onImport={importText}
              onClose={closeForm}
            />
          )}

          <Composer
            session={session}
            steps={steps}
            onPickStep={onPickStep}
            onReadPdf={readPdf}
            reading={reading}
            notice={empty ? undefined : accessNotice}
          />
          <input
            ref={importInputRef}
            type="file"
            name="import-pdf"
            accept=".pdf,application/pdf"
            onChange={onImportFile}
            className="hidden"
            tabIndex={-1}
            aria-hidden
          />
        </main>

        {/* ── 오른쪽 캔버스 ── */}
        <Canvas ref={canvasRef} open={canvasOpen} isMobile={isMobile} onClose={() => setCanvasOpen(false)} />
      </div>
    </WorkspaceProvider>
  );
}
