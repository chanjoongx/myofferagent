"use client";

/**
 * 공고 양식 → `match` · `ats_check`(공고 기준) · `cover_letter` 작업.
 * 공고는 링크나 붙여 넣은 본문으로 받습니다. 세션에 이미 읽은 공고가 있으면 "이 공고 쓰기" 로 곧바로 고르고,
 * 그때는 서버가 같은 주소를 다시 읽지 않도록 본문(`text`)을 함께 보냅니다.
 * 서버가 주소를 읽지 못했다고 하면(차단 · 읽기 실패) 이 양식이 붙여넣기 탭으로 다시 열리고 까닭을 맨 위에 보입니다.
 */

import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import { AlertTriangle, Check } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { postingInputFrom, type PostingMode } from "@/lib/session/next-steps";
import { postingLabel } from "@/lib/session/task-meta";
import type { LetterLength, LetterTone, PostingInput, ResolvedPosting, TaskRequest } from "@/lib/types";
import FormShell from "./FormShell";
import { btnPrimary, chip, chipOn, field, fieldLabel } from "../ui";

const MIN_TEXT = 80;
const MODES: PostingMode[] = ["match", "ats", "cover"];
const TONES: LetterTone[] = ["concise", "warm", "formal"];
const LENGTHS: LetterLength[] = ["short", "standard"];

function isHttpUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export default function PostingForm({
  mode: initialMode,
  tab: initialTab,
  company: initialCompany,
  role: initialRole,
  url: initialUrl,
  notice,
  saved,
  resumeEmpty,
  busy,
  onSubmit,
  onClose,
}: {
  mode: PostingMode;
  tab?: "link" | "paste";
  company?: string;
  role?: string;
  url?: string;
  notice?: string;
  /** 세션에서 마지막으로 읽은 공고 */
  saved: ResolvedPosting | null;
  resumeEmpty: boolean;
  busy: boolean;
  onSubmit: (task: TaskRequest) => boolean;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const ids = useId();
  const [mode, setMode] = useState<PostingMode>(initialMode);
  const [tab, setTab] = useState<"link" | "paste">(initialTab ?? "link");
  /* 다시 연 양식(공고를 읽지 못함)이나 붙여넣기 지정이면 저장된 공고를 고르지 않습니다 */
  const [useSaved, setUseSaved] = useState<boolean>(!!saved && !initialTab && !initialUrl);
  const [url, setUrl] = useState(initialUrl ?? "");
  const [text, setText] = useState("");
  const [company, setCompany] = useState(initialCompany ?? "");
  const [role, setRole] = useState(initialRole ?? "");
  const [tone, setTone] = useState<LetterTone>("concise");
  const [length, setLength] = useState<LetterLength>("standard");
  const [error, setError] = useState<string | null>(null);
  /* 양식을 연 채 언어를 바꾸면 세션이 비며 saved 가 null 이 됩니다. useSaved 만 보면 입력 칸이 숨은 채 갇히므로 둘 다 봅니다 */
  const usingSaved = useSaved && !!saved;

  const build = (): PostingInput | null => {
    if (useSaved && saved) return postingInputFrom(saved);
    if (tab === "link") {
      const v = url.trim();
      if (!isHttpUrl(v)) {
        setError(t("posting.urlInvalid"));
        return null;
      }
      return { url: v.slice(0, 2000), ...(company.trim() ? { company: company.trim() } : {}), ...(role.trim() ? { role: role.trim() } : {}) };
    }
    const body = text.trim();
    if (body.length < MIN_TEXT) {
      setError(t("posting.textShort", { count: String(body.length) }));
      return null;
    }
    return {
      text: body.slice(0, 20_000),
      ...(company.trim() ? { company: company.trim().slice(0, 200) } : {}),
      ...(role.trim() ? { role: role.trim().slice(0, 200) } : {}),
    };
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const posting = build();
    if (!posting) return;
    const task: TaskRequest =
      mode === "match"
        ? { kind: "match", posting }
        : mode === "ats"
          ? { kind: "ats_check", posting }
          : { kind: "cover_letter", posting, tone, length };
    if (onSubmit(task)) onClose();
  };

  /* 탭은 화살표로도 옮겨 갑니다(WAI-ARIA tabs) */
  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = tab === "link" ? "paste" : "link";
    setTab(next);
    setUseSaved(false);
    setError(null);
    document.getElementById(`${ids}-tab-${next}`)?.focus();
  };

  const errorId = `${ids}-err`;

  return (
    <FormShell
      title={t("posting.title")}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="submit" form={`${ids}-form`} className={btnPrimary} disabled={busy || resumeEmpty}>
            {t(`posting.submit.${mode}`)}
          </button>
          {resumeEmpty && <p className="text-[13px] text-text-secondary">{t("launch.4.needResume")}</p>}
        </div>
      }
    >
      {() => (
        <form id={`${ids}-form`} className="mt-3 space-y-5" onSubmit={submit} noValidate>
          {notice && (
            <p role="alert" className="flex items-start gap-2 rounded-xl border border-orange-500/30 bg-orange-500/10 px-3.5 py-2.5 text-[13px] leading-snug text-orange-300 light:text-orange-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {notice}
            </p>
          )}

          {/* 공고 */}
          <div>
            <p className={fieldLabel} id={`${ids}-src`}>
              {t("posting.source")}
            </p>
            {saved && (
              <button
                type="button"
                aria-pressed={useSaved}
                className={`${chip} ${useSaved ? chipOn : ""} mb-3 max-w-full`}
                onClick={() => {
                  setUseSaved((v) => !v);
                  setError(null);
                }}
              >
                {useSaved && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                <span className="truncate">{t("posting.useSaved", { posting: postingLabel(postingInputFrom(saved), t) })}</span>
              </button>
            )}

            <div role="tablist" aria-labelledby={`${ids}-src`} className={`inline-flex rounded-full border border-surface-border p-0.5 ${usingSaved ? "opacity-50" : ""}`}>
              {(["link", "paste"] as const).map((k) => (
                <button
                  key={k}
                  id={`${ids}-tab-${k}`}
                  type="button"
                  role="tab"
                  aria-selected={!usingSaved && tab === k}
                  aria-controls={`${ids}-panel`}
                  tabIndex={tab === k ? 0 : -1}
                  onKeyDown={onTabKey}
                  onClick={() => {
                    setTab(k);
                    setUseSaved(false);
                    setError(null);
                  }}
                  className={`min-h-8 rounded-full px-4 text-[13px] transition-colors ${
                    !usingSaved && tab === k ? "bg-accent/15 font-medium text-accent" : "text-text-secondary hover:text-text-primary"
                  }`}
                >
                  {t(`posting.tab.${k}`)}
                </button>
              ))}
            </div>

            <div id={`${ids}-panel`} role="tabpanel" aria-labelledby={`${ids}-tab-${tab}`} className="mt-3 space-y-3" hidden={usingSaved}>
              {tab === "link" ? (
                <div>
                  <label htmlFor={`${ids}-url`} className="sr-only">
                    {t("posting.url")}
                  </label>
                  <input
                    id={`${ids}-url`}
                    name="posting-url"
                    type="url"
                    inputMode="url"
                    className={field}
                    value={url}
                    placeholder="https://"
                    aria-invalid={!!error || undefined}
                    aria-describedby={error ? errorId : undefined}
                    onChange={(e) => {
                      setUrl(e.target.value);
                      setError(null);
                    }}
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label htmlFor={`${ids}-text`} className="sr-only">
                      {t("posting.text")}
                    </label>
                    <textarea
                      id={`${ids}-text`}
                      name="posting-text"
                      className={`${field} min-h-36 resize-y leading-relaxed`}
                      value={text}
                      placeholder={t("posting.textPlaceholder")}
                      aria-invalid={!!error || undefined}
                      aria-describedby={error ? errorId : undefined}
                      onChange={(e) => {
                        setText(e.target.value);
                        setError(null);
                      }}
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor={`${ids}-company`} className={fieldLabel}>
                        {t("posting.company")}
                      </label>
                      <input id={`${ids}-company`} name="posting-company" className={field} value={company} maxLength={200} onChange={(e) => setCompany(e.target.value)} />
                    </div>
                    <div>
                      <label htmlFor={`${ids}-role`} className={fieldLabel}>
                        {t("posting.role")}
                      </label>
                      <input id={`${ids}-role`} name="posting-role" className={field} value={role} maxLength={200} onChange={(e) => setRole(e.target.value)} />
                    </div>
                  </div>
                </>
              )}
            </div>
            {error && (
              <p id={errorId} role="alert" className="mt-1.5 text-[13px] text-red-400 light:text-red-600">
                {error}
              </p>
            )}
          </div>

          {/* 무엇을 할지 */}
          <fieldset>
            <legend className={fieldLabel}>{t("posting.what")}</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {MODES.map((m) => (
                <label
                  key={m}
                  className={`flex cursor-pointer flex-col rounded-xl border px-3.5 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40 ${
                    mode === m ? "border-accent/70 bg-accent/10" : "border-surface-border bg-surface hover:border-text-secondary/50"
                  }`}
                >
                  <input type="radio" name="posting-mode" value={m} checked={mode === m} onChange={() => setMode(m)} className="sr-only" />
                  <span className={`text-sm font-medium ${mode === m ? "text-accent" : "text-text-primary"}`}>{t(`posting.mode.${m}`)}</span>
                  <span className="mt-0.5 text-[13px] leading-snug text-text-secondary">{t(`posting.mode.${m}.desc`)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          {mode === "cover" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <fieldset>
                <legend className={fieldLabel}>{t("posting.tone")}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {TONES.map((x) => (
                    <button key={x} type="button" aria-pressed={tone === x} className={`${chip} ${tone === x ? chipOn : ""}`} onClick={() => setTone(x)}>
                      {t(`tone.${x}`)}
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className={fieldLabel}>{t("posting.length")}</legend>
                <div className="flex flex-wrap gap-1.5">
                  {LENGTHS.map((x) => (
                    <button key={x} type="button" aria-pressed={length === x} className={`${chip} ${length === x ? chipOn : ""}`} onClick={() => setLength(x)}>
                      {t(`length.${x}`)}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
          )}
        </form>
      )}
    </FormShell>
  );
}
