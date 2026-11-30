"use client";

/**
 * Jake's Resume 모양의 종이(화면 미리보기)
 * ------------------------------------------------------------------
 * 인쇄 문서(`print-jake.ts`)와 같은 모델 · 같은 요소 나무(`jake-tree.ts`) · 같은 CSS(`jake-css.ts`)를 그려
 * 줄바꿈이 인쇄 판, 나아가 LaTeX 판과 같습니다. 종이는 늘 실제 크기(8.5in)로 그리고, 화면에 맞춘 축소는
 * `PaperFrame` 이 transform 으로 합니다(폭을 줄이면 줄바꿈이 바뀌기 때문).
 *
 * 사용자 글자는 React 가 이스케이프합니다. `dangerouslySetInnerHTML` 은 `<style>` 하나에만 쓰고, 그 문자열은
 * 밀도 값으로만 만든 것이라 사용자 입력이 없습니다(<style> 의 글자를 React 에 맡기면 `>` 가 `&gt;` 로 바뀌어
 * 자식 선택자가 깨집니다).
 *
 * 종이 안 색 · 글자는 `jakeCss` 하나로만 정합니다(Tailwind 를 섞지 않음: 화면과 인쇄가 달라지므로).
 */

import { createElement, useMemo, type KeyboardEvent, type ReactNode } from "react";
import { aiAttrs } from "@/lib/ai-label";
import type { ResumeDocument } from "@/lib/resume/schema";
import { jakeCss } from "@/lib/resume/render/jake-css";
import { jakeModel, type JakeDensity, type PaperSection } from "@/lib/resume/render/jake-model";
import { jakeRootClass, jakeTree, type JakeChild } from "@/lib/resume/render/jake-tree";

export interface ResumePaperProps {
  doc: ResumeDocument;
  density: JakeDensity;
  /** 에이전트가 쓴 칸의 경로(`lib/resume/provenance.ts`). 그 칸에서 나온 요소에 AI 표시 속성을 붙입니다 */
  aiFields?: ReadonlySet<string>;
  /**
   * 종이 위 항목을 누르면(또는 Enter · Space) 편집으로 보냅니다.
   * section · id: 머리 `basics` · `basics`, 요약 `basics` · `summary`, 항목 `<섹션>` · 항목 id,
   * 기술 줄 `skills` · `languages` | `frameworks` | `tools` | `other`.
   */
  onSelect?: (section: PaperSection, id: string) => void;
  className?: string;
  /** 섹션 순서 · 졸업 예정 판단의 기준일(테스트 고정용) */
  now?: Date;
}

export default function ResumePaper({ doc, density, aiFields, onSelect, className, now }: ResumePaperProps) {
  const d: JakeDensity = density === "compact" ? "compact" : "normal";
  const nowMs = now?.getTime();
  const tree = useMemo(
    () => jakeTree(jakeModel(doc, nowMs === undefined ? new Date() : new Date(nowMs)), d, aiFields),
    [doc, d, aiFields, nowMs],
  );
  const css = useMemo(() => jakeCss(d), [d]);

  const render = (node: JakeChild, key: number): ReactNode => {
    if (typeof node === "string") return node;
    const props: Record<string, unknown> = { key };
    if (node.cls) props.className = node.cls;
    if (node.jd !== undefined) props.style = { "--jd": node.jd };
    if (node.ai) Object.assign(props, aiAttrs("composite"));
    // 고를 수 있는 종이에서는 링크를 글자로만 그립니다(누를 수 있는 항목 안에 또 누를 것을 두지 않음).
    // 태그만 바뀌고 class 가 같아 줄바꿈은 그대로입니다
    let tag: string = node.tag;
    if (tag === "a") {
      if (onSelect) tag = "span";
      else Object.assign(props, { href: node.href, target: "_blank", rel: "noopener noreferrer" });
    }
    const select = node.select;
    // 항목을 알 수 있게 data 속성을 답니다(폭을 넘는 줄 경고가 그 항목으로 보낼 때 씀, `use-page-fit.ts`).
    // class 가 아니라 속성이라 CSS · 줄바꿈과 상관없습니다
    if (select) Object.assign(props, { "data-section": select.section, "data-id": select.id });
    if (select && onSelect) {
      Object.assign(props, {
        role: "button",
        tabIndex: 0,
        onClick: (e: { stopPropagation: () => void }) => {
          e.stopPropagation();
          onSelect(select.section, select.id);
        },
        onKeyDown: (e: KeyboardEvent) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(select.section, select.id);
          }
        },
      });
    }
    return createElement(tag, props, ...node.kids.map(render));
  };

  return (
    <div className={className ? `${jakeRootClass(d)} ${className}` : jakeRootClass(d)} data-density={d}>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      {tree.map(render)}
    </div>
  );
}
