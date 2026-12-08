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
