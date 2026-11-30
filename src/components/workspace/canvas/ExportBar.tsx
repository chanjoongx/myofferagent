"use client";

/**
 * 캔버스 바닥: 내보내기
 * ------------------------------------------------------------------
 * 여섯 형식을 한 줄에 늘어놓지 않고 주 단추 하나와 묶음 둘로 나눕니다.
 *  - PDF: 미리보기와 같은 Jake's Resume 판을 브라우저 인쇄로(지금 미리보기에 적용된 밀도 그대로).
 *  - LaTeX: .tex 받기 · Overleaf 에서 열기. Overleaf 는 이력서 내용이 외부 서비스로 나가므로 항목 설명에
 *    그 사실을 늘 보이게 적습니다(처음 한 번 묻는 창은 두지 않음).
 *  - 다른 형식: DOCX · Markdown · JSON.
 * 묶음은 `aria-expanded` 단추 + 펼침 목록입니다(입력창의 [작업] 메뉴와 같은 모양). Escape · 바깥 클릭으로
 * 닫히고, 목록 안에서는 화살표 · Home · End 로 옮깁니다.
 *
 * 내보낼 수 없는 상태(이름 · 이메일 · 내용 중 빠진 것)에서는 단추를 끄지 않고 눌렀을 때 까닭을 토스트로
 * 알립니다. 꺼 두면 왜 안 되는지 알 길이 없어서입니다.
 */

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Braces, ChevronDown, Download, ExternalLink, FileCode2, FileText, FileType, Loader2, Trash } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { useToast } from "@/components/ui/Toast";
import { exportResume, openResumeInOverleaf, type ExportFormat } from "@/lib/resume/export";
import type { JakeDensity } from "@/lib/resume/render/jake-model";
import type { ResumeDocument } from "@/lib/resume/schema";
import { rovingIndex } from "./Segmented";

interface MenuItem {
  key: string;
  icon: ReactNode;
  label: string;
  description: string;
  /** 바깥으로 나가는 항목(설명을 눈에 띄게) */
  external?: boolean;
  onSelect: () => void;
}

function ExportMenu({
  label,
  icon,
  items,
  busy,
  blocked,
  onBlocked,
}: {
  label: string;
  icon: ReactNode;
  items: MenuItem[];
  busy: boolean;
  /** 내보낼 수 없는 상태면 펼치지 않고 onBlocked */
  blocked: boolean;
  onBlocked: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>("[data-menu-item]")?.focus();
    const onPointer = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key === "Tab") {
      // 목록 밖으로 나가면 닫습니다(포커스는 브라우저가 다음 칸으로 옮김)
      setOpen(false);
      return;
    }
    const nodes = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>("[data-menu-item]") ?? [])];
    const at = nodes.indexOf(document.activeElement as HTMLButtonElement);
    // 위아래로만 옮깁니다(좌우는 글자 칸이 없어도 다른 묶음과 헷갈리지 않게 막지 않음)
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") return;
    const next = rovingIndex(e.key, Math.max(0, at), nodes.length);
    if (next === null) return;
    e.preventDefault();
    nodes[next]?.focus();
  };

  return (
    // 목록은 이 상자가 아니라 바닥 줄(relative)의 오른쪽 끝에 붙습니다. 칸이 320px 인 md 폭이나 폰에서
    // 단추 기준으로 펼치면 화면 밖으로 잘리기 때문입니다
    <div ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-disabled={blocked || undefined}
        disabled={busy}
        onClick={() => (blocked ? onBlocked() : setOpen((v) => !v))}
        className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border border-surface-border px-3 text-[13px] font-medium text-text-primary transition-colors hover:border-accent/50 hover:text-accent disabled:cursor-wait pointer-coarse:min-h-11 ${
          blocked ? "opacity-45 hover:border-surface-border hover:text-text-primary" : ""
        }`}
      >
        {icon}
        {label}
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      {open && (
        <ul
          id={menuId}
          aria-label={label}
          onKeyDown={onListKey}
          className="absolute bottom-full right-0 z-30 mb-2 w-[min(18rem,100%)] rounded-2xl border border-surface-border bg-surface-elevated p-1.5 shadow-xl shadow-black/30 animate-in"
        >
          {items.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                data-menu-item=""
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className="flex min-h-11 w-full items-start gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-surface focus-visible:bg-surface"
              >
                <span className="mt-0.5 shrink-0 text-accent">{item.icon}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-text-primary">{item.label}</span>
                  <span
                    className={`mt-0.5 block text-[12px] leading-snug ${
                      item.external ? "text-orange-300 light:text-orange-700" : "text-text-secondary"
                    }`}
                  >
                    {item.description}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ExportBar({
  doc,
  aiFields,
  density,
  exportable,
  onClear,
}: {
  doc: ResumeDocument;
  aiFields: ReadonlySet<string>;
  /** 지금 미리보기에 적용된 밀도(자동이면 고른 결과) */
  density: JakeDensity;
  exportable: boolean;
  onClear: () => void;
}) {
  const { t } = useLanguage();
  const { toast } = useToast();
  const [busy, setBusy] = useState<ExportFormat | null>(null);
  const aiAssisted = aiFields.size > 0;
  const blocked = () => toast(t("resume.exportBlocked"), "error");

  const run = async (format: ExportFormat) => {
    if (!exportable) {
      blocked();
      return;
    }
    setBusy(format);
    try {
      await exportResume(doc, format, { aiFields, density });
    } catch (err) {
      console.error("[export]", err);
      toast(t("resume.exportFailed"), "error");
    } finally {
      setBusy(null);
    }
  };

  /* 폼 제출로 새 탭을 여는 일이라 await 없이 이 클릭 처리기 안에서 바로 부릅니다(뒤로 미루면 팝업 차단) */
  const overleaf = () => {
    if (!exportable) {
      blocked();
      return;
    }
    try {
      openResumeInOverleaf(doc, { density, aiAssisted });
    } catch (err) {
      console.error("[export]", err);
      toast(t("resume.exportFailed"), "error");
    }
  };

  const icon = "h-4 w-4";
  const latexItems: MenuItem[] = [
    {
      key: "tex",
      icon: <Download className={icon} aria-hidden />,
      label: t("export.tex"),
      description: t("export.texDesc"),
      onSelect: () => void run("tex"),
    },
    {
      key: "overleaf",
      icon: <ExternalLink className={icon} aria-hidden />,
      label: t("export.overleaf"),
      description: t("export.overleafDesc"),
      external: true,
      onSelect: overleaf,
    },
  ];
  const otherItems: MenuItem[] = [
    { key: "docx", icon: <FileType className={icon} aria-hidden />, label: "Word (DOCX)", description: t("export.docxDesc"), onSelect: () => void run("docx") },
    { key: "md", icon: <FileText className={icon} aria-hidden />, label: "Markdown", description: t("export.mdDesc"), onSelect: () => void run("md") },
    { key: "json", icon: <Braces className={icon} aria-hidden />, label: "JSON", description: t("export.jsonDesc"), onSelect: () => void run("json") },
  ];

  return (
    <div data-export-bar="" className="shrink-0 space-y-1 border-t border-surface-border px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-3">
      <div className="relative flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => void run("pdf")}
          disabled={busy !== null}
          aria-disabled={!exportable || undefined}
          title={exportable ? t("export.pdfHint") : t("resume.exportBlocked")}
          className={`inline-flex min-h-10 min-w-[7.5rem] flex-1 items-center justify-center gap-1.5 rounded-full bg-accent px-4 text-sm font-semibold text-surface transition hover:brightness-110 active:scale-[0.98] disabled:cursor-wait pointer-coarse:min-h-11 ${
            exportable ? "" : "opacity-45 hover:brightness-100"
          }`}
        >
          {busy === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <FileText className="h-4 w-4" aria-hidden />}
          {t("export.pdf")}
        </button>
        <ExportMenu
          label="LaTeX"
          icon={busy === "tex" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <FileCode2 className="h-3.5 w-3.5" aria-hidden />}
          items={latexItems}
          busy={busy !== null}
          blocked={!exportable}
          onBlocked={blocked}
        />
        <ExportMenu
          label={t("export.other")}
          icon={
            busy === "docx" || busy === "md" || busy === "json" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Download className="h-3.5 w-3.5" aria-hidden />
            )
          }
          items={otherItems}
          busy={busy !== null}
          blocked={!exportable}
          onBlocked={blocked}
        />
      </div>

      {/* 이력서 삭제: 이력서는 브라우저 localStorage 에 남습니다. 공용 PC 에서 쓰는 사용자가 자기 PII 를
          지울 수단이 반드시 있어야 합니다 */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => {
            if (window.confirm(t("resume.clearConfirm"))) onClear();
          }}
          className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full px-3 text-[12px] text-text-secondary transition-colors hover:text-red-400 light:hover:text-red-600 pointer-coarse:min-h-11"
        >
          <Trash className="h-3 w-3" aria-hidden />
          {t("resume.clear")}
        </button>
      </div>
    </div>
  );
}
