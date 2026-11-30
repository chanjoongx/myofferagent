"use client";

/**
 * 공고 검색 양식 → `job_search` 작업.
 * 자유 입력("시애틀 신입 프론트엔드 비자 되는 곳")은 모델이 조건을 잘못 읽으면 검색 전체가 빗나갑니다.
 * 조건을 칸으로 받아 서버가 그대로 쓰게 합니다. 직무는 이력서의 목표 직무로 미리 채웁니다.
 */

import { useId, useState, type FormEvent } from "react";
import { Plus, Search, X } from "lucide-react";
import { useLanguage } from "@/lib/i18n-context";
import type { JobLevel, JobSearchFilters, WorkMode } from "@/lib/types";
import FormShell from "./FormShell";
import { btnPrimary, btnSmall, chip, chipOn, field, fieldLabel } from "../ui";

const QUICK_ROLES = [
  "Software Engineer",
  "Frontend Engineer",
  "Backend Engineer",
  "Full Stack Engineer",
  "Data Scientist",
  "Machine Learning Engineer",
];
const LEVELS: JobLevel[] = ["intern", "new_grad", "entry"];
const MODES: WorkMode[] = ["any", "remote", "hybrid", "onsite"];
const MAX_LOCATIONS = 5;

export default function SearchForm({
  initial,
  targetRole,
  busy,
  onSubmit,
  onClose,
}: {
  initial?: JobSearchFilters;
  targetRole: string;
  busy: boolean;
  /** 보냈으면 true (그때만 닫습니다) */
  onSubmit: (filters: JobSearchFilters) => boolean;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const ids = useId();
  const [role, setRole] = useState(initial?.role ?? targetRole);
  const [level, setLevel] = useState<JobLevel>(initial?.level ?? "new_grad");
  const [locations, setLocations] = useState<string[]>(initial?.locations ?? []);
  const [locationDraft, setLocationDraft] = useState("");
  const [workMode, setWorkMode] = useState<WorkMode>(initial?.workMode ?? "any");
  const [needsSponsorship, setNeedsSponsorship] = useState(initial?.needsSponsorship ?? true);
  const [keywords, setKeywords] = useState(initial?.keywords ?? "");
  const [roleError, setRoleError] = useState(false);

  const addLocation = () => {
    const v = locationDraft.trim().slice(0, 80);
    if (!v || locations.length >= MAX_LOCATIONS) return;
    if (!locations.some((l) => l.toLowerCase() === v.toLowerCase())) setLocations([...locations, v]);
    setLocationDraft("");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = role.trim().slice(0, 120);
    if (!r) {
      setRoleError(true);
      document.getElementById(`${ids}-role`)?.focus();
      return;
    }
    const filters: JobSearchFilters = {
      role: r,
      level,
      locations,
      workMode,
      needsSponsorship,
      ...(keywords.trim() ? { keywords: keywords.trim().slice(0, 200) } : {}),
    };
    if (onSubmit(filters)) onClose();
  };

  return (
    <FormShell
      title={t("search.title")}
      onClose={onClose}
      footer={
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <button type="submit" form={`${ids}-form`} className={btnPrimary} disabled={busy}>
            <Search className="h-4 w-4" aria-hidden />
            {t("search.submit")}
          </button>
          <p className="text-[13px] text-text-secondary">{t("search.timing")}</p>
        </div>
      }
    >
      {() => (
        <form id={`${ids}-form`} className="mt-3 space-y-5" onSubmit={submit} noValidate>
          {/* 직무 */}
          <div>
            <label htmlFor={`${ids}-role`} className={fieldLabel}>
              {t("search.role")}
            </label>
            <input
              id={`${ids}-role`}
              name="role"
              className={field}
              value={role}
              maxLength={120}
              placeholder={t("search.rolePlaceholder")}
              aria-invalid={roleError || undefined}
              aria-describedby={roleError ? `${ids}-role-err` : undefined}
              onChange={(e) => {
                setRole(e.target.value);
                setRoleError(false);
              }}
            />
            {roleError && (
              <p id={`${ids}-role-err`} role="alert" className="mt-1.5 text-[13px] text-red-400 light:text-red-600">
                {t("search.roleRequired")}
              </p>
            )}
            <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t("search.quick")}>
              {QUICK_ROLES.map((q) => (
                <button
                  key={q}
                  type="button"
                  aria-pressed={role === q}
                  className={`${chip} ${role === q ? chipOn : ""}`}
                  onClick={() => {
                    setRole(q);
                    setRoleError(false);
                  }}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>

          {/* 레벨 */}
          <fieldset>
            <legend className={fieldLabel}>{t("search.level")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {LEVELS.map((l) => (
                <button key={l} type="button" aria-pressed={level === l} className={`${chip} ${level === l ? chipOn : ""}`} onClick={() => setLevel(l)}>
                  {t(`search.level.${l}`)}
                </button>
              ))}
            </div>
          </fieldset>

          {/* 지역 */}
          <fieldset>
            <legend className={fieldLabel}>{t("search.locations")}</legend>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-pressed={locations.length === 0}
                className={`${chip} ${locations.length === 0 ? chipOn : ""}`}
                onClick={() => setLocations([])}
              >
                {t("search.anywhere")}
              </button>
              {locations.map((l) => (
                <span key={l} className={`${chip} ${chipOn} pr-1`}>
                  {l}
                  <button
                    type="button"
                    onClick={() => setLocations(locations.filter((x) => x !== l))}
                    aria-label={t("search.locationRemove", { location: l })}
                    className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-accent/15"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </span>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                name="location"
                className={`${field} sm:max-w-xs`}
                value={locationDraft}
                maxLength={80}
                aria-label={t("search.locationLabel")}
                placeholder={t("search.locationPlaceholder")}
                disabled={locations.length >= MAX_LOCATIONS}
                onChange={(e) => setLocationDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    e.preventDefault();
                    addLocation();
                  }
                }}
              />
              <button type="button" className={btnSmall} onClick={addLocation} disabled={!locationDraft.trim() || locations.length >= MAX_LOCATIONS}>
                <Plus className="h-3.5 w-3.5" aria-hidden />
                {t("search.locationAdd")}
              </button>
            </div>
            {locations.length >= MAX_LOCATIONS && <p className="mt-1.5 text-[13px] text-text-secondary">{t("search.locationMax")}</p>}
          </fieldset>

          {/* 근무 형태 */}
          <fieldset>
            <legend className={fieldLabel}>{t("search.workMode")}</legend>
            <div className="flex flex-wrap gap-1.5">
              {MODES.map((m) => (
                <button key={m} type="button" aria-pressed={workMode === m} className={`${chip} ${workMode === m ? chipOn : ""}`} onClick={() => setWorkMode(m)}>
                  {t(`search.mode.${m}`)}
                </button>
              ))}
            </div>
          </fieldset>

          {/* 스폰서십 */}
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              name="sponsorship"
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
              checked={needsSponsorship}
              onChange={(e) => setNeedsSponsorship(e.target.checked)}
            />
            <span>
              <span className="block text-sm font-medium text-text-primary">{t("search.sponsorship")}</span>
              <span className="block text-[13px] text-text-secondary">{t("search.sponsorshipHint")}</span>
            </span>
          </label>

          {/* 추가 키워드 */}
          <div>
            <label htmlFor={`${ids}-kw`} className={fieldLabel}>
              {t("search.keywords")}
            </label>
            <input
              id={`${ids}-kw`}
              name="keywords"
              className={field}
              value={keywords}
              maxLength={200}
              placeholder={t("search.keywordsPlaceholder")}
              onChange={(e) => setKeywords(e.target.value)}
            />
          </div>
        </form>
      )}
    </FormShell>
  );
}
