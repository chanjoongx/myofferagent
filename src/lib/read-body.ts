/**
 * 요청 본문 읽기: 형식 확인과 바이트 상한.
 *
 * `req.arrayBuffer()` 는 본문 전체를 메모리에 올린 뒤에야 길이를 알려 줍니다.
 * content-length 가 없는 chunked 본문은 헤더 검사도 지나가므로, 아주 큰 본문이
 * 상한 검사보다 먼저 isolate 메모리를 차지할 수 있었습니다(2026-11-16 보안 검토).
 * 여기서는 읽으면서 세고, 상한을 넘는 순간 스트림을 끊습니다.
 */

/** 상한까지 읽은 바이트. 넘으면 읽기를 멈추고 null. 본문이 없으면 빈 배열. */
export async function readBodyCapped(req: Request, max: number): Promise<Uint8Array | null> {
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * `application/json` 인지(매개변수 · 대소문자 무시).
 *
 * 다른 사이트의 페이지는 text/plain 같은 단순 요청을 preflight 없이 이 API 로 보낼 수
 * 있습니다. JSON 만 받으면 다른 출처의 요청은 preflight 를 거쳐야 하고, 이 API 는
 * CORS 를 허용하지 않으므로 브라우저가 보내지 않습니다.
 */
export function isJsonContentType(value: string | null): boolean {
  if (!value) return false;
  return value.split(';')[0].trim().toLowerCase() === 'application/json';
}
