import { useEffect, useRef, useState } from "react";
import { useInView, useReducedMotion } from "./hooks";

export interface VideoSource {
  src: string;
  type: string;
  /** 작은 화면용 판을 고를 때 */
  media?: string;
}

/**
 * 소리 없는 배경 영상. 포스터 그림이 먼저 보이고, 화면에 들어왔을 때만 재생합니다.
 * 동작 줄이기 설정이면 재생하지 않고 포스터만 남깁니다. 장식이라 보조 기술에서는 숨깁니다.
 *
 * autoPlay 속성을 쓰지 않는 이유: 하이드레이션 전에 재생이 시작되면 동작 줄이기
 * 사용자도 잠깐 움직임을 보게 됩니다. 재생 여부는 효과에서 한 번에 정합니다.
 */
export default function AmbientVideo({
  sources,
  poster,
  className = "",
  active = true,
}: {
  sources: VideoSource[];
  poster: string;
  className?: string;
  /** 겹쳐 둔 영상 중 지금 보이는 것만 재생할 때 */
  active?: boolean;
}) {
  const [wrapRef, inView] = useInView<HTMLDivElement>({ once: false, rootMargin: "10% 0px" });
  const videoRef = useRef<HTMLVideoElement>(null);
  const reduce = useReducedMotion();
  /* 포스터는 화면 한 높이 안으로 들어올 때 붙입니다. 숨은 요소(폰의 고정 패널)는 들어오지 않으므로 받지 않습니다 */
  const [posterOn, setPosterOn] = useState(false);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || posterOn) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setPosterOn(true);
          io.disconnect();
        }
      },
      { rootMargin: "100% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [wrapRef, posterOn]);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (!reduce && inView && active) {
      v.play().catch(() => {
        /* 절전 모드 등에서 거절되면 포스터가 남습니다 */
      });
    } else {
      v.pause();
    }
  }, [reduce, inView, active]);

  return (
    <div ref={wrapRef} className={className} aria-hidden="true">
      <video
        ref={videoRef}
        className="h-full w-full object-cover"
        poster={posterOn ? poster : undefined}
        muted
        loop
        playsInline
        preload="none"
        tabIndex={-1}
        disablePictureInPicture
      >
        {sources.map((s) => (
          <source key={s.src} src={s.src} type={s.type} media={s.media} />
        ))}
      </video>
    </div>
  );
}
