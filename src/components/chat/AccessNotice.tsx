import { useId, useState } from "react";
import { Lock, KeyRound, ExternalLink } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { isApiKeyShape, isInviteCodeShape } from "@/lib/agent-client";
import { GITHUB_URL } from "@/components/landing/media";

const OPENAI_KEYS_URL = "https://platform.openai.com/api-keys";

/**
 * 운영자 키로 AI 를 쓸 수 없을 때 입력창 위에 뜨는 안내.
 * 방문자 자기 키(BYOK)를 받으면 키 입력 칸을, 초대제면 초대 코드 칸을 보여 줍니다.
 * 서버(`lib/access.ts`)가 최종 판정하므로 여기는 이유를 먼저 알려 주고 값을 받는 역할만 합니다.
 */
export default function AccessNotice({
  access,
  byok,
  onInvite,
  onKey,
}: {
  access: "closed" | "invite";
  byok: boolean;
  onInvite: (code: string) => void;
  onKey: (key: string) => void;
}) {
  const { t } = useLanguage();
  const [showInvite, setShowInvite] = useState(!byok && access === "invite");
  const titleId = useId();

  const title = byok
    ? t("access.byokTitle")
    : t(access === "closed" ? "access.closedTitle" : "access.inviteTitle");

  return (
    <section
      aria-labelledby={titleId}
      className="mb-3 break-keep rounded-xl border border-surface-border bg-surface-elevated/70 px-4 py-3 text-sm"
    >
      <div className="flex items-start gap-2.5">
        {byok || access === "invite" ? (
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        ) : (
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <p id={titleId} className="font-medium text-text-primary">
            {title}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
            {byok ? t("access.byokBody") : t("access.stillWorks")}
          </p>

          {byok && (
            <CodeForm
              name="openai-key"
              placeholder={t("access.keyPlaceholder")}
              label={t("access.keyLabel")}
              submit={t("access.keySubmit")}
              invalidText={t("access.keyInvalid")}
              isValid={isApiKeyShape}
              onSubmit={onKey}
              wide
            />
          )}

          {showInvite && (
            <CodeForm
              name="invite-code"
              placeholder={t("access.invitePlaceholder")}
              label={t("access.invitePlaceholder")}
              submit={t("access.inviteSubmit")}
              invalidText={t("access.inviteInvalid")}
              isValid={isInviteCodeShape}
              onSubmit={onInvite}
            />
          )}

          {byok && (
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
              <a
                href={OPENAI_KEYS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-6 items-center gap-1 underline-offset-2 hover:text-accent hover:underline"
              >
                {t("access.getKey")}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-6 items-center gap-1 underline-offset-2 hover:text-accent hover:underline"
              >
                {t("access.source")}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              {access === "invite" && !showInvite && (
                <button
                  type="button"
                  onClick={() => setShowInvite(true)}
                  className="min-h-6 underline-offset-2 hover:text-accent hover:underline"
                >
                  {t("access.inviteToggle")}
                </button>
              )}
              <span>{t("access.stillWorks")}</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** 비밀값 한 줄 입력. 모양이 틀리면 저장하지 않고 이유를 보여 줍니다. */
function CodeForm({
  name,
  placeholder,
  label,
  submit,
  invalidText,
  isValid,
  onSubmit,
  wide = false,
}: {
  name: string;
  placeholder: string;
  label: string;
  submit: string;
  invalidText: string;
  isValid: (value: string) => boolean;
  onSubmit: (value: string) => void;
  wide?: boolean;
}) {
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const errorId = `${name}-error`;

  return (
    <div className="mt-2.5 flex flex-col gap-1.5">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = value.trim();
          if (!trimmed) return;
          if (!isValid(trimmed)) {
            setInvalid(true);
            return;
          }
          setInvalid(false);
          setValue("");
          onSubmit(trimmed);
        }}
      >
        <input
          id={name}
          name={name}
          type="password"
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setInvalid(false);
          }}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          placeholder={placeholder}
          aria-label={label}
          className={`min-w-0 rounded-lg border border-surface-border bg-surface px-3 py-1.5 text-base text-text-primary outline-none focus:border-accent/40 sm:text-sm ${
            wide ? "flex-1 sm:max-w-sm" : "w-40"
          }`}
        />
        <button
          type="submit"
          className="shrink-0 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-surface transition hover:brightness-110"
        >
          {submit}
        </button>
      </form>
      {invalid && (
        <p id={errorId} role="alert" className="max-w-sm text-xs text-red-400 light:text-red-600">
          {invalidText}
        </p>
      )}
    </div>
  );
}
