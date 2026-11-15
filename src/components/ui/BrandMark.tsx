/**
 * 브랜드 마크: 어두운 타일 위의 이력서 한 장과 초록 봉인(체크).
 * `public/brand/favicon.svg` · `src/app/favicon.ico` 와 같은 그림이고, 테마와 상관없이
 * 같은 색으로 그립니다(로고는 고정 자산). 옆에 글자나 aria-label 이 있으므로 장식으로 숨깁니다.
 */
export function BrandMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 64"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="15" fill="#0a0a0f" />
      <rect
        x="0.75"
        y="0.75"
        width="62.5"
        height="62.5"
        rx="14.25"
        fill="none"
        stroke="#34d399"
        strokeOpacity="0.4"
        strokeWidth="1.5"
      />
      <rect x="14" y="10" width="30" height="40" rx="4.5" fill="#f4f4f6" />
      <rect x="19.5" y="18" width="12" height="4.5" rx="2.25" fill="#0a0a0f" />
      <rect x="19.5" y="27" width="18" height="3.2" rx="1.6" fill="#b4b8c2" />
      <rect x="19.5" y="33.5" width="12.5" height="3.2" rx="1.6" fill="#b4b8c2" />
      <circle cx="44" cy="44" r="12.5" fill="#34d399" />
      <path
        d="M38.2 44.4l4 4 7.8-8.2"
        fill="none"
        stroke="#0a0a0f"
        strokeWidth="3.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
