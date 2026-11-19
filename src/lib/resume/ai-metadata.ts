/**
 * 내보내기 파일의 AI 메타데이터
 * ------------------------------------------------------------------
 * 에이전트가 쓴 칸(`provenance.ts`)이 하나라도 있으면 파일에 같은 정보를 남깁니다. 사람이 쓴 내용과
 * 모델 출력이 섞인 문서라 IPTC `compositeWithTrainedAlgorithmicMedia` 를 씁니다.
 *
 *  - JSON: 최상위 `generator` · `aiGenerated` · `digitalSourceType` · `aiFields`. 다시 읽는 쪽
 *    (`coerceResume`)은 모르는 키를 버리므로 이 필드가 있어도 없어도 같은 이력서로 읽힙니다.
 *  - Markdown: 끝에 HTML 주석 한 줄(렌더하면 보이지 않음)
 *  - DOCX: 문서 속성(설명)과 사용자 지정 속성
 *  - PDF: 브라우저 인쇄로 만들어 넣을 자리가 없습니다. Chromium 은 <title> 말고 다른 메타 태그를
 *    PDF 에 옮기지 않습니다(2026-11-19 확인). TECHNICAL.md §14 참고.
 */

import { DIGITAL_SOURCE_TYPE, GENERATOR } from '@/lib/ai-label';
import type { ResumeDocument } from './schema';

const NOTE = `AI-assisted: some fields were written by ${GENERATOR}.`;

export function toResumeJson(doc: ResumeDocument, aiFields: Iterable<string>): string {
  const fields = [...aiFields].sort();
  const ai = fields.length > 0;
  return JSON.stringify(
    {
      generator: GENERATOR,
      aiGenerated: ai,
      ...(ai ? { digitalSourceType: DIGITAL_SOURCE_TYPE.composite, aiFields: fields } : {}),
      ...doc,
    },
    null,
    2,
  );
}

export function withMarkdownAiNote(markdown: string, aiAssisted: boolean): string {
  if (!aiAssisted) return markdown;
  return `${markdown.trimEnd()}\n\n<!-- ${NOTE} digitalSourceType: ${DIGITAL_SOURCE_TYPE.composite} -->\n`;
}

/** `new Document({...})` 에 펼쳐 넣는 속성 */
export function docxAiProperties(aiAssisted: boolean): {
  description?: string;
  customProperties: Array<{ name: string; value: string }>;
} {
  return {
    ...(aiAssisted ? { description: NOTE } : {}),
    customProperties: [
      { name: 'Generator', value: GENERATOR },
      { name: 'AIGenerated', value: String(aiAssisted) },
      ...(aiAssisted ? [{ name: 'DigitalSourceType', value: DIGITAL_SOURCE_TYPE.composite }] : []),
    ],
  };
}
