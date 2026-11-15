import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { callJson, callText } from './openai-client';
import { z } from 'zod';

describe('openai-client: 공급자 설정 없이는 부르지 않음', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('llm 이 없으면 환경(운영자 키)으로 되돌아가지 않고 요청 전에 오류', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubEnv('OPENAI_API_KEY', 'sk-operator-should-not-be-used');
    await expect(callText('s', 'u', {})).rejects.toThrow('LLM 설정이 없습니다');
    await expect(callJson(z.object({ a: z.string() }), 's', 'u', {})).rejects.toThrow('LLM 설정이 없습니다');
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
