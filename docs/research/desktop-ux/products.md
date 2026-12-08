# 데스크톱 기타 앱·에디터 화면 조사 (2026-12-08)

8개 제품의 데스크톱 화면이 어떻게 생겼고, 사람들이 무엇을 칭찬하고 무엇에 불만인지 모았어요.
Tone Master Pro, Quad Cortex 하드웨어, HX Edit 기본 내용은 `../ux-reference.md`에 있어서 여기선 되풀이하지 않아요.
따온 말은 짧게만 옮겼어요. 출처는 각 절 아래에 있어요.

---

## 1) Line 6 Helix Native (플러그인) / HX Edit (하드웨어 에디터)

화면 배치
- 창이 세 칸이에요. 왼쪽은 라이브러리(프리셋·IR 탭), 가운데 위는 신호 흐름, 아래는 편집 칸(Inspector)이에요.
- 라이브러리는 버튼 하나로 숨겨요. 신호 흐름 칸이 넓어져요.
- 신호 흐름 양 끝에 마스터 입력·출력 슬라이더와 미터가 있어요. 입력 미터는 파랑(너무 작음), 초록·노랑(좋음), 빨강(너무 큼)으로 색이 나뉘고, "-36 ~ -12 dB에 두라"는 표시가 있어요.
- 창 오른쪽 아래 손잡이를 끌어 크기를 바꿔요. 창마다 따로 기억해요.
- 새 Stadium Native는 위·아래 칸 사이 선, 모델 목록·파라미터 사이 선을 끌어 칸 크기를 바꿔요.

체인 편집
- 경로 2개 × A/B 줄. 빈 자리에 마우스를 올리면 "빈 블록"이 나타나고, 누르면 아래 Model Browser에서 종류를 골라요.
- 블록에 마우스를 올리면 끄기 버튼과 "X"(지우기) 버튼이 떠요.
- 끌면 이동, Alt(맥)/Ctrl(PC)을 누르고 끌면 복사. 다른 창(다른 인스턴스, HX Edit)으로 끌면 복사돼요.
- 기존 블록 위에 끌어 놓으면 바꿔 끼우지 않고, 옆 블록이 밀려나 앞/뒤에 들어가요.
- 오른쪽 클릭: 잘라내기, 복사, 붙여넣기, "앞에 붙이기 / 뒤에 붙이기", 전부 지우기.
- 하드웨어 기준을 고르면(Helix / HX Stomp) 신호 흐름 모양과 블록 개수가 그 기계와 똑같아져요. DSP를 넘는 모델은 목록에서 흐리게 보여요.

노브·값
- 파라미터는 전부 가로 슬라이더예요. 끌기, 길 위 누르면 그 값으로 점프, 휠, 두 번 누르면 숫자 입력.
- Cmd+클릭(맥)/Ctrl+클릭(PC) = 기본값으로. Stadium Native는 Option/Ctrl+클릭 리셋, Cmd/Ctrl+끌기 = 미세 조정.
- 오른쪽 클릭으로 DAW 자동화·MIDI·스냅샷 할당. 할당된 값엔 작은 표시가 붙어요.
- 끈 블록은 파라미터 슬라이더가 전부 흐려져요.

프리셋
- 공장/사용자 폴더, 셋리스트. 두 번 누르면 로드. 끌어서 순서 바꾸기·내보내기·가져오기.
- 위 띠에 되돌리기/다시하기(인스턴스마다 기록)와 A/B 비교 버튼이 있어요. A에 지금 소리를 잡아 두고 B에서 고친 뒤 번갈아 들어요.
- 스냅샷 8개로 같은 프리셋 안 변형을 비교해요.

연습 도구
- 처음엔 튜너가 없었어요. "DAW에 있으니 필요 없다"는 입장이었다가, 사용자 투표 끝에 3.0에서 넣었어요. 사용자 말: 튜너는 앰프 시뮬에서 "가장 많이 쓰는 도구".
- 스탠드얼론 앱이 없어서 DAW 없이 못 써요.

칭찬
- "단순하고 쓰기 쉬운 화면", 끌어 놓기·복사가 창 사이에서도 돼서 편하다.
- 하드웨어와 같은 프리셋을 그대로 쓴다.

불만
- 글자가 작다. 창을 키워도 글자는 안 커진다(포럼). 결국 OS 배율을 올려서 해결.
- 아래 편집 칸이 전부 가로 슬라이더라 "장비 만지는 느낌"이 없다.

출처
- Helix Native Pilot's Guide v1.90: https://line6.com/support/applications/core/interface/file/attachment.php?id=10575
- Helix Stadium Native 매뉴얼(Edit Panel): https://manuals.line6.com/helix-stadium-native/live/edit-panel
- Helix Native 1.71 노트(Paste Before/After, 창 사이 끌기): https://www.kvraudio.com/news/line-6-updates-helix-native-to-1-71-43597
- 튜너 요청 스레드: https://line6.com/support/topic/30412-when-are-we-getting-a-tuner/ , https://line6.com/support/topic/29073-helix-native-is-awesome-but
- 창 크기·글자 크기: https://line6.com/support/topic/30588-11-resizing-working-well , https://line6.com/support/topic/32097-does-the-latest-release-support-hidpi-screens , https://line6.com/support/topic/70495-hx-edit-program-font-size/

---

## 2) Fractal Axe-Edit III (Axe-Fx III·FM9·FM3 에디터)

화면 배치
- 가운데 격자(Axe-Fx III는 14칸 × 6줄)에 블록을 놓고 선으로 이어요. 아래에 고른 블록 편집 칸.
- Picker 창(프리셋·블록 고르기), Perform View(라이브용 간단 화면), Scene Manager가 따로 있어요.
- 창은 키울 수 있지만 "꽉 찬 화면" 모드는 없어요. 그림 비율이 깨져 빈 칸이 생긴다는 게 이유.

체인 편집
- 프리셋, 씬, 블록, 채널, 사용자 캡을 전부 끌어 놓기·복사·붙여넣기 해요. 씬과 채널도 다른 프리셋으로 끌어 옮겨요.
- Library: 자주 쓰는 블록 설정·채널을 컴퓨터에 저장해 두고 한 번에 불러와요.
- Preset Template: 자주 쓰는 경로 모양으로 새 프리셋을 시작해요.
- 키보드: Shift+Ctrl/Cmd+G로 격자 이동 모드, 방향키로 블록 사이 이동, Ctrl/Cmd+G로 프리셋 번호 바로 가기.
- 값 입력: 노브 이름을 눌러 초점을 준 뒤 Enter.

칭찬
- "격자로 부품을 배치하는 우아한 프로그램"(Premier Guitar). 편집기 중 "가장 쉽고 강력하다"(Guitar World).
- 업데이트가 잦고, 포럼 요청이 실제로 들어간다.

불만
- 프리셋·IR·블록 브라우저가 "둘 다 원시적". 계층 보기·태그·검색·정렬을 원함.
- 셋리스트를 컴퓨터에서 마음껏 못 만든다(Boss GT-1000은 "무제한 목록").
- 기타를 든 채로 2~3키 단축키는 못 누른다 → 한 키 단축키 요청.
- 프리셋·씬 +/- 버튼이 작아 누르기 어렵다. 노트북엔 PgUp/PgDn이 없다.
- 고른 프리셋을 미리 들어 보고 바로 고치는 흐름이 없다. 무엇이 바뀌었는지 비교하는 기능이 없다.
- 그림이 투박하다, AmpliTube처럼 친절했으면 한다는 말도.

출처
- Axe-Edit III 소개: https://www.fractalaudio.com/axe-edit/
- Premier Guitar Axe-Fx III 리뷰: https://www.premierguitar.com/gear/fractal-audio-systems-axe-fx-iii-review
- Guitar World 리뷰: https://guitarworld.com/gear/review-fractal-audio-axe-fx-iii
- 한 키 단축키·큰 버튼·전체 화면 요청: https://forum.fractalaudio.com/threads/wish-1-button-shortcuts-larger-buttons-and-full-screen.173396/
- 브라우저 불만: https://forum.fractalaudio.com/threads/proper-browsers-for-presets-irs-and-blocks-and-set-lists.162038/
- 키보드 이동: https://forum.fractalaudio.com/threads/basic-navigation-through-keyboard.127056
- 1.09.00 노트(Library, Perform View): https://forum.fractalaudio.com/threads/axe-edit-iii-1-09-00.174037/

---

## 3) Neural DSP Archetype 플러그인 (스탠드얼론 포함)

화면 배치
- 한 화면에 모듈 하나씩. 위 띠 아이콘(Pre FX, Amp, Cab, Post FX 등)으로 페이지를 넘겨요. 페이지를 넘겨도 위·아래 공용 띠는 그대로예요.
- 체인 전체를 한눈에 보는 화면은 없어요. 페달 순서도 대부분 고정이에요.
- 아래 공용 띠: 입력, 게이트, 이조(±12), 모노/스테레오, 더블러, 출력. 마우스를 올리면 자물쇠가 나와서, 그 값을 프리셋이 바뀌어도 유지해요.
- 창 크기는 고정 크기 5개를 돌아가며 골라요. 마지막 크기를 기억해요.

프리셋
- 프리셋 띠: 목록, 즐겨찾기 별, 브라우저, 편집, 지우기, 저장, 다른 이름 저장, 더 보기(가져오기, 초기화, 파일 위치).
- 고치고 저장 안 하면 이름 옆에 "*".
- 되돌리기/다시하기 + "History" 목록.
- 브라우저: 전체 / 최근 / 즐겨찾기, 검색, 태그(Category / Character / Style). 다른 이름 저장할 때 태그와 즐겨찾기를 같이 정해요.
- 이전/다음 화살표로 프리셋을 넘겨요. 공장 프리셋은 못 지워요.

노브·MIDI
- 오른쪽 클릭 → "Enable MIDI Learn". 따로 MIDI Mappings 창에서 목록으로 관리하고 파일로 저장해요.
- 끌어서 값 바꾸기, 일부 컨트롤은 두 번 누르면 초기화.

연습 도구
- 튜너: 음 + 센트/Hz, 입력 소리 끄기, 기준음 420~460 Hz. "Live Tuner"는 아래 띠에 작게 늘 떠 있어요(Ctrl/Cmd+클릭으로 켜기).
- 메트로놈(스탠드얼론만): BPM 40~240, 박자표, 소리 종류, 탭, 박마다 LED를 눌러 강세·묵음.

오디오 설정 (스탠드얼론)
- 왼쪽 아래 톱니바퀴. 장치 종류(맥 CoreAudio, 윈도 ASIO), 장치, 입력 채널, 출력 채널, 샘플레이트, 버퍼, MIDI 장치.
- 오른쪽 위 "Test" 버튼 = 시험음. 소리가 안 나면 출력 쪽 문제라고 바로 알 수 있어요.
- 권장값을 화면/안내에 적어 둬요: 48000 Hz, 128 샘플(느린 컴퓨터 256).

칭찬
- "눈으로 보기 쉽고 아주 직관적", 모든 제품이 같은 배치라 하나 배우면 다 쓴다(MusicRadar).
- "깊은 메뉴를 뒤질 필요가 없다".

불만
- 프리셋 관리가 아쉽다: 작가별 폴더가 너무 많고 "종류로 거를 방법이 없어" 폴더를 "헤집고 다녀야" 한다(MusicRadar).
- 스탠드얼론에서 "소리가 안 나요"가 가장 흔한 질문. 입력 2개를 다 켜 둔 것, 맥 마이크 권한이 원인인 경우가 많았어요.

출처
- Archetype Tim Henson X 매뉴얼: https://neuraldsp.com/manual/archetype-tim-henson-x
- 플러그인 설정 안내: https://neuraldsp.com/us/getting-started/setting-up-your-plugin
- 스탠드얼론 무음 스레드: https://unity.neuraldsp.com/t/no-sound-in-standalone-all-plugins/911
- MusicRadar Rabea 리뷰: https://musicradar.com/reviews/neural-dsp-archetype-rabea-review
- MusicRadar Misha Mansoor X 리뷰: https://www.musicradar.com/music-tech/plugins/archetype_misha_mansoor_x-review
- Guitar World 정리: https://guitarworld.com/gear/plugins-apps/best-neural-dsp-plugins

---

## 4) Neural DSP Cortex Control (Quad Cortex 데스크톱 에디터)

화면 배치
- 하드웨어 Grid(4줄 × 8칸)를 큰 화면에 그대로. 왼쪽에 장치 목록(Device List), 위 Utility Bar에 튜너.
- 앰프·캡·이펙트가 한 화면에 다 보여서 메뉴를 돌 필요가 없어요.
- 창 크기는 단축키 Cmd/Ctrl+7·8·9로 세 단계.

체인 편집
- 격자의 장치를 누른 뒤, 목록에서 다른 장치를 누르면 그 자리에서 바로 들어 봐요(audition). 같은 걸 다시 누르면 확정, ESC면 취소.
- 끌어 놓기, 여러 개 골라 복사·붙여넣기(같은 프리셋이나 다른 프리셋으로).
- 하드웨어의 "길게 누르기"는 오른쪽 클릭이에요(예: 씬별 설정).

단축키 (공식 표)
- 격자 보기 Cmd/Ctrl+1, 목록 보기 +2, 장치 목록 토글 Cmd/Ctrl+.
- 방향키 = 칸 이동, B = 고른 블록 끄기, 마우스 올리고 B = 그 블록 끄기, Backspace = 지우기.
- Cmd/Ctrl+F 검색, Enter 불러오기, Cmd/Ctrl+위/아래 = 이전/다음 장치.
- 새 프리셋 N, 저장 S, 다른 이름 Shift+S, Gig View G.
- 루퍼: Alt+1 녹음, Alt+2 재생/정지, Alt+3 거꾸로, Alt+4 되돌리기, Alt+7 반 속도.

프리셋·관리
- 프리셋을 여러 개 골라 한 번에 복사, 좋아요, 올리기, 받기, 지우기.
- IR은 끌어다 놓으면 라이브러리에 들어가요. 전체 백업을 컴퓨터에 저장.
- 씬마다 템포를 한 화면에서 정해요.

칭찬
- 하드웨어를 알면 배울 게 "거의 없다", 베타치고 "꽤 좋다", 단축키 덕에 하드웨어보다 빠르다.
- "바닥에 쪼그려 앉지 않아도 된다".

불만
- 전체 화면·UI 배율 요청: 15인치 4K에선 "아무것도 못 읽겠다".
- 모듈레이션 이름의 보라색 글자가 읽기 어렵다.
- 프리셋 하나만 컴퓨터에 저장 못 하고, 전체 백업만 된다.
- 키보드로 왼쪽 목록을 못 넘기고 볼륨도 못 바꾼다.
- 오른쪽 클릭 기능은 찾기 어렵다.

출처
- 공식 페이지: https://neuraldsp.com/cortex-control
- 단축키 스레드: https://unity.neuraldsp.com/t/cortex-contol-keyboard-inputs-shortcuts/12456
- 베타 피드백: https://unity.neuraldsp.com/t/new-qc-editor-beta/12123
- 사용기: https://ilikekillnerds.com/2023/10/11/quad-cortexs-long-awaited-desktop-app-cortex-control-is-finally-released/
- MusicRadar 소식: https://www.musicradar.com/news/neural-dsp-cortex-control-fully-integrated-desktop-inferface-quad-cortex

---

## 5) Native Instruments Guitar Rig 7

화면 배치
- 위 띠(Header): 메뉴, 브라우저·사이드바 토글, 보기 크기, 랙 높이, 입력 L/R/스테레오, 입력 레벨+피크 미터, 노이즈 게이트(문턱 "Learn" 자동), 출력 레벨+리미터, CPU 사용량, 오디오 엔진 켜기/끄기.
- 왼쪽: 브라우저(프리셋 / 컴포넌트).
- 가운데: 랙(세로로 쌓인 장비). 장비는 펼치면 전체 노브, 접으면 이름+그림만 있는 얇은 띠.
- 오른쪽: 사이드바 Signal Flow(체인 순서 목록) + Info(마우스를 올린 것의 설명).
- 보기 크기 75~200% 9단계. 기본값으로 저장 가능. 스탠드얼론은 지난 크기를 기억해요.

체인 편집
- 추가: 브라우저 타일을 랙으로 끌기(노란 선이 들어갈 자리 표시), 두 번 누르면 맨 아래에 추가, 오른쪽 클릭 Add Component(고른 장비 바로 아래).
- 바꾸기: 타일을 기존 장비 위에 끌어 놓기(노랗게 강조).
- 이동: 랙이나 사이드바 목록에서 끌기. 여러 개 골라 한꺼번에.
- 지우기: 랙 밖으로 끌기, Delete 키, 오른쪽 클릭.
- 잘라내기·복사·붙여넣기, 되돌리기/다시하기, 랙 비우기, 모두 접기/펼치기.
- 병렬: Split Mix, Crossover, Container 같은 "도구 장비" 안에 다른 장비를 넣어요.

브라우저
- 프리셋 필터: 종류별 태그. Cmd/Ctrl+클릭으로 여러 개 고르면 "전부 가진 것만" 보여요.
- 정렬: 추천순(Curated), 가나다, 역순, 직접 정한 순서.
- 검색은 이름 + 태그 + 작가까지.
- 즐겨찾기는 색 8개. 색마다 따로 순서를 끌어서 정해요.
- 컴포넌트 타일은 핀으로 맨 위 고정.
- 두 번 누르기 / Enter로 로드, 이전/다음 화살표, 무작위(Shuffle).
- 컴포넌트 프리셋: 장비 하나의 설정만 저장. "INIT"이란 이름으로 저장하면 그 장비를 새로 넣을 때 기본값이 돼요.

프리셋
- 툴바에 프리셋 이름. 저장 안 한 변경은 "*".
- 사용자 프리셋이 아니면 Save가 꺼지고 Save New만 돼요.
- Preset Volume "Learn": 크게 쳐 주면 프리셋 음량을 자동으로 맞춰요.

노브
- 설정에서 "휠로 컨트롤 조정", "터치스크린 모드".
- Macro 8/16개를 노브나 버튼으로. 끌어서 파라미터에 놓아 할당, 하나에 최대 8개, 최소·최대 범위.
- MIDI Learn 있음.

연습 도구
- 튜너: 센트 / 스트로브, 기준음, 소리굽쇠 음, 튜닝 모드 8개.
- 메트로놈: 20~400 BPM, 탭, 동기화(외부 / 자유 / 프리셋 값).
- Tapedeck Pre: 음악 파일을 끌어 넣고 재생. 속도 50~150%(음 높이 유지), 이조 ±12, 미세 조율, 구간 반복. Tapedeck Post: 내 연주 녹음.
- Loop Machine Pro: 마디 수, 카운트인, 레이어 따로 내보내기. 체인을 비워도 루프는 남아요.

오디오 설정 (스탠드얼론)
- Cmd/Ctrl+, → Audio 탭: 드라이버, 장치, 연결 상태, 샘플레이트, Latency(버퍼), 입력/출력 채널.
- MIDI 탭: 채널, 쓸 MIDI 장치 켜기.

칭찬
- 사이드바 체인 목록이 "아주 반가운 추가", "논리적인 작업 흐름"(SOS).
- 프리셋이 빨리 열려서 금방 여러 소리를 들어 본다(gearnews).
- 루퍼가 아이디어 "메모장" 같다.

불만
- 기능이 많아 브라우저와 랙이 "꽤 복잡해진다"(SOS).
- 일부 DAW에서 창이 아주 작게 열림. 75%보다 작게는 안 돼서 작은 화면에서 창이 화면 밖으로 나감.
- CPU를 많이 먹는다. 설치·등록이 번거롭다.

출처
- 매뉴얼 개요: https://docs.native-instruments.com/online-guides/guitar-rig-manual/en/overview-of-guitar-rig
- 랙: https://docs.native-instruments.com/online-guides/guitar-rig-manual/en/overview-of-the-rack
- 브라우저: https://docs.native-instruments.com/online-guides/guitar-rig-manual/en/browser
- 랙 도구: https://docs.native-instruments.com/online-guides/guitar-rig-manual/en/rack-tools
- 설정: https://docs.native-instruments.com/online-guides/guitar-rig-manual/en/preferences
- SOS 리뷰: https://www.soundonsound.com/reviews/native-instruments-guitar-rig-pro-7
- gearnews 리뷰: https://www.gearnews.com/ni-guitar-rig-7-review-still-king-of-the-hill-for-amp-modelling
- 창 크기 불만: https://community.native-instruments.com/discussion/27680/guitar-rig-7-tiny-window-in-reaper , https://forum.renoise.com/t/windows-guitar-rig-vst-window-goes-off-screen/76462

---

## 6) Positive Grid BIAS FX 2

화면 배치
- 가운데 큰 장비 그림, 아래(또는 위)에 체인 줄. 장비를 끌어 놓아 체인을 만들어요.
- Pedalboard 보기: 앰프 헤드와 페달을 크게 함께 보여 줘서 같이 고쳐요. 리뷰어는 "세로로 섞인 배치가 좀 헷갈린다"고 해요.
- 창 크기는 3가지만(사용자 불만).

체인 편집
- 앰프·캡·이펙트를 추가, 이동, 지우기, 바꾸기, 끄기. 같은 걸 두 개 넣기도 돼요.
- 듀얼 경로: 앰프 앞에 Splitter, 캡 뒤에 Mixer가 들어가요. 이 둘은 못 옮기고, 이펙트만 양쪽으로 옮겨요.
- 앰프와 캡 사이에도 이펙트를 넣어요(Middle Effects).
- 체인을 비우면 기본 체인(게이트 + 앰프 + 캡)이 남아요.

프리셋
- 장르 뱅크 8개(Pop, Blues, Rock, Metal …), 사용자 뱅크 2개.
- ToneCloud: 다른 사람이 올린 수만 개 톤을 앱 안에서 받아요.
- Scenes: 프리셋 안에서 페달 켜짐 조합 4개.
- Quick Snaps: 편집 상태를 잠깐 저장해 두고 비교.

연습 도구
- 튜너.
- 루퍼: 1·2·4·8·12·16마디 / 자유, 40~400 BPM, 탭, 박자표, 카운트인, 클릭. 큰 REC/DUB 버튼에 마디 위치가 보여요. 되돌리기, 지우기. 이펙트 앞/뒤 녹음 선택.
- 백킹 트랙(스탠드얼론), Time Machine(마지막 10분 연주를 자동 녹음).
- Guitar Match: 내 기타를 분석해 다른 기타 소리로 바꿔요.

칭찬
- 끌어 놓기 화면이 "쉽다", 처음부터 만드는 게 "정말 쉽다", 듀얼 앰프가 좋다.
- "조작이 편하다"(SOS).

불만
- "새 프리셋" 버튼이 없어 있는 프리셋을 고쳐서 만들어야 한다.
- 앰프 앞 분기 1개뿐.
- Mixer가 기본으로 가운데라 스테레오를 직접 맞춰야 한다("조작상의 버릇").
- 처음 열리는 게 느리다. 로그인·업그레이드 권유가 귀찮다.
- Guitar Match 설정 단계가 많고 오류가 났다.

출처
- SOS 리뷰: https://www.soundonsound.com/reviews/positive-grid-bias-fx-2-elite
- MusicRadar 리뷰: https://www.musicradar.com/reviews/positive-grid-bias-fx-2-review
- Equipboard 사용자 의견 모음: https://equipboard.com/items/positive-grid-bias-fx-2

---

## 7) IK Multimedia AmpliTube 5

화면 배치
- 위 = 고른 장비 크게(Gear View), 아래 = 체인 줄(아이콘), 오른쪽 = 장비 고르기(페달, 앰프, 스피커, 랙 탭 + 스피커·마이크·방 탭).
- 창 크기를 바꿀 수 있어요. 오래 고정 크기였다가 바뀐 거라 크게 칭찬받았어요.
- 페달보드 보기: 나무 바닥 위에 페달들. 페달마다 Edit 버튼으로 열어요.
- 체인 끝에 믹서: 소스마다 Mute, Solo, 위상, 레벨, 팬.
- 캡 화면: 마이크 위치를 퍽(점)을 끌어 거리·높이·옆 위치로 정해요.

체인 편집
- 오른쪽 목록에서 체인으로 끌어 넣기, 화면 밖으로 끌면 지우기, 끌어서 순서 바꾸기.
- 튜너는 늘 맨 앞 고정.
- 앰프 1·2·3개 구성. 앰프 앞/뒤, 이펙트 루프, 스피커 뒤, 믹서에 넣기 등 자리가 많아요.

프리셋
- 장르별 묶음, 즐겨찾기 메뉴. 프리셋마다 템포 저장.

연습 도구 (스탠드얼론)
- 큰 튜너(튜닝 중 소리 끄기 가능).
- 루퍼 2트랙, 메트로놈(음량, 박 세기).
- 8트랙 녹음기(DAW): 파형, 트랙별 볼륨·팬, 파일 끌어 넣기.

오디오 설정
- 스탠드얼론 Audio/MIDI 창: 입출력, MIDI 입력, 프로그램 체인지, 템포 소스.
- 안내: 버퍼를 오디오 인터페이스 제어판 값과 맞추라.

칭찬
- "전반적으로 아주 직관적", "모양과 느낌이 훨씬 좋아졌다"(SOS). 화면이 셋으로 나뉘고 끌어 놓기가 매끄럽다.
- 창 크기 조절: "수년간 고정 화면에 갇혔다가" 드디어.

불만
- 장비를 지우면 오른쪽 고르기 목록이 엉뚱하게 다음 장비로 휙 넘어간다.
- 스탠드얼론이 버퍼 값을 다음 실행 때 기억 못 한다(포럼).
- A4에서 넘어온 사람에게 "처음엔 이해가 안 됐다". 모든 파라미터를 한 번에 보는 큰 화면, 또는 작은 보기 + 편집 보기를 원함.
- 프리셋 품질이 "들쭉날쭉", 앰비언트 분류가 없다. 루퍼는 실제론 발 컨트롤러가 있어야 쓸 만하다.

출처
- SOS 리뷰: https://www.soundonsound.com/reviews/ik-multimedia-amplitube-5
- MusicTech 리뷰: https://musictech.com/reviews/plug-ins/ik-multimedia-amplitube-5-review/
- Guitarsite 리뷰: https://www.guitarsite.com/?p=19083
- KVR 포럼: https://www.kvraudio.com/forum/viewtopic.php?p=8237980
- Sweetwater 빠른 시작: https://www.sweetwater.com/sweetcare/articles/amplitube-quickstart-guide/
- 버퍼 기억 안 됨: https://forum.ikmultimedia.com/viewtopic.php?p=137725

---

## 8) BOSS TONE STUDIO (GT-1000, Katana 등)

화면 배치
- 위: 패치 고르기, 기능 고르기(EDITOR / LIBRARIAN / TONE EXCHANGE), CTL/EXP 할당, 연결된 기기 이름, 오른쪽 위 [WRITE].
- 가운데: 이펙트 체인 줄. 아래: 고른 블록의 파라미터.

체인 편집
- 블록을 한 번 누르면 선택(아래에 파라미터), 한 번 더 누르면 켜고 꺼요.
- 고른 블록을 끌어 놓아 순서를 바꿔요.
- 체인 줄의 루퍼 아이콘을 눌러 루퍼 재생/정지.

노브
- 다이얼을 위아래로 끌기, 휠, 두 번 눌러 숫자 입력 또는 목록에서 고르기. [TYPE] 상자를 누르면 모델 목록.

프리셋
- 저장은 [WRITE] → WRITE → 저장할 번호·이름 → WRITE. 덮어쓰면 이전 값은 못 되돌린다고 경고.
- Librarian: "Liveset"(패치 묶음)을 만들어 패치를 끌어 넣어요. 하나에 300개, Liveset 30개. Shift로 여러 개 골라 복사·이동, 끌어서 순서 바꾸기.
- .tsl 파일로 가져오기/내보내기, TONE EXCHANGE에서 남의 Liveset 받기.
- Katana 앱엔 영상·음원과 같이 치는 Session 화면(속도 바꾸기, A-B 반복, 마커에서 패치 자동 전환)이 있어요.

칭찬
- Liveset 덕에 컴퓨터에 프리셋 목록을 "무제한"으로 둔다(다른 회사 포럼에서도 부러워함).
- 기기 없이 오프라인으로도 열어 볼 수 있다.

불만
- 기기에 쓰기(WRITE/내보내기)가 따로 있어 헷갈리고, 많이 보내면 오래 걸린다.
- 미리 듣기·내보내기 중 다른 데이터가 덮어써지는 버그가 버전 노트에 있었다.
- 저장하면 되돌릴 수 없다는 구조가 불안하다.

출처
- GT-1000 PC 매뉴얼: https://static.roland.com/assets/media/pdf/BTS_GT-1000_eng05_W.pdf
- Katana-25 도움말(Librarian, Session): https://static.roland.com/manuals/katana-25_bts/en-US/index.html , https://static.roland.com/manuals/katana-25_bts/en-US/680103563680157323.html
- BOSS 시작 안내: https://articles.boss.info/getting-started-boss-tone-studio-and-katana/
- Fractal 포럼의 GT-1000 셋리스트 언급: https://forum.fractalaudio.com/threads/proper-browsers-for-presets-irs-and-blocks-and-set-lists.162038/

---

## 9) Kemper Rig Manager

화면 배치
- 왼쪽: 출처 목록(Profiler 기기, Local Library, Rig Exchange, Presets 등).
- 가운데: 리그 목록(이름, 작가, 앰프, 게인, 별점 같은 열). 오른쪽: 고른 항목 정보(Inspector).
- 3.0부터 아래에 편집기. 스톰프·앰프·캡·이펙트가 "한 페이지"에 다 보이고 스크롤이 없어요.

체인 편집
- 라이브러리에서 앰프·캡·페달 프리셋을 끌어 편집기 블록에 놓아요. 이펙트 순서도 끌어서 바꿔요.

브라우저
- Browse 모드: 목록에서 리그를 누르면 기기에서 바로 그 소리가 나요(듣고 고르기).
- 검색칸 요령: "+++"를 치면 게인 3.0~3.9 리그만. "*"로 별점 검색.
- Rig Exchange 별점(공유 리그).

칭찬
- "직관적인 한 페이지 끌어 놓기 화면"(Mixdown). 설정을 스크롤 없이 한 번에 본다.

불만
- 태그를 내가 못 만든다(내 기타·톤으로 분류하고 싶다). 즐겨찾기로 거르기가 안 된다.
- Inspector에서 고칠 때 Enter를 눌러야만 저장, Delete 키가 가끔 안 먹는다. "제자리 편집"이 번거롭다.
- 오른쪽 클릭으로 될 것 같은 일이 안 된다: "작업 흐름이 가끔 좀 이상하다".
- 끌어 놓기가 가끔 엉뚱한 칸에 들어간다. 별점 팝업이 매번 떠서 귀찮다. 저장 표시 없이 종료가 느리다.
- 별점이 몇 명 투표인지 안 보인다.

출처
- Guitar World 3.0 소식: https://www.guitarworld.com/news/kemper-finally-releases-its-computer-based-editor-meet-the-rig-manager-30
- gearnews 3.0 베타: https://www.gearnews.com/kemper-rig-manager-3-0-beta-the-profiler-editor-is-coming
- Mixdown: https://mixdownmag.com.au/news/product/kemper-launch-the-rig-manager-3-0-computer-editing-software/
- 피드백 스레드: https://forum.kemper-amps.com/forum/thread/14031-rig-manager-feedback
- 별점 스레드: https://www.kemper-amps.com/forum/thread/16084-rig-manager-rating-system/
- 편집기 의견: https://www.kemper-amps.com/forum/thread/42868-rig-manager-3-0-editor/?pageNo=3
- 사용자 글(팝업·저장 표시): https://www.kemper-amps.com/forum/user-post-list/29190-digitalbliss/?pageNo=9
- 베타 매뉴얼(검색 요령): https://www.scribd.com/document/451479743/Rig-Manager-Beta-Manual

---

## 우리에게 주는 교훈

1. 체인 전체 + 고른 장비 크게, 이 두 층을 한 화면에. AmpliTube 5(위 크게 / 아래 체인)와 Guitar Rig 사이드바가 칭찬받고, 페이지를 넘기는 Archetype은 "체인 한눈에"가 없어요. 우리는 사진 체인이 위, 고른 장비 앞판이 아래.
2. 장비를 넣을 땐 "그 자리에서 바로 들어 보기 → 다시 누르면 확정 / Esc 취소"(Cortex Control). 브라우저에서 고르기만 해도 소리가 바뀌어야 해요.
3. 끌어 놓기 규칙을 하나로: 끌면 이동, Alt/Option+끌기 복사, 체인 밖으로 끌면 지우기, 들어갈 자리는 선으로(Guitar Rig 노란 선). 다른 장비 위에 놓으면 바꾸기인지 끼우기인지 미리 보여 줘요(Helix는 끼우기, Guitar Rig는 바꾸기라 헷갈림).
4. 마우스를 올리면 장비 위에 끄기·지우기 버튼(Helix). 키보드 B = 끄기, Backspace = 지우기, 방향키 = 옆 장비(Cortex Control).
5. 노브 공통 규칙: 위아래 끌기, Shift(또는 Cmd)+끌기 미세, 두 번 클릭 = 숫자 입력, Option/Alt+클릭 = 기본값, 휠 지원, 끄면 흐리게. 오른쪽 클릭 = MIDI Learn(Archetype). 모든 장비에서 똑같이.
6. 저장 안 한 변경은 이름 옆 "*" + 프리셋 번호 색. 바꾸기 전에 묻고, 공장 프리셋은 "다른 이름 저장"만(Guitar Rig는 공장이면 Save가 꺼짐). 되돌리기 기록(History)을 둬요.
7. A/B 비교 버튼(Helix)이나 Quick Snap(BIAS)처럼 "고치기 전 소리"를 한 번에 다시 듣게 해요. 연습용 앱이라 귀로 비교가 중요해요.
8. 브라우저는 처음부터 검색 + 태그(종류·성격·장르) + 즐겨찾기 + 최근. 작가별 폴더만 있는 Archetype, "원시적" 브라우저의 Fractal, 태그를 못 만드는 Kemper가 모두 욕먹어요. 필터는 여러 개 골라 좁히기(Guitar Rig).
9. "새 프리셋(빈 체인)" 버튼과 시작 템플릿을 둬요. BIAS FX 2는 이게 없어서 불만. 새 장비를 넣을 때 쓸 내 기본값(Guitar Rig "INIT")도 저장하게.
10. 창은 자유롭게 줄이고 늘리되, 글자·그림이 같이 커지는 배율(예: 75~200%)도 따로. 작은 노트북 화면에서 최소 크기가 화면을 넘지 않게, 크기는 기억. "창은 커졌는데 글자는 그대로"(Helix), "4K에서 못 읽음"(Cortex), "화면 밖으로 나감"(Guitar Rig)을 피해요.
11. 첫 실행은 "소리 나게 하기"가 전부. 장치 → 입력 채널 하나 → 출력 → 시험음 버튼(Neural "Test") → 입력 미터가 초록에 오도록(Helix 권장 구간 표시). 입력을 두 개 켜 두면 경고, 맥 마이크 권한이 없으면 바로 안내.
12. 오디오 설정은 한 창에: 드라이버(맥 CoreAudio / 윈도 ASIO 추천 표시), 장치, 입력·출력 채널, 샘플레이트(48 kHz 추천), 버퍼(128 추천) + 실제 지연 ms 표시. 다음 실행 때 반드시 그대로 기억(AmpliTube 불만).
13. 연습 도구는 늘 보이게: 튜너는 Space 한 번 + 작은 "늘 켜진 튜너"(Archetype Live Tuner), 튜닝 중 소리 끄기. 메트로놈은 박마다 눌러 강세·묵음. 음악 파일을 끌어 넣어 속도(50~150%, 음 높이 유지)·구간 반복(Guitar Rig Tapedeck, BOSS Session). 루퍼는 큰 녹음 버튼 + 마디 위치 + 되돌리기(BIAS).
14. 기타를 든 채로 쓰는 앱이에요. 중요한 일은 한 키 단축키(Fractal 요청), 큰 이전/다음 버튼(작은 +/-는 불만), PgUp 없는 노트북도 생각. 오른쪽 클릭에만 숨긴 기능은 화면에도 길을 둬요(Cortex·Kemper 불만).
15. 저장·내보내기 흐름은 한 단계로, 되돌릴 수 있게. BOSS의 "WRITE 하면 되돌릴 수 없음", Kemper의 "Enter 눌러야 저장", Cortex의 "프리셋 하나만 내보내기 불가"가 모두 불만이에요. 프리셋 하나를 파일로 끌어 내보내고 끌어 들이기(Helix)를 기본으로.
