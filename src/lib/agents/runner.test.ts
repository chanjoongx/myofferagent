import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { getLlmConfig } from './llm-config';
import { getRunner, LlmConfigError } from './runner';

describe('getRunner: 에이전트 루프를 못 도는 설정', () => {
  it('Anthropic · Google 방문자 키 설정으로는 Runner 를 만들지 않고, 오류에 키를 넣지 않는다', () => {
    const keys = [
      { apiKey: 'sk-ant-api03-' + 'r'.repeat(40), provider: 'anthropic' as const },
      { apiKey: 'AIza' + 'r'.repeat(35), provider: 'google' as const },
    ];
    for (const user of keys) {
      const cfg = getLlmConfig({}, user);
      expect(() => getRunner(cfg)).toThrow(LlmConfigError);
      try {
        getRunner(cfg);
      } catch (err) {
        expect((err as Error).message).not.toContain(user.apiKey);
      }
    }
  });

  it('OpenAI 방문자 키는 지금처럼 Runner 를 만든다', () => {
    const cfg = getLlmConfig({}, { apiKey: 'sk-proj-' + 'r'.repeat(30), provider: 'openai' });
    expect(() => getRunner(cfg)).not.toThrow();
  });
});
