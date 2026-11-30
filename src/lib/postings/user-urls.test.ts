import { describe, expect, it } from 'vitest';
import { extractUrls, isUserProvidedUrl } from './user-urls';

describe('extractUrls', () => {
  it('글 속의 주소를 모으고 끝의 문장 부호를 뗀 것도 함께 남긴다', () => {
    const urls = extractUrls('이 공고 봐줘: https://acme.com/jobs/1. 그리고 (https://beta.io/careers/42)');
    expect(urls).toContain('https://acme.com/jobs/1');
    expect(urls).toContain('https://beta.io/careers/42');
  });

  it('괄호로 끝나는 진짜 주소도 잃지 않는다', () => {
    expect(extractUrls('https://en.wikipedia.org/wiki/Foo_(bar)')).toContain('https://en.wikipedia.org/wiki/Foo_(bar)');
  });

  it('주소가 없으면 빈 배열, 상한을 넘기지 않는다', () => {
    expect(extractUrls('주소 없이 그냥 질문')).toEqual([]);
    const many = Array.from({ length: 100 }, (_, i) => `https://a.com/${i}`).join(' ');
    expect(extractUrls(many, 10).length).toBeLessThanOrEqual(10);
  });
});

describe('isUserProvidedUrl', () => {
  const typed = extractUrls('https://boards.greenhouse.io/acme/jobs/123?gh_src=abc 이거 분석해줘, http://old.example.com/job/9 도');

  it('사용자가 적은 그대로면 통과', () => {
    expect(isUserProvidedUrl('https://boards.greenhouse.io/acme/jobs/123?gh_src=abc', typed)).toBe(true);
  });

  it('쿼리를 떼는 것 · 끝 빗금 · 호스트 대소문자 · http 를 https 로 올리는 것은 통과', () => {
    expect(isUserProvidedUrl('https://boards.greenhouse.io/acme/jobs/123', typed)).toBe(true);
    expect(isUserProvidedUrl('https://Boards.Greenhouse.io/acme/jobs/123/', typed)).toBe(true);
    expect(isUserProvidedUrl('https://old.example.com/job/9', typed)).toBe(true);
  });

  it('쿼리를 보태거나 바꾸면 거절 (이력서 내용을 실어 보내는 통로)', () => {
    expect(isUserProvidedUrl('https://boards.greenhouse.io/acme/jobs/123?d=jamie%40example.com', typed)).toBe(false);
    expect(isUserProvidedUrl('https://boards.greenhouse.io/acme/jobs/123?gh_src=abc&d=secret', typed)).toBe(false);
  });

  it('다른 호스트 · 다른 경로 · 사용자 정보가 든 주소 · 주소가 아닌 값은 거절', () => {
    expect(isUserProvidedUrl('https://attacker.example/acme/jobs/123', typed)).toBe(false);
    expect(isUserProvidedUrl('https://boards.greenhouse.io/acme/jobs/123/extra', typed)).toBe(false);
    expect(isUserProvidedUrl('https://user:pass@boards.greenhouse.io/acme/jobs/123', typed)).toBe(false);
    expect(isUserProvidedUrl('not a url', typed)).toBe(false);
    expect(isUserProvidedUrl('https://boards.greenhouse.io/acme/jobs/123', [])).toBe(false);
  });
});
