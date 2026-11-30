/**
 * 공고 검색 작업 → Job Scout 에 보낼 사용자 메시지
 * ------------------------------------------------------------------
 * 검색은 유료 웹 검색을 여러 번 태우는 에이전트 루프라 직행 파이프라인으로 바꾸지 않습니다.
 * 대신 화면의 필터를 서버가 정해진 문장으로 조립해, 사용자가 무엇을 쳤느냐에 따라 조건이
 * 빠지거나(지역 · 스폰서십) 되묻기가 붙는 일을 없앱니다. 정규식 의도 감지와 Triage 는 건너뜁니다.
 *
 * 사용자 값은 전부 `inlineValue` 로 줄바꿈 · 울타리 마커를 걷어 한 줄로 넣습니다. 이 문장은
 * 사용자 턴으로 가므로 신뢰 등급이 오르지는 않지만, 목록 구조를 깨뜨리지 못하게 합니다.
 *
 * 순수 함수입니다(`server-only` 없음, 단위 테스트가 직접 읽습니다).
 */

import type { JobLevel, JobSearchFilters, WorkMode } from '@/lib/types';
import { inlineValue } from '@/lib/agents/sanitize';

const LEVEL_TEXT: Record<JobLevel, string> = {
  intern: 'internship (I am a student)',
  new_grad: 'new grad / university graduate roles',
  entry: 'entry level (up to about 2 years of experience)',
};

const WORK_MODE_TEXT: Record<WorkMode, string> = {
  any: 'any (remote, hybrid, or onsite)',
  remote: 'remote only',
  hybrid: 'hybrid only',
  onsite: 'onsite only',
};

/** 역할이 비면 이력서의 목표 직무, 그것도 없으면 일반 이름으로 찾습니다 */
const DEFAULT_ROLE = 'Software Engineer';

export function composeJobSearchMessage(filters: JobSearchFilters, fallbackRole = ''): string {
  const role = inlineValue(filters.role || fallbackRole || DEFAULT_ROLE, 120);
  const locations = filters.locations.map((l) => inlineValue(l, 80)).filter(Boolean);
  const keywords = filters.keywords ? inlineValue(filters.keywords, 200) : '';

  const lines = [
    'Find currently open job postings that match these filters. Treat every filter as a hard constraint.',
    '',
    `- Role: ${role}`,
    `- Level: ${LEVEL_TEXT[filters.level]}`,
    `- Location: ${locations.length > 0 ? locations.join('; ') : 'anywhere in the United States'}`,
    `- Work mode: ${WORK_MODE_TEXT[filters.workMode]}`,
    filters.needsSponsorship
      ? '- Work authorization: I need US visa sponsorship. Leave out postings that say they do not sponsor or that require existing US work authorization. Keep postings that do not mention it and mark their sponsorship as unknown.'
      : '- Work authorization: I am already authorized to work in the US, so sponsorship does not matter.',
  ];
  if (keywords) lines.push(`- Extra keywords: ${keywords}`);
  lines.push(
    '',
    'Search now without asking me follow-up questions, then report the postings with report_jobs.',
  );
  return lines.join('\n');
}
