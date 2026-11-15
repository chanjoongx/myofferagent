import Link from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * 랜딩에서 앱(/agent)으로 가는 링크. 화면에 들어오자마자 미리 받지 않고, 손이 닿을 때(마우스 올림 ·
 * 터치 시작 · 키보드 포커스) 미리 받습니다. 첫 화면 단추가 하이드레이션 중에 /agent 코드 약 110KB 와
 * 페이지 데이터를 받아 폰의 첫 로딩을 늦추던 것을 막습니다(2026-11-16 기기 점검).
 * Next 문서의 hover prefetch 방식입니다: `prefetch={false}` 는 미리 받지 않고, `null` 은 기본 동작입니다.
 */
export default function AppLink({ onMouseEnter, onTouchStart, onFocus, ...props }: ComponentProps<typeof Link>) {
  const [warm, setWarm] = useState(false);
  return (
    <Link
      {...props}
      prefetch={warm ? null : false}
      onMouseEnter={(e) => {
        setWarm(true);
        onMouseEnter?.(e);
      }}
      onTouchStart={(e) => {
        setWarm(true);
        onTouchStart?.(e);
      }}
      onFocus={(e) => {
        setWarm(true);
        onFocus?.(e);
      }}
    />
  );
}
