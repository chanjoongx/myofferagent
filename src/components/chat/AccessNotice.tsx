import { useState } from "react";
import { Lock, KeyRound } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { isInviteCodeShape } from "@/lib/agent-client";

/**
 * AI 사용이 닫혔거나 초대제일 때 입력창 위에 뜨는 안내.
 * 서버(`lib/access.ts`)가 최종 판정하므로 여기는 사용자에게 이유를 먼저 알려 주는 역할만 합니다.
 */
export default function AccessNotice({
  mode,
  onInvite,
}: {
  mode: "closed" | "invite";
  onInvite: (code: string) => void;
}) {
  const { t } = useLanguage();
  const [code, setCode] = useState("");
  const [invalid, setInvalid] = useState(false);

  return (
    <div
      role="status"
      className="mb-3 flex flex-col gap-2 break-keep rounded-xl border border-surface-border bg-surface-elevated/70 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        {mode === "closed" ? (
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        ) : (
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        )}
        <div>
          <p className="font-medium text-text-primary">
            {t(mode === "closed" ? "access.closedTitle" : "access.inviteTitle")}
          </p>
          <p className="mt-0.5 text-xs text-text-secondary">{t("access.stillWorks")}</p>
        </div>
      </div>

      {mode === "invite" && (
        <div className="flex flex-col gap-1.5">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = code.trim();
              if (!trimmed) return;
              // 헤더로 보낼 수 없는 글자가 있으면 저장하지 않고 이유를 보여 줍니다
              if (!isInviteCodeShape(trimmed)) {
                setInvalid(true);
                return;
              }
              setInvalid(false);
              onInvite(trimmed);
            }}
          >
            <input
              type="password"
              autoComplete="off"
              value={code}
              onChange={(e) => {
                setCode(e.target.value);
                setInvalid(false);
              }}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? "invite-code-error" : undefined}
              placeholder={t("access.invitePlaceholder")}
              aria-label={t("access.invitePlaceholder")}
              className="w-40 rounded-lg border border-surface-border bg-surface px-3 py-1.5 text-base sm:text-sm text-text-primary outline-none focus:border-accent/40"
            />
            <button
              type="submit"
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-surface transition hover:brightness-110"
            >
              {t("access.inviteSubmit")}
            </button>
          </form>
          {invalid && (
            <p id="invite-code-error" role="alert" className="max-w-[18rem] text-xs text-red-400 light:text-red-600">
              {t("access.inviteInvalid")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
