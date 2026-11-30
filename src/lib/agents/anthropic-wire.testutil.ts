/**
 * 테스트 전용: 완성된 Anthropic 메시지 하나를 Messages API 의 SSE 응답으로 풉니다.
 * 한 번에 받는 호출도 스트림으로 받으므로(`anthropic-client.ts` 의 `receive`), 모의 응답도 SSE 여야 합니다.
 * 블록은 content_block_start 에 통째로 싣고, 사용량은 시작과 끝에 같은 값을 둡니다.
 */
export function anthropicSse(message: Record<string, unknown>): Response {
  const { content, stop_reason, stop_sequence, stop_details, usage, ...head } = message;
  const ev = (type: string, data: Record<string, unknown>) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  const blocks = (content ?? []) as Array<Record<string, unknown>>;
  const wire = [
    ev('message_start', { message: { ...head, content: [], stop_reason: null, stop_sequence: null, usage } }),
    ...blocks.flatMap((block, index) => [
      ev('content_block_start', { index, content_block: block }),
      ev('content_block_stop', { index }),
    ]),
    ev('message_delta', {
      delta: { stop_reason, stop_sequence: stop_sequence ?? null, ...(stop_details ? { stop_details } : {}) },
      usage,
    }),
    ev('message_stop', {}),
  ].join('');
  return new Response(wire, { status: 200, headers: { 'Content-Type': 'text/event-stream', 'request-id': 'req_test' } });
}
