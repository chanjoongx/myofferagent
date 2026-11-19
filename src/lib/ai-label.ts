/**
 * AI 결과 표시 (사람용 표시 + 기계 판독 속성)
 * ------------------------------------------------------------------
 * EU AI Act 제50조와 한국 AI 기본법 제31조를 염두에 둔 합리적인 구현입니다(법률 검토 전).
 *  - 화면: AI 가 만든 결과 옆에 짧은 표시(`AiBadge`)
 *  - HTML: 결과를 감싸는 요소에 `data-ai-generated` 와 IPTC `digitalSourceType`
 *  - 파일: 내보내기 메타데이터(`lib/resume/ai-metadata.ts`)
 *
 * 두 종류를 나눕니다.
 *  - generated: 모델이 통째로 만든 것(채팅 답 · 커버레터 · 공고 카드 · 매칭 카드)
 *  - composite: 사람 입력이나 규칙 계산과 모델 출력이 섞인 것(에이전트가 쓴 이력서 칸 · ATS 카드)
 */

export const GENERATOR = 'My Offer Agent';

export const DIGITAL_SOURCE_TYPE = {
  generated: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia',
  composite: 'http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia',
} as const;

export type AiKind = keyof typeof DIGITAL_SOURCE_TYPE;

/** AI 결과를 감싸는 요소에 펼쳐 넣는 속성 */
export function aiAttrs(kind: AiKind): {
  'data-ai-generated': 'true';
  'data-digital-source-type': string;
} {
  return {
    'data-ai-generated': 'true',
    'data-digital-source-type': DIGITAL_SOURCE_TYPE[kind],
  };
}
