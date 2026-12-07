# Where the knob behaviour comes from

Each pedal control maps to a role (gain, tone, level, ratio, time …). This page lists the sources behind the numbers each role uses, per family or model. Where no source was found, it says so.

`scripts/roles-test.mjs` checks the claims below. It renders every control at both ends, and it measures sweep curves (gain dB, corner Hz, peak Hz, delay ms) for the pedals with published values.

Notes on sources:
- **ES** = ElectroSmash. Only the Tube Screamer page is still online. The others were read from search-engine copies of the old pages, so they could not be re-checked.
- **MFR** = manufacturer manual.

## Pot tapers (`src/audio/taper.ts`)

- Audio (A) taper: 10 % of the resistance at half rotation is the de facto standard (Premier Guitar, "The log and short of tapers"). Geofex "Pot secrets" gives 10–20 %.
- Model: y = (b^x − 1)/(b − 1), with b = (1/m − 1)² (mathscinotes "Potentiometer math"). m = 0.10 gives b = 81.
- Reverse log (C): y = 1 − A(1 − x).
- Level knobs use A taper with m = 0.18, normalised to unity at noon (about +15 dB at full). The 0.18 is a choice inside the 10–20 % range, not a measured value.

## Drive models (`src/audio/models.ts`)

| Pedal | Control | Law used | Source |
|---|---|---|---|
| TS808 | Overdrive | 1 + (51k + 500k·A)/4.7k → 21.6 to 41 dB. Clipping HPF at 720 Hz. | ES Tube Screamer analysis; Geofex "Technology of the Tube Screamer" |
| TS808 | Level | 100k audio | Geofex |
| TS808 | Tone | Low-pass sweep, 723 Hz to about 7.5 kHz. The real control is a 3.2 kHz treble shelf over a fixed 723 Hz pole; this is an approximation. | ES; Geofex |
| Klon | Gain | 1 + 422k/(17k + R), dual-gang 100k (taper not confirmed) → 13.3 to 28.2 dB on the dirty path. The clean path falls as gain rises (by ear; tiburonboy gives +10 to −30 dB for one clean path, not modelled exactly), so the whole pedal's small-signal span is not the published 15 dB and the sweep test does not check it. | Coda Effects Klon analysis; tiburonboy MNA |
| Klon | Treble | Shelf, range not confirmed (ES snippet says +18/−8 dB, unverified) | ES (copy) |
| RAT | Distortion | G = 1 + R/Z, with Z = (560 Ω + 4.7 µF) ‖ (47 Ω + 2.2 µF) and R = 100k A. Each RC branch is built as an exact first-order high-pass. LM308 GBW is about 316 kHz (gain about 30 dB at 10 kHz), modelled as a first-order pole at GBW/|G(1 kHz)|. | ES (copy); cushychicken LTspice RAT |
| RAT | Filter | First-order RC, f = 1/(2π(R + 1.5k)·3.3 nF), R = 100k A → 32 kHz down to 475 Hz | ES (copy); cushychicken |
| DS-1 | Dist | Op-amp stage 1 + 100k·A/4.7k (0 to 26.5 dB), after a fixed booster | ES (copy). The booster is 35 dB on paper. Here it is a fixed 16 dB offset, because the clipper's input scale is normalised to its knee rather than to volts. That offset is a fit, not a source. |
| DS-1 | Tone | Fixed LPF at 234 Hz and HPF at 1063 Hz, crossfaded | ES (copy) |
| Big Muff | Sustain | Linear 100k divider into stage 1 (+23.4 dB); stage 2 is +25.2 dB | ES (copy); Kit Rae |
| Big Muff | Tone | Triangle values: LPF 723 Hz and HPF 1809 Hz, linear crossfade | Coda Effects "Big Muff tonestack" |
| Big Muff | Volume | 100k linear | Kit Rae |
| Fuzz Face | Fuzz | 18 to 55 dB (Dunlop FFM1/FFM3 max gain 55 dB) | ES (copy); Dunlop FFM manuals. The curve between the ends is linear in dB; that shape is an assumption. |
| Fuzz Face | Volume | 500k audio | ES (copy) |
| BD-2, EP Booster, B7K | All | No circuit source used. Ranges are by ear. | none |

## Other legacy models

| Pedal | Value | Source |
|---|---|---|
| Dyna Comp | Attack 5 ms, release 1 s; sensitivity is a 500k linear pot | Dunlop M102 manual; Aion Aurora documentation |
| Cry Baby GCB95 | Heel about 400 Hz (350–450), toe 2.2 kHz (1.5–2.5 kHz), peak about +19 dB | Dunlop GCB95 manual |
| CE-2 | Rate up to about 3.5 Hz | ES (copy) |
| Phase 90 | Speed 0.08–7 Hz. Phase 95 lists 0.125–10 Hz. The speed pot is 500k C. | Dunlop M290 manual; Aion Zenith documentation. The Phase 90's own range: no source. |
| DD-3 | 12.5–800 ms across S/M/L modes | BOSS DD-3 manual |
| Carbon Copy | 20–600 ms; modulation 0.2–2.2 Hz (fixed here at 0.9 Hz) | MXR M169 manual |
| TR-2, M117R | No published numbers | none |

## Families (`src/audio/families.ts`)

- **Compressor**
  - Ratio: 4/8/12/20 steps or a 4–20:1 knob on FET/1176-style units. Attack 20–800 µs and release 50 ms–1.1 s, both faster clockwise. Source: UA 1176LN manual.
  - Origin Cali76 controls follow its manuals:
    - ATT/REL combined: attack 1.6–5.1 ms, release 880–73 ms, slower attack clockwise.
    - Sidechain HPF 0–400 Hz, built as a crossover so the lows skip compression.
    - DRY: unity near 2 o'clock, +9 dB at full.
    - Source: Origin Effects Cali76 Bass Compressor V3 and Cali76 Compact Bass manuals.
  - Plain sustain/threshold ranges (−50 to −10 dB): no source.
- **Origin BassRig '64**
  - LF trim: ±12 dB shelf near 75 Hz.
  - HF trim: ±15 dB shelf above 10 kHz.
  - Horn Cut: 2 kHz or 4 kHz low-pass.
  - Source: Origin Effects BassRig '64 Black Panel manual v3. The trim ranges are read off its plot on p.16.
  - BLK switch: the manual says Tweed adds mids and gain. The −4 dB at 500 Hz used for the black-panel stack is a guess, with no source.
- **SansAmp / Darkglass EQ centres**: ±12 dB; bass 40/80 Hz, mid 500/1000 Hz (Tech21 BDDI manual). B7K and Alpha·Omega centres are from the Darkglass manuals.
- **Drive family (pedals without a legacy model)**
  - Gain is linear in amplitude between voicing.gainMin/gainMax through an A taper (the usual op-amp feedback pot).
  - The per-pedal min/max values in the catalog are estimates; most have no source.
- **Generic roles around a capture or core** (`src/audio/around.ts`)
  - Bass/treble shelves are ±12 dB, mid peaks ±10 dB, and character/tone knobs are a ±5–8 dB tilt.
  - Echo is 40–900 ms. Modulation runs 0.1–8 Hz.
  - Unknown knobs get a gentle tilt EQ so they still do something audible. None of these numbers come from a source.
  - Switch positions use their printed text ("Hz", "BRIGHT", "FAT", "SCOOP" …). Where the text means nothing to the parser, each position falls back to a fixed EQ/gain step (`indexEffect`). That fallback has no source.
- **Several captures of one pedal at different settings**
  - The knob crossfades (equal power, level-matched) between the two nearest captures.
  - Outside the captured range, the generic roles add the difference.
  - Conditioned captures (NAM/AIDA-X with parameter inputs) receive the knob value directly.

## Wet and dry stay sample-aligned

- Browsers delay the signal inside some nodes:
  - WaveShaper oversampling: 2x = 128 samples, 4x = 192 samples in Chrome.
  - DynamicsCompressor: 6 ms of look-ahead.
- A real pedal has no such delay. So every clean, dry or blend path that runs beside one of these nodes is delayed by the same amount (`src/audio/latency.ts`), measured once at start-up in the running browser.
- Without this, mixing clean and driven signal would comb-filter.
- `scripts/roles-test.mjs` checks for this in two ways:
  - It renders an impulse through every non-time pedal and fails if a second path arrives more than 1 ms later.
  - It cross-correlates every blend/mix/dry/section control at its two ends. Fuzz pedals are left out of this check, because heavy clipping decorrelates the signal; the impulse check covers them.
