import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { offerChoices } from './interaction-tools';
import { createContext, type AppContext } from '../context';
import type { RunContext } from '@openai/agents';

const runContextFor = (ctx: AppContext) => ({ context: ctx }) as RunContext<AppContext>;

describe('offer_choices', () => {
  it('보기를 emitted.choices 에 남기고, 같은 라벨은 하나로 합친다', async () => {
    const ctx = createContext({});
    const out = await offerChoices.invoke(
      runContextFor(ctx),
      JSON.stringify({
        question: ' 다음은 어느 섹션? ',
        options: [
          { label: '경력', description: '' },
          { label: ' 경력 ', description: '중복' },
          { label: '프로젝트', description: '사이드 프로젝트' },
        ],
        multiple: false,
        allowOther: true,
      }),
    );
    expect(JSON.parse(String(out))).toMatchObject({ ok: true });
    expect(ctx.emitted.choices).toEqual({
      question: '다음은 어느 섹션?',
      options: [{ label: '경력' }, { label: '프로젝트', description: '사이드 프로젝트' }],
      multiple: false,
      allowOther: true,
    });
  });

  it('서로 다른 보기가 둘 미만이면 보이지 않고 글로 물으라고 돌려준다', async () => {
    const ctx = createContext({});
    const out = await offerChoices.invoke(
      runContextFor(ctx),
      JSON.stringify({
        question: 'Continue?',
        options: [
          { label: 'Yes', description: '' },
          { label: 'yes', description: '' },
        ],
        multiple: false,
        allowOther: false,
      }),
    );
    expect(JSON.parse(String(out))).toMatchObject({ ok: false });
    expect(ctx.emitted.choices).toBeNull();
  });

  it('한 실행에서 두 번 부르면 마지막 것이 남는다', async () => {
    const ctx = createContext({});
    const call = (q: string) =>
      offerChoices.invoke(
        runContextFor(ctx),
        JSON.stringify({ question: q, options: [{ label: 'A', description: '' }, { label: 'B', description: '' }], multiple: true, allowOther: false }),
      );
    await call('first');
    await call('second');
    expect(ctx.emitted.choices?.question).toBe('second');
    expect(ctx.emitted.choices?.multiple).toBe(true);
  });
});
