# rig-audio

Native real-time engine for RIG: devices, chain (input gain → pre → amp → cab → post → master), NAM/AIDA-X/Proteus models (via `rig-models-sys`), zero-latency IR convolution, meters, tuner, player, latency measurement.

## API

```rust
use rig_audio::{Engine, StreamConfig, ChainSpec};

let engine = Engine::new();                       // or Engine::with_factory(Arc::new(|f| rig_dsp::create(f)))
let devices = Engine::devices(None)?;             // ids, channels, rates, buffer sizes
let report = engine.set_chain(spec)?;             // loads models/IRs on this thread; works while stopped
let active = engine.start(StreamConfig { buffer_size: Some(64), ..Default::default() })?;
engine.set_param("amp", 0, 0.7)?;                 // lock-free queue to the audio thread
engine.set_bypass("verb", true)?;                 // click-free; delay/reverb ring out with trails
engine.meters();                                  // peak/rms/clip in+out, per-block CPU, xruns, drift
engine.set_tuner(true); engine.tuner();           // note, cents, Hz
engine.player_load(path)?; engine.player_play(true)?;   // re-amp (ChainInput) or Backing
engine.latency();                                 // buffer + device + bridge + dsp breakdown
engine.measure_latency(0.1)?;                     // loopback chirps; needs output wired to input
let events = engine.events();                     // Started/Stopped/DeviceLost/DeviceReturned/Restarted/Xruns/...
engine.stop();
```

`ChainSpec` is serde JSON (camelCase). Blocks have stable `id`s; a block whose id and source are unchanged keeps its state across `set_chain`.

```json
{
  "inputGainDb": 0,
  "pre":  [{ "id": "boost", "kind": "dsp", "family": "gain", "params": [6] }],
  "amp":  { "id": "amp", "kind": "model", "path": "/x/amp.nam" },
  "cab":  { "id": "cab", "kind": "ir", "path": "/x/cab.wav", "params": [80, 9000, 0, 1] },
  "post": [{ "id": "verb", "kind": "ir", "samples": { "sampleRate": 48000, "channels": [[...], [...]] }, "trails": true }],
  "masterDb": -6
}
```

Model blocks take `json` (file text) or `path`, plus `slim` and `normalize`. IR params: low cut Hz, high cut Hz, level dB, mix.

Backends: on macOS, when input and output are the same device (or there is no input), a single CoreAudio IOProc runs input and output in one callback. Otherwise cpal streams are bridged through a lock-free ring; with two devices on different clocks the bridge adds drift correction and reports its latency.

## Windows: ASIO

ASIO needs the Steinberg ASIO SDK and LLVM (bindgen):

1. Download the SDK from https://www.steinberg.net/asiosdk and unzip it.
2. `setx CPAL_ASIO_DIR C:\path\to\asiosdk` (the folder containing `common/`, `host/`).
3. Install LLVM (`winget install LLVM.LLVM` or `choco install llvm`).
4. Build with `--features asio` (`cargo build -p rig-cli --features asio`).

With the feature on, ASIO is the default host when a driver is installed; otherwise WASAPI (shared mode) is used. Pass `host: "wasapi"` in `StreamConfig` to force WASAPI.

## CLI

```
rig devices
rig fetch                                   # test models/IRs into target/rig-cache
rig run --chain crates/rig-cli/chains/amp-cab.json --buffer 64 --seconds 10
rig render --chain chain.json --in di.wav --out out.wav --tail 2
rig bench --block 64                        # realtime factor per model/IR
rig latency --buffers 32,64,128             # loopback round trip
```
