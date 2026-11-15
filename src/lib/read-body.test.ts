import { describe, expect, it } from 'vitest';
import { isJsonContentType, readBodyCapped } from './read-body';

function chunkedRequest(chunks: Uint8Array[]): Request {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
  return new Request('https://x.test/api/agent', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
}

describe('readBodyCapped', () => {
  it('상한 안이면 조각을 이어 붙여 그대로 돌려줌', async () => {
    const out = await readBodyCapped(chunkedRequest([new Uint8Array([1, 2]), new Uint8Array([3])]), 3);
    expect(out && Array.from(out)).toEqual([1, 2, 3]);
  });

  it('끝없는 chunked 본문도 상한을 넘는 순간 멈추고 스트림을 끊음', async () => {
    let pulled = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(1024));
      },
      cancel() {
        cancelled = true;
      },
    });
    const req = new Request('https://x.test/api/agent', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    expect(await readBodyCapped(req, 10_000)).toBeNull();
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(20);
  });

  it('본문이 없으면 빈 배열', async () => {
    const out = await readBodyCapped(new Request('https://x.test/api/agent', { method: 'POST' }), 10);
    expect(out?.byteLength).toBe(0);
  });
});

describe('isJsonContentType', () => {
  it('application/json 만 받음(매개변수 · 대소문자 무시)', () => {
    expect(isJsonContentType('application/json')).toBe(true);
    expect(isJsonContentType('application/json; charset=utf-8')).toBe(true);
    expect(isJsonContentType('Application/JSON')).toBe(true);
    expect(isJsonContentType('text/plain')).toBe(false);
    expect(isJsonContentType('application/x-www-form-urlencoded')).toBe(false);
    expect(isJsonContentType('application/jsonp')).toBe(false);
    expect(isJsonContentType(null)).toBe(false);
  });
});
