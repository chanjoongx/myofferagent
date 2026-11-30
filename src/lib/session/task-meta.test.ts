import { describe, expect, it } from 'vitest';
import { dict, t as translate } from '@/lib/i18n';
import { KEY_TASKS_ONLY } from '@/lib/key-shape';
import { errorText } from './task-meta';

const ko = (k: string, p?: Record<string, string>) => translate('ko', k, p);
const en = (k: string, p?: Record<string, string>) => translate('en', k, p);

describe('errorText', () => {
  it('KEY_TASKS_ONLY: 채팅 · 공고 검색에는 OpenAI 키가 필요하다고 화면 언어로', () => {
    expect(errorText(KEY_TASKS_ONLY, ko, { sentInvite: false })).toBe(dict.ko['chat.keyTasksOnly']);
    expect(errorText(KEY_TASKS_ONLY, en, { sentInvite: false })).toBe(dict.en['chat.keyTasksOnly']);
    expect(dict.ko['chat.keyTasksOnly']).toContain('OpenAI');
    expect(dict.en['chat.keyTasksOnly']).toContain('OpenAI');
  });

  it('키 오류 문구는 특정 회사를 말하지 않는다 (세 공급자 공용)', () => {
    for (const code of ['KEY_REJECTED', 'KEY_INVALID', 'KEY_QUOTA', 'KEY_NO_MODEL']) {
      expect(errorText(code, ko, { sentInvite: false }), code).not.toMatch(/OpenAI|Anthropic|Google/);
      expect(errorText(code, en, { sentInvite: false }), code).not.toMatch(/OpenAI|Anthropic|Google/);
    }
  });

  it('모르는 코드는 그대로', () => {
    expect(errorText('SOMETHING_NEW', ko, { sentInvite: false })).toBe('SOMETHING_NEW');
  });
});
