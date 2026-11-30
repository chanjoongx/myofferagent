import { describe, expect, it } from 'vitest';
import { APIError } from '@anthropic-ai/sdk';
import { classifyUserKeyError, isOutputLimitError } from './provider-errors';

const apiError = (status: number, code: string | undefined, message: string) =>
  Object.assign(new Error(message), { status, code });

/** Anthropic SDK 가 응답에서 만드는 것과 같은 오류(상태별 하위 클래스) */
const anthropicError = (status: number, error: Record<string, unknown>) =>
  APIError.generate(status, { type: 'error', error, request_id: 'req_test' }, undefined, new Headers());

describe('classifyUserKeyError: Anthropic (SDK 타입 클래스)', () => {
  it('가짜 키로 본 모양: 401 authentication_error 는 KEY_REJECTED (실측 2026-11-30)', () => {
    const err = anthropicError(401, { type: 'authentication_error', message: 'invalid x-api-key' });
    expect(err.constructor.name).toBe('AuthenticationError');
    expect(classifyUserKeyError(err)).toBe('KEY_REJECTED');
  });

  it('문서 기준(미확인): 402 billing_error · 지출 상한 429 는 KEY_QUOTA', () => {
    expect(classifyUserKeyError(anthropicError(402, { type: 'billing_error', message: 'billing' }))).toBe('KEY_QUOTA');
    const cap = anthropicError(429, {
      type: 'rate_limit_error',
      message: 'spend cap',
      details: { error_code: 'enforced_spend_limit_reached' },
    });
    expect(classifyUserKeyError(cap)).toBe('KEY_QUOTA');
  });

  it('문서 기준(미확인): 모델 없음 404 는 KEY_NO_MODEL, 다른 404 는 아님', () => {
    expect(classifyUserKeyError(anthropicError(404, { type: 'not_found_error', message: 'model: claude-opus-5-5' }))).toBe(
      'KEY_NO_MODEL',
    );
    expect(classifyUserKeyError(anthropicError(404, { type: 'not_found_error', message: 'Not found' }))).toBeNull();
  });

  it('보통 속도 제한 · 과부하 · 잘못된 요청은 키 문제가 아니다', () => {
    expect(classifyUserKeyError(anthropicError(429, { type: 'rate_limit_error', message: 'slow down' }))).toBeNull();
    expect(classifyUserKeyError(anthropicError(529, { type: 'overloaded_error', message: 'Overloaded' }))).toBeNull();
    expect(classifyUserKeyError(anthropicError(400, { type: 'invalid_request_error', message: 'bad' }))).toBeNull();
  });
});

describe('classifyUserKeyError: Google (Gemini 의 OpenAI 호환 엔드포인트)', () => {
  it('가짜 키로 본 모양: 400 INVALID_ARGUMENT "Please pass a valid API key" 는 KEY_REJECTED (실측 2026-11-30)', () => {
    expect(classifyUserKeyError(apiError(400, 'INVALID_ARGUMENT', 'Please pass a valid API key'))).toBe('KEY_REJECTED');
  });

  it('같은 400 이라도 키 이야기가 아니면 키 문제가 아니다', () => {
    expect(classifyUserKeyError(apiError(400, 'INVALID_ARGUMENT', 'Invalid value at messages[0]'))).toBeNull();
  });

  it('문서 기준(미확인): 402 · quota_exceeded 는 KEY_QUOTA, rate_limit_exceeded 는 아님, model_not_found 는 KEY_NO_MODEL', () => {
    expect(classifyUserKeyError(apiError(402, 'payment_required', 'Prepay credits depleted'))).toBe('KEY_QUOTA');
    expect(classifyUserKeyError(apiError(429, 'quota_exceeded', 'daily quota'))).toBe('KEY_QUOTA');
    expect(classifyUserKeyError(apiError(429, 'rate_limit_exceeded', 'per-minute limit'))).toBeNull();
    expect(classifyUserKeyError(apiError(404, 'NOT_FOUND', 'models/gemini-x is not found'))).toBe('KEY_NO_MODEL');
  });
});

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

  it('recognizes an output-limit stop from any client (HTTP 200 with code length)', () => {
    expect(isOutputLimitError(Object.assign(new Error('cut'), { status: 200, code: 'length' }))).toBe(true);
    expect(isOutputLimitError(Object.assign(new Error('refused'), { status: 200, code: 'refusal' }))).toBe(false);
    expect(isOutputLimitError(Object.assign(new Error('bad'), { status: 400, code: 'length' }))).toBe(false);
    expect(isOutputLimitError(new Error('plain'))).toBe(false);
    expect(isOutputLimitError(null)).toBe(false);
  });

  it('returns null for ordinary failures', () => {
    expect(classifyUserKeyError(apiError(429, 'rate_limit_exceeded', 'Rate limit reached'))).toBeNull();
    expect(classifyUserKeyError(apiError(500, undefined, 'server error'))).toBeNull();
    expect(classifyUserKeyError('boom')).toBeNull();
    expect(classifyUserKeyError(null)).toBeNull();
  });
});
