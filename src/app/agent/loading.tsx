/**
 * /agent 진입 시 보여 주는 스켈레톤.
 *
 * 구조는 실제 화면과 **동일해야** 합니다: `.app-shell`이 세로 컨테이너이고,
 * 그 안의 요소가 반응형으로 가로 배치를 맡습니다 (page.tsx + Workspace와 동일).
 * 예전에는 `flex app-shell`만 주고 사이드바·채팅을 직접 자식으로 두었는데,
 * `.app-shell`의 `flex-direction: column` 때문에 **사이드바가 채팅 위로 쌓이고**
 * 오른쪽 테두리가 화면 중간에 떠 있었습니다.
 */
export default function AgentLoading() {
  return (
    <div className="app-shell w-full">
      <div className="flex flex-1 min-h-0 flex-col md:flex-row">
        {/* 폰 위 막대 (Workspace 의 header 와 같은 높이) */}
        <div className="md:hidden flex h-14 shrink-0 items-center gap-3 border-b border-surface-border px-4">
          <div className="h-7 w-7 rounded-lg bg-surface-border animate-pulse" />
          <div className="h-4 w-24 rounded bg-surface-border animate-pulse" />
          <div className="ml-auto h-9 w-20 rounded-full bg-surface-border/60 animate-pulse" />
        </div>

        {/* 레일: 실제 레일(md:w-[76px] xl:w-60)과 같은 폭이어야 하이드레이션 때 레이아웃이 튀지 않습니다 */}
        <div className="hidden md:flex md:w-[76px] xl:w-60 shrink-0 flex-col gap-4 border-r border-surface-border px-4 py-5">
          <div className="h-7 w-7 rounded-lg bg-surface-border animate-pulse" />
          <div className="mt-4 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <div className="h-9 w-9 shrink-0 rounded-full bg-surface-border animate-pulse" />
                <div className="hidden xl:block h-3.5 w-24 rounded bg-surface-border animate-pulse" />
              </div>
            ))}
          </div>
        </div>

        {/* 가운데: 런처 자리 */}
        <div className="flex flex-1 min-w-0 flex-col">
          <div className="flex-1 px-4 pt-8 sm:px-8 sm:pt-14">
            <div className="mx-auto w-full max-w-2xl space-y-6">
              <div className="h-10 w-72 max-w-full rounded-lg bg-surface-border/60 animate-pulse" />
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-20 w-full rounded-xl bg-surface-border/40 animate-pulse" />
              ))}
            </div>
          </div>

          {/* 입력창 */}
          <div className="border-t border-surface-border px-4 py-3">
            <div className="mx-auto flex max-w-3xl items-center gap-2">
              <div className="h-11 w-20 rounded-full bg-surface-border animate-pulse" />
              <div className="h-11 flex-1 rounded-[22px] bg-surface-border/50 animate-pulse" />
              <div className="h-11 w-11 rounded-full bg-surface-border animate-pulse" />
            </div>
          </div>
        </div>

        {/* 캔버스: 실제 오른쪽 열(md:w-80 lg:w-[440px] min-[87.5rem]:w-[540px] 2xl:w-[640px], Canvas.tsx)과 같은 폭.
            없으면 하이드레이션 순간 가운데가 이 폭만큼 좁아지며 튑니다. */}
        <div className="hidden md:flex md:w-80 lg:w-[440px] min-[87.5rem]:w-[540px] 2xl:w-[640px] shrink-0 flex-col gap-4 border-l border-surface-border p-5">
          <div className="h-4 w-24 rounded bg-surface-border animate-pulse" />
          <div className="h-2 w-full rounded-full bg-surface-border/60 animate-pulse" />
          <div className="mt-2 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-9 w-full rounded-lg bg-surface-border/50 animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
