# 데스크톱 앱 관례 (2026-12-08)

RIG 데스크톱(Tauri 2, 화면은 웹, 소리는 Rust 엔진) UX 스펙용 조사예요.
각 절 아래에 출처를 달았어요. "확인 필요"라고 적은 건 출처를 못 찾았거나 직접 시험해 봐야 하는 것이에요.

---

## 1) macOS (Apple HIG)

### 메뉴 막대
- 순서: **앱 이름 · File · Edit · (Format) · View · 앱 전용 메뉴 · Window · Help**. 문서 앱이 아니면 File은 이름을 바꾸거나 빼도 돼요.
- 앱 메뉴 항목(순서대로): About RIG · Settings… · Services · Hide RIG · Hide Others · Show All · Quit RIG.
  - About 이름은 16자 이하 짧은 이름. 버전 번호는 이름에 넣지 않아요.
  - Settings…는 앱 전체 설정만. 문서별 설정은 File 메뉴로.
- Edit 메뉴는 문서 앱이 아니어도 둬요(Undo/Redo/Cut/Copy/Paste/Select All, Find 하위 메뉴).
- View: Show/Hide Toolbar, Show/Hide Sidebar, Enter/Exit Full Screen.
- Window: Minimize, Zoom, Enter/Exit Full Screen, Bring All to Front. **닫기는 Window가 아니라 File > Close**.
- 지금 못 쓰는 항목은 **숨기지 말고 흐리게(disabled)**. 메뉴 모양이 늘 같아야 배워요.
- 아이콘을 쓰면 시스템과 같은 아이콘.

### 표준 단축키 (바꾸지 않기)
- ⌘Z 되돌리기 · ⇧⌘Z 다시 하기 · ⌘X/⌘C/⌘V · ⌘A 전체 선택
- ⌘F 찾기 · ⌘W 창 닫기 · ⌘Q 종료 · ⌘H 숨기기 · ⌥⌘H 다른 앱 숨기기 · ⌘M 최소화
- ⌘, 설정 · ⌘? 도움말 · ⌃⌘F 전체 화면 · ⌘N 새로 만들기 · ⌘S 저장 · ⇧⌘S 복제/다른 이름
- ⌥⌘T 툴바 보이기/숨기기 · ⌘` 같은 앱의 다음 창 · Esc 취소 · ⌘. 작업 취소
- 확대 ⌘+ / 축소 ⌘− / 원래 크기 ⌘0 은 앱들이 흔히 쓰는 관례예요(HIG 표에는 "선택 크기 키우기/줄이기"로만 적혀 있음).
- ⌘[ ⌘]는 HIG 표에선 "왼쪽/오른쪽 정렬"이에요. 탐색(뒤로/앞으로)으로 쓰는 앱도 많지만 표준은 아니에요.
- ⌘D는 HIG 표에 따로 없어요. File > Duplicate(복제)가 표준 이름이고, 단축키는 앱마다 달라요. 편집 앱(Finder, Keynote 등)은 ⌘D를 복제로 많이 써요.
- 새 단축키: ⌘를 주 조합키로, ⇧는 보조로, ⌥는 드물게, **⌃는 피하기**. 적는 순서는 ⌃ ⌥ ⇧ ⌘.
- 기존 단축키에 조합키만 더해서 관계없는 명령을 만들지 않기(예: ⇧⌘Z를 다른 데 쓰지 않기).

### 설정 창
- 앱 메뉴 Settings…(⌘,)로 열려요. 메인 창 툴바에 설정 버튼은 두지 않는 게 권장이에요.
- 위쪽 툴바 버튼으로 **영역(pane)을 바꿔요**. 툴바는 고정, 지금 고른 버튼이 늘 표시돼요.
- 창 제목 = 지금 영역 이름. 영역이 하나면 "RIG Settings".
- **최소화·확대 버튼은 흐리게**. 창 크기는 지금 영역에 맞춰요.
- **마지막에 본 영역을 다시 열어요.**
- 시스템 설정(다크 모드, 손쉬운 사용, 스크롤 방식)을 앱 안에 따로 두지 않기.
- 설정은 적게, 기본값을 좋게. 자동으로 알 수 있는 건 묻지 않기(예: 연결된 장비 감지).
- 바뀐 값은 바로 반영이 macOS 관례예요(확인/적용 버튼 없음). HIG 본문에 문장으로는 없지만 시스템 앱들이 모두 이렇게 해요.

### 창 모양
- 시스템 창 틀·버튼(신호등)을 흉내 내서 다시 그리지 않기. "완벽히 같지 않으면 고장 난 느낌"이라고 적혀 있어요.
- 창 상태: key(입력 받는 창) / main / inactive. 비활성 창은 신호등이 회색이 되고 흐려 보여요. 직접 그린 부분도 비활성 때 흐려져야 해요.
- 아래쪽 막대에 중요한 걸 두지 않기(창을 옮기면 화면 밖으로 잘 나가요).
- 최소/최대 크기를 정해서 화면이 겹치거나 깨지지 않게.

### 전체 화면
- **시스템 전체 화면**을 써요(초록 버튼, View 메뉴, ⌃⌘F). 따로 "창 모드" 메뉴를 만들지 않기.
- 전체 화면이라고 창 크기를 코드로 바꾸지 않기. 배치 비율만 살짝 조정.
- 전체 화면 안에서도 필요한 조작은 다 할 수 있게. 나가는 건 사람이 정해요(자동 해제 금지).
- 노치(카메라 자리)는 시스템 전체 화면이 알아서 피해요.

### 다크/라이트, 강조색, 손쉬운 사용
- 시스템 모양을 따라가요. **앱 전용 "모양" 설정은 피하기**. 단, 미디어 중심 앱은 "어두운 모양만"도 드물게 괜찮다고 적혀 있어요.
- 글자 대비 최소 4.5:1(작은 글자), 큰 글자·굵은 글자 3:1. 직접 고른 색은 7:1을 노려요.
- 색만으로 상태를 알리지 않기(모양·아이콘도 같이).
- **동작 줄이기(Reduce Motion)** 켜지면: 자동·반복 애니메이션, 확대/축소, 주변부 움직임을 줄이고, 이동 전환은 페이드로.
- **대비 높이기(Increase Contrast)** 켜지면 더 높은 대비 색으로.
- 컨트롤 크기: macOS 기본 28×28pt, 최소 20×20pt. 글자 기본 13pt, 최소 10pt.
- 키보드만으로 다 쓸 수 있게(Full Keyboard Access).

출처
- https://developer.apple.com/design/human-interface-guidelines/the-menu-bar
- https://developer.apple.com/design/human-interface-guidelines/keyboards
- https://developer.apple.com/design/human-interface-guidelines/settings
- https://developer.apple.com/design/human-interface-guidelines/windows
- https://developer.apple.com/design/human-interface-guidelines/going-full-screen
- https://developer.apple.com/design/human-interface-guidelines/dark-mode
- https://developer.apple.com/design/human-interface-guidelines/accessibility

---

## 2) Windows 11 (Fluent)

### 제목 표시줄
- 기본 높이 **32px**. 검색 상자나 계정 사진을 넣으면 **48px**.
- 빈 곳·제목 글자 위는 모두 **끌어서 창 이동** 가능해야 해요.
- 빈 곳 **오른쪽 클릭 = 시스템 창 메뉴**, **두 번 클릭 = 최대화/복원**.
- 아이콘 16×16, 왼쪽에서 16px. 제목은 Segoe UI Variable, 아이콘에서 16px.
- 창이 비활성이면 제목 표시줄 요소를 반투명하게.
- 다크/라이트, 고대비 테마가 바뀌면 색도 바뀌어야 해요.
- 캡션 버튼(최소화·최대화·닫기)을 직접 그리면: Segoe Fluent 아이콘 E921(최소화) E922(최대화) E923(복원) E8BB(닫기), 버튼 바탕은 끝까지 꽉 채움, 상태 5개(기본·hover·누름·활성·비활성).
- 배경 기본은 **Mica**지만, "제목 표시줄을 창 나머지와 이어지게" 하라고 권해요. Mica는 Windows 11에서만.
- **스냅 레이아웃**: 최대화 버튼에 마우스를 올리면 뜨는 배치판. 제목 표시줄을 직접 그리면 사라질 수 있어요. 그 버튼 위치에서 `WM_NCHITTEST`에 `HTMAXBUTTON`을 돌려줘야 살아나요.

### 메뉴 막대: 창 안에 둘까, 없앨까
- Windows는 메뉴가 **창 안**에 있어요(맥처럼 화면 맨 위가 아님).
- Alt를 누르면 메뉴 밑줄(access key)이 보이고, Alt+글자로 메뉴를 열어요. **모든 메뉴 항목에 access key**를 주라고 해요.
- 음악 앱들 실제 모습:
  - Cubase: 창 안 메뉴 막대. 버전마다 제목 표시줄과 합쳤다 나눴다 해서 사용자 불만이 많았어요. 숨길 수 있고 Alt로 다시 보여요.
  - Ableton Live: 창 안 메뉴 막대. F11 전체 화면에서 메뉴가 숨어요. "최대화일 때 메뉴 숨기기"를 원하는 사용자가 있어요.
  - FL Studio: 자기 그림으로 그린 위쪽 막대 안에 File/Edit/Add/Patterns/View/Options/Tools/Help 메뉴.
  - Guitar Rig(단독 실행): 메뉴 막대보다 앱 안 설정 창(Preferences) 중심. 오디오 탭은 단독 실행판에만 있어요.
  - Reaper: 일반 Windows 메뉴 막대(확인 필요, 공식 문서 못 찾음).
  - VS Code(참고): Windows에서 기본이 **직접 그린 제목 표시줄 + 그 안에 메뉴**. 메뉴 숨기기(Alt로 보이기)도 고를 수 있어요.

### 단축키
- 되돌리기 Ctrl+Z, **다시 하기 Ctrl+Y**(Windows 공식). 음악·그래픽 앱은 Ctrl+Shift+Z도 많이 써요 → **둘 다 받기**.
- Ctrl+C/V/X/A, Ctrl+F 찾기, Ctrl+S 저장, Ctrl+N 새로, Alt+F4 종료, Ctrl+W 창/탭 닫기, F1 도움말, F10 메뉴로 이동.
- **F11 = 전체 화면 켜고 끄기**.
- 피할 것: Ctrl+Alt 조합(일부 언어에서 AltGr라서 글자가 입력돼요), Alt+글자(메뉴 access key와 충돌), Windows 키 조합, 3개 이상 동시 키.
- 앱 전용으로 쓰기 좋은 키: Ctrl+G/J/K/L/M/Q/R/T, Ctrl+숫자, F7/F8/F9/F12.
- 단축키는 메뉴·툴팁·도움말에 적어요. 오른쪽 클릭 메뉴에는 안 적어요.
- 큰 범위 명령은 Ctrl, 작은 범위(선택한 것)는 F키. 화살표로 옮길 때 Ctrl+화살표는 더 잘게.

### 설정
- 바꾸면 **바로 반영**, 확인 버튼 없음.
- 설정 입구: 왼쪽 목록이 있으면 맨 아래 고정, 툴바면 "더 보기" 메뉴 끝쪽.
- 한 열, 위에서 아래로. 묶음마다 제목. 켜고 끄기는 토글, 5개 이하 고르기는 라디오, 많으면 드롭다운.
- 테마를 고르게 하면 "밝게 / 어둡게 / 시스템 설정 사용".
- 못 쓰는 설정은 숨기지 말고 흐리게 + 이유 한 줄.
- 맨 아래 About(앱 이름·버전·링크).

### 화면 배율(High DPI)
- 배율 단계: 100·125·150·175·200…%.
- 크기·여백·위치는 **4의 배수**로(4×125%=5, 4×150%=6이라 픽셀이 딱 맞아요). 글자는 예외.
- 125%·150%에서 1px 선이 번지기 쉬워요. 노브·미터처럼 캔버스로 그리는 건 `devicePixelRatio`를 곱해서 그려야 선명해요.

출처
- https://learn.microsoft.com/windows/apps/design/basics/titlebar-design
- https://learn.microsoft.com/windows/apps/develop/title-bar
- https://learn.microsoft.com/windows/apps/design/style/mica
- https://learn.microsoft.com/windows/apps/desktop/modernize/ui/apply-snap-layout-menu
- https://learn.microsoft.com/windows/win32/uxguide/inter-keyboard
- https://support.microsoft.com/help/12445/windows-keyboard-shortcuts
- https://learn.microsoft.com/windows/apps/design/app-settings/guidelines-for-app-settings
- https://learn.microsoft.com/windows/apps/design/layout/screen-sizes-and-breakpoints-for-responsive-design
- https://forums.steinberg.net/t/cubase-13-pro-title-bar-and-menu-bar-split-up-again/878294
- https://help.ableton.com/hc/en-us/articles/20210918971036-Full-screen-in-Ableton-Live
- https://www.image-line.com/fl-studio-learning/fl-studio-online-manual/html/toolbar_panels.htm
- https://code.visualstudio.com/docs/configure/custom-layout

---

## 3) Tauri 2에서 디자인에 영향 주는 것

### 메뉴
- macOS: 메뉴가 **화면 맨 위 메뉴 막대**에. 맨 위 항목은 모두 하위 메뉴여야 하고, **첫 하위 메뉴가 앱 메뉴**가 돼요(이름과 상관없이).
- Windows/Linux: 같은 메뉴가 **창 안(제목 표시줄 아래)**에 붙어요. 모양은 OS 기본 모양이라 우리 디자인으로 못 바꿔요.
- `PredefinedMenuItem`: 복사·붙여넣기·되돌리기·Services·Hide 등 OS가 처리하는 항목. 일부(Redo, Show All 등)는 Windows에서 안 돼요.
- 이벤트는 Rust `app.on_menu_event`에서 id로 받아요. 체크·글자·단축키는 실행 중 바꿀 수 있어요(`setChecked`, `setText`, `setAccelerator`).

### 제목 표시줄
- 직접 그리기: `decorations: false` + 끌 수 있는 곳에 `data-tauri-drag-region`. 이 속성은 **그 요소 자체**에만 먹어서 안의 버튼은 그대로 눌려요. 두 번 클릭 최대화는 `startDragging()` 방식으로 직접 처리(`e.detail === 2`면 `toggleMaximize()`).
  - 권한 필요: `core:window:allow-start-dragging`, `allow-minimize`, `allow-toggle-maximize`, `allow-close`.
  - Windows에서 `decorations: false`면 **스냅 레이아웃이 사라져요**(WebView2가 창 전체를 덮어서 `HTMAXBUTTON`을 못 돌려줌). CSS로는 못 고쳐요. 커뮤니티 플러그인(`tauri-plugin-frame`, `tauri-plugin-snap-layout`, `tauri-plugin-decorum`)이 최대화 버튼 위에 작은 네이티브 창을 얹어 해결해요. 대신 그 버튼의 hover·click은 플러그인 이벤트로 받아야 해요. 공식 해결은 아직 없어요.
- macOS: `titleBarStyle: "Overlay"` + `hiddenTitle: true` → 신호등은 진짜(시스템) 그대로, 내용이 제목 표시줄 밑까지 올라와요. `trafficLightPosition`으로 신호등 위치를 우리 상단 막대 가운데에 맞출 수 있어요(Overlay + decorations true일 때만).
- `windowEffects: ["mica"]`는 Windows 11 전용이고 창이 투명해야 해요.

### 창 상태·크기
- 창 상태 플러그인(`window-state`): 닫을 때 크기·위치 등을 저장하고 다음에 되살려요. 되살리기는 창이 만들어진 **뒤**라서, `visible: false`로 만들고 되살린 다음 보여 주면 깜빡임이 없어요.
- `minWidth`/`minHeight`는 논리 픽셀. `preventOverflow`로 화면 밖으로 나가지 않게.
- `theme`(시작 테마, 기본은 시스템), `backgroundColor`(로딩 중 흰 화면 번쩍임 막기).
- `zoomHotkeysEnabled`: Ctrl/⌘ +/− 확대. macOS는 polyfill이라 권한(`webview:allow-set-webview-zoom`)이 필요해요.
- `acceptFirstMouse`(macOS): 비활성 창을 첫 클릭에 바로 조작할지. 노브 앱이면 켜는 편이 자연스러워요(확인 필요: 실수로 값이 바뀔 위험과 비교).

출처
- https://v2.tauri.app/learn/window-menu/
- https://v2.tauri.app/learn/window-customization/
- https://v2.tauri.app/reference/config/
- https://v2.tauri.app/plugin/window-state/
- https://dev.to/zbrooklyn/windows-11-snap-layouts-in-a-frameless-tauri-app-the-part-every-guide-gets-wrong-2fjh
- https://docs.rs/crate/tauri-plugin-frame/1.1.8/source/README.md
- https://lib.rs/crates/tauri-plugin-decorum

---

## 4) 오디오 앱 관례

### 오디오 장치 설정 창 (기타 단독 실행 앱 · DAW 공통)
- 들어 있는 것:
  - **드라이버 종류**: Windows는 ASIO(권장)·WASAPI 등, macOS는 CoreAudio. Ableton은 Windows에서 MME/DirectX를 권하지 않고, ASIO 드라이버가 없으면 ASIO4ALL을 대안으로 들어요.
  - **입력 장치 / 출력 장치**: macOS는 따로 고를 수 있어요. ASIO는 보통 장치 하나.
  - **입력 채널 / 출력 채널**: 기타는 입력 **한 채널만** 켜요(Neural DSP 안내). 출력은 모니터·헤드폰이 꽂힌 채널 쌍.
  - **샘플레이트**: Neural DSP는 48000Hz 권장. 높을수록 CPU 부담.
  - **버퍼 크기**: 128 이하 권장, 오래된 컴퓨터는 256. Ableton은 128/256/512/1024 중 끊김 없는 가장 작은 값을 권해요.
  - **지연 표시**: Ableton은 "Overall Latency"를 ms로 보여 줘요. 계산은 버퍼 ÷ 샘플레이트 + 장치가 알려 주는 입력·출력 지연.
  - **ASIO 제어판 버튼**: Windows ASIO는 버퍼를 앱에서 못 바꾸고 장치 제어판에서 바꾸는 경우가 많아요(그때 앱의 버퍼 칸은 흐리게). Ableton 이름은 "Hardware Setup".
  - **시험 부분**: Ableton 설정엔 "장치 맞추기용 시험(test tone 등)" 칸이 있어요.
  - Guitar Rig: Preferences 안에 Audio 탭(Driver, Device, Sample Rate, Latency=버퍼, Inputs/Outputs)과 MIDI 탭. **오디오 탭은 단독 실행판에만**.
- 피드백 방지: JUCE 기반 단독 실행 플러그인은 입력이 내장 마이크 + 내장 스피커처럼 되울림 위험이 있으면 **입력을 기본으로 음소거**하고 "피드백 막으려고 입력을 껐어요" 띠를 보여 줘요.
- 낮은 버퍼에서 앱이 죽으면 설정 파일을 지우라는 안내가 흔해요 → **잘못된 설정으로 못 켜지는 일**을 막아야 해요.

### 입력 레벨 맞추기
- 공통 흐름: 가장 세게 칠 때 입력 미터가 빨간불(클립) 직전. 장치 쪽 게인 손잡이를 먼저, 앱 입력 게인은 그다음.
- 입력 미터에 피크 표시 + 클립 표시(누르면 꺼짐)가 기본(확인 필요: 제품별 세부).

### 장치가 빠졌을 때
- JUCE 포럼 사례: 다시 꽂아도 소리가 안 돌아오거나, 내장 스피커로 넘어간 뒤 원래 장치로 안 돌아오는 문제가 흔해요. 자동으로 기본 장치로 넘기는 코드를 빼서 고친 사례도 있어요.
- 권장 처리: 장치 목록이 바뀌면 지금 장치가 있는지 확인 → 없으면 **깨끗이 닫기** → 같은 장치가 돌아오면 **다시 열기**. MIDI 장치는 자동 재연결이 안 돼서 이름을 기억해 두고 주기적으로 찾아요.
- 잠자기 후 소리 없음 문제도 흔해요 → 깨어날 때 장치를 다시 여는 처리 필요.

### 모노 기타 → 스테레오 출력
- 입력은 모노 한 채널, 출력은 스테레오 쌍(Neural DSP, Nano Cortex 안내: Input 1 → Outputs 1·2).

출처
- https://neuraldsp.com/us/getting-started/setting-up-your-plugin
- https://neuraldsp.com/getting-started/using-nano-cortex-as-an-audio-interface/
- https://unity.neuraldsp.com/t/problems-with-neural-dsp/1868/6
- https://docs.native-instruments.com/online-guides/guitar-rig-manual/en/preferences
- https://www.ableton.com/en/live-manual/12/first-steps/
- https://help.ableton.com/hc/en-us/articles/360003149240
- https://help.ableton.com/hc/articles/209770985
- https://help.ableton.com/hc/en-us/articles/360010545559
- https://help.ableton.com/hc/en-us/articles/209072289-How-to-reduce-latency
- https://forum.juce.com/t/solved-feedback-warning-not-appearing/57716
- https://forum.juce.com/t/how-to-properly-handle-accidental-unplugging-of-audio-interface/67819
- https://forum.juce.com/t/how-to-fallback-to-the-default-audio-device-using-audiodevicemanager/30666
- https://forum.juce.com/t/no-sound-after-sleep/62080
- https://polychromedsp.freshdesk.com/support/solutions/articles/103000268976-my-standalone-is-crashing-at-low-buffer-size

---

## 5) 노브·슬라이더 관례 (오디오 플러그인)

- **끌기 방향**: 위아래(세로) 끌기가 기본. 원 그리며 돌리기는 FabFilter처럼 "화살표 부분을 잡을 때만" 덤으로. 원형 끌기는 쓰기 어렵다는 의견이 많아요.
- **감도**: JUCE는 "전체 범위를 몇 픽셀에 걸쳐 끌지"를 정하는 방식(`setMouseDragSensitivity`). 업계에서 흔히 200~300px. 정확한 기본값은 출처로 확인 못 했어요.
- **잘게 조정**: **Shift + 끌기**가 가장 흔해요(Calf, Logic, FabFilter, Harrison). FabFilter는 "천천히 끌면 더 잘게"도 있어요.
- **기본값으로 되돌리기**: 앱마다 달라요.
  - 두 번 클릭: Calf, Harrison
  - Option(Alt)-클릭: Logic, JUCE 기본(`setDoubleClickReturnValue`의 한 번 클릭 조합키 기본값이 Alt)
  - Ctrl/⌘-클릭: FabFilter
- **숫자 직접 입력**: FabFilter는 **두 번 클릭 = 값 입력**. 그래서 "두 번 클릭 = 기본값"과 부딪혀요. KVR 사용자 사이에서도 의견이 갈려요.
- **마우스 휠**: 올려 두고 굴리면 바뀜, Shift+휠은 잘게(FabFilter). Logic은 클릭해서 고른 뒤 굴려요.
- **값 표시**: 올리면 이름과 값(FabFilter), 끄는 동안 값 띄우기(JUCE `setPopupDisplayEnabled`).
- **⌘-클릭으로 그 자리 값으로 점프**: Logic(값 원을 누르면 그 값으로).
- **키보드**: 화살표 한 칸, Page Up/Down 크게, Home/End 처음/끝(ARIA 기준, 아래 6절).
- **끄는 동안 커서 숨기기**: 데스크톱 플러그인에서 흔하지만, 웹의 Pointer Lock이 **WKWebView(macOS)에서 잘 안 된다**는 WebKit 버그가 있어요. Tauri에서 되는지는 직접 시험 필요.
- **되돌리기 묶기**: 끌기 시작~놓기 = 한 번의 되돌리기. JUCE는 `beginChangeGesture()` / `endChangeGesture()`로 호스트에 알려 묶어요. 값이 바뀔 때마다 begin/end를 부르면 되돌리기 목록이 넘쳐요. MIDI로 바뀐 값도 같은 방식으로 묶으라는 조언이 있어요.

### MIDI 연결(Learn)
- Guitar Rig: 손잡이 **오른쪽 클릭 → "Learn MIDI Control"** → 컨트롤러를 움직이면 연결. 버튼에는 "Hold 모드" 옵션. 연결은 프리셋별·전체로 지울 수 있어요.
- Ableton: **⌘M / Ctrl+M**으로 "MIDI 연결 모드" → 손잡이 고르기 → 컨트롤러 움직이기 → 모드 끄기. 모드 안에서 **연결 목록(Mapping Browser)**이 보여요.
- 공통: 연결 목록에서 보고 지울 수 있어야 해요.

출처
- https://www.fabfilter.com/help/pro-l/using/knobs
- https://www.fabfilter.com/help/twin/using/knobs
- https://calf-studio-gear.org/doc/Controls.html
- https://support.harrisonaudio.com/hc/en-gb/articles/14835643413149-Mouse-Keyboard-Modifiers
- https://help.apple.com/logicpro/mac/9.1.6/en/logicpro/usermanual/chapter_10_section_5.html
- https://www.kvraudio.com/forum/viewtopic.php?p=8862436
- https://community.vcvrack.com/t/idea-for-better-dragging-behaviour/2838
- https://docs.juce.com/master/classSlider.html
- https://docs.juce.com/master/classAudioProcessorParameter.html
- https://forum.juce.com/t/daw-undo-history-bloat-with-my-custom-2d-slider-gui-component/38234
- https://bugs.webkit.org/show_bug.cgi?id=244648
- https://docs.native-instruments.com/online-guides/guitar-rig-manual/en/automation-and-midi-control
- https://support.native-instruments.com/support/solutions/articles/69000879964-native-instruments-using-midi-learn-to-control-guitar-rig-in-pro-tools
- https://help.ableton.com/hc/en-us/articles/360000038859
- https://www.ableton.com/en/manual/midi-and-key-remote-control/

---

## 6) 손쉬운 사용 · 속도

### 직접 만든 노브의 손쉬운 사용 (WAI-ARIA)
- `role="slider"` + 포커스 가능(`tabindex="0"`).
- `aria-valuenow`, `aria-valuemin`, `aria-valuemax` 필수.
- 숫자만으론 뜻이 안 통하면 `aria-valuetext`(예: "−6.0 dB", "꺼짐").
- 이름: 보이는 라벨이 있으면 `aria-labelledby`, 없으면 `aria-label`.
- 세로 슬라이더만 `aria-orientation="vertical"`.
- 키: →/↑ 한 칸 올림, ←/↓ 한 칸 내림, Home 최소, End 최대, Page Up/Down 크게(선택).
- 포커스 테두리는 늘 보이게(Windows UX 가이드도 같은 말).
- 웹 쪽에서 OS 설정 읽기: `prefers-reduced-motion`, `prefers-contrast`, `prefers-color-scheme`, Windows 고대비는 `forced-colors`.

### 속도 기대치
- 누른 뒤 **100ms 안에** 반응이 보이면 "바로"로 느껴요. 입력 처리는 50ms 안에 끝내기(RAIL).
- 애니메이션·미터는 **초당 60장**이면 부드러워요(한 장 16ms, 브라우저 몫을 빼면 우리 일은 약 10ms).
- 앱 시작 시간은 공식 기준을 못 찾았어요. 아래 제안은 우리 목표값이에요.

출처
- https://www.w3.org/WAI/ARIA/apg/patterns/slider/
- https://web.dev/articles/rail
- https://learn.microsoft.com/windows/win32/uxguide/inter-keyboard

---

## 우리 결정 제안

### 창과 제목 표시줄
- **macOS**: `titleBarStyle: "Overlay"` + `hiddenTitle: true`. 신호등은 진짜 그대로 두고, 우리 상단 막대(프리셋 이름·튜너·입력 미터)가 그 옆으로 올라와요. `trafficLightPosition`으로 신호등을 막대 세로 가운데에. 이유: HIG가 "창 버튼을 흉내 내지 말라"고 하고, 전체 화면·창 이동·비활성 표시를 시스템이 다 해 줘요.
- **Windows**: **직접 그린 제목 표시줄 안에 메뉴**(VS Code 방식)를 권해요.
  - 왼쪽: 앱 아이콘 + 메뉴 4개(파일 · 편집 · 보기 · 도움말). 가운데: 프리셋 이름(끌기 가능 영역). 오른쪽: 캡션 버튼 3개(Fluent 아이콘, 46px 폭 관례는 확인 필요).
  - 높이 40px(4의 배수, 32px는 미터·프리셋 이름 넣기엔 좁고 48px는 검색·계정용).
  - Alt를 누르면 메뉴 글자에 밑줄, Alt+F 파일 메뉴, F10 메뉴로 포커스.
  - 스냅 레이아웃은 `tauri-plugin-frame`(또는 decorum)으로 살려요. 안 되면 출시 막는 버그로 취급.
  - 빈 곳 오른쪽 클릭 = 시스템 창 메뉴, 두 번 클릭 = 최대화.
  - 이유: (1) Tauri 기본 창 안 메뉴는 OS 모양이라 어두운 앱 화면과 따로 놀고 세로 공간을 한 줄 더 먹어요. (2) 메뉴를 아예 없애면 Alt·단축키를 찾을 곳이 사라져요. (3) Cubase·Ableton의 창 안 메뉴 막대는 사용자들이 "숨기고 싶다"고 해요.
  - 대안(시간 없을 때): 기본 제목 표시줄 유지 + 메뉴 없이 상단 막대에 "⋯" 메뉴 하나. 스냅·Mica가 공짜로 되고 버그가 적어요.

### 메뉴 구성 (맥은 메뉴 막대, 윈도우는 제목 표시줄 안)
- **RIG**(맥만): RIG에 관하여 · 설정…(⌘,) · Services · RIG 가리기(⌘H) · 기타 가리기(⌥⌘H) · 모두 보기 · RIG 종료(⌘Q).
- **파일**: 새 프리셋(⌘N/Ctrl+N) · 저장(⌘S/Ctrl+S) · 복제(⇧⌘S/Ctrl+Shift+S) · 가져오기… · 내보내기… · (윈도우만) 설정…(Ctrl+,) · (윈도우만) 끝내기(Alt+F4).
- **편집**: 되돌리기 · 다시 하기(맥 ⇧⌘Z / 윈도우 Ctrl+Y **와** Ctrl+Shift+Z) · 잘라내기 · 복사 · 붙여넣기 · 블록 복제(⌘D/Ctrl+D) · 삭제 · 프리셋 찾기(⌘F/Ctrl+F).
- **보기**: 튜너(앱 전용 키. ⌘T=Fonts, ⌘J=선택으로 스크롤 등 HIG 표에 있는 키는 피해서 정하기. 텍스트 편집이 없으니 ⌘T 재사용도 HIG가 허용하는 경우) · 크게(⌘+) · 작게(⌘−) · 원래 크기(⌘0) · 전체 화면(맥 ⌃⌘F / 윈도우 F11).
- **창**(맥만): 최소화(⌘M) · 확대/축소 · 모두 앞으로.
- **도움말**: RIG 도움말 · 단축키 목록 · 새 기능.
- 못 쓰는 항목은 숨기지 말고 흐리게.

### 설정
- 두 OS 모두 **따로 뜨는 작은 설정 창 하나**(같은 웹 화면). 위쪽 탭: **오디오 · MIDI · 화면 · 일반**.
- 맥: ⌘,로 열기, 최소화·확대 버튼 흐리게, 마지막 탭 기억, 창 제목 = 탭 이름.
- 윈도우: Ctrl+, + 파일 메뉴 + 제목 표시줄 톱니바퀴.
- **바꾸면 바로 반영**, 확인/적용 버튼 없음. 단, 드라이버·장치·샘플레이트를 바꾸면 소리가 잠깐 끊긴다고 그 자리에 한 줄로 알려요.
- 다크/라이트: 화면은 **어두운 모양 하나**로(HIG가 미디어 중심 앱엔 허용). 앱 안 "모양" 설정은 만들지 않아요. 강조색은 우리 브랜드색 고정.

### 오디오 탭 (위에서 아래 순서)
1. 드라이버(윈도우만: ASIO / WASAPI, 기본 ASIO가 있으면 ASIO). 맥은 CoreAudio 하나라 칸을 숨겨요.
2. 입력 장치 · 출력 장치(ASIO면 장치 하나).
3. **기타 입력 채널**: 하나만 고르기(기본 1번). 출력은 채널 쌍(기본 1·2). 엔진은 모노로 처리하고 출력은 양쪽 같은 소리(스테레오 효과가 들어가면 그 뒤부터 스테레오).
4. 샘플레이트(기본 48 kHz).
5. 버퍼(기본 128, 32~1024). ASIO가 막아 두면 흐리게 + "**ASIO 제어판 열기**" 버튼.
6. **지연 표시**: "왕복 약 7.3 ms (입력 2.9 + 출력 2.9 + 처리 1.5)"처럼 한 줄. 10 ms 넘으면 연한 경고색.
7. **시험음** 버튼: 1초, 440 Hz, 작게(−20 dBFS). 소리가 나야 할 출력이 맞는지 확인용.
8. **입력 맞추기**: 큰 입력 미터 + "가장 세게 쳐 보세요" → 피크를 보고 장치 게인을 올릴지/내릴지 알려 줘요. 클립 표시는 눌러서 꺼요.
- 첫 실행: 내장 마이크 + 내장 스피커 조합이면 **입력을 끄고** "되울림 막으려고 입력을 껐어요 · 헤드폰을 꽂거나 켜기" 띠.
- 끊김(xrun)이 생기면 상단 막대에 작은 표시 + "버퍼 키우기" 바로가기.

### 장치가 빠졌을 때
- 소리를 깨끗이 멈추고 상단에 띠: "오디오 장치(이름)가 빠졌어요. 다시 꽂으면 이어서 켜요."
- **내장 스피커로 자동으로 넘기지 않아요**(갑자기 큰 소리, 그리고 JUCE 사례처럼 원래 장치로 못 돌아오는 문제).
- 같은 장치(이름+ID)가 돌아오면 저장된 설정으로 **자동으로 다시 열기**. 잠자기에서 깨어나도 다시 열기.
- MIDI 장치도 이름을 기억해 두고 돌아오면 다시 연결.
- 잘못된 설정으로 시작이 실패하면 안전한 기본값(버퍼 256, 48 kHz)으로 열고 알려 줘요(설정 파일 지우라고 시키지 않기).

### 노브
- 세로 끌기, 전체 범위 **200 논리 px**(작은 노브도 같은 감도). 가로로 끌어도 오른쪽=올림으로 받아요(둘 중 큰 움직임).
- **Shift = 10배 잘게**(두 OS 공통).
- **두 번 클릭 = 기본값**, **Alt/Option-클릭 = 기본값**(Logic·JUCE 관례). ⌘/Ctrl-클릭은 쓰지 않아요(맥에서 Ctrl-클릭 = 오른쪽 클릭이라 헷갈림).
- **값 직접 입력**: 노브 아래 **값 글자를 클릭**하거나, 포커스 후 Enter. 이유: 두 번 클릭을 기본값과 입력이 서로 뺏지 않게.
- 휠: 한 칸 = 범위의 1%, Shift = 0.1%. 트랙패드는 픽셀 단위로 끌기와 같은 감도. **포커스 없이 올려만 둬도** 휠이 먹지만, 화면 스크롤 중에 지나가다 바뀌지 않게 노브 위에서 200ms 머문 뒤부터 받아요.
- 키보드: ↑/→ 1%, ↓/← 1%, Shift+화살표 0.1%, Page Up/Down 10%, Home/End 최소/최대.
- 끄는 동안 값 말풍선을 노브 위에 띄우고, 놓으면 0.5초 뒤 사라짐.
- 커서 숨기기: 맥에서 Pointer Lock이 될지 먼저 시험. 안 되면 커서는 보이게 두고 화면 끝에서 멈추지 않게 Rust 쪽 커서 이동 API를 검토(실험).
- **되돌리기**: 누름~놓음 = 1단계. 휠·키보드는 마지막 입력 후 500ms 안의 연속 입력을 1단계로. MIDI로 바뀐 값은 되돌리기에 넣지 않아요(연주 중 조작이라서). → 이 마지막은 우리 판단이에요.

### MIDI 연결
- 노브·스위치 **오른쪽 클릭 → "MIDI 연결…"** → 노브가 깜빡임 → 컨트롤러 움직이면 연결, Esc 취소.
- 연결된 노브엔 작은 점 표시. 오른쪽 클릭에 "MIDI 연결 지우기".
- 설정 > MIDI 탭에 **연결 목록**(CC 번호 · 대상 · 범위 · 지우기). 연결은 앱 전체 기본, 프리셋별은 나중에.
- 여러 개를 연달아 할 땐 Ableton처럼 "연결 모드"(⌘M은 HIG상 최소화라 **쓰지 않고** 메뉴 항목만, 키는 나중에).

### 손쉬운 사용
- 모든 노브 `role="slider"` + `aria-valuetext`(단위 포함) + `aria-label`(블록 이름 + 손잡이 이름, 예: "드라이브 게인").
- Tab 순서 = 신호 흐름 순서. 포커스 테두리 늘 보이게.
- `prefers-reduced-motion`이면 블록 이동·페이지 전환을 페이드로, 미터 피크 깜빡임은 끄기(미터 자체는 그대로).
- `prefers-contrast: more` / `forced-colors`면 테두리 굵게, 색 대신 글자·모양 표시.
- 클릭 대상 최소 20×20 pt, 보통 28×28 pt. 글자 최소 10pt(본문 13pt).
- 상태는 색만으로 말하지 않기(켜짐/꺼짐은 불빛 + 글자/모양).

### 속도 목표
- 미터: 엔진이 **초당 60번**만 피크·RMS를 보내고, 화면은 `requestAnimationFrame` 하나로 모든 미터를 그려요. 버퍼마다 보내지 않기.
- 노브 → 소리: 다음 오디오 버퍼 안에 반영(128/48k면 약 2.7 ms) + 값 부드럽게 바꾸기(지퍼 소리 없게).
- 클릭·키 → 화면 반응 100 ms 안. 프리셋 바꾸기는 소리가 끊기지 않게, 화면은 100 ms 안.
- 시작: 창은 `visible: false`로 만들고 창 상태 되살린 뒤 보여 주기. 목표는 **아이콘 클릭 → 창 1초 안, 소리 2초 안**(우리 목표값, 출처 없음).
- 배경색을 미리 정해 흰 화면 번쩍임 없게. 캔버스는 `devicePixelRatio` 반영, 크기·여백은 4의 배수.

### 직접 시험해서 정해야 할 것
- Windows 스냅 레이아웃 플러그인이 Tauri 지금 버전에서 잘 되는지.
- macOS WKWebView에서 Pointer Lock이 되는지.
- `acceptFirstMouse`를 켰을 때 실수로 노브가 바뀌는지.
- 보기 메뉴 튜너 단축키 최종 확인(후보: ⌘T — 글꼴 창이 없으니 HIG의 "쓸모없는 표준 키는 재사용 가능" 조건에 맞음).
