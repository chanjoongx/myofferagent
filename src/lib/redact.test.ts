import { describe, expect, it } from 'vitest';
import { redactSecrets } from './redact';

describe('redactSecrets', () => {
  it('masks OpenAI-style keys, keeping only the prefix', () => {
    const out = redactSecrets('Incorrect API key provided: sk-proj-AbCdEf1234567890xyz.');
    expect(out).toBe('Incorrect API key provided: sk-proj***.');
    expect(out).not.toContain('AbCdEf');
  });

  it('masks every key in the text and bearer tokens', () => {
    const out = redactSecrets('a sk-abcdefghijklmnop b Bearer tok_123456 c sk-svcacct-ZZZZZZZZZZZZ');
    expect(out).not.toMatch(/abcdefghijklmnop|tok_123456|ZZZZZZZZZZZZ/);
    expect(out).toContain('Bearer ***');
  });

  it("also masks the provider's own partial mask (first and last characters)", () => {
    const out = redactSecrets('Incorrect API key provided: sk-testb***************2095. You can find');
    expect(out).toBe('Incorrect API key provided: sk-test***. You can find');
    expect(out).not.toContain('2095');
  });

  it('masks Anthropic keys with the existing sk- rule', () => {
    const out = redactSecrets('bad key sk-ant-api03-AbCdEf1234567890_xyz-QRSTuvwx done');
    expect(out).toBe('bad key sk-ant*** done');
    expect(out).not.toMatch(/api03|AbCdEf|QRSTuvwx/);
  });

  it('masks Google API keys, also inside a query string', () => {
    const out = redactSecrets('API key not valid: AIzaSyD-abc_1234567890XYZabcdefghij0 and ?key=AIzaSyQQQQQQQQQQ&x=1');
    expect(out).toBe('API key not valid: AIza*** and ?key=AIza***&x=1');
    expect(out).not.toMatch(/SyD|QQQQ/);
  });

  it('leaves ordinary text alone', () => {
    const text = 'The task-runner skipped 3 items; ask-me later.';
    expect(redactSecrets(text)).toBe(text);
  });
});
