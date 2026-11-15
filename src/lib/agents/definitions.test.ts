import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { Agent } from '@openai/agents';
import * as definitions from './definitions';

describe('agent definitions', () => {
  it('leave the model to the Runner', () => {
    // SDK 는 에이전트의 model 을 Runner 의 model 보다 먼저 씁니다. 정의에 모델을 적으면
    // LLM_PROVIDER=meta 로 바꿔도 모듈을 불러온 시점의 모델 이름이 남습니다(runner.ts 머리말).
    const agents = Object.values(definitions).filter((v) => v instanceof Agent);
    expect(agents).toHaveLength(6);
    for (const agent of agents) expect(agent.model, agent.name).toBe(Agent.DEFAULT_MODEL_PLACEHOLDER);
  });
});
