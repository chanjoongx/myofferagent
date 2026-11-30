import { TaskError } from '@/lib/tasks/errors';

/** 공고 읽기에서 나는 작업 오류. 화면은 이 코드로 "본문을 붙여 넣어 주세요" 같은 안내를 고릅니다 */
export type PostingErrorCode =
  | 'POSTING_BLOCKED_HOST'
  | 'POSTING_UNREADABLE'
  | 'POSTING_URL_INVALID'
  | 'POSTING_REQUIRED';

export class PostingError extends TaskError {
  declare readonly code: PostingErrorCode;

  constructor(code: PostingErrorCode, detail?: string) {
    super(code, detail);
    this.name = 'PostingError';
  }
}
