import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { checkAgentAccess, getAgentAccess, safeEqual } from './access';

const req = (code?: string) =>
  new Request('https://example.test/api/agent', {
    method: 'POST',
    headers: code === undefined ? {} : { 'x-invite-code': code },
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('getAgentAccess', () => {
  it('defaults to closed when unset', () => {
    vi.stubEnv('AGENT_ACCESS', '');
    expect(getAgentAccess()).toBe('closed');
  });

  it('stays closed on typos and unknown values', () => {
    for (const v of ['opne', 'true', '1', 'yes', 'public', ' ']) {
      vi.stubEnv('AGENT_ACCESS', v);
      expect(getAgentAccess()).toBe('closed');
    }
  });

  it('accepts open and invite, case and space insensitive', () => {
    vi.stubEnv('AGENT_ACCESS', ' Open ');
    expect(getAgentAccess()).toBe('open');
    vi.stubEnv('AGENT_ACCESS', 'INVITE');
    expect(getAgentAccess()).toBe('invite');
  });
});

describe('checkAgentAccess', () => {
  it('denies everything while closed', () => {
    vi.stubEnv('AGENT_ACCESS', 'closed');
    vi.stubEnv('AGENT_INVITE_CODE', 'correct-horse-battery');
    expect(checkAgentAccess(req('correct-horse-battery'))).toBe('AGENT_CLOSED');
  });

  it('allows everyone when open', () => {
    vi.stubEnv('AGENT_ACCESS', 'open');
    expect(checkAgentAccess(req())).toBeNull();
  });

  it('invite mode needs the exact code', () => {
    vi.stubEnv('AGENT_ACCESS', 'invite');
    vi.stubEnv('AGENT_INVITE_CODE', 'correct-horse-battery');
    expect(checkAgentAccess(req('correct-horse-battery'))).toBeNull();
    expect(checkAgentAccess(req(' correct-horse-battery '))).toBeNull();
    expect(checkAgentAccess(req('correct-horse-batter'))).toBe('INVITE_REQUIRED');
    expect(checkAgentAccess(req(''))).toBe('INVITE_REQUIRED');
    expect(checkAgentAccess(req())).toBe('INVITE_REQUIRED');
  });

  it('treats a missing or short invite code as not configured', () => {
    vi.stubEnv('AGENT_ACCESS', 'invite');
    vi.stubEnv('AGENT_INVITE_CODE', '');
    expect(checkAgentAccess(req(''))).toBe('INVITE_REQUIRED');
    vi.stubEnv('AGENT_INVITE_CODE', 'short');
    expect(checkAgentAccess(req('short'))).toBe('INVITE_REQUIRED');
  });

  it('treats a code with spaces or non-ASCII characters as not configured', () => {
    // 브라우저가 헤더로 보낼 수 없는 코드라 맞출 방법이 없습니다
    vi.stubEnv('AGENT_ACCESS', 'invite');
    vi.stubEnv('AGENT_INVITE_CODE', 'correct horse battery');
    expect(checkAgentAccess(req('correct horse battery'))).toBe('INVITE_REQUIRED');
    vi.stubEnv('AGENT_INVITE_CODE', '초대코드초대코드초대코드');
    expect(checkAgentAccess(req('abc'))).toBe('INVITE_REQUIRED');
  });
});

describe('safeEqual', () => {
  it('compares full content and length', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
    expect(safeEqual('', '')).toBe(true);
    expect(safeEqual('초대코드', '초대코드')).toBe(true);
  });

  it('still compares past the fixed span', () => {
    expect(safeEqual('a'.repeat(300), 'a'.repeat(300))).toBe(true);
    expect(safeEqual('a'.repeat(300), 'a'.repeat(299) + 'b')).toBe(false);
  });
});
