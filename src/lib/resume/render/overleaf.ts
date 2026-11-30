/**
 * Overleaf 에서 열기
 * ------------------------------------------------------------------
 * Overleaf 공식 API(2026-11-30 확인): `https://www.overleaf.com/docs` 로 폼을 POST 하면 그 내용으로
 * 새 프로젝트를 만들어 엽니다.
 *  - `encoded_snip`: 파일 내용을 `encodeURIComponent` 한 값
 *  - `engine`: pdflatex | xelatex | lualatex | latex_dvipdf
 *
 * fetch 가 아니라 폼 제출인 이유: 사용자의 Overleaf 로그인(쿠키)으로 새 탭에서 열려야 하고, 응답을 이 앱이
 * 읽을 필요가 없습니다. 이 사이트 CSP 의 `form-action` 에 overleaf.com 이 열려 있어야 합니다.
 * 이력서 내용이 Overleaf 로 나가므로 사용자가 누른 단추에서만 부릅니다.
 */

import type { LatexOutput } from './latex';

export const OVERLEAF_DOCS_URL = 'https://www.overleaf.com/docs';

export interface OverleafForm {
  action: string;
  fields: Record<string, string>;
}

/** 순수 함수: 제출할 폼의 주소와 숨은 칸 */
export function overleafForm(output: LatexOutput): OverleafForm {
  return {
    action: OVERLEAF_DOCS_URL,
    fields: {
      encoded_snip: encodeURIComponent(output.tex),
      engine: output.engine,
    },
  };
}

/**
 * 숨은 폼을 만들어 새 탭으로 제출하고 바로 지운다. 브라우저가 아니면 false.
 *
 * 클릭 처리기 안에서 바로(await 없이) 불러야 팝업 차단에 걸리지 않습니다.
 */
export function openInOverleaf(output: LatexOutput): boolean {
  if (typeof document === 'undefined') return false;
  const { action, fields } = overleafForm(output);

  const form = document.createElement('form');
  form.method = 'POST';
  form.action = action;
  form.target = '_blank';
  // 새 탭이 window.opener 로 이 앱을 건드리지 못하게 합니다
  form.setAttribute('rel', 'noopener');
  form.acceptCharset = 'UTF-8';
  form.style.display = 'none';

  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }

  document.body.appendChild(form);
  try {
    form.submit();
  } finally {
    form.remove();
  }
  return true;
}
