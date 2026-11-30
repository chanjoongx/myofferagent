"use client";

/**
 * 이력서 가져오기 → `import_resume` 작업. PDF 를 끌어다 놓거나 고르고, 아니면 글을 붙여 넣습니다.
 * PDF 는 브라우저 안에서 글자만 뽑아 보내므로 파일 자체는 서버에 가지 않습니다.
 * 지금 이력서가 비어 있지 않으면 가져오기가 그것을 대체한다고 먼저 알립니다.
 */

import { useId, useRef, useState, type DragEvent, type FormEvent } from "react";
import { AlertTriangle, FileUp, Loader2 } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import FormShell from "./FormShell";
import { btnPrimary, field, fieldLabel } from "../ui";

/** 붙여 넣은 글이 이보다 짧으면 이력서가 아니라 실수로 본 것입니다 */
const MIN_TEXT = 80;

export default function ImportSheet({
  replaces,
  busy,
  readPdf,
  onImport,
  onClose,
}: {
  /** 지금 이력서에 내용이 있어 가져오기가 대체하는가 */
  replaces: boolean;
  busy: boolean;
  readPdf: (file: File) => Promise<string | null>;
  /** 보냈으면 true (그때만 닫습니다) */
  onImport: (text: string, fileName: string | null) => boolean;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const ids = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState(false);

  const takeFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    const extracted = await readPdf(file);
    setReading(false);
    if (extracted && onImport(extracted, file.name)) onClose();
  };

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    void takeFile(e.dataTransfer.files?.[0]);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (body.length < MIN_TEXT) {
      setError(true);
      return;
    }
    if (onImport(body.slice(0, 50_000), null)) onClose();
  };

  return (
    <FormShell
      title={t("import.title")}
      onClose={onClose}
      footer={
        <button type="submit" form={`${ids}-form`} className={btnPrimary} disabled={busy || reading || !text.trim()}>
          {t("import.submit")}
        </button>
      }
    >
      {() => (
        <div className="mt-3 space-y-5">
          {replaces && (
            <p className="flex items-start gap-2 rounded-xl border border-orange-500/30 bg-orange-500/10 px-3.5 py-2.5 text-[13px] leading-snug text-orange-300 light:text-orange-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {t("import.replace")}
            </p>
          )}

          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-4 py-8 text-center transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40 ${
              dragging ? "border-accent bg-accent/10" : "border-surface-border bg-surface hover:border-accent/50"
            } ${busy || reading ? "pointer-events-none opacity-60" : ""}`}
          >
            {reading ? (
              <Loader2 className="h-6 w-6 animate-spin text-accent" aria-hidden />
            ) : (
              <FileUp className="h-6 w-6 text-accent" aria-hidden />
            )}
            <span className="text-sm font-medium text-text-primary">{reading ? t("import.reading") : t("import.drop")}</span>
            <span className="text-[13px] text-text-secondary">{t("import.dropHint")}</span>
            <input
              ref={fileRef}
              type="file"
              name="import-sheet-pdf"
              accept=".pdf,application/pdf"
              className="sr-only"
              disabled={busy || reading}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (fileRef.current) fileRef.current.value = "";
                void takeFile(file);
              }}
            />
          </label>

          <form id={`${ids}-form`} onSubmit={submit} noValidate className="space-y-3">
            <p className="text-center text-[13px] text-text-secondary">{t("import.or")}</p>
            <div>
              <label htmlFor={`${ids}-text`} className={fieldLabel}>
                {t("import.textLabel")}
              </label>
              <textarea
                id={`${ids}-text`}
                name="import-text"
                className={`${field} min-h-36 resize-y leading-relaxed`}
                value={text}
                placeholder={t("import.textPlaceholder")}
                aria-invalid={error || undefined}
                aria-describedby={error ? `${ids}-err` : undefined}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(false);
                }}
              />
              {error && (
                <p id={`${ids}-err`} role="alert" className="mt-1.5 text-[13px] text-red-400 light:text-red-600">
                  {t("import.textShort")}
                </p>
              )}
            </div>
          </form>
        </div>
      )}
    </FormShell>
  );
}
