/**
 * 에이전트가 쓴 칸의 경로 저장소 (`provenance.ts` 참고)
 * ------------------------------------------------------------------
 * 이력서 정본(`store.ts`)과 따로 둡니다. 정본은 매 턴 서버로 가고 스키마가 모르는 키를 버리므로,
 * 출처를 문서 안에 넣으면 서버를 한 번 거칠 때마다 사라집니다. 쓰기는 에이전트 응답이 이력서를
 * 바꿀 때만 일어나 디바운스가 필요 없습니다. 다른 탭과는 storage 이벤트로 맞춥니다.
 */

import { isPathList } from './provenance';

const STORAGE_KEY = 'moa.resume.ai.v1';
const EMPTY: readonly string[] = Object.freeze([]);

let current: readonly string[] | null = null;
const listeners = new Set<() => void>();
let syncAttached = false;

function parse(raw: string | null): readonly string[] {
  if (!raw) return EMPTY;
  try {
    const v: unknown = JSON.parse(raw);
    return isPathList(v) ? v : EMPTY;
  } catch {
    return EMPTY;
  }
}

function read(): readonly string[] {
  if (current === null) {
    if (typeof window === 'undefined') return EMPTY;
    try {
      current = parse(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      current = EMPTY;
    }
  }
  return current;
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeAiPaths(onChange: () => void): () => void {
  if (!syncAttached && typeof window !== 'undefined') {
    syncAttached = true;
    window.addEventListener('storage', (e) => {
      if (e.key !== STORAGE_KEY) return;
      current = parse(e.newValue);
      notify();
    });
  }
  listeners.add(onChange);
  return () => {
    listeners.delete(onChange);
  };
}

export function getAiPathsSnapshot(): readonly string[] {
  return read();
}

export function getAiPathsServerSnapshot(): readonly string[] {
  return EMPTY;
}

export function setAiPaths(next: readonly string[]): void {
  current = next.length === 0 ? EMPTY : [...next];
  try {
    if (current.length === 0) window.localStorage.removeItem(STORAGE_KEY);
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  } catch {
    /* 저장소가 막힌 브라우저: 이 탭에서만 기억 */
  }
  notify();
}

/** 이력서 삭제와 함께 지웁니다 */
export function clearAiPaths(): void {
  setAiPaths(EMPTY);
}
