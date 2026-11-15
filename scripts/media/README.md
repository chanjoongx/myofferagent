# 랜딩 미디어 (`public/media/`)

2026-11-15 랜딩 개편 때 만든 그림과 영상의 출처 · 프롬프트 · 인코딩 기록입니다.
파일을 바꾸거나 다시 만들면 이 문서도 같은 커밋에서 고칩니다. 목록은 `src/components/landing/media.ts` 에 있습니다.

## 파일

| 파일 | 쓰는 곳 | 원본 | 크기 |
|---|---|---|---|
| `cta.mp4` · `cta-720.mp4` · `cta-poster.webp` | 마지막 CTA 배경 | Runway `cta_envelope` | 1.1 MB · 0.4 MB · 36 KB |
| `agents/analyzer.mp4` · `agents/scout.mp4` | Agents 고정 칸 (데스크톱) | Runway `agent_analyzer` · `agent_scout` | 960×960, 0.5 MB · 1.2 MB |
| `agents/*.webp` | Agents 그림 · 영상 포스터 · 모바일 | Muse Image (analyzer · scout 는 영상 첫 프레임) | 1000×1000, 31~56 KB |

모두 같은 출처에서 냅니다. CSP 가 `default-src 'self'` 라 외부 주소의 영상은 막힙니다.

## 1. 그림 (Meta Muse Image)

`POST https://api.meta.ai/v1/images/generations`, 모델 `muse-image-1.0`, `output_format: png`.
16:9 는 `1920x1080`, 정사각형은 `1024x1024` 로 18장을 만들어 골랐고 약 $0.24 들었습니다.
요청이 몰리면 `504 backend_timeout` 이 나서 `n=1`, 동시 3개, 15초 · 30초 뒤 재시도로 돌렸습니다.

프롬프트마다 뒤에 같은 문장을 붙였습니다.

```
Cinematic product photography, matte black seamless studio void, deep charcoal with a faint violet undertone,
a single emerald green (#34D399) rim light and soft volumetric haze, high contrast, subtle film grain, ultra sharp focus,
shallow depth of field, premium and minimal. No text, no letters, no numbers, no logos, no watermark.
```

| 키 | 쓰는 곳 | 프롬프트 |
|---|---|---|
| `hero_paper` | 쓰지 않음 | A single blank sheet of premium white paper floating weightlessly at a slight tilt in a black void, thin horizontal lines of emerald light scanning across its surface as if it is being read by a machine, tiny glowing particles drifting upward around it. Low camera angle. Wide 16:9 composition with the sheet right of center, leaving calm dark negative space on the left third. |
| `hero_envelope` | CTA | A sealed thick cream paper envelope with an emerald green wax seal floating just above a single sheet of white paper in a black void, soft warm key light from above, small motes of light rising slowly, restrained celebration. Wide 16:9 composition with the subject right of center, dark negative space on the left third. |
| `hero_cards` | 쓰지 않음 | Hundreds of thin translucent frosted-glass cards floating in an infinite dark space, arranged in a gentle spiral tunnel receding into depth, each card faintly lit along its edge, and one single card at the far center of the tunnel glowing bright emerald green. A feeling of searching through countless options to find the right one. Wide 16:9, symmetrical one-point perspective. |
| `a1_triage` | Triage | A precise brushed steel and glass navigation compass floating in a black void, its needle a thin bar of glowing emerald light, faint concentric rings of light around it. Centered object. |
| `a2_builder` | Builder | Several thin translucent sheets of glass and paper stacking themselves into a neat layered document in mid-air, their edges catching emerald light, small fragments snapping into place. Centered object. |
| `a3_analyzer` | Analyzer | A clear triangular glass prism floating in a black void, a thin beam of white light entering it and exiting as a fan of emerald and teal rays that rise like the bars of a chart. Centered object. |
| `a4_scout` | Scout | A smoky glass sphere floating in a black void, fine glowing emerald lines tracing routes across its surface like a map of connections, small bright points of light marking destinations. Centered object. |
| `a5_match` | Match | Two sculptural glass pieces with complementary curved edges about to lock together perfectly in a black void, a bright emerald glow at the narrow seam where they meet. Centered composition. |
| `a6_writer` | Writer | A sealed envelope of thick cream paper floating in a black void with an emerald green wax seal, a few loose curving strokes of light drifting around it like ink in the air, nothing readable. Centered object. |

## 2. 영상 (Runway Kling 4)

고른 그림 하나를 시작 프레임과 끝 프레임에 함께 넣어 5초 반복 영상을 만들었습니다.
`kling-4`, 1080p, 16:9 는 1920×1080, 1:1 은 1440×1440 으로 나옵니다. 클립당 89 크레딧, 5건에 445 크레딧이었습니다.
`kling-4` 는 소리를 끌 수 없어(`generateAudio: false` 를 거절) 인코딩할 때 지웁니다.

| 키 | 비율 | 프롬프트 |
|---|---|---|
| `hero_paper` | 16:9 | The sheet of paper floats gently and turns very slowly in place. Thin emerald scan lines sweep across its surface from top to bottom, and tiny glowing particles drift upward through soft violet haze. Calm and cinematic, locked-off camera with a very slight push in. Seamless ambient loop. |
| `hero_cards` | 16:9 | A slow, continuous camera dolly forward through the spiral tunnel of floating glass cards. The cards drift and rotate slightly as they pass the camera, and the single emerald card at the center glows a little brighter. Smooth, hypnotic, cinematic. Seamless loop. |
| `cta_envelope` | 16:9 | The sealed envelope floats gently up and down above the sheet of paper. The emerald wax seal glows softly, and small motes of warm light rise slowly through the haze. Calm, quietly celebratory, locked-off camera. Seamless ambient loop. |
| `agent_analyzer` | 1:1 | A steady beam of white light passes through the glass prism. The emerald and teal rays shimmer and the chart-like bars rise and fall subtly, while faint haze drifts in the background. Locked-off camera, slow and calm. Seamless loop. |
| `agent_scout` | 1:1 | The smoky glass sphere rotates slowly on its axis. Glowing emerald route lines pulse softly along its surface and small points of light twinkle, with haze drifting around it. Locked-off camera, calm. Seamless loop. |

`hero_paper` 와 `hero_cards` 는 만들었지만 지금은 쓰지 않습니다(445 크레딧 중 178).
`hero_cards` 는 화면 가운데로 모이는 구도라 왼쪽에 놓인 큰 제목과 부딪쳤습니다.
`hero_paper` 는 같은 날 히어로를 코드로 그린 카드(`ResumeMorph`)로 바꾸면서 뺐습니다.
카드 위 이력서 글자가 선명해야 하고 빈 이력서 · 채워진 이력서 · 오퍼 레터 단계의 시간을 맞춰야 해서 영상으로는 어려웠습니다.

## 3. 인코딩 (ffmpeg)

받은 영상은 121 프레임(24fps)입니다. 마지막 프레임이 첫 프레임과 거의 같아서(PSNR 35~44 dB, 이웃 프레임끼리보다 가까움)
그대로 반복하면 한 프레임 멈칫합니다. 120 프레임에서 자르고, 소리를 지우고, 앞에서 바로 재생되게 `faststart` 를 붙입니다.

```bash
enc() {  # 원본 결과 크기 CRF
  ffmpeg -y -i "$1" -an \
    -vf "trim=end_frame=120,setpts=PTS-STARTPTS,scale=$3:flags=lanczos,format=yuv420p" \
    -c:v libx264 -profile:v high -preset veryslow -crf "$4" -tune film -movflags +faststart "$2"
}
enc cta_envelope.mp4   public/media/cta.mp4             1920:1080 23
enc cta_envelope.mp4   public/media/cta-720.mp4         1280:720  25
enc agent_analyzer.mp4 public/media/agents/analyzer.mp4 960:960   23
enc agent_scout.mp4    public/media/agents/scout.mp4    960:960   24
```

포스터는 영상 첫 프레임에서 뽑습니다. 포스터에서 영상으로 넘어갈 때 그림이 튀지 않습니다.

```bash
ffmpeg -y -i cta_envelope.mp4 -frames:v 1 -vf "scale=1920:1080:flags=lanczos" cta.png
ffmpeg -y -i cta.png -c:v libwebp -quality 74 -compression_level 6 -preset photo public/media/cta-poster.webp
# agents/analyzer · scout 는 1000:1000 에 78
```

## 4. 화면에서

영상은 `AmbientVideo` 가 재생합니다. 포스터가 먼저 보이고, 화면에 들어왔을 때만 재생하며,
운영체제의 동작 줄이기 설정이 켜져 있으면 재생하지 않습니다. `autoPlay` 속성은 쓰지 않습니다
(하이드레이션 전에 재생이 시작되면 동작 줄이기 사용자도 잠깐 움직임을 봅니다).
Agents 칸의 영상은 데스크톱(`lg` 이상)에서만 받고, 모바일은 webp 그림만 씁니다.
히어로 오른쪽 카드는 파일이 아니라 `src/components/landing/ResumeMorph.tsx` 와 `globals.css` 의 `.morph-*` 가 그립니다.
