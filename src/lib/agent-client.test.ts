import { describe, expect, it } from 'vitest';
import { isApiKeyShape, maskApiKey } from './agent-client';

const tail = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4';

describe('isApiKeyShape', () => {
  it('세 공급자의 키 모양을 모두 받는다', () => {
    expect(isApiKeyShape(`sk-proj-${tail}`)).toBe(true);
    expect(isApiKeyShape(`sk-${tail}`)).toBe(true);
    expect(isApiKeyShape(`sk-ant-api03-${tail}`)).toBe(true);
    expect(isApiKeyShape(`AIza${tail}_-abc1234`)).toBe(true);
  });

  it('모양이 아니면 받지 않는다', () => {
    expect(isApiKeyShape('')).toBe(false);
    expect(isApiKeyShape('sk-short')).toBe(false);
    expect(isApiKeyShape('AIza-short')).toBe(false);
    expect(isApiKeyShape(`gsk_${tail}`)).toBe(false);
    expect(isApiKeyShape(`sk-${tail} extra`)).toBe(false);
    expect(isApiKeyShape(`Bearer sk-${tail}`)).toBe(false);
  });

  it('앞뒤 공백이 붙은 값은 저장된 값이 손상된 것으로 보고 받지 않는다', () => {
    expect(isApiKeyShape(` sk-ant-api03-${tail}`)).toBe(false);
    expect(isApiKeyShape(`AIza${tail}_-abc1234\n`)).toBe(false);
  });
});

describe('maskApiKey', () => {
  it('앞 일곱 글자와 끝 네 글자만 보인다', () => {
    expect(maskApiKey(`sk-ant-api03-${tail}`)).toBe('sk-ant-…M3n4');
    expect(maskApiKey(`AIza${tail}_-abc1234`)).toBe('AIzaA1b…1234');
  });
});
