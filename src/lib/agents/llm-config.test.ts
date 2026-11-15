import { describe, expect, it } from 'vitest';
import { getLlmConfig } from './llm-config';

describe('getLlmConfig', () => {
  it('defaults to OpenAI with the existing models and key name', () => {
    const cfg = getLlmConfig({ OPENAI_API_KEY: 'sk-test' });
    expect(cfg.provider).toBe('openai');
    expect(cfg.baseURL).toBe('https://api.openai.com/v1');
    expect(cfg.apiKey).toBe('sk-test');
    expect(cfg.models).toEqual({ standard: 'gpt-5.5', fast: 'gpt-5.4-mini' });
    expect(cfg.agentReasoning).toBeUndefined();
    expect(cfg.rawReasoning).toBeUndefined();
  });

  it('keeps honoring the legacy OPENAI_MODEL_* overrides for OpenAI', () => {
    const cfg = getLlmConfig({ OPENAI_MODEL_STANDARD: 'gpt-5.4', OPENAI_MODEL_FAST: 'gpt-5.4-nano' });
    expect(cfg.models).toEqual({ standard: 'gpt-5.4', fast: 'gpt-5.4-nano' });
  });

  it('switches base URL, key, models and reasoning for Meta', () => {
    const cfg = getLlmConfig({ LLM_PROVIDER: ' Meta ', META_API_KEY: 'LLM_1_x', OPENAI_API_KEY: 'sk-ignored' });
    expect(cfg.provider).toBe('meta');
    expect(cfg.baseURL).toBe('https://api.meta.ai/v1');
    expect(cfg.apiKey).toBe('LLM_1_x');
    expect(cfg.apiKeyEnv).toBe('META_API_KEY');
    expect(cfg.models.standard).toBe('muse-spark-1.3');
    expect(cfg.agentReasoning).toBe('low');
    expect(cfg.rawReasoning).toBe('minimal');
  });

  it('does not apply OpenAI model overrides to Meta', () => {
    const cfg = getLlmConfig({ LLM_PROVIDER: 'meta', OPENAI_MODEL_STANDARD: 'gpt-5.4' });
    expect(cfg.models.standard).toBe('muse-spark-1.3');
  });

  it('LLM_MODEL_* and LLM_REASONING_EFFORT override any provider', () => {
    const cfg = getLlmConfig({ LLM_PROVIDER: 'meta', LLM_MODEL_STANDARD: 'muse-spark-2', LLM_REASONING_EFFORT: 'MEDIUM' });
    expect(cfg.models.standard).toBe('muse-spark-2');
    expect(cfg.agentReasoning).toBe('medium');
  });

  it('ignores unknown providers and effort values', () => {
    expect(getLlmConfig({ LLM_PROVIDER: 'anthropic' }).provider).toBe('openai');
    expect(getLlmConfig({ LLM_PROVIDER: 'meta', LLM_REASONING_EFFORT: 'none' }).agentReasoning).toBe('low');
  });

  it('treats blank keys as missing', () => {
    expect(getLlmConfig({ OPENAI_API_KEY: '   ' }).apiKey).toBeUndefined();
  });
});
