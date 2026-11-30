"use client";

/**
 * 미리보기 밀도 고르기([자동] [11pt] [10pt])를 기억합니다
 * ------------------------------------------------------------------
 * localStorage `moa.resume.density.v1` 에 둡니다. 읽기 · 쓰기는 모두 try/catch 이고, 저장소가 막혀 있으면
 * (사파리 사생활 보호 모드 등) 이 탭의 메모리에만 둡니다. 서버는 늘 'auto' 로 그려 하이드레이션이 어긋나지
 * 않게 `useSyncExternalStore` 로 읽습니다(이력서 저장소 `lib/resume/store.ts` 와 같은 방식).
 */

import { useSyncExternalStore } from "react";
import type { JakeDensity } from "@/lib/resume/render/jake-model";

export type DensityChoice = "auto" | JakeDensity;

export const DENSITY_KEY = "moa.resume.density.v1";

const isChoice = (v: unknown): v is DensityChoice => v === "auto" || v === "normal" || v === "compact";

let memory: DensityChoice = "auto";
const listeners = new Set<() => void>();

function read(): DensityChoice {
  try {
    const v = window.localStorage.getItem(DENSITY_KEY);
    if (isChoice(v)) return v;
  } catch {
    /* 저장소 막힘: 메모리 값 */
  }
  return memory;
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  // 다른 탭에서 바꾼 값도 따라갑니다
  const onStorage = (e: StorageEvent) => {
    if (e.key === DENSITY_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function setDensityChoice(next: DensityChoice): void {
  if (!isChoice(next)) return;
  memory = next;
  try {
    window.localStorage.setItem(DENSITY_KEY, next);
  } catch {
    /* 저장 실패: 메모리 값으로 이 탭에서만 기억 */
  }
  listeners.forEach((l) => l());
}

export function useDensityChoice(): DensityChoice {
  return useSyncExternalStore(subscribe, read, () => "auto");
}
