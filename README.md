# RIG

맥·윈도우용 기타·베이스 멀티이펙터. 혼자 연습할 때 쓰려고 만들어요.

![RIG](docs/design/screens/main-1440x900.png)

**내려받기:** [Releases](https://github.com/3x-haust/rig/releases)

- 소리는 러스트 엔진이 처리해요. 맥은 CoreAudio, 윈도우는 ASIO(없으면 WASAPI)를 써요. RIG가 더하는 지연은 몇 ms예요. 전체 지연은 오디오 인터페이스와 버퍼 크기에 따라 달라져요.
- 앰프 캡처: NAM(.nam) · AIDA-X · Proteus를 네이티브로 돌려요([rig-engine](https://github.com/3x-haust/rig-engine)의 C++ 코어).
- 장비: [rig-library](https://github.com/3x-haust/rig-library)의 실제 사진 페달·앰프·캐비닛이에요. 사진 위 노브를 그대로 돌려요. 실제 캡처가 있으면 캡처로, 없으면 회로 계열 DSP로 소리를 내요.
- 화면: 창 하나가 기기 한 대예요. 사진 체인, 편집 패널, 발 스위치 10개로 이루어져요. 튜너, 메트로놈, DI 재생이 들어 있어요.

## 구조

| 위치 | 하는 일 |
|---|---|
| `crates/rig-audio` | 장치 입출력, 체인, 미터, 튜너, 지연 재기 |
| `crates/rig-models-sys` | NAM·AIDA-X·Proteus C++ 코어 연결 |
| `crates/rig-dsp` | 페달 회로(드라이브·컴프·모듈레이션·딜레이·리버브 등) |
| `crates/rig-cli` | 시험용 명령(`rig devices · run · render · bench · latency · noise`) |
| `src-tauri` | Tauri 앱 |
| `src` | 화면(React) |

## 빌드

```bash
git submodule update --init --recursive
npm ci
npx tauri dev                 # 개발
npx tauri build               # 맥 앱·dmg
npx tauri build --features asio   # 윈도우 (CPAL_ASIO_DIR에 Steinberg ASIO SDK)
```

팩토리 프리셋을 앱과 똑같이 풀어서 재 보기:

```bash
cargo build --release -p rig-cli
node scripts/factory-chains.mjs                 # target/factory-chains.json
target/release/rig noise --chains target/factory-chains.json          # 프리셋마다 잡음 바닥
target/release/rig run --chain target/factory-chains.json --preset "RAT & MUFF" --buffer 128 --seconds 600   # 끊김 원인별 개수
node scripts/calibrate-captures.mjs             # 캡처 레벨 트림을 앱이 트는 그대로 재서 calibration.json에 써요
```

릴리즈는 `v*` 태그를 올리면 `.github/workflows/release.yml`이 맥(Apple 실리콘·인텔)·윈도우 설치 파일을 만들어요.

제품 이름은 각 회사의 상표이고, 이 프로젝트는 그 회사들과 관계없어요.

### 레퍼런스 톤과 연주 지연

**리그 → 레퍼런스 톤 맞추기**에서 WAV·MP3·FLAC·AAC(M4A/MP4)·Ogg Vorbis 파일 또는 유튜브 링크를 고르고 솔로 시작 시간을 초로 입력해요. 유튜브에는 로컬 `yt-dlp`와 `ffmpeg`가 필요해요. 현재 프리셋의 캡처와 IR이 준비되면 Rust가 최대 12초를 분석하고, 실제 체인에 세 가지 입력 게인을 시험해 7밴드 EQ와 출력 보정을 적용해요. 같은 프레이즈의 깨끗한 DI를 넣으면 내 기타로 비교해요. 여러 악기가 섞인 구간은 전체 믹스의 영향을 받아요. 실행 취소하거나 같은 메뉴에서 보정을 해제할 수 있어요.

명령줄에서도 `rig match-tone --chain chain.json --reference solo.wav --start 20 --di guitar.wav`으로 같은 엔진을 실행할 수 있어요.

입출력이 같은 인터페이스에서 64샘플을 지원하면 자동 버퍼는 64예요. 별도 장치는 기존 128샘플 기준을 쓰고, 직접 고른 버퍼는 우선해요. 설정에서 실제 왕복 지연은 인터페이스 출력을 입력에 연결해 측정할 수 있어요.

### 악기 분리 · 채보 연습실

**리그 → 악기 분리 · 채보 연습실**에서 파일이나 유튜브 구간을 열어요. 로컬 파일은 최대 15분, 유튜브는 최대 120초예요.

기본값인 **전체 악기 한 번에**는 한 번 분석해 보컬·드럼·베이스·일렉기타·어쿠스틱 기타·피아노·신디·오르간·현악·관악을 추정해요. 열 트랙을 원곡에서 뺀 소리는 **나머지 악기**에 담겨요. 악기 믹서에서 일렉기타만 음소거하고 반주를 듣거나, 신디를 솔로로 듣거나, 열한 트랙을 같은 길이의 스테레오 WAV로 한꺼번에 저장할 수 있어요. 비슷한 음색이나 겹친 연주가 서로 다른 트랙에 남을 수 있어요. 첫 실행에는 uv, 인터넷, 모델(약 1.4GB)과 실행 도구를 저장할 공간이 필요해요. 다운로드 뒤에는 이 컴퓨터에서 분리해요. [MVSep 모델 설명](https://github.com/ZFTurbo/Music-Source-Separation-Training/releases/tag/v1.0.21)

**단선율 추정**은 추가 설치 없이 기타·베이스 멜로디를 찾아요. **AI 분리**는 설치된 Demucs를 사용하고, uv가 있으면 처음 선택했을 때 RIG 전용 환경에 설치해요. 첫 다운로드에는 인터넷이 필요해요. 6파트 모델은 기타·베이스·보컬·피아노·드럼을 각각 고를 수 있어요. 기타 파트에는 어쿠스틱 기타도 들어갈 수 있어요. **개별 트랙 사용**에서는 같은 믹스에서 같은 시작점과 음량으로 내보낸 악기 트랙을 빼요.

원곡·악기·반주는 기타 입력과 함께 들을 수 있어요. A–B 구간을 입력하거나 채보한 음을 눌러 50%, 75%, 100% 속도로 반복해요. **채보한 음 듣기**로 추정한 멜로디를 원곡과 대조할 수 있어요. 기타와 베이스는 줄·프렛과 원곡 시각이 담긴 TAB 텍스트로도 저장해요. 줄·프렛은 표준 튜닝에서 가능한 운지 한 가지예요. 드럼은 오디오로만 분리하고, 다른 악기는 추정한 단선율을 MIDI로 저장할 수 있어요. 악기·반주 WAV 내보내기와 분리한 악기의 톤 맞추기도 지원해요.

### 자동 업데이트 배포

최초 한 번 RIG 전용 Tauri 서명 키 쌍을 만들고 GitHub Actions 변수 `RIG_UPDATER_PUBLIC_KEY`에 공개 키, 시크릿 `TAURI_SIGNING_PRIVATE_KEY`에 개인 키를 등록해요. 암호를 사용한 키는 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`도 등록해요. 이후 앱 버전과 같은 `vX.Y.Z` 태그가 세 플랫폼을 병렬 빌드해요. 모든 서명 파일이 준비되면 하나의 정식 릴리즈와 `latest.json`을 공개해요.

공식 빌드는 시작할 때와 이후 15분마다 업데이트를 확인해 서명 검증 후 미리 받아 둬요. 연주를 마치고 **설치하고 다시 시작**을 누르면 적용돼요. 0.1.2 이하 사용자는 이 기능이 포함된 첫 버전을 Releases에서 한 번 설치해야 해요.

### 레퍼런스 리그 비교와 캐비닛 마이킹

상단 작업 메뉴의 **톤 맞추기**에서 유튜브 주소나 파일, 솔로 시작 시간을 선택해요. Rust 엔진이 현재 리그와 적용 가능한 페달·앰프 노브·캐비닛 배치 조합을 같은 DI로 연주하고, 대역별 에너지와 다이내믹을 비교해요. 추가할 페달과 바뀔 노브를 확인한 다음 **이 리그 적용**을 누르세요. 편집 메뉴의 되돌리기로 적용 전 리그로 돌아갈 수 있어요. 전체 분리 후에는 연습실의 **일렉기타 톤 맞추기**로 분리된 기타음을 바로 비교할 수 있어요.

**캐비닛 마이킹**에서 마이크를 좌우로 옮겨 중심과 가장자리를 비교하고 위아래로 거리를 바꿔요. 각도는 슬라이더로 조정해요. 현재 IR을 기준으로 위치에 따른 음색·레벨 변화를 모델링하며 **원래 IR 위치**를 누르면 기준 소리로 돌아가요.
