# Latin Modern 글꼴

`src/lib/resume/render/jake-css.ts` 가 `@font-face` 로 부르는 글꼴입니다. 화면 미리보기(`ResumePaper`)와 인쇄 문서(`toJakePrintHtml`)가 같은 파일을 쓰고, 둘 다 `/fonts/lm/` 같은 출처에서 받습니다.

## 출처

- 판: Latin Modern 2.005 (CTAN 표기 `21 III 2021`)
- 주소: https://mirrors.ctan.org/fonts/lm/fonts/opentype/public/lm/
- 받은 날: 2026-11-30
- 받은 그대로 둡니다. 이름 · 내용 · 형식을 바꾸지 않았고 서브셋도 만들지 않았습니다. tectonic 번들에 든 같은 이름의 파일과 SHA-256 이 같습니다.

## 파일

| 파일 | 바이트 | SHA-256 | 쓰는 곳 |
|---|---|---|---|
| `lmroman10-regular.otf` | 111536 | `1aa18cfefa58132c52ce5de70db1fd1154201c19cd2b2cdaffba4906a33e6852` | 본문 |
| `lmroman10-bold.otf` | 111240 | `102fe06c430a8b681b2bf6876b7cd967ae4d47b4b6b41d915eb7913b726d9fb1` | 직함 · 학교 · 프로젝트 이름 · 기술 줄 머리 |
| `lmroman10-italic.otf` | 118828 | `c1fce25075567bb8dbf2151658c3b442690041db17a2d49fc9e55905ea5b7169` | 항목 둘째 줄 · 프로젝트 기술 목록 |
| `lmromancaps10-regular.otf` | 108740 | `1ab40332a969892c7ed6cb010193b5276ccef1da6798bcbd1a465fee23d29334` | 섹션 제목(작은 대문자) |
| `lmroman12-bold.otf` | 110496 | `28c8782ac2b6486958b5dc7610ada7800c53546ff7f36bc65909a876e1cd338e` | 이름 줄 |
| `lmroman9-regular.otf` | 112680 | `8ab7b017fc67ea0e30cbf9e7ebd940010442ea67b40cf65f87d73f3ca11b0e6f` | compact 의 9pt 글자 |
| `lmroman9-bold.otf` | 113040 | `f72feac9ea12eb858d8093d6c0ee710a6c25f59b61278c88ec41c0a680838415` | compact 의 9pt 굵은 글자 |
| `lmroman9-italic.otf` | 118380 | `2106cffcdc9f9cb411d7c3441e34d77a168b998a58b40e727ab5b815437d1975` | compact 의 9pt 기울임 |
| `GUST-FONT-LICENSE.txt` | 1377 | `49ea6cb9257bbee0a3979c48a774cd221550ac1c20c95549efe45fc99cc18050` | 라이선스 원문 |
| `LPPL-1.3c.txt` | 19040 | `ca3227f672053cb608959d7e1d476c7a13efea11be3f6e53758a68b650c918e8` | 라이선스 원문 |

10pt 디자인 네 개 말고 12pt 굵은 글꼴과 9pt 디자인 셋을 더 둔 까닭은 LaTeX 의 광학 크기 선택입니다. LaTeX 판(`latex.ts`)은 이름 줄을 `LMRoman12-Bold` 로, compact 의 9pt 글자를 `LMRoman9-*` 로 찍습니다. 10pt 디자인을 키우거나 줄여 대신 쓰면 글자 폭이 달라져 줄바꿈이 PDF 와 어긋납니다. 글자 폭 표는 `jake-model.ts` 의 `WIDTHS` 에 있습니다.

## 라이선스

GUST Font License 1.0(2009-06-22)입니다. 이 라이선스는 LaTeX Project Public License 1.3c 이상의 조건으로 배포와 수정을 허락하고, 글꼴을 고쳤으면 이름을 바꿔 달라고 요청합니다. 원문은 이 폴더의 두 파일입니다.

- `GUST-FONT-LICENSE.txt`: https://mirrors.ctan.org/fonts/lm/doc/fonts/lm/GUST-FONT-LICENSE.TXT 에서 받은 그대로
- `LPPL-1.3c.txt`: https://mirrors.ctan.org/macros/latex/base/lppl.txt 에서 받은 그대로

LPPL 은 저작물의 일부만 배포하는 것도 수정으로 봅니다. 이 폴더에는 전체 Latin Modern 가운데 OTF 여덟 개만 있고, 각 파일의 내용은 바꾸지 않았습니다. 전체 원본은 CTAN `fonts/lm`(https://ctan.org/pkg/lm)에서 받을 수 있습니다. 글꼴 저작자(GUST e-foundry)는 이 사이트를 지원하지 않습니다.

## 고칠 때

- 파일을 다시 저장하거나 woff2 로 바꾸지 않습니다. 글꼴 안의 ascent · 폭이 바뀌면 `jake-css.ts` 의 수치와 `WIDTHS` 가 맞지 않게 됩니다.
- 판을 올리면 위 표의 크기 · 해시를 새로 적고, LaTeX 참조 PDF 와 줄 단위 대조를 다시 합니다.
