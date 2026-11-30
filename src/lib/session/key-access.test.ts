import { describe, expect, it } from 'vitest';
import { t as translate } from '@/lib/i18n';
import { keyAccess, keyLabel, needsAgentLoop } from './key-access';

const tail = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4';
const OPENAI = `sk-proj-${tail}`;
const ANTHROPIC = `sk-ant-api03-${tail}`;
const GOOGLE = `AIza${tail}_-abc1234`;

describe('keyAccess', () => {
  it('OpenAI 키는 잠그지 않는다', () => {
    expect(keyAccess(true, OPENAI)).toEqual({ provider: 'openai', tasksOnly: false });
  });

  it('Anthropic · Google 키는 버튼 작업만', () => {
    expect(keyAccess(true, ANTHROPIC)).toEqual({ provider: 'anthropic', tasksOnly: true });
    expect(keyAccess(true, GOOGLE)).toEqual({ provider: 'google', tasksOnly: true });
  });

  it('보내지 않는 키로는 잠그지 않는다 (BYOK 꺼짐 · 키 없음: 운영자 키로 돈다)', () => {
    expect(keyAccess(false, ANTHROPIC)).toEqual({ provider: null, tasksOnly: false });
    expect(keyAccess(true, null)).toEqual({ provider: null, tasksOnly: false });
  });

  it('모양이 아닌 값은 공급자 없음', () => {
    expect(keyAccess(true, 'not-a-key')).toEqual({ provider: null, tasksOnly: false });
  });
});

describe('needsAgentLoop', () => {
  it('자유 채팅과 공고 검색만 에이전트 루프가 필요하다', () => {
    expect(needsAgentLoop({ kind: 'chat' })).toBe(true);
    expect(
      needsAgentLoop({
        kind: 'task',
        task: { kind: 'job_search', filters: { role: 'SWE', level: 'new_grad', locations: [], workMode: 'any', needsSponsorship: false } },
      }),
    ).toBe(true);
  });

  it('버튼 작업 여섯 가지는 필요 없다', () => {
    const posting = { text: 'We are hiring.' };
    for (const task of [
      { kind: 'import_resume' as const },
      { kind: 'ats_check' as const },
      { kind: 'match' as const, posting },
      { kind: 'improve_bullets' as const, section: 'experience' as const, id: 'exp1' },
      { kind: 'draft_bullets' as const, section: 'experience' as const, id: 'exp1', notes: 'cache' },
      { kind: 'cover_letter' as const, posting, tone: 'concise' as const, length: 'standard' as const },
    ]) {
      expect(needsAgentLoop({ kind: 'task', task }), task.kind).toBe(false);
    }
  });
});

describe('keyLabel', () => {
  it('회사와 모델 이름을 화면 언어로 붙인다', () => {
    expect(keyLabel('anthropic', (k, p) => translate('ko', k, p))).toBe('Anthropic(Claude) 키');
    expect(keyLabel('google', (k, p) => translate('en', k, p))).toBe('Google (Gemini) key');
  });
});
