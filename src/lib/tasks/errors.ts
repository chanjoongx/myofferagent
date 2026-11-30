/**
 * 안내형 작업의 오류
 * ------------------------------------------------------------------
 * 작업이 사용자가 고칠 수 있는 까닭으로 멈추면(이력서가 없음 · 공고를 못 읽음 · 항목이 없음)
 * `error` 이벤트의 message 로 코드만 보냅니다. 화면이 자기 언어로 바꿔 보여 주고,
 * POSTING_BLOCKED_HOST · POSTING_UNREADABLE 이면 본문을 붙여 넣는 칸으로 안내합니다.
 *
 * message 에는 코드와 짧은 까닭만 넣습니다. route 가 오류 메시지를 로그에 남기므로
 * 공고 본문 · 이력서 · 주소 같은 사용자 값은 넣지 않습니다.
 *
 * `server-only` 를 import 하지 않습니다: 화면과 단위 테스트가 이 파일을 읽습니다.
 */

import type { TaskErrorCode } from '@/lib/types';

export class TaskError extends Error {
  constructor(
    readonly code: TaskErrorCode,
    detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'TaskError';
  }
}

/** 작업 오류면 그 코드, 아니면 null */
export function taskErrorCode(err: unknown): TaskErrorCode | null {
  return err instanceof TaskError ? err.code : null;
}
