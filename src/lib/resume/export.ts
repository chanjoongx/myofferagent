/**
 * 이력서 내보내기 (클라이언트 전용)
 * ------------------------------------------------------------------
 * PDF · LaTeX(.tex · Overleaf) · DOCX · Markdown · JSON 을 담당합니다.
 *
 * **PDF 전략: 브라우저 인쇄 엔진 사용**
 * jsPDF + html2canvas 같은 조합은 이력서를 *이미지로 래스터화*하기 때문에
 * ATS가 텍스트를 한 글자도 읽지 못합니다. 이력서에서는 치명적입니다.
 * 브라우저 인쇄는 텍스트를 선택 가능한 실제 텍스트로 유지하고,
 * 폰트 임베딩·페이지 나눔도 브라우저가 알아서 합니다.
 *
 * 인쇄하는 문서는 화면 미리보기와 같은 Jake's Resume 판(`render/print-jake.ts`)입니다(2026-11-30 부터).
 * 미리보기와 같은 모델 · 같은 CSS 라 줄바꿈과 쪽 수가 미리보기 그대로 나옵니다.
 *
 * 기존 구현은 `window.open()` + `document.write()`를 썼는데
 * (a) 팝업 차단기에 막히고 (b) `document.write`는 폐기 예정 API였습니다.
 * 여기서는 **숨긴 iframe + `srcdoc`** 을 씁니다. 팝업 차단 대상이 아니고,
 * 문서를 통째로 넘기므로 파싱 단계가 아예 없습니다.
 */

import type { ResumeDocument } from './schema';
import { toMarkdown } from './render/markdown';
import { resumeFileName } from './render/shared';
import { toJakePrintHtml } from './render/print-jake';
import { jakeFontChecks } from './render/jake-css';
import type { JakeDensity } from './render/jake-model';
import { toLatex, type LatexOptions } from './render/latex';
import { openInOverleaf } from './render/overleaf';
import { toResumeJson, withMarkdownAiNote } from './ai-metadata';

/**
 * 파일에 남길 출처. `aiFields` 는 에이전트가 쓴 칸의 경로(`provenance.ts`)이고, 비어 있으면
 * 사람이 쓴 이력서로 보고 AI 표시를 넣지 않습니다.
 */
export interface ExportProvenance {
  aiFields?: Iterable<string>;
}

/** Blob을 파일로 다운로드시킨다. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // revoke는 다음 틱에. 즉시 호출하면 일부 브라우저에서 다운로드가 취소됩니다.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function downloadText(content: string, fileName: string, mime: string): void {
  downloadBlob(new Blob([content], { type: `${mime};charset=utf-8` }), fileName);
}

/* ────────────────────────────────────────────
   텍스트 계열 내보내기
   ──────────────────────────────────────────── */

export function exportMarkdown(doc: ResumeDocument, aiAssisted = false): void {
  downloadText(withMarkdownAiNote(toMarkdown(doc), aiAssisted), resumeFileName(doc, 'md'), 'text/markdown');
}

/** 정본 JSON. 백업용이며, 최상위의 AI 메타데이터 필드는 다시 읽을 때 버려집니다(ai-metadata.ts) */
export function exportJson(doc: ResumeDocument, aiFields: Iterable<string> = []): void {
  downloadText(toResumeJson(doc, aiFields), resumeFileName(doc, 'json'), 'application/json');
}

/* ────────────────────────────────────────────
   LaTeX (Jake's Resume)
   ────────────────────────────────────────────
 * 미국 CS 지원자가 가장 많이 쓰는 한 장짜리 양식의 소스를 그대로 냅니다. 이 앱은 TeX 를 돌리지
 * 못하므로(Workers) PDF 는 사용자가 Overleaf 나 자기 컴퓨터에서 컴파일합니다. 앱 안의 PDF 는 같은
 * 모양을 HTML 로 옮긴 판을 브라우저가 인쇄합니다(아래 exportPdf). */

export interface LatexExportOptions {
  density?: LatexOptions['density'];
  aiAssisted?: boolean;
}

/** `.tex` 파일로 받는다 */
export function exportTex(doc: ResumeDocument, options: LatexExportOptions = {}): void {
  const { tex } = toLatex(doc, options);
  downloadText(tex, resumeFileName(doc, 'tex'), 'application/x-tex');
}

/**
 * Overleaf 새 프로젝트로 연다. 이력서 내용이 Overleaf(외부 서비스)로 나가므로 화면은 그 사실을
 * 단추 옆에 적어 두고, 사용자가 누른 클릭 처리기 안에서 바로 부릅니다(await 뒤에 부르면 팝업 차단).
 */
export function openResumeInOverleaf(doc: ResumeDocument, options: LatexExportOptions = {}): boolean {
  return openInOverleaf(toLatex(doc, options));
}

/* ────────────────────────────────────────────
   PDF: 숨긴 iframe + 브라우저 인쇄
   ──────────────────────────────────────────── */

export interface PdfExportOptions {
  /** 미리보기에 지금 적용된 밀도(자동이면 고른 결과). 같아야 쪽 수가 미리보기와 같습니다 */
  density?: JakeDensity;
  aiAssisted?: boolean;
}

/** 글꼴을 기다리는 상한. 글꼴 요청이 멈춰도 인쇄 창은 뜨게 합니다(대체 글꼴로라도) */
const FONT_WAIT_MS = 8_000;

/**
 * 인쇄 대화상자를 띄운다. 사용자가 "PDF로 저장"을 고르면
 * 텍스트가 살아 있는 ATS 친화 PDF가 만들어집니다.
 *
 * 브라우저가 인쇄 대화상자를 닫는 시점을 알려주지 않는 경우가 있어
 * `afterprint` 이벤트와 타임아웃을 함께 걸어 iframe을 정리합니다.
 */
export function exportPdf(doc: ResumeDocument, options: PdfExportOptions = {}): Promise<void> {
  return new Promise((resolve) => {
    const density: JakeDensity = options.density === 'compact' ? 'compact' : 'normal';
    const html = toJakePrintHtml(doc, { density, aiAssisted: options.aiAssisted === true });

    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('tabindex', '-1');
    /* 심층 방어: 스크립트 실행을 아예 막습니다.
     * `allow-scripts`가 없으므로 문서 안의 <script>는 실행되지 않습니다(print-jake.ts 가 모든 입력을
     * 이스케이프하므로 알려진 우회는 없지만, 한 군데라도 빠지는 날을 대비한 2차 방어).
     * `allow-same-origin`은 남깁니다. 부모가 print() · fonts 를 부르고, 빼면 문서가 다른 출처가 되어
     * /fonts/lm/ 글꼴을 받지 못합니다. */
    iframe.setAttribute('sandbox', 'allow-same-origin allow-modals');
    // 화면 밖으로 밀어 둡니다. display:none이면 일부 브라우저가 인쇄를 거부합니다.
    iframe.style.cssText =
      'position:fixed;right:0;bottom:0;width:1px;height:1px;opacity:0;border:0;pointer-events:none;';

    let done = false;
    const cleanup = () => {
      if (done) return;
      done = true;
      iframe.remove();
      resolve();
    };

    iframe.onload = () => {
      const win = iframe.contentWindow;
      if (!win) {
        cleanup();
        return;
      }
      /* 문서에 붙는 순간 빈 문서(about:blank)의 load 가 먼저 오는 브라우저가 있습니다. 거기서 사슬을
       * 시작하면 빈 문서에 print() 를 부르고, 60초 정리 타이머도 인쇄 창이 열리기 전에 걸립니다. */
      if (win.document.URL === 'about:blank') return;

      win.addEventListener('afterprint', cleanup, { once: true });

      /* Latin Modern 을 다 받은 뒤 인쇄합니다. 예전처럼 정해진 시간(250ms)만 기다리면 첫 인쇄가
       * 대체 글꼴로 나와 줄바꿈 · 쪽 수가 미리보기와 달라졌습니다. */
      const fonts = win.document.fonts;
      const loaded = fonts
        ? Promise.all(jakeFontChecks(density).map((f) => fonts.load(f))).then(() => fonts.ready)
        : Promise.resolve();
      const timeout = new Promise((r) => setTimeout(r, FONT_WAIT_MS));
      Promise.race([loaded, timeout])
        .catch(() => {
          /* 글꼴 실패: 대체 글꼴로라도 인쇄합니다 */
        })
        .then(() => {
          if (done) return;
          try {
            win.focus();
            win.print();
          } catch {
            /* 인쇄 차단: 조용히 정리 */
          }
          // afterprint를 발화시키지 않는 브라우저 대비 안전망
          setTimeout(cleanup, 60_000);
        });
    };

    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}

/* ────────────────────────────────────────────
   DOCX
   ──────────────────────────────────────────── */

/**
 * .docx로 내보낸다.
 *
 * 미국 채용에서 `.docx`는 여전히 널리 요구되고, 일부 ATS는 PDF보다
 * Word 문서를 더 안정적으로 파싱합니다.
 *
 * `docx` 패키지는 무겁기 때문에 **동적 import**로 분리했습니다.
 * 실제로 DOCX를 누르는 사용자만 번들을 내려받습니다.
 */
export async function exportDocx(doc: ResumeDocument, aiAssisted = false): Promise<void> {
  const { toDocxBlob } = await import('./render/docx');
  const blob = await toDocxBlob(doc, { aiAssisted });
  downloadBlob(blob, resumeFileName(doc, 'docx'));
}

/** 파일로 받는 형식. Overleaf 는 파일이 아니라 새 탭이라 `openResumeInOverleaf` 를 따로 부릅니다 */
export const EXPORT_FORMATS = ['pdf', 'tex', 'docx', 'md', 'json'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ExportOptions extends ExportProvenance {
  /** PDF · .tex 의 밀도. 미리보기에 지금 적용된 값을 넘깁니다 */
  density?: JakeDensity;
}

export async function exportResume(
  doc: ResumeDocument,
  format: ExportFormat,
  options: ExportOptions = {},
): Promise<void> {
  const aiFields = [...(options.aiFields ?? [])];
  const aiAssisted = aiFields.length > 0;
  switch (format) {
    case 'pdf':
      // 브라우저 인쇄 PDF 에는 메타데이터를 넣을 수 없습니다(ai-metadata.ts 머리 주석). HTML 쪽에만 남깁니다
      return exportPdf(doc, { density: options.density, aiAssisted });
    case 'tex':
      return exportTex(doc, { density: options.density, aiAssisted });
    case 'docx':
      return exportDocx(doc, aiAssisted);
    case 'md':
      return exportMarkdown(doc, aiAssisted);
    case 'json':
      return exportJson(doc, aiFields);
  }
}
