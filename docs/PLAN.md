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

## 다음 후보 (사용자 질문 대기, 2026-12-07)
- 아티스트 톤 패치: 존 메이어, 실리카겔 등. 방법 1) 공개된 장비 목록으로 패치 2) 녹음에서 기타 분리·분석해 EQ·게인 맞추기. 어느 쪽·누구를 넣을지 답 기다리는 중
- 통합 후 남은 문제: 카탈로그 크기 오류 일부, 사진 노브 각도, 옥타브·피치 거침, 루퍼·멀티 등은 통과만, 번들 911kB

## 진행 중 (2026-12-07 17:45~): 사진 노브 그대로 조작
- 사용자: "사진 노브 그대로 사진에서 돌릴 수 있게, 실제 노브대로 돌아가고 소리도" (BassRig·Cali76 예시)
- 에이전트 3개: 컨트롤 위치 annotations/controls-1.json·controls-2.json(남은 344개 + 기존 182개 노브 각도), 앱(사진 노브 실제로 회전, 아래 칸 제거, 모든 노브 역할이 소리에 반영)
- 위치 작업이 끝나면 앱 쪽이 catalog에 합치고 rig-library publish-cdn → 앱 sync·calibrate → 배포

## 결정 (2026-12-07 저녁)
- 화면 전체를 "멀티이펙터 기기 한 대 + 사진"으로: 가운데 화면에 신호 흐름 블록, 아래 노브 6개 + 풋스위치 줄. 블록 고르면 실제 페달·앰프 사진이 크게 떠서 사진 노브를 돌림
- 카테고리 세분화 + 기타/베이스 나누기, 카테고리 UI 새로
- 장비 더 모으기: rig-library 브랜치 feat/more-gear (페달 1500+ 목표, 앰프·캐비닛 사진, 앰프 노브 위치, 소리 더, 분류표)
- 직접 캡처: rig 브랜치 feat/capture (워크트리 ~/Personal/rig-wt/capture)
- 순서: 사진 노브 작업 배포 → 멀티이펙터 화면 새로 만들기(장비 늘린 것·캡처 합치면서)

## 사진 노브 작업 결과 (2026-12-07 밤)
- 페달 526개 전부 사진 위 컨트롤 위치·각도 있음(노브 2176·셀렉터 79·스위치 376·버튼 148·풋스위치 727·LED 1240·슬라이더/페달 91). 아래 일반 노브 칸은 사진 배치가 있으면 안 보임
- 노브는 사진을 원으로 잘라 실제로 돌림. 처음 값 = 사진 속 각도(그대로 켜도 튀지 않음). 셀렉터는 칸마다 각도(rig-library annotations/selector-angles.json), 동심 노브는 안쪽이 위·바깥은 고리만 돌고, 옆면 스위치는 누르는 칸만
- 소리: 컨트롤마다 역할(약 110종)로 묶어서 회로·캡처 앞뒤에서 처리. 스위치는 적힌 글자(Hz·BRIGHT·FAT·BLK…)로 동작. 같은 페달 여러 설정 캡처는 노브 위치로 두 캡처 사이를 섞음
- 노브 값 출처: docs/CIRCUITS.md (TS808·RAT·Klon·DS-1·Big Muff·Fuzz Face·GCB95·DD-3·Carbon Copy·Cali76·BassRig). 출처 없는 값은 거기 "없음"으로 적음
- 확인: scripts/roles-test.mjs — 클린·드라이 길과 젖은 길이 샘플 단위로 맞는지(웨이브셰이퍼 오버샘플 192샘플·컴프 6ms 지연 보정)도 검사. 모든 컨트롤 끝↔끝 렌더(약 2800개 중 92%가 소리 바뀜, 나머지는 대부분 EQ 0일 때 주파수 노브처럼 원래 안 바뀌는 경우·루퍼/멀티 화면 버튼), 회로 값 스윕 9개 통과
- 남은 것: 테이프 에코 헤드 조합(RE-2 등)·멀티 모드 셀렉터 일부는 소리 변화 없음, 광택 큰 노브(B7K 등)는 돌리면 반사광도 같이 돎, 이전 저장 패치는 역할로 새 이름에 맞춤

## 직접 캡처 완료 (2026-12-07, 브랜치만)
- 엔진 feat/capture f7e3637 (rig-engine/capture 진입점), 앱 feat/capture c6544e9 (6단계 화면)
- WebGPU: 크기 16 9초 ESR 0.0025, 화면 흐름 크기 24 16초 ESR 0.020; CPU 느림(크기 16 157초)
- 합치는 순서: 엔진 feat/capture → main, 앱 package.json rig-engine을 github:3x-haust/rig-engine로 되돌리고 npm install, 앱 브랜치 머지 (멀티이펙 화면 작업 때)
- 남은 것: AIDA-X LSTM만 저장, CPU 한 스레드, 실제 장비 시험 못 함

## TONE3000 키 (2026-12-07)
- 계정 me@3xhaust.dev(이메일 코드 로그인), 설정 → API Keys에서 만듦. publishable 키를 deploy env VITE_T3K_KEY(frontend)로 넣고 재배포. 리다이렉트는 https://rig.3xhaust.dev/ 하나로 제한
- secret 키는 안 씀(앱에 넣지 않음)
- 무료 API는 검색 불가 → 페달별 TONE3000 톤 id 지도는 rig-library 브랜치 feat/t3k-map에서 따로 만드는 중(약관 확인 후). 앱은 load_tone 흐름으로 한 번 로그인하면 기본 캡처로 쓰게 할 예정(멀티이펙 화면 작업 때)

## 멀티이펙터 화면 (2026-12-07 밤, main)
- 화면 전체가 기기 한 대: 위 띠(RIG 이름판·기타/베이스 슬라이드·IN/OUT 미터·MASTER·POWER), 가운데 화면(Galmuri 픽셀 글꼴), 양옆 키 8개, 노브 6개(PAGE ◀ ▶), 풋스위치 10개
- 화면: 신호 흐름 블록(드래그로 순서, 한 번 누르면 고르기·두 번 켜기/끄기), 고른 블록은 실제 사진이 크게 뜨고 노브 6개와 사진 노브가 같은 값
- 풋스위치: 스톰프(A–F 블록) · 장면(누르면 불러오기, 길게 누르면 저장, 패치마다 6개) · 패치(뱅크 6개씩), ▲▼, TAP(딜레이 박자, 길게 누르면 튜너), MODE
- 블록 넣기: rig-library feat/more-gear 분류표(32종)로 종류 → 브랜드 → 모델, 찾기·기타/베이스/전체·실제 캡처만
- 기타/베이스: 바꾸면 가까운 그 악기 패치로 감, 블록 넣기 기본 필터. 베이스 패치 3개(DARKGLASS·SVT CLEAN·SANSAMP)
- 저장 v3(이전 v1·v2 저장 옮김), 캡처 화면도 같은 화면 안에서(CAPTURE)
- TONE3000: 지도에 톤이 없어서 사용자가 고르는 방식. 블록마다 "TONE3000에서 고르기"(select 흐름) → 그 장비의 기본 캡처, 즐겨찾기·받은 톤 제목으로 짝 찾기 → 한 화면에서 확인, 모델 이름 노브 값으로 노브 위치에 따라 섞음, 연결은 IndexedDB(JSON 내보내기·가져오기), 파일은 세션에서만, 블록에 "Powered by TONE3000"·만든 사람 링크
- 확인: 1440×900·1920×1080·1280×720 화면, 공장 패치 13개 소리 나옴·리미터 안 걸림, roles-test
- 기다리는 것: TONE3000 실제 로그인 흐름은 사람이 직접 시험해야 함
- 남은 것: 베이스 패치 소리 크기는 눈대중, DUMBLE LEAD는 앰프 불러오는 데 몇 초 걸림, 번들 큼

## 장비 늘림 (2026-12-07 밤, main)
- rig-library main(6f03bdd): 페달 8951개(사진 노브 526개), 앰프 141개(사진 노브 81개), 캐비닛 49개, 소리 1202개
- 앱에 큰 catalog.json(11.8 MB)을 넣지 않고 나눔: 소리 목록·CDN(처음), 사진 노브 페달 526개(처음), 나머지 장비는 id 해시 128조각(쓸 때), 블록 넣기 목록(열 때). CDN 조각은 catalog.cdn.shards에서 가장 긴 앞부분으로 고름
- 앰프·캐비닛도 사진 블록: 앰프는 사진 노브(81개)·없으면 노브 6개, 앰프 캡처가 있으면 그것(여러 개면 노브로 섞음), 없으면 같은 계열 앰프 캡처나 기본 앰프. 캐비닛은 사진 + 스피커 구성·브랜드로 고른 IR
- 블록 넣기에 앰프(계열 13개)·캐비닛(스피커 구성) 목록, 앰프 고르면 앰프+캐비닛 캡처일 때 캐비닛 자동으로 끔
- 사진 노브 없는 페달은 사진만 크게, 조작은 아래 노브 6개
- NAM A2(VoLum 250개, SlimmableContainer) rig-engine에서 불러와 소리 나는 것 확인
- 소리 크기 보정 다시: 페달·앰프 9039개 회로 값, 캡처 135개(300개씩 페이지를 새로 열어 wasm 메모리 부족 피함)
- 남은 것: 사진 노브 없는 페달 8425개는 사진 위 조작 없음(rig-library 다음 표시 작업 기다림), rig-engine이 못 읽는 SmartGuitar WaveNet JSON 4개(TS9·Blues Junior)는 목록에서 뺌, 캐비닛 IR은 스피커 구성으로 고른 비슷한 것(캐비닛별 실제 IR 없음), 첫 로드 gzip 약 290 kB(소리 목록이 커짐)

## 결정 (2026-12-07 밤)
- 새 페달 8,425개 사진 노브 위치 잡기: "지금은 안 해요" (기기 노브로만 조절). 나중에 사용자가 말하면 인기 페달부터

## 지연 줄임 (2026-12-07 밤, main)
- RIG가 더하는 지연 0: 클리퍼는 워크릿 ADAA(4배 오버샘플 192샘플 → 0), 컴프·게이트·마스터 리미터는 미리 읽기 없는 워크릿(288샘플 → 0), 정렬용 지연 뺌, rig-engine 리샘플러 최소 위상(71 → 8샘플)
- 패치별 RIG 지연: 전엔 6~23ms(리미터 6ms + 컴프·클리퍼), 지금 0~0.3ms(리샘플 캡처 하나당 0.17ms)
- 컨텍스트: latencyHint 0(128샘플 버퍼 2.7ms), 출력 장치 기본 레이트, 크롬 153+면 렌더 단위 64샘플
- 위 막대에 지연 칩: RIG 처리 / 입력 / 브라우저 / 출력 나눠서 보여 줌, 블루투스·내장 마이크·레이트 다름 경고, 케이블로 이어 실제 왕복 재기
- scripts/latency.mjs: 패치·블록별 지연 재기. 소리 크기 보정 다시 돌림(컴프 약 1dB, 캡처 125개는 원래 어긋나 있던 것 맞춤)
- 남은 것: 진짜 인터페이스로 재 보기(헤드리스는 가짜 장치), ADAA는 4배 오버샘플보다 고음 앨리어싱이 4~15dB 많음(10kHz 아래 -45~-60dB)

## 체인 전체를 사진으로 (2026-12-07 밤, main)
- 첫 화면: 페달 → 앰프 → 캐비닛 → FX 루프를 사진으로 한 줄에(길면 두 줄). 파일 앰프·캐비닛은 같은(가까운) 기종 사진을 빌리고, 그 사진 노브가 앰프 노브(GAIN·BASS·MID·TREBLE·PRESENCE·MASTER)를 움직임
- 체인에서 바로: 사진 노브 돌리기, 블록 누르면 인코더에 그 노브, 아래 점 누르면 켜고 끄기, 끌어서 순서, 블록 사이 + 로 그 자리에 넣기(앰프 뒤면 딜레이·리버브 먼저), × 로 빼기
- 화면 셋: 체인 / 스톰프(발 스위치별 큰 칸) / 크게(블록 하나). 키: ↑↓ 블록, Enter 크게, V 화면, Del 빼기. 패치 번호 옆 ◀ ▶, 번호 누르면 목록
- 클릭 수(전 → 후): TS9 드라이브 2 → 1, 앰프 뒤 딜레이 3 → 2, 리버브 끄기 2 → 1, 패치 바꾸기 1 → 1, 순서 바꾸기 끌기 1 → 1 (scripts/usability.mjs)
- 참고: docs/research/ux-reference.md
- 남은 것: 블록 10개 넘으면 720p에서 사진이 작음(40px쯤), 체인 밖으로 끌어 빼기·되돌리기 없음, 브라우저에서 눌러 미리 듣기 없음

## 다음 후보: 지연 (2026-12-07 밤)
- 사용자 실측 화면 표시 47ms (RIG 자체 ~0, 나머지는 브라우저·OS). 내역(입력/브라우저/출력)과 장비는 아직 못 들음
- 사용자: "브라우저 기반인데 ASIO 써서 빠르게 못 하나" → 브라우저는 ASIO 불가. 제안: 웹 화면은 그대로, 소리 처리는 로컬 도우미 앱(맥 CoreAudio / 윈도우 ASIO, 목표 3~6ms)이 하고 localhost로 연결. 엔진(C++)은 그대로, 페달 회로(Web Audio 노드 기반 families.ts)는 네이티브로 옮겨야 함 → 큰 작업
- 답 대기: 진행 여부, 어느 OS(맥/윈도우/둘 다)

## 결정: PC 앱으로 (2026-12-08)
- 사용자: 맥·윈도우 둘 다, 러스트 등으로 성능 좋게. 지금 화면 조잡 → PC 관례 지키면서 멀티이펙 쓰는 느낌, 치밀한 UI/UX
- 정함: Tauri(화면) + 러스트 소리 엔진(맥 CoreAudio, 윈도우 ASIO/WASAPI), 목표 3~6ms. 플러그인(VST3/AU)은 나중. 웹은 닫음(앱 내려받기 준비되면 내림)
- 작업 폴더: ~/Personal/rig-wt/desktop (branch desktop). 엔진 rig-wt/engine(desktop-engine), 페달 회로 rig-wt/dsp(desktop-dsp), 설계 문서 desktop/docs/design
- 순서: 엔진·회로·설계 동시 → 설계 확인 → Tauri 화면 → 윈도우 빌드(CI)·배포
- 12-08 설계서 확정(desktop 브랜치 docs/design/desktop-ux.md): 창 자체가 기기 한 대, 저장은 ⌘S 직접(번호 빨강), 루퍼·녹음은 v1.1. 화면 작업 시작 rig-wt/ui(desktop-ui)
- 12-08 데스크톱 1차 완성(desktop 브랜치 938fa29): 엔진(rig-audio·rig-models-sys·rig-cli)·페달 회로(rig-dsp, 웹 비교 328건)·Tauri 화면 합침, CI 맥·윈도우(ASIO) 통과. 맥 앱: rig-wt/desktop/target/release/bundle/macos/RIG.app
  - 남은 일: 실제 인터페이스로 지연 측정(사용자 장비 대기), 윈도우 실기기 시험, 메트로놈 소리(엔진에 없음), MIDI, 캡처 만들기, 서명·배포·자동 업데이트, 앰프 두 채널 노브 묶어 보이기, TONE3000 데스크톱 리디렉트 등록(http://127.0.0.1:47615/callback)
  - 디스크 거의 꽉 참(12-08 34GB 남음) → 워크트리 target 하나만 유지
- 12-08 레포 공개 + v0.1.0 릴리즈(맥 dmg arm64·x64 애드혹 서명, 윈도우 NSIS setup.exe+ASIO; MSI는 한글 때문에 뺌). main = 데스크톱. 웹은 `web` 브랜치로 고정(deploy 자동 배포 브랜치 web) — 사용자가 집에서 앱 확인하면 닫기
- 12-09 v0.1.1: 끊김(장치 다를 때 여유 부족·잘못 센 수) 고침, 기본 버퍼 128, 마스터 리미터, 캡처 레벨 보정 복구, 하이게인 프리셋 게이트, 사진 컨트롤 3811개 전부 소리 바뀜(신스·프리즈·링모드·크러셔 계열 추가, 다채널 앰프·듀얼 엔진). 진행 중: 가끔 콜백 튐(맥 오디오 스레드 우선순위), 컴프 이중 압축
- 12-09 v0.1.2: 끊김 원인(재생 클립이 스왑으로 밀림 → RAM 고정), 실측 10분 128·64 끊김 0. 컴프 이중 압축 제거·컴프 36개 재보정. 캡처 711개 전부 트림(+CI 검사). 캡처 둘레 노브는 기본값에서 중립, 돌린 만큼만 바뀜(줄이는 쪽은 캡처가 못 줄여서 변화 없음)

## 마이킹·도구 화면 정리 (2026-12-11, PR #1)
- 캐비닛 마이킹: 캐비닛 편집 칸 사진 위에서 마이크를 끌어 스피커 위에 둠(스피커 위치 src/data/cab-speakers.json, 49개), 거리·각도 노브, 더블클릭 = IR 녹음 위치
- 왼쪽 작업 공간 레일·청록 테마 덮어쓰기·페달보드 머리줄 뺌. 연습실·톤 맞추기는 위쪽 막대 버튼과 Rig 메뉴로 열고 Esc로 닫음
- 연습실·톤 맞추기 화면은 리그와 같은 패널·세그먼트·필드로 다시 짬(브라우저 미리보기용 가짜 연습실 결과는 engine/mock.ts)
- 업데이트 서명 키: ~/.tauri/rig-updater.key(+ .password), 레포 시크릿 TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)·변수 RIG_UPDATER_PUBLIC_KEY 등록함
- 남은 것: Tauri 앱에서 실제 분리·톤 비교·마이킹 소리 확인
