# RIG 다음 단계 계획 (2026-12-07)

## 지금 상태
- 앱: ~/Personal/rig, 비공개 레포 3x-haust/rig, `deploy` CLI 프로젝트 `rig` → https://rig.3xhaust.dev (main 푸시 = 자동 배포)
- 소리: NAM(neural-amp-modeler-wasm) 앰프 7종 + IR 캐비닛·리버브 + Web Audio 근사 페달 18종, 기본 패치 8개
- TONE3000 연동 코드는 있음. VITE_T3K_KEY(퍼블리셔블 키)가 아직 없어서 꺼져 있음
- 사용자 결정: 실제 제품 이름 그대로, 실물 같은 디자인(AI 같지 않게), 실제 사진 사용, 가능한 무료 파일 최대한

## 하기로 한 것
1. 새 레포 `rig-engine`: NAM core + RTNeural(AIDA-X, Proteus/GuitarML)을 C++로 합쳐 emscripten으로 wasm 하나로 빌드, AudioWorklet 노드 하나가 형식을 자동 판별해 로드. IR 로더(정규화 포함)도 여기로. rig 앱이 이 패키지를 가져다 씀
2. 무료 공개 파일 라이브러리: 재배포 허용 라이선스(MIT/CC0/CC-BY 등)는 같이 담고 출처 표기, 재배포 금지는 원래 주소에서 받아 오거나(CORS 될 때) 링크만. TONE3000 파일은 라이선스상 묶을 수 없어 앱 안 로그인으로 받기
3. 실제 사진 페달: Pedal Playground처럼 위에서 본 배경 없는 PNG + 노브·스위치 위치를 사진 위에 겹쳐 실제 조작

## 못 하는 것 (사용자에게 설명함)
- TONEX .txp, Quad Cortex 캡처, Kemper 프로필: 잠긴 형식
- POD Go/Helix 프리셋: 설정값만 가져올 수 있고 소리는 다름

## 결정 (2026-12-07)
- rig-engine: 공개 레포 3x-haust/rig-engine (MIT), 빌드 결과 dist/ 커밋, 앱은 "github:3x-haust/rig-engine"로 설치
- rig-library: 공개 레포 3x-haust/rig-library, catalog.json + 페달 사진 + 재배포 가능한 소리 파일, jsDelivr로 불러옴
- 사진: 제조사 사진을 Pedal Playground처럼 그대로 공개 사이트에 사용 (사용자가 회색 지대 알고 선택)

## 진행 상태
- 엔진·라이브러리는 별도 에이전트가 만드는 중. 끝나면 rig 앱에 합치기: 엔진 교체, 카탈로그 브라우저, 사진 페달(노브 겹치기), 캡처 없는 페달은 dsp family로 소리

## rig-library 완료 (2026-12-07)
- https://github.com/3x-haust/rig-library main 3103e05, validate 통과
- 페달 사진 526개(39개 브랜드), 컨트롤 위치 182개, DSP 힌트 526개 전부, 소리 457개(레포에 넣음 238 / 원본 연결 212 / manual 7), 캡처 연결된 페달 20개
- jsDelivr는 @main 안 됨(50MB 초과) → catalog·pedals=@cdn-pedals, 모델=@cdn-models, IR=@cdn-ir, 대체는 raw.githubusercontent main. main 바꾸면 scripts/publish-cdn.sh
- GuitarML conditioning: 입력 [audio, drive, tone] 0~1 → 페달 노브에 연결
- 크레딧 화면에 attribution 표시 필요(CC-BY-SA·GPL), 비상업 파일은 redistributable:false
- 카탈로그 빌드 스크립트가 scratchpad에만 있음 → 레포로 옮겨야 함

## rig-engine 완료 (2026-12-07)
- https://github.com/3x-haust/rig-engine main b09bef1, 설치 `"rig-engine": "github:3x-haust/rig-engine"`
- NAM은 neural-amp-modeler-wasm과 출력 동일(diff 0), AIDA-X·Proteus는 numpy 기준과 ≤5.3e-6, 브라우저 확인됨
- API: RigEngine.attach(ctx) → createNode() → node.load(data,{fileName}) → info(format, params 0~1, latencySamples…), setParam(i,v), unload, dispose, detectFormat, irGainDb
- Vite dev에선 optimizeDeps.exclude: ['rig-engine'] 필요
- 지원 안 함: WaveNet .aidax, 스테레오 NAM, conv keras, 노브 3개 이상

## 다음: 앱 통합

## 앱 통합 완료 (2026-12-07)
- 엔진: neural-amp-modeler-wasm → rig-engine. 앰프·페달 캡처 자리 모두 .nam · AIDA-X · Proteus를 그대로 읽음(라이브러리·TONE3000·끌어 놓기). 조건 모델의 노브(info.params)는 앰프 패널·페달 노브에 연결. IR은 rig-engine irGainDb. copy-engine 스크립트 지움(Vite가 worklet·wasm을 dist/assets로 내보냄)
- 페달: 카탈로그 526개 전부 보드에 놓을 수 있음. 실제 사진을 같은 인치당 픽셀로 그림(실제 크기 비율). 컨트롤 위치가 있는 182개는 사진 위에서 노브(사진의 노브 머리를 잘라 돌림)·스위치·슬라이더·와우 페달·풋스위치·LED(사진에서 색 뽑음)가 실제로 움직임. 없는 344개는 사진 + 아래 작은 컨트롤 판
- 소리: 캡처가 있는 20개 페달은 캡처가 기본(GuitarML 조건 모델 우선), 라벨(다이모 테이프)을 눌러 캡처끼리·회로로 바꿈. 나머지는 dsp.family + voicing으로 만든 Web Audio 회로(기존 18종 중 사진 있는 19개는 기존 소리를 그대로 씀). 소리 크기는 헤드리스 크롬에서 DI를 오프라인으로 돌려 맞춤(scripts/calibrate.mjs → src/data/calibration.json, 드라이브 +4 dB·나머지 ~0 dB, 캡처도 같은 기준)
- 페달 가게: 검색·종류·브랜드·캡처만 필터, 사진 선반, 앰프 앞/FX 루프 고르기, "실제 캡처" 딱지
- 라이브러리: 앰프·캐비닛·리버브·캡처를 종류·악기·형식·브랜드·검색으로 고름, manual 항목은 받으러 가는 링크만. "만든 사람들" 화면에 라이선스·출처·Pedal Playground 사진 안내
- 예전 저장(v1)은 v2로 옮김: 사진 있는 옛 페달은 사진 페달로(설정 값 유지), 나머지 옛 모델 id도 그대로 불러옴
- 기본 패치 11개(사진 페달 + 캡처, AIDA-X Orange · Proteus Friedman 앰프 포함), 패치 볼륨으로 크기 맞춤

### 남은 것
- 카탈로그 크기 값이 틀린 페달이 있음(Klon·SansAmp Bass Driver는 앱에서 고침, 다른 것도 있을 수 있음)
- 사진 노브는 사진 속 노브가 12시라고 보고 돌림. 사진이 다른 위치면 표시가 어긋남
- 피치 시프트(옥타브·워미)는 지연선 방식이라 거칠어요. 루퍼·튜너·신스·멀티 일부는 소리를 그냥 통과
- 메인 번들이 큼(카탈로그 JSON 포함, gzip 173 kB)
