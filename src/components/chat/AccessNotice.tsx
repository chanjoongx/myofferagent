import { useId, useState, type ReactNode } from "react";
import { ChevronDown, Lock, KeyRound, ExternalLink, PenLine } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import { isApiKeyShape, isInviteCodeShape } from "@/lib/agent-client";
import { detectKeyProvider, keySupportsAgentLoop, KEY_PROVIDER_NAME, type KeyProvider } from "@/lib/key-shape";
import { keyLabel } from "@/lib/session/key-access";
import { GITHUB_URL } from "@/components/landing/media";

/**
 * 키 발급 화면. 로그인하지 않았으면 각 회사의 로그인 화면으로 넘어갑니다.
 * Anthropic 은 console.anthropic.com/settings/keys 가 이 주소로 301 을 돌려주어(2026-11-30 확인) 옮겨 간 곳을 바로 씁니다.
 */
const KEY_URLS: ReadonlyArray<readonly [KeyProvider, string]> = [
  ["openai", "https://platform.openai.com/api-keys"],
  ["anthropic", "https://platform.claude.com/settings/keys"],
  ["google", "https://aistudio.google.com/apikey"],
];

const linkClass = "inline-flex min-h-6 items-center gap-1 underline-offset-2 hover:text-accent hover:underline";

/** 본문 문장 바로 뒤에 붙는 저장소 링크. 문장 안에 있어서 색과 밑줄로 늘 링크로 보이게 둡니다 */
const sourceLinkClass =
  "inline-flex items-center gap-1 whitespace-nowrap font-medium text-accent underline underline-offset-2 hover:brightness-110 light:text-emerald-700";

/**
 * 운영자 키로 AI 를 쓸 수 없을 때 입력창 위에 뜨는 안내.
 * 방문자 자기 키(BYOK)를 받으면 키 입력 칸을, 초대제면 초대 코드 칸을 보여 줍니다.
 * 키는 OpenAI · Anthropic · Google 세 모양을 받고, 붙여 넣는 즉시 무엇으로 읽었는지와 그 키로 되는 일을 보입니다
 * (Anthropic · Google 키는 버튼 작업만 됩니다, `lib/key-shape.ts`).
 * 서버(`lib/access.ts`)가 최종 판정하므로 여기는 이유를 먼저 알려 주고 값을 받는 역할만 합니다.
 *
 * 키 없는 첫 화면의 맨 위라 짧게 둡니다(2026-12-01): 본문은 키가 어디에 있고 서버가 무엇을 하는지(브라우저에만 저장,
 * 서버는 저장 · 기록 없이 발급한 회사로 전달만)와 바로 뒤의 저장소 링크이고, 탭 범위 · 과금 · 웹 검색 요금은 "자세히" 안에
 * 접습니다. 키는 요청마다 서버를 거치므로 "발급한 회사로만 간다" 고 쓰지 않습니다. 키 없이 되는 길(직접 채우기)은 회색 글이
 * 아니라 누를 수 있는 단추로 둡니다.
 */
export default function AccessNotice({
  access,
  byok,
  onInvite,
  onKey,
  onManual,
}: {
  access: "closed" | "invite";
  byok: boolean;
  onInvite: (code: string) => void;
  onKey: (key: string) => void;
  /** 키 없이 이력서를 직접 채우러 가기 (캔버스의 이름 칸으로) */
  onManual?: () => void;
}) {
  const { t } = useLanguage();
  const [showInvite, setShowInvite] = useState(!byok && access === "invite");
  const titleId = useId();

  const title = byok
    ? t("access.byokTitle")
    : t(access === "closed" ? "access.closedTitle" : "access.inviteTitle");

  /* 붙여 넣은 키가 어느 회사 것으로 읽히는지, 그 키로 무엇이 되는지 */
  const keyPreview = (value: string): ReactNode => {
    const provider = detectKeyProvider(value.trim());
    if (!provider) return null;
    return (
      <>
        <span className="font-medium text-text-primary">{t("access.keyDetected", { name: keyLabel(provider, t) })}</span>{" "}
        {t(keySupportsAgentLoop(provider) ? "access.keyAll" : "access.keyTasksOnly")}
      </>
    );
  };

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
            {byok ? t("access.byokShort") : t("access.stillWorks")}
            {byok && (
              <>
                {" "}
                <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className={sourceLinkClass}>
                  {t("access.source")}
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </>
            )}
          </p>
          {byok && (
            <details className="group mt-1 text-xs text-text-secondary">
              <summary className="inline-flex min-h-6 cursor-pointer list-none items-center gap-1 rounded underline-offset-2 hover:text-accent hover:underline [&::-webkit-details-marker]:hidden">
                {t("access.more")}
                <ChevronDown className="h-3 w-3 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <p className="mt-1 max-w-xl leading-relaxed">{t("access.byokMore")}</p>
            </details>
          )}

          {byok && (
            <CodeForm
              name="api-key"
              placeholder={t("access.keyPlaceholder")}
              label={t("access.keyLabel")}
              submit={t("access.keySubmit")}
              invalidText={t("access.keyInvalid")}
              isValid={isApiKeyShape}
              onSubmit={onKey}
              preview={keyPreview}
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
              {/* 발급 링크 셋. 보이는 이름은 회사 이름만, 보조 기술은 "키 발급받기: OpenAI" 로 읽습니다 */}
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                <span aria-hidden="true">{t("access.getKey")}</span>
                {KEY_URLS.map(([provider, url]) => (
                  <a key={provider} href={url} target="_blank" rel="noopener noreferrer" className={linkClass}>
                    <span className="sr-only">{t("access.getKey")}: </span>
                    {KEY_PROVIDER_NAME[provider].vendor}
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                ))}
              </span>
              {access === "invite" && !showInvite && (
                <button
                  type="button"
                  onClick={() => setShowInvite(true)}
                  className="min-h-6 underline-offset-2 hover:text-accent hover:underline"
                >
                  {t("access.inviteToggle")}
                </button>
              )}
            </div>
          )}

          {onManual && (
            <button
              type="button"
              onClick={onManual}
              className="mt-2.5 inline-flex min-h-8 items-center gap-1.5 rounded-full border border-accent/40 px-3 text-[13px] font-medium text-accent transition-colors hover:bg-accent/10 light:text-emerald-700"
            >
              <PenLine className="h-3.5 w-3.5" aria-hidden="true" />
              {t("access.manual")}
            </button>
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
  preview,
  wide = false,
}: {
  name: string;
  placeholder: string;
  label: string;
  submit: string;
  invalidText: string;
  isValid: (value: string) => boolean;
  onSubmit: (value: string) => void;
  /** 입력 중인 값에 대한 안내(맞는 모양일 때만 내용이 있음). 입력 칸 아래에 바로 보이고 읽어 줍니다 */
  preview?: (value: string) => ReactNode;
  wide?: boolean;
}) {
  const [value, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const errorId = `${name}-error`;
  const previewId = `${name}-preview`;
  const previewNode = preview && !invalid ? preview(value) : null;
  const describedBy = invalid ? errorId : previewNode ? previewId : undefined;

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
          aria-describedby={describedBy}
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
      {/* 읽기 영역은 늘 두고 내용만 바꿉니다(처음부터 있어야 바뀐 내용을 읽어 줍니다). 비었을 때는 sr-only 로 자리를 차지하지 않게 */}
      {preview && (
        <p
          id={previewId}
          aria-live="polite"
          className={previewNode ? "max-w-md text-xs leading-relaxed text-text-secondary" : "sr-only"}
        >
          {previewNode}
        </p>
      )}
    </div>
  );
}
