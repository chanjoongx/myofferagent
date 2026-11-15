import { describe, expect, it } from 'vitest';
import { classifyUserKeyError } from './provider-errors';

const apiError = (status: number, code: string | undefined, message: string) =>
  Object.assign(new Error(message), { status, code });

describe('classifyUserKeyError', () => {
  it('maps a 401 or invalid_api_key to KEY_REJECTED', () => {
    expect(classifyUserKeyError(apiError(401, 'invalid_api_key', 'Incorrect API key provided'))).toBe('KEY_REJECTED');
    expect(classifyUserKeyError(new Error('401 Incorrect API key provided: sk-ab***'))).toBe('KEY_REJECTED');
  });

  it('maps insufficient_quota to KEY_QUOTA', () => {
    expect(classifyUserKeyError(apiError(429, 'insufficient_quota', 'You exceeded your current quota'))).toBe('KEY_QUOTA');
  });

  it('maps missing model access to KEY_NO_MODEL', () => {
    expect(classifyUserKeyError(apiError(404, 'model_not_found', 'The model does not exist'))).toBe('KEY_NO_MODEL');
    expect(classifyUserKeyError(apiError(403, undefined, 'Project does not have access to model gpt-5.5'))).toBe('KEY_NO_MODEL');
  });

  it('looks through wrapped causes', () => {
    const wrapped = new Error('Model call failed', { cause: apiError(401, 'invalid_api_key', 'bad key') });
    expect(classifyUserKeyError(wrapped)).toBe('KEY_REJECTED');
  });

  it('returns null for ordinary failures', () => {
    expect(classifyUserKeyError(apiError(429, 'rate_limit_exceeded', 'Rate limit reached'))).toBeNull();
    expect(classifyUserKeyError(apiError(500, undefined, 'server error'))).toBeNull();
    expect(classifyUserKeyError('boom')).toBeNull();
    expect(classifyUserKeyError(null)).toBeNull();
  });
});
