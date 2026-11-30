'use client';

/**
 * 이력서 편집 양식 (캔버스의 [편집] 탭 본문)
 * ------------------------------------------------------------------
 * 대화 옆에서 이력서 정본을 **실시간으로 보여주고 직접 고칠 수 있게** 합니다.
 *
 * 이전에는 이력서가 채팅 말풍선 안의 마크다운 덩어리로만 존재해서,
 * 오타 하나를 고치려 해도 에이전트에게 다시 말해야 했습니다.
 * 여기서 고친 내용은 다음 턴에 그대로 에이전트에게 전달됩니다.
 *
 * 머리(제목 · 탭 · 완성도)와 바닥(내보내기 · 삭제)은 2026-11-30 부터 캔버스(`workspace/Canvas.tsx`)가 갖고,
 * 여기는 양식 본문만 그립니다. 종이 미리보기에서 항목을 누르면 캔버스가 `data-edit-target` 으로 그 항목을
 * 찾아 첫 칸에 포커스합니다(`focusEditTarget`).
 */

import { useState, useEffect, useId, useRef } from 'react';
import { Plus, Trash2, ChevronDown, Lock, PenLine, Sparkles } from 'lucide-react';
import EditableText from './EditableText';
import AiBadge from '@/components/ui/AiBadge';
import { useLanguage } from '@/lib/i18n-context';
import { useWorkspace } from '@/components/workspace/context';
import { scoreRules, type RuleScores } from '@/lib/resume/ats';
import { entryPath, hasAiUnder } from '@/lib/resume/provenance';
import { isEmptyResume, type ResumeDocument, type ListSection, type CompletenessResult } from '@/lib/resume/schema';
import type { BulletSection } from '@/lib/types';

interface ResumePanelProps {
  doc: ResumeDocument;
  completeness: CompletenessResult;
  setBasicsField: (field: keyof ResumeDocument['basics'], value: string) => void;
  patch: (partial: Partial<ResumeDocument>) => void;
  upsertItem: (section: ListSection, item: Record<string, unknown>) => void;
  removeItem: (section: ListSection, id: string) => void;
  /** 에이전트가 쓴 칸의 경로 (`lib/resume/provenance.ts`). 패널 표시와 내보내기 메타데이터에 씁니다 */
  aiFields: ReadonlySet<string>;
  /** 항목의 AI 작업(다듬기 · 초안)을 보낸 뒤. 폰에서는 캔버스를 닫아 진행 목록이 보이게 합니다 */
  onTaskStarted?: () => void;
}

/* ────────────────────────────────────────────
   편집 칸 찾기 (종이에서 항목을 눌렀을 때)
   ──────────────────────────────────────────── */

/** 종이의 항목(`PaperSection` · id)을 양식의 `data-edit-target` 값으로 */
export function editTargetKey(section: string, id: string): string {
  return `${section}:${id}`;
}

/**
 * 양식에서 그 항목을 찾아 가운데로 스크롤하고 첫 칸에 포커스합니다. 못 찾으면(예: 기술의 Other 줄이
 * 비어 양식에 없음) 같은 섹션의 첫 칸으로 갑니다. 찾았으면 true.
 */
export function focusEditTarget(root: HTMLElement | null, section: string, id: string): boolean {
  if (!root) return false;
  const exact = root.querySelector<HTMLElement>(`[data-edit-target="${CSS.escape(editTargetKey(section, id))}"]`);
  const box = exact ?? root.querySelector<HTMLElement>(`[data-edit-target^="${CSS.escape(`${section}:`)}"]`);
  const field = box?.querySelector<HTMLElement>('input, textarea');
  if (!box || !field) return false;
  box.scrollIntoView({ block: 'center' });
  field.focus({ preventScroll: true });
  return true;
}

/* ────────────────────────────────────────────
   섹션 래퍼
   ──────────────────────────────────────────── */

function Section({
  title,
  onAdd,
  addLabel,
  badge,
  children,
}: {
  title: string;
  onAdd?: () => void;
  addLabel?: string;
  /** 제목 옆 표시 (에이전트가 쓴 칸이 있을 때 AI 표시) */
  badge?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between border-b border-surface-border pb-1">
        <h3 className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
          {title}
          {badge}
        </h3>
        {onAdd && (
          <button
            onClick={onAdd}
            className="-my-1 inline-flex min-h-6 min-w-6 items-center justify-center gap-1 rounded-md px-1.5 text-[12px] text-text-secondary transition-colors hover:bg-accent/10 hover:text-accent pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            aria-label={addLabel}
          >
            <Plus className="h-3 w-3" />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

/** 항목 카드: 삭제 버튼 포함. `target` 은 종이에서 이 항목을 눌렀을 때 찾는 값 */
function EntryCard({
  onRemove,
  removeLabel,
  target,
  ai = false,
  children,
}: {
  onRemove: () => void;
  removeLabel: string;
  target: string;
  /** 에이전트가 쓴 칸이 하나라도 있으면 삭제 단추 왼쪽에 "AI" 표시 (첫 칸은 pr-14 로 자리를 비움) */
  ai?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      data-edit-target={target}
      className="group relative scroll-my-6 rounded-lg border border-transparent p-2 transition-colors hover:border-surface-border hover:bg-surface/30 focus-within:border-surface-border"
    >
      {ai && <AiBadge compact className="absolute right-7 top-[9px]" />}
      <button
        onClick={onRemove}
        className="absolute right-1.5 top-1.5 rounded p-1 text-text-secondary/40 opacity-0 transition-all hover:bg-red-500/10 hover:text-red-400 light:hover:text-red-600 focus:opacity-100 group-hover:opacity-100"
        aria-label={removeLabel}
      >
        <Trash2 className="h-3 w-3" />
      </button>
      {children}
    </div>
  );
}

/* ────────────────────────────────────────────
   항목마다 AI 단추: 다듬기 · 초안 쓰기
   ────────────────────────────────────────────
 * 서버 작업(`improve_bullets` · `draft_bullets`)을 바로 보냅니다. 결과는 진행 목록의 불릿 대안 카드
 * (`BulletSuggestionsCard`)가 그리고, 거기서 고른 것만 이 항목에 들어갑니다. AI 가 잠겨 있으면 끄고
 * 까닭을 title 과 보이는 글로 둘 다 알립니다(마우스가 없는 화면에서는 title 이 안 보이므로). */

const NOTES_MAX = 4_000;

const aiBtn =
  'inline-flex min-h-8 items-center gap-1.5 rounded-full border border-surface-border px-2.5 text-[12px] text-text-secondary transition-colors hover:border-accent/50 hover:text-accent disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-surface-border disabled:hover:text-text-secondary pointer-coarse:min-h-11 pointer-coarse:px-3';

function EntryAiActions({
  section,
  id,
  hasBullets,
  onStarted,
}: {
  section: BulletSection;
  id: string;
  hasBullets: boolean;
  onStarted?: () => void;
}) {
  const { t, locale } = useLanguage();
  const ws = useWorkspace();
  const [drafting, setDrafting] = useState(false);
  const [notes, setNotes] = useState('');
  const notesId = useId();
  const boxId = `${notesId}-box`;
  const boxRef = useRef<HTMLDivElement>(null);
  const locked = ws.aiLocked;

  // 메모 칸을 열면 [초안 받기] 까지 보이게 스크롤하고 바로 칠 수 있게 포커스합니다
  useEffect(() => {
    if (!drafting) return;
    boxRef.current?.scrollIntoView({ block: 'nearest' });
    boxRef.current?.querySelector('textarea')?.focus({ preventScroll: true });
  }, [drafting]);
  const lockedTitle = locked ? t('launch.locked') : undefined;

  const improve = () => {
    if (ws.runTask({ kind: 'improve_bullets', section, id })) onStarted?.();
  };
  const draft = () => {
    const text = notes.trim();
    if (!text) return;
    if (ws.runTask({ kind: 'draft_bullets', section, id, notes: text })) {
      setNotes('');
      setDrafting(false);
      onStarted?.();
    }
  };

  return (
    <div className="mt-2 space-y-2" data-entry-ai="">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={improve}
          disabled={locked || ws.busy || !hasBullets}
          title={lockedTitle ?? (hasBullets ? t('resume.ai.improveHint') : t('resume.ai.improveEmpty'))}
          className={aiBtn}
        >
          {locked ? <Lock className="h-3 w-3" aria-hidden /> : <Sparkles className="h-3 w-3" aria-hidden />}
          {t('resume.ai.improve')}
        </button>
        <button
          type="button"
          onClick={() => setDrafting((v) => !v)}
          disabled={locked}
          aria-expanded={drafting && !locked}
          aria-controls={boxId}
          title={lockedTitle ?? t('resume.ai.draftHint')}
          className={aiBtn}
        >
          {locked ? <Lock className="h-3 w-3" aria-hidden /> : <PenLine className="h-3 w-3" aria-hidden />}
          {t('resume.ai.draft')}
        </button>
        {locked && <span className="text-[12px] text-text-secondary">{t('launch.locked')}</span>}
      </div>
      {drafting && !locked && (
        <div id={boxId} ref={boxRef} className="scroll-my-3 space-y-2 rounded-xl border border-surface-border bg-surface/60 p-2.5">
          <label htmlFor={notesId} className="block text-[12px] leading-snug text-text-secondary">
            {t('resume.ai.notesLabel')}
          </label>
          <textarea
            id={notesId}
            name="draft-notes"
            value={notes}
            maxLength={NOTES_MAX}
            rows={4}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('resume.ai.notesPlaceholder')}
            className="custom-scrollbar w-full resize-y rounded-lg border border-surface-border bg-surface px-2.5 py-2 text-base leading-snug text-text-primary outline-none transition-colors placeholder:text-text-secondary focus:border-accent/50 focus:ring-1 focus:ring-accent/20 sm:text-[13px]"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] tabular-nums text-text-secondary">
              {notes.length.toLocaleString(locale === 'ko' ? 'ko-KR' : 'en-US')} / {NOTES_MAX.toLocaleString('en-US')}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDrafting(false)}
                className="inline-flex min-h-8 items-center rounded-full px-3 text-[12px] text-text-secondary transition-colors hover:text-text-primary pointer-coarse:min-h-11"
              >
                {t('resume.ai.cancel')}
              </button>
              <button
                type="button"
                onClick={draft}
                disabled={ws.busy || !notes.trim()}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-full bg-accent px-3.5 text-[12px] font-semibold text-surface transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100 pointer-coarse:min-h-11"
              >
                <PenLine className="h-3 w-3" aria-hidden />
                {t('resume.ai.getDraft')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ────────────────────────────────────────────
   불릿 편집
   ──────────────────────────────────────────── */

function BulletEditor({
  bullets,
  onChange,
  label,
  ai = false,
}: {
  bullets: string[];
  onChange: (next: string[]) => void;
  label: string;
  ai?: boolean;
}) {
  const { t } = useLanguage();

  return (
    <div className="mt-1 space-y-0.5">
      {bullets.map((b, i) => (
        <div key={i} className="flex items-start gap-1.5">
          <span aria-hidden className="mt-1 text-[12px] leading-4 text-text-secondary">
            •
          </span>
          <EditableText
            value={b}
            onChange={(v) => onChange(bullets.map((old, j) => (j === i ? v : old)))}
            multiline
            ariaLabel={`${label} ${i + 1}`}
            className="text-[12px] leading-snug"
            ai={ai}
          />
          <button
            onClick={() => onChange(bullets.filter((_, j) => j !== i))}
            className="mt-1 rounded p-0.5 text-text-secondary/30 transition-colors hover:text-red-400 light:hover:text-red-600"
            aria-label={t('resume.removeBullet')}
          >
            <Trash2 className="h-2.5 w-2.5" />
          </button>
        </div>
      ))}
      <button
        onClick={() => onChange([...bullets, ''])}
        className="ml-3 inline-flex items-center gap-1 text-[12px] text-text-secondary transition-colors hover:text-accent"
      >
        <Plus className="h-2.5 w-2.5" />
        {t('resume.addBullet')}
      </button>
    </div>
  );
}

/**
 * 쉼표 구분 목록의 로컬 초안 상태.
 *
 * EditableText는 완전 제어 컴포넌트라, 정규화한 값(split/trim/filter/join)을 매
 * 입력마다 되돌려 주면 **방금 친 쉼표·공백이 즉시 지워집니다**. "Java, Python"이나
 * "Visual Studio"를 한 글자씩 칠 수가 없었습니다. 그래서 표시는 사용자의 원문
 * 초안으로 하고, 정규화한 배열은 부모에 그때그때 커밋합니다. 외부에서 값이 바뀌면
 * (에이전트 패치 등) 정규화 결과가 달라진 경우에만 초안을 따라 맞춥니다.
 */
function useCsvDraft(values: string[], onChange: (next: string[]) => void) {
  const canonical = values.join(', ');
  const [draft, setDraft] = useState(canonical);
  useEffect(() => {
    const normalized = draft.split(',').map((s) => s.trim()).filter(Boolean).join(', ');
    if (normalized !== canonical) setDraft(canonical);
    // draft는 의도적으로 의존성에서 제외. 넣으면 편집 중 초안을 매번 덮어씁니다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canonical]);
  const onDraftChange = (v: string) => {
    setDraft(v); // 원문 그대로 표시
    onChange(v.split(',').map((s) => s.trim()).filter(Boolean));
  };
  return { draft, onDraftChange };
}

/** 쉼표 구분 목록 편집 (스킬용) */
function CsvField({
  label,
  values,
  onChange,
  target,
  ai = false,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  target: string;
  ai?: boolean;
}) {
  const { draft, onDraftChange } = useCsvDraft(values, onChange);
  return (
    <div className="flex gap-2 text-[12px]" data-edit-target={target}>
      <span className="w-20 shrink-0 pt-1 text-text-secondary">{label}</span>
      <EditableText
        value={draft}
        onChange={onDraftChange}
        multiline
        ariaLabel={label}
        className="text-[12px] leading-snug"
        ai={ai}
      />
    </div>
  );
}

/** 프로젝트 tech 필드: CsvField와 같은 초안 로직, 라벨 없이 그리드 칸에 들어갑니다. */
function TechField({
  values,
  onChange,
  label,
  ai = false,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  label: string;
  ai?: boolean;
}) {
  const { draft, onDraftChange } = useCsvDraft(values, onChange);
  return (
    <EditableText
      value={draft}
      onChange={onDraftChange}
      placeholder={label}
      ariaLabel={label}
      className="text-[12px]"
      ai={ai}
    />
  );
}

/* ────────────────────────────────────────────
   규칙 점검 (ATS 100점 가운데 규칙 65점, 모델 호출 없음)
   ────────────────────────────────────────────
 * `lib/resume/ats.ts` 의 scoreRules 를 브라우저에서 바로 돌립니다. analyze_ats 가 쓰는 것과 같은 함수라
 * 에이전트의 ATS 카드와 이 네 점수는 같습니다. 운영자 키가 닫혀 있고 방문자 키가 없어도 보입니다.
 * 지적 문구는 화면 언어로 냅니다(scoreRules 의 locale, 2026-11-30 영어 문구가 생김). 문구가 없는 블록은
 * 그리지 않습니다. */

const RULE_SECTIONS: Array<[keyof RuleScores, string]> = [
  ['formatCompatibility', 'ats.formatCompatibility'],
  ['structuralCompleteness', 'ats.structuralCompleteness'],
  ['achievementQuality', 'ats.achievementQuality'],
  ['readability', 'ats.readability'],
];
const RULE_MAX = 65;
const WEAK_SHOWN = 3;

/** scoreRules 의 빠진 섹션 이름(언어와 상관없이 영어 키) → 화면 문구 키 */
const MISSING_LABEL: Record<string, string> = {
  Contact: 'resume.field.contact',
  Education: 'resume.field.education',
  'Experience/Projects': 'resume.field.experienceOrProjects',
  Skills: 'resume.field.skills',
  'Target role': 'resume.field.targetRole',
};

type NoteTone = 'issue' | 'tip';

function RuleNotes({ title, items, tone, quote = false }: { title: string; items: string[]; tone: NoteTone; quote?: boolean }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-1.5">
      <p className="text-[12px] font-medium text-text-primary">{title}</p>
      <ul className="mt-0.5 space-y-0.5">
        {items.map((text, i) => (
          <li key={i} className="flex gap-1.5 text-[12px] leading-snug text-text-secondary">
            <span
              aria-hidden
              className={`mt-[6px] h-1 w-1 shrink-0 rounded-full ${
                tone === 'issue' ? 'bg-orange-400 light:bg-orange-600' : 'bg-text-secondary'
              }`}
            />
            <span className={`min-w-0 break-words ${quote ? 'italic' : ''}`}>{quote ? `"${text}"` : text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RuleCheck({ doc }: { doc: ResumeDocument }) {
  const { t, locale } = useLanguage();
  const rules = scoreRules(doc, locale);
  const total = Math.round(RULE_SECTIONS.reduce((n, [key]) => n + rules[key].score, 0) * 10) / 10;
  const missing = rules.structuralCompleteness.missing.map((m) => (MISSING_LABEL[m] ? t(MISSING_LABEL[m]) : m));

  const notes: Record<keyof RuleScores, React.ReactNode> = {
    formatCompatibility: (
      <>
        <RuleNotes title={t('ats.rules.issues')} items={rules.formatCompatibility.issues} tone="issue" />
        <RuleNotes title={t('ats.rules.suggestions')} items={rules.formatCompatibility.suggestions} tone="tip" />
      </>
    ),
    structuralCompleteness:
      missing.length > 0 ? (
        <p className="mt-1.5 text-[12px] leading-snug text-text-secondary">
          <span className="font-medium text-text-primary">{t('ats.rules.missing')}</span> {missing.join(', ')}
        </p>
      ) : null,
    // 불릿이 하나도 없을 때는 불릿이 아니라 안내 문장 하나가 들어 있어 따옴표를 붙이지 않습니다.
    // 막 더한 빈 불릿("")은 보여 줄 글이 없어 뺍니다
    achievementQuality: hasBullets(doc) ? (
      <RuleNotes
        title={t('ats.rules.weak')}
        items={rules.achievementQuality.weakBullets.filter((b) => b.trim()).slice(0, WEAK_SHOWN)}
        tone="issue"
        quote
      />
    ) : (
      <RuleNotes title={t('ats.rules.weak')} items={rules.achievementQuality.weakBullets} tone="issue" />
    ),
    readability: <RuleNotes title={t('ats.rules.issues')} items={rules.readability.issues} tone="issue" />,
  };

  return (
    <details className="group rounded-lg border border-surface-border bg-surface/40 px-2.5 py-1.5" data-rule-check="">
      <summary className="flex min-h-6 cursor-pointer list-none items-center justify-between gap-2 text-[12px] font-medium text-text-secondary pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1.5">
          <ChevronDown className="h-3 w-3 -rotate-90 transition-transform group-open:rotate-0" aria-hidden />
          {t('ats.rules.title')}
        </span>
        <span className="font-mono tabular-nums text-text-primary">
          {total} / {RULE_MAX}
        </span>
      </summary>
      <div className="mt-2 space-y-3 pb-1">
        {RULE_SECTIONS.map(([key, label]) => {
          const s = rules[key];
          return (
            <div key={key}>
              <div className="mb-0.5 flex justify-between gap-2 text-[12px] text-text-secondary">
                <span>{t(label)}</span>
                <span className="font-mono tabular-nums">
                  {s.score}/{s.maxScore}
                </span>
              </div>
              <div className="h-1 overflow-hidden rounded-full bg-surface-border">
                <div
                  className="h-full rounded-full bg-accent transition-all duration-500"
                  style={{ width: `${Math.round((s.score / s.maxScore) * 100)}%` }}
                />
              </div>
              {notes[key]}
            </div>
          );
        })}
        <p className="text-[12px] leading-snug text-text-secondary">{t('ats.rules.hint')}</p>
      </div>
    </details>
  );
}

/** 경력 · 프로젝트에 불릿이 하나라도 있는가(없으면 scoreRules 의 약한 불릿 칸에 안내 문장이 들어감) */
function hasBullets(doc: ResumeDocument): boolean {
  return doc.experience.some((x) => x.bullets.length > 0) || doc.projects.some((p) => p.bullets.length > 0);
}

/* ────────────────────────────────────────────
   양식 본문
   ──────────────────────────────────────────── */

export default function ResumePanel({
  doc,
  completeness,
  setBasicsField,
  patch,
  upsertItem,
  removeItem,
  aiFields,
  onTaskStarted,
}: ResumePanelProps) {
  const { t } = useLanguage();
  /** 이 칸 · 이 항목을 에이전트가 썼는가 */
  const aiAt = (section: ListSection, id: string, field: string) => aiFields.has(entryPath(section, id, field));
  const aiEntry = (section: ListSection, id: string) => hasAiUnder(aiFields, entryPath(section, id));
  const basicsAi = hasAiUnder(aiFields, 'basics.');

  /* 요약 · 기타 기술 칸은 값이 있을 때만 보입니다(미국 신입 이력서는 보통 요약을 쓰지 않음). 가져온 이력서에
   * 요약이 있으면 고치거나 지울 수 있어야 해서 두고, 지우는 도중에 칸이 사라지지 않게 한 번 보이면 남깁니다 */
  const [showSummary, setShowSummary] = useState(false);
  if (doc.basics.summary && !showSummary) setShowSummary(true);
  const [showOther, setShowOther] = useState(false);
  if (doc.skills.other.length > 0 && !showOther) setShowOther(true);

  const skillRows: Array<['languages' | 'frameworks' | 'tools' | 'other', string]> = [
    ['languages', t('resume.skills.languages')],
    ['frameworks', t('resume.skills.frameworks')],
    ['tools', t('resume.skills.tools')],
  ];
  if (showOther) skillRows.push(['other', t('resume.skills.other')]);

  return (
    <div className="custom-scrollbar h-full space-y-5 overflow-y-auto overscroll-contain px-4 py-4">
      {/* 규칙 점검: 빈 이력서에는 보이지 않습니다 */}
      {!isEmptyResume(doc) && <RuleCheck doc={doc} />}

      {/* 인적사항 */}
      <div className="relative space-y-1" data-edit-target={editTargetKey('basics', 'basics')}>
        {basicsAi && <AiBadge compact className="absolute right-0 top-2" />}
        <EditableText
          value={doc.basics.name}
          onChange={(v) => setBasicsField('name', v)}
          placeholder={t('resume.field.name')}
          ariaLabel={t('resume.field.name')}
          className={`text-lg font-bold ${basicsAi ? 'pr-8' : ''}`}
          ai={aiFields.has('basics.name')}
        />
        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[12px] text-text-secondary">
          {(
            [
              ['email', t('resume.field.email')],
              ['phone', t('resume.field.phone')],
              ['location', t('resume.field.location')],
              ['linkedin', 'LinkedIn'],
              ['github', 'GitHub'],
              ['website', t('resume.field.website')],
            ] as const
          ).map(([field, label]) => (
            <EditableText
              key={field}
              value={doc.basics[field]}
              onChange={(v) => setBasicsField(field, v)}
              placeholder={label}
              ariaLabel={label}
              className="text-[12px]"
              ai={aiFields.has(`basics.${field}`)}
            />
          ))}
        </div>
      </div>

      {/* 요약 (값이 있을 때만) */}
      {showSummary && (
        <div className="flex gap-2 text-[12px]" data-edit-target={editTargetKey('basics', 'summary')}>
          <span className="w-20 shrink-0 pt-1 text-text-secondary">{t('resume.field.summary')}</span>
          <EditableText
            value={doc.basics.summary}
            onChange={(v) => setBasicsField('summary', v)}
            multiline
            ariaLabel={t('resume.field.summary')}
            className="text-[12px] leading-snug"
            ai={aiFields.has('basics.summary')}
          />
        </div>
      )}

      {/* 목표 직무 */}
      <div className="flex items-center gap-2 rounded-lg border border-accent/20 bg-accent/5 px-2.5 py-1.5">
        <span className="shrink-0 text-[12px] font-medium text-accent">{t('resume.field.targetRole')}</span>
        <EditableText
          value={doc.targetRole}
          onChange={(v) => patch({ targetRole: v })}
          placeholder={t('resume.targetRolePlaceholder')}
          ariaLabel={t('resume.field.targetRole')}
          className="text-[12px]"
          ai={aiFields.has('targetRole')}
        />
        {aiFields.has('targetRole') && <AiBadge compact />}
      </div>

      {/* 학력 */}
      <Section
        title={t('resume.section.education')}
        onAdd={() => upsertItem('education', { school: '' })}
        addLabel={t('resume.addEntry')}
      >
        {doc.education.map((e) => (
          <EntryCard
            key={e.id}
            target={editTargetKey('education', e.id)}
            onRemove={() => removeItem('education', e.id)}
            removeLabel={t('resume.removeEntry')}
            ai={aiEntry('education', e.id)}
          >
            <EditableText
              value={e.school}
              onChange={(v) => upsertItem('education', { id: e.id, school: v })}
              ai={aiAt('education', e.id, 'school')}
              placeholder={t('resume.field.school')}
              ariaLabel={t('resume.field.school')}
              className={`${aiEntry('education', e.id) ? 'pr-14' : 'pr-6'} text-[13px] font-semibold`}
            />
            <div className="grid grid-cols-2 gap-x-2 text-[12px] text-text-secondary">
              <EditableText
                value={e.degree}
                onChange={(v) => upsertItem('education', { id: e.id, degree: v })}
                ai={aiAt('education', e.id, 'degree')}
                placeholder={t('resume.field.degree')}
                ariaLabel={t('resume.field.degree')}
                className="text-[12px]"
              />
              <EditableText
                value={e.major}
                onChange={(v) => upsertItem('education', { id: e.id, major: v })}
                ai={aiAt('education', e.id, 'major')}
                placeholder={t('resume.field.major')}
                ariaLabel={t('resume.field.major')}
                className="text-[12px]"
              />
              <EditableText
                value={e.startDate}
                onChange={(v) => upsertItem('education', { id: e.id, startDate: v })}
                ai={aiAt('education', e.id, 'startDate')}
                placeholder={t('resume.field.startDate')}
                ariaLabel={t('resume.field.startDate')}
                className="text-[12px]"
              />
              <EditableText
                value={e.endDate}
                onChange={(v) => upsertItem('education', { id: e.id, endDate: v })}
                ai={aiAt('education', e.id, 'endDate')}
                placeholder={t('resume.field.endDate')}
                ariaLabel={t('resume.field.endDate')}
                className="text-[12px]"
              />
              <EditableText
                value={e.gpa}
                onChange={(v) => upsertItem('education', { id: e.id, gpa: v })}
                ai={aiAt('education', e.id, 'gpa')}
                placeholder="GPA"
                ariaLabel="GPA"
                className="text-[12px]"
              />
            </div>
          </EntryCard>
        ))}
      </Section>

      {/* 경력 */}
      <Section
        title={t('resume.section.experience')}
        onAdd={() => upsertItem('experience', { company: '' })}
        addLabel={t('resume.addEntry')}
      >
        {doc.experience.map((x) => (
          <EntryCard
            key={x.id}
            target={editTargetKey('experience', x.id)}
            onRemove={() => removeItem('experience', x.id)}
            removeLabel={t('resume.removeEntry')}
            ai={aiEntry('experience', x.id)}
          >
            <EditableText
              value={x.title}
              onChange={(v) => upsertItem('experience', { id: x.id, title: v })}
              ai={aiAt('experience', x.id, 'title')}
              placeholder={t('resume.field.title')}
              ariaLabel={t('resume.field.title')}
              className={`${aiEntry('experience', x.id) ? 'pr-14' : 'pr-6'} text-[13px] font-semibold`}
            />
            <div className="grid grid-cols-2 gap-x-2 text-[12px] text-text-secondary">
              <EditableText
                value={x.company}
                onChange={(v) => upsertItem('experience', { id: x.id, company: v })}
                ai={aiAt('experience', x.id, 'company')}
                placeholder={t('resume.field.company')}
                ariaLabel={t('resume.field.company')}
                className="text-[12px]"
              />
              <EditableText
                value={x.location}
                onChange={(v) => upsertItem('experience', { id: x.id, location: v })}
                ai={aiAt('experience', x.id, 'location')}
                placeholder={t('resume.field.location')}
                ariaLabel={t('resume.field.location')}
                className="text-[12px]"
              />
              <EditableText
                value={x.startDate}
                onChange={(v) => upsertItem('experience', { id: x.id, startDate: v })}
                ai={aiAt('experience', x.id, 'startDate')}
                placeholder={t('resume.field.startDate')}
                ariaLabel={t('resume.field.startDate')}
                className="text-[12px]"
              />
              {/* 재직 중이면 값이 아니라 placeholder로 "현재"를 보여줍니다.
                  값으로 넣으면 첫 타건에 번역된 단어가 endDate에 저장됐습니다. */}
              <EditableText
                value={x.current ? '' : x.endDate}
                onChange={(v) => upsertItem('experience', { id: x.id, endDate: v, current: false })}
                ai={aiAt('experience', x.id, 'endDate')}
                placeholder={x.current ? t('resume.present') : t('resume.field.endDate')}
                ariaLabel={t('resume.field.endDate')}
                className="text-[12px]"
              />
            </div>
            <BulletEditor
              bullets={x.bullets}
              onChange={(next) => upsertItem('experience', { id: x.id, bullets: next })}
              label={t('resume.bullet')}
              ai={aiAt('experience', x.id, 'bullets')}
            />
            <EntryAiActions
              section="experience"
              id={x.id}
              hasBullets={x.bullets.some((b) => b.trim())}
              onStarted={onTaskStarted}
            />
          </EntryCard>
        ))}
      </Section>

      {/* 프로젝트 */}
      <Section
        title={t('resume.section.projects')}
        onAdd={() => upsertItem('projects', { name: '' })}
        addLabel={t('resume.addEntry')}
      >
        {doc.projects.map((p) => (
          <EntryCard
            key={p.id}
            target={editTargetKey('projects', p.id)}
            onRemove={() => removeItem('projects', p.id)}
            removeLabel={t('resume.removeEntry')}
            ai={aiEntry('projects', p.id)}
          >
            <EditableText
              value={p.name}
              onChange={(v) => upsertItem('projects', { id: p.id, name: v })}
              ai={aiAt('projects', p.id, 'name')}
              placeholder={t('resume.field.projectName')}
              ariaLabel={t('resume.field.projectName')}
              className={`${aiEntry('projects', p.id) ? 'pr-14' : 'pr-6'} text-[13px] font-semibold`}
            />
            <div className="grid grid-cols-2 gap-x-2 text-[12px] text-text-secondary">
              <TechField
                values={p.tech}
                onChange={(next) => upsertItem('projects', { id: p.id, tech: next })}
                label={t('resume.field.tech')}
                ai={aiAt('projects', p.id, 'tech')}
              />
              <EditableText
                value={p.url}
                onChange={(v) => upsertItem('projects', { id: p.id, url: v })}
                ai={aiAt('projects', p.id, 'url')}
                placeholder="URL"
                ariaLabel="URL"
                className="text-[12px]"
              />
            </div>
            <BulletEditor
              bullets={p.bullets}
              onChange={(next) => upsertItem('projects', { id: p.id, bullets: next })}
              label={t('resume.bullet')}
              ai={aiAt('projects', p.id, 'bullets')}
            />
            <EntryAiActions
              section="projects"
              id={p.id}
              hasBullets={p.bullets.some((b) => b.trim())}
              onStarted={onTaskStarted}
            />
          </EntryCard>
        ))}
      </Section>

      {/* 스킬 */}
      <Section
        title={t('resume.section.skills')}
        badge={hasAiUnder(aiFields, 'skills.') ? <AiBadge compact /> : null}
      >
        <div className="space-y-1">
          {skillRows.map(([key, label]) => (
            <CsvField
              key={key}
              label={label}
              target={editTargetKey('skills', key)}
              values={doc.skills[key]}
              onChange={(next) => patch({ skills: { ...doc.skills, [key]: next } })}
              ai={aiFields.has(`skills.${key}`)}
            />
          ))}
        </div>
      </Section>

      {/* 미완성 안내. 이력서가 완전히 비었으면 칸 전부가 주황 칩으로 떠 경고처럼 보이므로 접은 채로 시작합니다 */}
      {completeness.missing.length > 0 && (
        <details
          className="group rounded-lg border border-surface-border bg-surface/40 p-2.5"
          open={!isEmptyResume(doc)}
        >
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[12px] font-medium text-text-secondary [&::-webkit-details-marker]:hidden">
            <ChevronDown className="h-3 w-3 -rotate-90 transition-transform group-open:rotate-0" aria-hidden />
            {t('resume.missingTitle')}
            <span className="tabular-nums">({completeness.missing.length})</span>
          </summary>
          <div className="mt-1 flex flex-wrap gap-1">
            {completeness.missing.map((key) => (
              <span
                key={key}
                className="rounded-full bg-orange-500/10 px-2 py-0.5 text-[12px] text-orange-400 light:text-orange-700"
              >
                {t(key)}
              </span>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
