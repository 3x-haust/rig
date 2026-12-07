# RIG

브라우저에서 쓰는 기타·베이스 멀티이펙터. https://rig.3xhaust.dev

- 소리 엔진: [rig-engine](https://github.com/3x-haust/rig-engine) — NAM(.nam) · AIDA-X(.json) · Proteus(.json)를 WebAssembly AudioWorklet 하나로 실시간 처리
- 페달: [rig-library](https://github.com/3x-haust/rig-library)의 실제 사진 526개. 노브·스위치·풋스위치를 사진 위에서 바로 조작 (182개), 실제 캡처가 있는 페달은 캡처로, 없으면 회로 계열(DSP)로 소리를 내요
- 앰프·캐비닛·리버브: 라이브러리의 NAM · AIDA-X · Proteus 앰프와 IR, TONE3000, 내 파일(끌어 놓기)
- TONE3000 연동: `VITE_T3K_KEY`에 퍼블리셔블 키

```bash
npm install
npm run dev
```

라이브러리 목록 갱신: `RIG_LIBRARY=../rig-library node scripts/sync-catalog.mjs` (없으면 jsDelivr에서 받아요). 그 뒤 페달 소리 크기 보정을 다시 맞춰요(`npm run dev` 켠 채로 `PLAYWRIGHT=<playwright 경로> CHROMIUM=<크롬 경로> node scripts/calibrate.mjs` → `src/data/calibration.json`. 기본 설정에서 드라이브 +4 dB, 나머지 거의 0 dB).

제품 이름은 각 회사의 상표이고, 이 프로젝트는 그 회사들과 관계없어요.
