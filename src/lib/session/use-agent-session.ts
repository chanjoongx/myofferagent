'use client';

/**
 * 작업 공간의 세션 상태와 스트림 처리
 * ------------------------------------------------------------------
 * 예전 `ChatInterface.tsx` 의 상태 · 스트림 로직을 그대로 옮긴 훅입니다. 화면 컴포넌트는 그리기만 합니다.
 * 주석마다 실제로 겪은 버그가 적혀 있으니, 구조를 바꿔도 동작은 지킵니다.
 *
 * 보내는 길은 둘입니다.
 *  - `sendChat`: 자유 채팅. 대화 사슬(`lastResponseId`)을 이어 갑니다.
 *  - `runTask`: 안내형 작업(`body.task`). 사슬을 비우고 보내며, 화면에 보이는 기록(카드 요약 포함)을 함께 보냅니다.
 */

import { useState, useRef, useEffect, useCallback } from 'react';
import { useLanguage } from '@/lib/i18n-context';
import { useResume } from '@/lib/resume/use-resume';
import {
  streamAgent,
  fetchAgentStatus,
  getInviteCode,
  setInviteCode,
  getUserApiKey,
  setUserApiKey,
  type AgentAccessState,
} from '@/lib/agent-client';
import { AGENT_NAMES } from '@/lib/agents/constants';
import { KEY_TASKS_ONLY } from '@/lib/key-shape';
import type {
  ChoicePrompt,
  JobSearchFilters,
  PostingInput,
  ResolvedPosting,
  StructuredData,
  TaskRequest,
} from '@/lib/types';
import type { ResumeDocument } from '@/lib/resume/schema';
import { toWireHistory } from './digest';
import { keyAccess, needsAgentLoop } from './key-access';
import { postingInputFrom } from './next-steps';
import { TASK_AGENT, TASK_STATUS, errorText, taskDoneLine, taskSummary, toolStatusKey } from './task-meta';
import type { TimelineMessage } from './types';

let messageSeq = 0;
function nextMessageId(): string {
  return `m${++messageSeq}`;
}

function generateSessionId() {
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** 한 번에 그리는 기록 상한. 그보다 오래된 것은 "이전 메시지 N개" 로 접습니다 */
export const MAX_RENDERED_MESSAGES = 100;
const SEND_COOLDOWN_MS = 1_000;

/** 마지막으로 보낸 것. 재시도가 첨부 파일 · 작업까지 그대로 복원하도록 보관합니다 */
type LastSend =
  | { kind: 'chat'; text: string; resumeText: string | null; fileName: string | null; agent?: string }
  | { kind: 'task'; task: TaskRequest; resumeText: string | null; fileName: string | null };

export interface Attachment {
  name: string;
  text: string;
}

export interface SessionOptions {
  /** 공고 주소를 읽지 못해(차단 · 읽기 실패) 본문을 붙여 받아야 할 때. 화면이 양식을 붙여넣기 탭으로 다시 엽니다 */
  onPostingUnreadable?: (code: string, task: TaskRequest) => void;
}

/** 서버가 보낸 보기가 쓸 만한 모양인지. 신뢰할 수 없는 JSON 이라 버튼을 그리기 전에 거릅니다 */
function validChoices(c: unknown): ChoicePrompt | null {
  if (!c || typeof c !== 'object') return null;
  const o = c as Partial<ChoicePrompt>;
  if (typeof o.question !== 'string' || !Array.isArray(o.options)) return null;
  const options = o.options
    .filter((x) => x && typeof x.label === 'string' && x.label.trim())
    .slice(0, 6)
    .map((x) => ({ label: x.label.trim(), ...(typeof x.description === 'string' && x.description ? { description: x.description } : {}) }));
  if (options.length < 2) return null;
  return { question: o.question, options, multiple: o.multiple === true, allowOther: o.allowOther === true };
}

export function useAgentSession(options: SessionOptions = {}) {
  const { locale, t } = useLanguage();
  const resume = useResume();

  const [messages, setMessages] = useState<TimelineMessage[]>([]);
  const [currentAgent, setCurrentAgent] = useState<string>(AGENT_NAMES.TRIAGE);
  const [isLoading, setIsLoading] = useState(false);
  const [statusKey, setStatusKey] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<Attachment | null>(null);
  const [lastResponseId, setLastResponseId] = useState<string | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  /** 에이전트가 이번 턴 끝에 낸 보기. 사용자가 무엇이든 보내면 지웁니다 */
  const [choices, setChoices] = useState<ChoicePrompt | null>(null);
  /** 가장 최근에 읽은 공고. 다음 작업이 `{ text, company, role, url }` 로 되돌려 보내 서버가 같은 주소를 다시 읽지 않습니다 */
  const [posting, setPosting] = useState<ResolvedPosting | null>(null);
  /** 직전 공고 검색 조건 ("검색 조건 바꾸기" 칩이 이 값으로 양식을 엽니다) */
  const [lastSearch, setLastSearch] = useState<JobSearchFilters | null>(null);

  /* AI 사용 상태. 'unknown'(조회 실패 포함)이면 잠그지 않고 서버 판정에 맡깁니다. */
  const [access, setAccess] = useState<AgentAccessState>('unknown');
  const [hasInvite, setHasInvite] = useState(false);
  /* 방문자 자기 키(BYOK: OpenAI · Anthropic · Google). 서버가 받는다고 할 때만 씁니다. 키는 이 탭의 sessionStorage 에만 있습니다. */
  const [byok, setByok] = useState(false);
  const [userKey, setUserKey] = useState<string | null>(null);
  const usingOwnKey = byok && !!userKey;
  const aiLocked = !usingOwnKey && (access === 'closed' || (access === 'invite' && !hasInvite));
  /* 실제로 보내질 키의 공급자와, 그 키로 에이전트 루프(자유 채팅 · 공고 검색)를 못 돌리는지.
   * 운영자 키로 도는 요청이면 provider 는 null 이고 잠그지 않습니다(key-access.ts). */
  const { provider: keyProvider, tasksOnly } = keyAccess(byok, userKey);
  /* 마지막 보내기가 에이전트 루프였는가. 버튼 작업만 되는 키로 바꾼 뒤 그 실패를 다시 보내는 재시도 버튼을 미리 잠급니다 */
  const [lastSendNeedsLoop, setLastSendNeedsLoop] = useState(false);
  useEffect(() => {
    const ac = new AbortController();
    fetchAgentStatus(ac.signal).then((status) => {
      if (ac.signal.aborted) return;
      setAccess(status.access);
      setByok(status.byok);
      setHasInvite(!!getInviteCode());
      setUserKey(status.byok ? getUserApiKey() : null);
    });
    return () => ac.abort();
  }, []);
  /* 키가 바뀌면 대화 사슬(lastResponseId)은 다른 OpenAI 계정에 있으므로 끊고, 다음 턴에 보이는 기록 전체를 보냅니다 */
  const forgetUserKey = useCallback(() => {
    setUserApiKey(null);
    setUserKey(null);
    setLastResponseId(null);
  }, []);

  const optionsRef = useRef(options);
  useEffect(() => {
    optionsRef.current = options;
  });

  const currentAgentRef = useRef<string>(AGENT_NAMES.TRIAGE);
  /** 지금 스트리밍 중인 assistant 말풍선의 id */
  const streamingIdRef = useRef<string | null>(null);
  /** 마지막으로 보낸 내용: 재시도가 첨부 파일 · 작업까지 그대로 복원하도록 보관 */
  const lastSendRef = useRef<LastSend | null>(null);
  /** 요청을 보낼 때의 이력서: 응답을 3-way 병합할 기준점 */
  const sentDocRef = useRef<ResumeDocument | null>(null);
  const sessionIdRef = useRef(generateSessionId());
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const prevLocaleRef = useRef(locale);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastSendTimeRef = useRef(0);
  const fullHeightRef = useRef(0);
  /** 보낸 직후 한 번은 읽던 위치와 상관없이 바닥으로 내립니다(큰 카드 뒤에 내 메시지가 화면 밖에 남던 문제) */
  const forceScrollRef = useRef(false);
  /** 기록이 있는가. 비었으면 가운데는 런처라 바닥으로 내리면 제목과 키 입력이 화면 위로 밀려 납니다 */
  const hasMessagesRef = useRef(false);

  /* 스트리밍 델타 버퍼:
     토큰마다 setState하면 ReactMarkdown이 매번 재파싱되어 버벅입니다.
     ref에 모았다가 애니메이션 프레임마다 한 번씩 반영합니다. */
  const deltaBufferRef = useRef('');
  const flushRafRef = useRef<number>(0);

  /**
   * 스트리밍 상태를 완전히 정리한다.
   *
   * 버퍼를 비우지 않으면 **이전 턴의 텍스트가 다음 턴에 새어 나옵니다.**
   * (중지 직후 남아 있던 rAF가 뒤늦게 실행되거나, 백그라운드 탭에서 rAF가
   *  지연됐다가 새 턴이 시작된 뒤에 발화하는 경우)
   */
  const endStreaming = useCallback(() => {
    cancelAnimationFrame(flushRafRef.current);
    deltaBufferRef.current = '';
    streamingIdRef.current = null;
  }, []);

  /** 대화 리셋 시 에이전트를 Triage로 되돌린다 (ref까지 함께 갱신) */
  const resetAgent = useCallback(() => {
    currentAgentRef.current = AGENT_NAMES.TRIAGE;
    setCurrentAgent(AGENT_NAMES.TRIAGE);
  }, []);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      cancelAnimationFrame(flushRafRef.current);
    };
  }, []);

  // 모바일 키보드 뷰포트 대응 (--vh 갱신)
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    let rafId = 0;
    let prevHeight = 0;
    let prevWidth = vv.width;
    fullHeightRef.current = vv.height;

    const syncVh = () => {
      const h = vv.height;
      const w = vv.width;
      /* 회전 감지: 너비가 바뀌면 기준 높이를 새 방향의 높이로 재설정합니다.
       * 안 그러면 세로(800)에서 가로(360)로 돌렸을 때 360 < 800*0.75이라
       * 키보드가 없는데도 keyboardOpen이 true로 굳어 위 막대가 사라집니다. */
      if (w !== prevWidth) {
        prevWidth = w;
        fullHeightRef.current = h;
      }
      if (h === prevHeight) return;
      prevHeight = h;

      if (h > fullHeightRef.current) fullHeightRef.current = h;
      setKeyboardOpen(h < fullHeightRef.current * 0.75);

      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        document.documentElement.style.setProperty('--vh', `${h * 0.01}px`);
        if (vv.offsetTop > 0) window.scrollTo(0, 0);
        if (!hasMessagesRef.current) return;
        scrollRef.current?.scrollTo({
          top: scrollRef.current.scrollHeight,
          behavior: 'instant',
        });
      });
    };

    syncVh();
    vv.addEventListener('resize', syncVh);
    vv.addEventListener('scroll', syncVh);

    return () => {
      vv.removeEventListener('resize', syncVh);
      vv.removeEventListener('scroll', syncVh);
      cancelAnimationFrame(rafId);
      document.documentElement.style.removeProperty('--vh');
    };
  }, []);

  /** 대화를 처음 상태로. 이력서 정본은 언어 · 대화와 무관하므로 건드리지 않습니다 */
  const resetConversation = useCallback(() => {
    abortControllerRef.current?.abort();
    endStreaming();
    sessionIdRef.current = generateSessionId();
    resetAgent();
    setLastResponseId(null);
    setAttachment(null);
    setInput('');
    setIsLoading(false);
    setStatusKey(null);
    setChoices(null);
    setPosting(null);
    setLastSearch(null);
    setMessages([]);
  }, [endStreaming, resetAgent]);

  // 로케일 변경 시 대화 리셋 (이력서 정본은 언어와 무관하므로 유지)
  useEffect(() => {
    if (prevLocaleRef.current === locale) return;
    prevLocaleRef.current = locale;
    /* 진행 중인 스트림을 반드시 끊습니다. 끊지 않으면 이전 대화의 응답이
     * 리셋 뒤에 도착해 onAgent가 새 대화에 전환 메시지를 끼워 넣고,
     * onDone이 방금 비운 lastResponseId를 이전 대화의 체인 값으로
     * 되살립니다: 새 대화가 이전 언어의 맥락 위에서 이어지게 됩니다. */
    resetConversation();
  }, [locale, resetConversation]);

  /* 사용자가 바닥 근처에 있는가. 내용이 자란 **뒤에** 거리를 재면, 카드가 한 번에 수백 px 붙는 작업 답에서
   * "위를 읽는 중" 으로 오판해 답을 화면 밖에 둡니다. 그래서 사용자의 스크롤로만 판단합니다:
   * 위로 올리면 끄고, 바닥 근처로 오면 켭니다(우리가 아래로 내리는 스크롤은 끄지 않습니다). */
  const nearBottomRef = useRef(true);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let lastTop = el.scrollTop;
    const onScroll = () => {
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distance < 120) nearBottomRef.current = true;
      else if (el.scrollTop < lastTop) nearBottomRef.current = false;
      lastTop = el.scrollTop;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  // 자동 스크롤: 사용자가 위로 스크롤해 이전 메시지를 읽는 중이면 끌어내리지
  // 않습니다. 스트리밍은 rAF마다 messages를 갱신하므로, 이 가드가 없으면
  // 20~40초 응답 동안 화면이 계속 바닥에 못 박혀 위를 읽을 수 없습니다.
  // 단, 방금 보낸 턴은 예외입니다(forceScrollRef).
  // 바닥까지 내리되 마지막 답의 머리를 넘지는 않습니다: 공고 목록처럼 긴 카드 답은 끝이 아니라 처음부터 읽힙니다.
  useEffect(() => {
    const el = scrollRef.current;
    hasMessagesRef.current = messages.length > 0;
    // 기록이 비면(첫 화면 · 새 대화) 런처를 맨 위부터 보여 줍니다
    if (!messages.length) {
      nearBottomRef.current = true;
      el?.scrollTo({ top: 0 });
      return;
    }
    const forced = forceScrollRef.current;
    forceScrollRef.current = false;
    if (forced) nearBottomRef.current = true;
    if (!forced && !nearBottomRef.current) return;
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const box = scrollRef.current;
        if (!box) return;
        const bottom = box.scrollHeight - box.clientHeight;
        let top = bottom;
        const answers = box.querySelectorAll<HTMLElement>('[data-answer]');
        const last = answers[answers.length - 1];
        if (!forced && last) {
          const answerTop = last.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 16;
          top = Math.min(bottom, Math.max(answerTop, box.scrollTop));
        }
        box.scrollTo({ top, behavior: forced ? 'instant' : 'smooth' });
      });
    });
    return () => cancelAnimationFrame(id);
  }, [messages, isLoading]);

  /**
   * 입력창으로 포커스. 키를 넣은 직후처럼 포커스가 있던 칸(키 입력)이 사라지는 때에 부릅니다.
   * 버튼 작업만 되는 키면 글 칸이 잠겨 있어 focus() 가 아무 일도 하지 않고 포커스가 body 에 남으므로,
   * 그때는 늘 살아 있는 대체 대상(`data-focus-fallback`, 입력창의 [작업] 메뉴)으로 보냅니다.
   * 두 프레임 뒤에 봅니다: 키를 넣은 렌더(잠금 풀림 · 안내 사라짐)가 끝난 뒤여야 칸의 잠김을 바르게 읽습니다.
   */
  const focusInput = useCallback(() => {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = textareaRef.current;
        if (el && !el.disabled) el.focus();
        else document.querySelector<HTMLElement>('[data-focus-fallback]')?.focus();
      }),
    );
  }, []);

  /** 이 탭에서 응답을 받고 있는 요청이 있는가. 상태(isLoading)가 아니라 컨트롤러로 봐서 낡은 렌더의 함수도 바르게 압니다 */
  const inFlight = useCallback(() => {
    const c = abortControllerRef.current;
    return !!c && !c.signal.aborted;
  }, []);

  const newConversation = useCallback(() => {
    resetConversation();
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [resetConversation]);

  /** 진행 중인 응답 중단 */
  const stop = useCallback(() => {
    abortControllerRef.current?.abort();
    setIsLoading(false);
    setStatusKey(null);
    /* 중단된 턴은 OpenAI 측 응답 체인에 기록되지 않습니다. 체인을 그대로 두면
     * 다음 턴은 마지막 사용자 메시지 하나만 서버로 보내고, 방금 중단된 질문과
     * 부분 응답은 화면에는 보이는데 모델의 기억에는 없는 상태가 됩니다
     * ("아까 그거 이어서 해줘"가 통하지 않음). 체인을 비우면 다음 턴이
     * 화면에 보이는 전체 이력을 보내므로, 보이는 것과 모델이 아는 것이
     * 다시 일치합니다. */
    setLastResponseId(null);
    const id = streamingIdRef.current;
    endStreaming();
    // 델타가 오기 전에 중단했으면 빈 말풍선을 지우고, 부분 응답은 남깁니다.
    if (id) {
      setMessages((prev) =>
        prev
          .filter((m) => !(m.id === id && !m.content))
          .map((m) => (m.id === id ? { ...m, streaming: false } : m)),
      );
    }
  }, [endStreaming]);

  /** id로 메시지를 찾아 수정한다: 위치에 의존하지 않습니다 */
  const updateMessage = useCallback((id: string, patch: (m: TimelineMessage) => TimelineMessage) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? patch(m) : m)));
  }, []);

  /** 버퍼에 쌓인 델타를 스트리밍 중인 말풍선에 반영 */
  const flushDeltas = useCallback(() => {
    const id = streamingIdRef.current;
    const chunk = deltaBufferRef.current;
    // 버퍼는 대상 유무와 관계없이 항상 비웁니다: 남겨 두면 다음 턴에 붙습니다.
    deltaBufferRef.current = '';
    if (!chunk || !id) return;
    updateMessage(id, (m) => ({ ...m, content: m.content + chunk }));
  }, [updateMessage]);

  /**
   * 버튼 작업만 되는 키로 자유 채팅이나 공고 검색을 보내려 하면 POST 하지 않고 안내 한 줄을 남깁니다. 막았으면 true.
   * 화면이 그 단추들을 먼저 잠그지만, 잠금을 지나는 길(남아 있던 입력 · 재시도 · 다른 단추)이 생겨도 키가 서버로
   * 가지 않게 하는 마지막 방어입니다. 안내는 오류(재시도 대상)로 두지 않습니다: 재시도는 직전 교환을 잘라 다시
   * 보내는데, 막힌 보내기는 교환을 만들지 않았으므로 그 앞의 성공한 답을 지우게 됩니다.
   */
  const blockedByKey = useCallback(
    (send: LastSend): boolean => {
      if (!tasksOnly || !needsAgentLoop(send)) return false;
      const content = errorText(KEY_TASKS_ONLY, t, { sentInvite: false });
      forceScrollRef.current = true;
      setMessages((prev) => {
        const tail = prev[prev.length - 1];
        // 같은 안내가 이미 맨 끝에 있으면 다시 쌓지 않습니다
        if (tail?.role === 'system' && !tail.isError && tail.errorCode === KEY_TASKS_ONLY) return prev;
        return [...prev, { id: nextMessageId(), role: 'system', content, errorCode: KEY_TASKS_ONLY }];
      });
      return true;
    },
    [tasksOnly, t],
  );

  const start = useCallback(
    async (
      send: LastSend,
      /**
       * 재시도 시 사용할 대화 이력.
       *
       * `setMessages`는 비동기라, 재시도가 실패한 메시지를 지운 직후 보내면 **지우기 전 배열**을 봅니다.
       * 그래서 같은 사용자 메시지가 모델에게 두 번 전달됐습니다. 정리된 배열을 명시적으로 넘겨 해결합니다.
       */
      historyOverride?: TimelineMessage[],
    ) => {
      /* 진행 중인 요청이 있으면 시작하지 않습니다. 예전에는 아래에서 앞 요청을 조용히 abort 했는데, 낡은 렌더의
       * 함수(PDF 를 읽고 난 뒤의 가져오기 등)가 부르면 앞 요청의 말풍선이 streaming 으로 영원히 남았습니다.
       * 화면 단추는 isLoading 으로 먼저 잠기므로 이 길은 그 잠금을 지나친 호출만 막습니다. */
      if (inFlight()) return;
      if (blockedByKey(send)) return;
      const now = Date.now();
      lastSendTimeRef.current = now;
      lastSendRef.current = send;
      setLastSendNeedsLoop(needsAgentLoop(send));
      endStreaming();
      setChoices(null);

      const task = send.kind === 'task' ? send.task : undefined;
      if (task?.kind === 'job_search') setLastSearch(task.filters);
      if (send.kind === 'chat' && send.agent) {
        currentAgentRef.current = send.agent;
        setCurrentAgent(send.agent);
      }

      const userMsg: TimelineMessage = {
        id: nextMessageId(),
        role: 'user',
        content: task ? taskSummary(task, t, { doc: resume.doc, fileName: send.fileName }) : (send as { text: string }).text,
        timestamp: now,
        ...(task ? { task } : {}),
        ...(send.fileName ? { attachedFileName: send.fileName } : {}),
      };

      const baseMessages = historyOverride ?? messages;
      /* 작업도 보이는 기록을 함께 보냅니다. 공고 검색(에이전트 루프)이 앞 대화를 참고하고,
       * 작업 뒤 첫 채팅 턴이 사슬 없이도 방금 뜬 카드를 압니다(digest.ts). */
      const history = toWireHistory([...baseMessages, userMsg], resume.doc);

      const assistantId = nextMessageId();
      streamingIdRef.current = assistantId;
      setMessages((prev) => [
        ...(historyOverride ?? prev),
        userMsg,
        {
          id: assistantId,
          role: 'assistant',
          content: '',
          agentName: task ? TASK_AGENT[task.kind] : currentAgentRef.current,
          streaming: true,
          aiGenerated: true,
          ...(task ? { forTask: task } : {}),
        },
      ]);
      forceScrollRef.current = true;
      setIsLoading(true);
      setStatusKey(task ? TASK_STATUS[task.kind] : 'status.thinking');
      if (textareaRef.current) textareaRef.current.style.height = 'auto';

      /* 작업은 대화 사슬을 비우고 보냅니다. 사슬 위에서 작업을 돌리면 서버가 정한 경로와 사슬의 맥락이
       * 섞이고, 직행 작업은 사슬을 돌려주지 않아 어차피 끊깁니다. */
      /* 에이전트를 지정해 시작하는 채팅("채팅으로 만들기")도 사슬을 끊습니다. 사슬은 직전 에이전트의
       * 도구 호출 기록을 담고 있어, 다른 에이전트로 이어 붙이면 그 도구를 찾지 못해 실행이 실패합니다
       * (서버는 사슬이 있으면 화면이 준 에이전트로 그대로 시작합니다, routing.ts). 사슬이 없으면 보이는
       * 기록 전체가 함께 가므로 맥락은 남습니다. */
      const switchesAgent = send.kind === 'chat' && !!send.agent;
      const chain = task || switchesAgent ? null : lastResponseId;
      if (task || switchesAgent) setLastResponseId(null);

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;

      // 병합 기준점을 고정합니다 (이후 사용자가 패널에서 고쳐도 이 값은 그대로).
      const sentDoc = resume.doc;
      sentDocRef.current = sentDoc;

      try {
        await streamAgent(
          {
            messages: history,
            sessionId: sessionIdRef.current,
            resumeDoc: resume.doc,
            ...(send.resumeText ? { resumeText: send.resumeText } : {}),
            ...(chain ? { lastResponseId: chain } : {}),
            ...(!task && currentAgentRef.current ? { activeAgentName: currentAgentRef.current } : {}),
            ...(task ? { task } : {}),
            ...(usingOwnKey && userKey ? { apiKey: userKey } : {}),
            language: locale,
          },
          {
            /**
             * 활성 에이전트 전환.
             *
             * 비교 기준을 state가 아니라 **ref**로 둡니다. 한 번의 스트림에서 핸드오프가
             * 연달아 일어날 수 있는데(Triage → Scout → Match), state는 다음 렌더까지
             * 갱신되지 않아 두 번째 전환이 낡은 값과 비교됩니다.
             *
             * "Switched to X" 안내 줄은 넣지 않습니다(2026-12-01). 사용자가 할 일이 없는 내부 사정이고, 회색 알약이
             * 오류 안내와 같은 모양이라 섞여 읽혔습니다. 누가 답했는지는 답 말풍선의 이름표가 알려 줍니다.
             */
            onAgent: (name) => {
              if (name !== currentAgentRef.current) {
                currentAgentRef.current = name;
                setCurrentAgent(name);
              }
              updateMessage(assistantId, (m) => ({ ...m, agentName: name }));
            },

            onTool: (tool, phase) => {
              setStatusKey(phase === 'start' ? toolStatusKey(tool) : task ? TASK_STATUS[task.kind] : 'status.thinking');
            },

            onResume: (doc) => {
              // 오류로 끝나도 이력서 편집분은 살립니다.
              // 캔버스를 강제로 열지 않습니다: 데스크톱은 항상 보이고, 모바일에서
              // 대화 도중 전체 화면 모달을 띄우면 포커스를 뺏고 키보드와 충돌합니다.
              resume.applyServerDoc(sentDoc, doc);
            },

            onStructured: (data) => {
              // 오류로 끝나는 실행에서만 옵니다. 이미 과금된 ATS 카드 등을 오류 안내 위에 남깁니다.
              const kept = data.filter(Boolean);
              if (kept.length) updateMessage(assistantId, (m) => ({ ...m, structuredData: kept }));
            },

            onDelta: (chunk) => {
              deltaBufferRef.current += chunk;
              cancelAnimationFrame(flushRafRef.current);
              flushRafRef.current = requestAnimationFrame(flushDeltas);
            },

            onDone: (payload) => {
              cancelAnimationFrame(flushRafRef.current);
              flushDeltas();
              streamingIdRef.current = null;

              /* 직행 작업은 사슬이 없고(null), job_search 는 새 사슬을 돌려줍니다. 채팅은 예전처럼 온 값만 받습니다. */
              if (task) setLastResponseId(payload.lastResponseId ?? null);
              else if (payload.lastResponseId) setLastResponseId(payload.lastResponseId);

              setChoices(validChoices(payload.choices));

              // 서버가 이력서를 수정했으면 반영 (사용자 편집분과 병합된 최신본)
              if (payload.resumeDoc) {
                // 응답을 기다리는 20~40초 사이에 사용자가 패널에서 고친 내용을
                // 서버 응답이 덮어쓰지 않도록 3-way 병합합니다.
                resume.applyServerDoc(sentDoc, payload.resumeDoc);
              }

              const cards: StructuredData[] = Array.isArray(payload.structuredData)
                ? payload.structuredData.filter(Boolean)
                : [];

              /* 이 답이 가리키는 공고. 서버가 주소에서 읽었으면 그 본문을, 붙여 넣은 본문으로 보냈으면 그것을
               * 들고 있다가 다음 작업(커버레터 · 어조 바꾸기)에 `text` 로 되돌려 보냅니다. */
              let postingInput: PostingInput | undefined;
              const read = cards.find((c) => c?.type === 'posting');
              if (read?.type === 'posting') {
                setPosting(read.data);
                postingInput = postingInputFrom(read.data);
              } else if (task && 'posting' in task && task.posting) {
                const sent = task.posting;
                if (sent.text) {
                  const fromCards = cards.find((c) => c?.type === 'match_analysis' || c?.type === 'cover_letter');
                  const summary =
                    fromCards?.type === 'match_analysis' || fromCards?.type === 'cover_letter' ? fromCards.data.posting : undefined;
                  const named =
                    fromCards?.type === 'match_analysis'
                      ? { company: fromCards.data.company, title: fromCards.data.role }
                      : fromCards?.type === 'cover_letter'
                        ? { company: fromCards.data.company, title: fromCards.data.role }
                        : {};
                  const resolved: ResolvedPosting = {
                    company: sent.company || summary?.company || named.company || '',
                    title: sent.role || summary?.title || named.title || '',
                    location: summary?.location ?? '',
                    url: sent.url ?? '',
                    datePosted: summary?.datePosted ?? '',
                    validThrough: summary?.validThrough ?? '',
                    freshness: summary?.freshness ?? 'unknown',
                    source: 'pasted',
                    text: sent.text,
                  };
                  setPosting(resolved);
                  postingInput = postingInputFrom(resolved);
                } else {
                  postingInput = sent;
                }
              }

              updateMessage(assistantId, (m) => {
                const streamed = m.content || payload.output || '';
                /* 직행 작업은 카드가 답이라 본문이 비어 옵니다. 그때와 커버레터(본문은 카드에 있음)는 화면 언어로
                 * 한 줄을 붙입니다. 이 한 줄은 고정 문구라 "AI 생성" 표시를 달지 않고, 카드가 표시를 답니다. */
                const fixed = !!task && (!streamed.trim() || cards.some((c) => c?.type === 'cover_letter'));
                return {
                  ...m,
                  content: fixed ? taskDoneLine(task, cards, t) : streamed,
                  aiGenerated: !fixed,
                  agentName: payload.activeAgent || m.agentName,
                  structuredData: cards.length ? cards : undefined,
                  usage: payload.usage,
                  timestamp: Date.now(),
                  streaming: false,
                  ...(postingInput ? { postingInput } : {}),
                };
              });
            },

            onError: (rawMessage) => {
              const sentInvite = !!getInviteCode();
              if (rawMessage === 'AGENT_CLOSED') setAccess('closed');
              /* 방문자 키 문제: 틀린 키는 지우고 다시 받습니다. 크레딧 · 모델 권한은 키를 그대로 둡니다.
               * KEY_TASKS_ONLY(버튼 작업만 되는 키로 채팅 · 공고 검색)도 키를 그대로 둡니다: 키는 맞고 작업만 안 됩니다 */
              if (rawMessage === 'KEY_REJECTED' || rawMessage === 'KEY_INVALID') forgetUserKey();
              if (rawMessage === 'BYOK_DISABLED') {
                forgetUserKey();
                setByok(false);
              }
              if (rawMessage === 'INVITE_REQUIRED') {
                setInviteCode(null);
                setHasInvite(false);
                setAccess('invite');
              }
              const message = errorText(rawMessage, t, { sentInvite });
              endStreaming();
              /* 실패한 턴은 응답 체인에 없습니다 (stop과 같은 이유).
               * 체인을 비워 다음 턴이 화면의 전체 이력을 보내게 합니다. */
              setLastResponseId(null);
              setMessages((prev) => [
                // 내용도 카드도 없는 빈 말풍선은 제거하고, 부분 응답과 살린 카드는 남깁니다.
                ...prev
                  .filter((m) => !(m.id === assistantId && !m.content && !m.structuredData?.length))
                  .map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)),
                { id: nextMessageId(), role: 'system', content: message, isError: true, errorCode: rawMessage },
              ]);
              if (task && 'posting' in task && task.posting && (rawMessage === 'POSTING_BLOCKED_HOST' || rawMessage === 'POSTING_UNREADABLE')) {
                optionsRef.current.onPostingUnreadable?.(rawMessage, task);
              }
            },
          },
          controller.signal,
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        console.error(err);
        setLastResponseId(null);
        setMessages((prev) => [
          ...prev.filter((m) => !(m.id === assistantId && !m.content)),
          { id: nextMessageId(), role: 'system', content: t('chat.error'), isError: true },
        ]);
      } finally {
        /* 이 전송의 컨트롤러가 아직 활성일 때만 로딩 상태를 내립니다. 새 전송이
         * 시작되며 이 전송을 abort하면, 뒤늦게 도착하는 이 finally가 진행 중인
         * 새 턴의 로딩 상태(중지 버튼·상태 표시)를 꺼뜨리지 않도록 합니다. */
        if (abortControllerRef.current === controller) {
          // 끝난 요청의 컨트롤러를 비워 inFlight() 가 "진행 중 없음" 으로 읽게 합니다
          abortControllerRef.current = null;
          setIsLoading(false);
          setStatusKey(null);
        }
        requestAnimationFrame(() => textareaRef.current?.focus());
      }
    },
    [messages, lastResponseId, locale, t, resume, flushDeltas, updateMessage, endStreaming, forgetUserKey, usingOwnKey, userKey, blockedByKey, inFlight],
  );

  /**
   * 쿨다운은 입력창을 비우기 **전에** 확인합니다.
   * (예전에는 보내는 함수 안에서 조용히 return 해서, 연속 전송 시 메시지와
   *  첨부한 PDF가 아무 안내 없이 사라졌습니다.)
   */
  const canSend = useCallback(
    () => !isLoading && !inFlight() && Date.now() - lastSendTimeRef.current >= SEND_COOLDOWN_MS,
    [isLoading, inFlight],
  );

  /** 자유 채팅 한 턴. 보냈으면 true */
  const sendChat = useCallback(
    (text: string, opts: { resumeText?: string | null; fileName?: string | null; agent?: string } = {}): boolean => {
      const trimmed = text.trim();
      if (!trimmed || !canSend()) return false;
      const send: LastSend = {
        kind: 'chat',
        text: trimmed,
        resumeText: opts.resumeText ?? null,
        fileName: opts.fileName ?? null,
        ...(opts.agent ? { agent: opts.agent } : {}),
      };
      if (blockedByKey(send)) return false;
      void start(send);
      return true;
    },
    [canSend, start, blockedByKey],
  );

  /** 안내형 작업 한 번. 보냈으면 true (양식은 true 일 때만 닫습니다) */
  const runTask = useCallback(
    (task: TaskRequest, opts: { resumeText?: string | null; fileName?: string | null } = {}): boolean => {
      if (!canSend()) return false;
      const send: LastSend = { kind: 'task', task, resumeText: opts.resumeText ?? null, fileName: opts.fileName ?? null };
      if (blockedByKey(send)) return false;
      void start(send);
      return true;
    },
    [canSend, start, blockedByKey],
  );

  /**
   * 입력창의 보내기. PDF 만 붙이고 글이 없으면 가져오기 작업, 글이 있으면 원문을 붙인 채팅입니다.
   * 버튼 작업만 되는 키면 글 칸이 잠겨 있으므로 붙인 PDF 만 가져오기로 보냅니다. 키를 바꾸기 전에 쳐 둔 글은
   * 보내지도 지우지도 않고 칸에 남깁니다(채팅이 되는 키로 바꾸면 이어서 보낼 수 있게).
   */
  const submitComposer = useCallback(() => {
    const trimmed = input.trim();
    if ((!trimmed && !attachment) || !canSend()) return;
    const file = attachment;
    if (file && (!trimmed || tasksOnly)) {
      setAttachment(null);
      if (!trimmed) setInput('');
      void start({ kind: 'task', task: { kind: 'import_resume' }, resumeText: file.text, fileName: file.name });
      return;
    }
    const send: LastSend = { kind: 'chat', text: trimmed, resumeText: file?.text ?? null, fileName: file?.name ?? null };
    if (blockedByKey(send)) return;
    setInput('');
    setAttachment(null);
    void start(send);
  }, [input, attachment, canSend, start, tasksOnly, blockedByKey]);

  /**
   * 직전 전송을 그대로 재현한다(작업이면 작업을 그대로).
   *
   * 예전에는 마지막 사용자 메시지를 찾아 다시 보냈는데, 보내는 함수가 사용자 말풍선을 다시 추가하므로
   * **같은 메시지가 두 번** 보였고, 첨부했던 이력서 텍스트는 `null`로 넘겨서 영영 사라졌습니다.
   * 이제 원본 인자를 보관해 두었다가 실패한 교환만 지우고 replay합니다.
   */
  const retry = useCallback(() => {
    if (isLoading || inFlight()) return;
    const prevSend = lastSendRef.current;
    if (!prevSend) return;
    // 키를 바꿔 이 보내기가 막히면 실패한 교환도 남겨 둡니다(잘라 낸 뒤 막히면 기록만 사라집니다)
    if (blockedByKey(prevSend)) return;

    /* 실패한 교환을 통째로 잘라냅니다.
     * 마지막 사용자 메시지까지 되짚어 올라가 그 지점부터 버립니다:
     * 부분 응답이 남아 있어도 확실히 제거됩니다.
     * (이전 구현은 내용이 있는 assistant 말풍선을 만나면 멈춰서 사용자
     *  메시지를 남겼고, 결과적으로 같은 메시지가 두 번 보였습니다.) */
    const lastUserIdx = messages.map((m) => m.role).lastIndexOf('user');
    const cleaned = lastUserIdx >= 0 ? messages.slice(0, lastUserIdx) : messages;

    setMessages(cleaned);
    void start(prevSend, cleaned);
  }, [isLoading, messages, start, blockedByKey, inFlight]);

  const applyInvite = useCallback(
    (code: string) => {
      setInviteCode(code);
      setHasInvite(true);
      setLastResponseId(null);
      focusInput();
    },
    [focusInput],
  );

  const applyKey = useCallback(
    (key: string) => {
      setUserApiKey(key);
      setUserKey(key);
      setLastResponseId(null);
      focusInput();
    },
    [focusInput],
  );

  return {
    messages,
    currentAgent,
    isLoading,
    statusKey,
    input,
    setInput,
    attachment,
    setAttachment,
    keyboardOpen,
    choices,
    posting,
    lastSearch,
    /* AI 사용 상태 */
    access,
    byok,
    userKey,
    usingOwnKey,
    aiLocked,
    /** 실제로 보내질 방문자 키의 공급자 (운영자 키로 돌면 null) */
    keyProvider,
    /** 그 키로는 버튼 작업만 됩니다: 자유 채팅 · 공고 검색 · 채팅으로 만들기를 잠급니다 */
    tasksOnly,
    /** 마지막 보내기가 채팅 · 공고 검색이었고 지금 키로는 다시 보낼 수 없음 (재시도 단추를 잠급니다) */
    retryLocked: tasksOnly && lastSendNeedsLoop,
    applyInvite,
    applyKey,
    forgetUserKey,
    /* 행동 */
    sendChat,
    runTask,
    submitComposer,
    retry,
    stop,
    newConversation,
    /* DOM */
    scrollRef,
    textareaRef,
  };
}

export type AgentSession = ReturnType<typeof useAgentSession>;
