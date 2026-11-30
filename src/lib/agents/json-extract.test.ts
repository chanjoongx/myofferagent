import { describe, expect, it } from 'vitest';
import { extractJsonObject, parseModelJson } from './json-extract';

describe('parseModelJson', () => {
  it('올바른 JSON 은 원문 그대로 읽는다(OpenAI 응답과 결과가 같음)', () => {
    const samples = ['{"a":1}', '  {"a":"}{"}\n', '{"nested":{"b":[1,2,{"c":"x"}]}}', '[1,2]', '"text"', '42'];
    for (const raw of samples) {
      expect(parseModelJson(raw)).toEqual(JSON.parse(raw));
    }
  });

  it('코드 울타리를 걷는다', () => {
    expect(parseModelJson('```json\n{"score": 20, "items": ["a"]}\n```')).toEqual({ score: 20, items: ['a'] });
    expect(parseModelJson('```\n{"a":true}\n```')).toEqual({ a: true });
  });

  it('앞뒤 설명 글을 걷고 가장 바깥 객체만 읽는다', () => {
    const raw = 'Here is the result:\n{"a": {"b": "c}"}, "d": "say \\"{hi}\\""}\nLet me know if {anything} else.';
    expect(parseModelJson(raw)).toEqual({ a: { b: 'c}' }, d: 'say "{hi}"' });
  });

  it('객체가 없거나 깨졌으면 SyntaxError 를 던진다(callJson 이 복구 재시도)', () => {
    expect(() => parseModelJson('no json here')).toThrow(SyntaxError);
    expect(() => parseModelJson('{"a": ')).toThrow(SyntaxError);
  });
});

describe('extractJsonObject', () => {
  it('짝이 맞는 첫 객체를 돌려준다', () => {
    expect(extractJsonObject('x {"a":{"b":1}} y {"c":2}')).toBe('{"a":{"b":1}}');
  });

  it('짝이 끝까지 안 맞으면 마지막 } 까지, { 가 없으면 원문', () => {
    expect(extractJsonObject('pre {"a": "unterminated }')).toBe('{"a": "unterminated }');
    expect(extractJsonObject('nothing')).toBe('nothing');
  });
});
