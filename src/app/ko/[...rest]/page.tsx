import { notFound } from "next/navigation";

/*
 * `/ko` 아래의 없는 주소. 이 경로가 없으면 Next 는 미리 그려 둔 영어 404 를 내보내고, 브라우저는
 * 주소(`/ko/...`)를 보고 한국어로 그려서 하이드레이션이 어긋납니다. 여기서 notFound() 를 부르면
 * 요청 주소로 서버에서 그리므로 처음부터 한국어이고 상태 코드도 404 입니다.
 */
export default function KoUnknownPath() {
  notFound();
}
