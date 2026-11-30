import 'server-only';

/**
 * 대화 상호작용 도구
 * ------------------------------------------------------------------
 * 답이 몇 가지로 좁혀지는 질문("다음엔 어느 섹션?", "어떤 어조로?")을 에이전트가 글로 물으면
 * 사용자는 보기를 다시 타자로 쳐야 하고, 그 답이 오타 · 다른 말로 와서 경로가 흔들립니다.
 * `offer_choices` 는 보기를 입력창 위의 버튼으로 내고, 고른 라벨이 평범한 사용자 메시지로 갑니다.
 */

import { tool } from '@openai/agents';
import { z } from 'zod';
import type { ChoicePrompt } from '@/lib/types';
import { ctxOf, type AppContext } from '../context';
import type { RunContext } from '@openai/agents';

type Ctx = RunContext<AppContext> | undefined;

export const offerChoices = tool({
  name: 'offer_choices',
  description:
    'Shows 2-6 tappable answer buttons above the chat input. Use it for questions whose answer is one of a few options ' +
    '(yes or no, which section to work on next, which posting to pick, which tone). The label the user taps is sent back ' +
    'to you as their next message. Do not use it when the answer needs free-form detail ("what did you do in this role?").',
  parameters: z.object({
    question: z.string().max(200).describe('The question, in the conversation language.'),
    options: z
      .array(
        z.object({
          label: z.string().max(80).describe('Short button text, in the conversation language.'),
          description: z.string().max(160).default('').describe('Optional one-line hint under the label. Empty for none.'),
        }),
      )
      .min(2)
      .max(6),
    multiple: z.boolean().default(false).describe('True if the user may pick more than one.'),
    allowOther: z.boolean().default(false).describe('True if the user may type an answer that is not listed.'),
  }),
  execute: async (input, runContext: Ctx): Promise<string> => {
    const ctx = ctxOf(runContext);

    // 같은 라벨이 둘이면 버튼이 구분되지 않습니다. 대소문자 · 공백 차이까지 하나로 봅니다
    const seen = new Set<string>();
    const options: ChoicePrompt['options'] = [];
    for (const o of input.options) {
      const label = o.label.trim();
      const key = label.toLowerCase().replace(/\s+/g, ' ');
      if (!label || seen.has(key)) continue;
      seen.add(key);
      const description = o.description.trim();
      options.push(description ? { label, description } : { label });
    }
    if (options.length < 2) {
      return JSON.stringify({
        ok: false,
        note: 'Offer at least two distinct options, or ask the question in plain text instead.',
      });
    }

    // 한 실행에서 여러 번 부르면 마지막 것만 남습니다(화면에는 보기 묶음이 하나뿐)
    ctx.emitted.choices = {
      question: input.question.trim(),
      options,
      multiple: input.multiple,
      allowOther: input.allowOther,
    };
    return JSON.stringify({
      ok: true,
      note:
        'The options are shown to the user as buttons. End your turn now with one short sentence. ' +
        'Do not repeat or list the options in your message.',
    });
  },
  errorFunction: () =>
    'offer_choices failed: give 2-6 options with labels up to 80 characters, or ask the question in plain text.',
});
