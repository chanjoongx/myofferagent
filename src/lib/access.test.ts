import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { decideAccess, getAgentAccess, isByokEnabled, safeEqual } from './access';

const KEY = 'sk-proj-' + 'a1B2c3D4e5F6g7H8i9J0_-kLmN';

const denial = (body: Parameters<typeof decideAccess>[0]) => {
  const d = decideAccess(body);
  return d.ok ? null : d.denial;
};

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

describe('decideAccess: operator key', () => {
  it('denies everything while closed', () => {
    vi.stubEnv('AGENT_ACCESS', 'closed');
    vi.stubEnv('AGENT_INVITE_CODE', 'correct-horse-battery');
    expect(denial({ inviteCode: 'correct-horse-battery' })).toBe('AGENT_CLOSED');
  });

  it('allows everyone when open', () => {
    vi.stubEnv('AGENT_ACCESS', 'open');
    expect(decideAccess({})).toEqual({ ok: true, grant: { keySource: 'operator' } });
  });

  it('invite mode needs the exact code from the body', () => {
    vi.stubEnv('AGENT_ACCESS', 'invite');
    vi.stubEnv('AGENT_INVITE_CODE', 'correct-horse-battery');
    expect(denial({ inviteCode: 'correct-horse-battery' })).toBeNull();
    expect(denial({ inviteCode: ' correct-horse-battery ' })).toBeNull();
    expect(denial({ inviteCode: 'correct-horse-batter' })).toBe('INVITE_REQUIRED');
    expect(denial({ inviteCode: '' })).toBe('INVITE_REQUIRED');
    expect(denial({ inviteCode: 42 })).toBe('INVITE_REQUIRED');
    expect(denial({})).toBe('INVITE_REQUIRED');
  });

  it('treats a missing, short or non-ASCII configured code as not configured', () => {
    vi.stubEnv('AGENT_ACCESS', 'invite');
    vi.stubEnv('AGENT_INVITE_CODE', '');
    expect(denial({ inviteCode: '' })).toBe('INVITE_REQUIRED');
    vi.stubEnv('AGENT_INVITE_CODE', 'short');
    expect(denial({ inviteCode: 'short' })).toBe('INVITE_REQUIRED');
    vi.stubEnv('AGENT_INVITE_CODE', 'correct horse battery');
    expect(denial({ inviteCode: 'correct horse battery' })).toBe('INVITE_REQUIRED');
  });
});

describe('decideAccess: visitor key (BYOK)', () => {
  it('is on by default and only `off` turns it off', () => {
    vi.stubEnv('AGENT_BYOK', '');
    expect(isByokEnabled()).toBe(true);
    vi.stubEnv('AGENT_BYOK', 'no');
    expect(isByokEnabled()).toBe(true);
    vi.stubEnv('AGENT_BYOK', ' OFF ');
    expect(isByokEnabled()).toBe(false);
  });

  it('uses the visitor key even while the operator key is closed', () => {
    vi.stubEnv('AGENT_ACCESS', 'closed');
    expect(decideAccess({ apiKey: ` ${KEY} ` })).toEqual({
      ok: true,
      grant: { keySource: 'user', apiKey: KEY, provider: 'openai' },
    });
  });

  it('carries the provider decided by the key shape (OpenAI · Anthropic · Google)', () => {
    vi.stubEnv('AGENT_ACCESS', 'closed');
    const ant = 'sk-ant-api03-' + 'Ab1_-'.repeat(8);
    const goo = 'AIza' + 'Sy9_-'.repeat(7);
    expect(decideAccess({ apiKey: ant })).toEqual({ ok: true, grant: { keySource: 'user', apiKey: ant, provider: 'anthropic' } });
    expect(decideAccess({ apiKey: ` ${goo}\n` })).toEqual({ ok: true, grant: { keySource: 'user', apiKey: goo, provider: 'google' } });
    expect(decideAccess({ apiKey: KEY })).toEqual({ ok: true, grant: { keySource: 'user', apiKey: KEY, provider: 'openai' } });
  });

  it('prefers the visitor key over an open operator key', () => {
    vi.stubEnv('AGENT_ACCESS', 'open');
    const d = decideAccess({ apiKey: KEY });
    expect(d.ok && d.grant.keySource).toBe('user');
  });

  it('rejects keys that do not look like any supported provider key', () => {
    vi.stubEnv('AGENT_ACCESS', 'open');
    for (const bad of [
      'sk-short',
      'pk-' + 'a'.repeat(30),
      'sk-' + 'a'.repeat(20) + ' b',
      'sk-' + 'ㅁ'.repeat(25),
      'sk-ant-short',
      'AIza' + 'a'.repeat(10),
      'aiza' + 'a'.repeat(35),
      'AIza' + 'a'.repeat(30) + '.x',
    ]) {
      expect(denial({ apiKey: bad })).toBe('KEY_INVALID');
    }
  });

  it('refuses visitor keys when BYOK is off, without falling back to the operator key', () => {
    vi.stubEnv('AGENT_ACCESS', 'open');
    vi.stubEnv('AGENT_BYOK', 'off');
    expect(denial({ apiKey: KEY })).toBe('BYOK_DISABLED');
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
