# RIG

브라우저에서 쓰는 기타·베이스 멀티이펙터.

- 앰프: Neural Amp Modeler(NAM) 캡처를 WebAssembly로 실시간 처리 (`neural-amp-modeler-wasm`)
- 캐비닛·리버브: 실제 장비 IR
- 페달: Web Audio로 만든 드라이브·퍼즈·모듈레이션·딜레이 등 18종
- TONE3000 연동: 로그인해서 캡처를 골라 바로 불러오기 (`VITE_T3K_KEY`에 퍼블리셔블 키)

```bash
npm install
npm run dev
```

제품 이름은 각 회사의 상표이고, 이 프로젝트는 그 회사들과 관계없어요.
