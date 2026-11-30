import { describe, expect, it } from 'vitest';
import { detectKeyProvider, keySupportsAgentLoop } from './key-shape';

const tail = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4';

describe('detectKeyProvider', () => {
  it('앞머리로 공급자를 정한다', () => {
    expect(detectKeyProvider(`sk-proj-${tail}`)).toBe('openai');
    expect(detectKeyProvider(`sk-${tail}`)).toBe('openai');
    expect(detectKeyProvider(`sk-ant-api03-${tail}`)).toBe('anthropic');
    expect(detectKeyProvider(`AIza${tail}_-abc1234`)).toBe('google');
  });

  it('sk-ant- 는 OpenAI 로 읽지 않는다', () => {
    expect(detectKeyProvider(`sk-ant-${tail}`)).toBe('anthropic');
  });

  it('앞뒤 공백은 떼고 본다', () => {
    expect(detectKeyProvider(`  sk-ant-${tail}\n`)).toBe('anthropic');
  });

  it('모양이 아니면 null', () => {
    expect(detectKeyProvider('')).toBeNull();
    expect(detectKeyProvider('sk-short')).toBeNull();
    expect(detectKeyProvider('AIza-short')).toBeNull();
    expect(detectKeyProvider(`sk-${tail} extra`)).toBeNull();
    expect(detectKeyProvider(`sk-${tail}한글`)).toBeNull();
    expect(detectKeyProvider(`Bearer sk-${tail}`)).toBeNull();
    expect(detectKeyProvider(`gsk_${tail}`)).toBeNull();
  });
});

describe('keySupportsAgentLoop', () => {
  it('에이전트 루프는 OpenAI 키에서만', () => {
    expect(keySupportsAgentLoop('openai')).toBe(true);
    expect(keySupportsAgentLoop('anthropic')).toBe(false);
    expect(keySupportsAgentLoop('google')).toBe(false);
  });
});
