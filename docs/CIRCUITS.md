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

## Synths, pitch pedals and multi-effects (`crates/rig-dsp/src/pedal/models.rs`)

These pedals map every control by hand (`MODELS` / `MULTI` in `src/engine/roles.ts`). The functions they use come from the manuals below. Where a manual gives no number (most Hz and second ranges), the range is a guess and is marked "no source".

- **Synth family** (`fam/synth.rs`): a zero-latency tracker in the style of analog guitar synths. A comparator with hysteresis makes the square wave. Flip-flops divide it into the sub octaves, and a full-wave rectifier gives the octave up. Period-tracked oscillators, a resonant state-variable filter, and an envelope- or trigger-driven sweep complete it. Monophonic, like the units it stands for.
- **BOSS SY-1** (owner's manual SY-1_eng02_W; Roland "SY-1 sound list")
  - TYPE: LEAD1, LEAD2, PAD, BASS, STR, ORGN, BELL, SFX1, SFX2, SEQ1, SEQ2, each with VARIATION 1–11.
  - TONE/RATE and DEPTH act on the selected sound. TONE/RATE is the tempo on SEQ and the rate on moving SFX. On variation 11, DEPTH is the pitch.
  - DIRECT is the dry level and EFFECT the synth level.
  - The per-sound waves and intervals are an approximation of the sound list's names (saw, square, sync, PWM, 5th/octave leads, synth brass, rotary organ, arpeggios). The dial order of TYPE is not in the catalog. It is assumed to run the same way as VARIATION (LEAD1 at the default position).
- **EHX Micro Synth** (EHX manual)
  - GUITAR, SUB OCTAVE, OCTAVE and SQUARE WAVE all go through one resonant filter.
  - The filter sweeps from START FREQ to STOP FREQ at RATE whenever the input crosses TRIGGER. If START = STOP there is no sweep.
  - ATTACK DELAY fades the voices in. RESONANCE is the filter Q.
  - Sweep Hz and time ranges: no source.
- **EarthQuaker Bit Commander** (EQD manual R2)
  - BASE is the squared-up input. SUB is −2 octaves, DOWN is −1 octave, UP is the transformer-style octave up.
  - FILTER is a low-pass, LEVEL is the master.
- **EarthQuaker Data Corrupter** (EQD manual R4)
  - The PLL master oscillator follows ROOT (−2/−1/unison).
  - The 8 intervals are taken as the PLL multipliers ×1…×8, which span 3 octaves as the manual says. The manual does not list them.
  - The subharmonic divides by 2…9, either the squared input (ROOT unison) or the oscillator.
  - MOD Glide = portamento (RATE = speed), MOD Vibrato = pitch wobble. Rate ranges: no source.
- **Source Audio C4** (C4 user guide)
  - The toggle picks one of three presets. CONTROL 1/2 are each preset's two main parameters, and MIX/INPUT are as printed.
  - The factory preset contents are not published (Neuro editor only). The three presets here are a bass synth, an envelope-filtered octave fuzz and a detuned lead: no source.
- **EHX Superego** (EHX manual), on the new **freeze family** (`fam/freeze.rs`)
  - Each note's sustain is captured 50 ms after the attack and looped with two crossfaded heads.
  - SPEED/LAYER is the fade time in MOMENTARY, how much older layers stay in LATCH, and how long a note holds in AUTO (fully clockwise = until the next note).
  - GLISS crossfades from one frozen sound to the next. The real unit glides the pitch.
  - With RIG's bypass switch "on" standing in for the held footswitch, MOMENTARY holds the last note.
- **EHX B9** (EHX manual)
  - The 9 presets are built as octave-voice "drawbar" sets: Fat & Full −1/+1 oct, Gospel upper, Bottom End lower, Octaves fundamental + octave, and so on.
  - CLICK is the key click on presets 1–5, the higher harmonics on 6, the tremolo depth on 7 (Cathedral), the vibrato depth on 8 (Continental) and the bell on 9.
  - MOD is the chorus/tremolo/vibrato speed, off fully counter-clockwise.
  - Drawbar levels are a guess.
- **BOSS PS-6** (owner's manual)
  - HARMONY minor/Major is diatonic in KEY, with the 11 SHIFT settings of the manual (−1 oct … 3rd & −4th).
  - PITCH SHIFTER: −24 … +24, plus +7&−5 and +12&−5. DETUNE: ±5–20 cents and the pairs.
  - S-BEND: BALANCE is the rise time and KEY the fall time (taken as the grain length here). The bend amounts follow the manual, with +3/+4 oct clamped to +2.
  - Rise and fall time ranges: no source.
- **EHX Pitch Fork** (EHX manual): SHIFT D, m2 … 3 oct; up, down or DUAL; BLEND dry → wet. LATCH only changes the footswitch behaviour, so it is inert.
- **EarthQuaker Rainbow Machine** (EQD manual R3)
  - PITCH runs from a 4th down to a 3rd up, unison at noon.
  - SECONDARY is an octave below (CCW) or above (CW) the primary, off at noon.
  - TRACKING is the grain length (clockwise = tight), TONE a wet low-pass.
  - MAGIC is regeneration, active only with the MAGIC switch on.
- **DigiTech Ricochet** (manual): PITCH 2nd, 4th, 5th, 7th, oct, 2 oct, oct + dry. RANGE is up or down. BALLISTICS is the glide into the interval (no source for times).
- **DigiTech Whammy DT** (manual): the 21 Whammy modes are swept by POSITION. DROP TUNE (when on) shifts by PITCH −1…−7, oct, and +DRY settings.
- **Eventide PitchFactor** (Sound On Sound review)
  - PITCH A and B are ±2 octaves. MIX and PITCH MIX are as printed.
  - DELAY A/B and XNOB (feedback) go to an echo, YNOB is the tone.
  - DEPTH/SPEED wobble the pitch.
  - The per-algorithm meaning of X/Y varies on the unit. This is the Diatonic/H910 reading.
- **EHX POG2** (EHX manual)
  - DRY, −2, −1, +1, +2 sliders. ATTACK swells the octave voices.
  - LP FILTER with Q (two levels here, four on the unit). DETUNE adds depth and rate on the upper voices.
  - DRY FX sends the dry through the attack.
- **Octave family additions** (`fam/octave.rs`)
  - The grain locks to a whole number of played periods. This removes most of the splice beating of a fixed 60 ms grain.
  - Diatonic harmony comes from the tracked note, with an optional second diatonic voice.
  - Also added: bend after each note, swell, voice resonance, regeneration, key click and a wet low-pass.
  - The latency a fully wet voice adds is reported with `Block::latency()`.
- **Multi-effects** (`MULTI` in roles.ts, `multi_family` in map.rs)
  - The type selector picks the matching family, built from the same knobs: Strymon Mobius (manual rev F), Line 6 MM4 (manual), Wampler Terraform (2023 manual), UA Astra (UAFX control map) and Eventide ModFactor (manual; the TYPE encoder's 10 types come from its LEDs).
  - Rotary uses the chorus family, Destroyer the new **lofi family** (sample-and-hold decimation 750 Hz–48 kHz, 4–24 bits, as the Mobius manual lists), and Quadrature/Ring Mod the new **ringmod family**.
  - Autoswell is an attack swell. Envelope filters, Q-Wah and Formant use the envelope wah.
  - Source Audio Mercury is a flanger (Classic / Thru-Zero / Shadow, per its guide).
- **Freeze footswitches** on otherwise generic pedals (Chase Bliss Onward, Lossy) freeze the sound with the freeze family.

## Amps (`ampRole` in roles.ts, `AroundPlan` in map.rs)

- SPEED / INTENSITY (Fender "vibrato", Vox tremolo) is a tremolo of 4.3–8 Hz. That is the range Valve Wizard gives for Fender's tremolo oscillator ("Tremolo", valvewizard.co.uk). Vox: no Hz source.
- The Roland JC SPEED/DEPTH act on the vibrato only (JC-120 manual: "neither the speed nor depth of the Chorus effect can be changed"). For the JC, the generic modulation section keeps them.
- REVERB is a spring tank after the amp capture. Vox REVERB TONE is its tone.
- VOX TONE CUT is in the power amp and cuts treble clockwise (AC30CC manual).
- DEPTH / RESONANCE / THUMP is a low shelf (power-amp damping). PAD is −10 dB on the input.
- Preamp VOLUME is the gain stage on amps without a GAIN knob for that channel, and the level otherwise.
- A channel switch makes only the selected channel's knobs (`_2`, `_3` suffixes) count. The others stay at their defaults, as on the amp.

- Amps with one button per channel (Diezel, ENGL Savage/Powerball): the last pressed button picks the channel, and each channel's knobs (`_2`, `_3`, `_4`) count only while it is picked. An unsuffixed knob set among channel 2's knobs (Bassman 800 MID FREQ) belongs to channel 2. `<x>_<a>_<b>` switches (Savage MID LEAN/BOLD) pick between the `<x>_<a>` and `<x>_<b>` knobs.
- CONTOUR switches are a mid scoop (−8 dB per switch, GK 800RB and ENGL manuals: "mid scoop"); a CONTOUR knob scoops up to −12 dB.
- A second BRIGHT switch (Fender normal/vibrato channels, JC-120) adds its own +6 dB; on three-position bright switches each step adds half of that.
- Darkglass 900 EQ bands at 250 Hz, 500 Hz, 1.5 kHz and 3 kHz are the low-mid, mid, high-mid and presence peaks at those frequencies (front-panel legends).
- MUTE/PLAY switches mute on the position labelled MUTE (Mesa Subway D-800).
- SOLO level knobs (King Kong, Lone Star) act only while the solo footswitch is down. That footswitch is not on the panel, so the knob is shown as non-interactive.
- On captures, the control the capture is conditioned on drives the capture alone; another control sharing its role (Bassman MASTER beside VOLUME) still acts on the sound around it.

## Dual engines, order and divisions (`DUAL` in roles.ts, `DualMap` and `Dual` in map.rs / chain.rs)

- Pedals with two engines run B as a second pedal of its own family, built from B's knobs. A and B each have a footswitch. The ORDER/ROUTING switch runs A→B, B→A or both in parallel (averaged, so the dry signal stays at unity).
  - Chase Bliss Dark World: Dark and World reverbs share the knobs; ROUTING is PARA / D▸W / W▸D (manual).
  - Chase Bliss MOOD: the loop channel is the freeze family (ENV, TAPE or STRETCH capture). ROUTING IN feeds it the dry input; LOOP and LOOP+IN feed it the wet channel (manual).
  - Strymon Flint: tremolo, then reverb (DECAY, COLOR, MIX). The reverb switch '60s / '70s / '80s is spring / plate / hall (Flint manual).
  - Keeley Super Mod Workstation (channel 2 knobs), UA Max (second compressor type), UA Del-Verb (delay → reverb, REVERB knob is its level), Source Audio Collider (delay → reverb).
  - Keeley Monterey and Dark Side: fuzz and a modulation engine (rotary/vibe/wah; flange-rotary/delay/phase-vibe) in either order. Keeley Aria: compressor and overdrive in either order.
  - Xotic AC+ / BB+, JHS Double Barrel: the `_2` channel is a second drive in either order. Tech 21 FlyRig 5: the Plexi section (DRIVE, TONE, LEVEL, BOOST) runs before the Blonde.
  - Analogman ARDX20: the A/B footswitch picks between the two delay settings. EarthQuaker Disaster Transport SR: Delay A and Delay B footswitches, A into B. Mooer Ocean Machine: delay A, delay B and reverb, each with its footswitch.
  - Wampler Dual Fusion: ROUTING 2→1 / Separate / 1→2 (manual); Separate runs both channels side by side. Source Audio Ventris: ROUTING A / A+B / B picks engine A, both in series, or B; B is a copy of A (the unit stores B's settings).
  - Unsourced: on BOSS DD-500, Strymon BigSky and Keeley Halo, B has no knobs of its own on the panel (the unit stores them). B is a copy of A; a copied delay sits at a dotted eighth against A's quarter, the classic dual-delay setting.
- A drive's ORDER switch between the boost and the drive moves the boost after the drive ("OD→BOOST", Fulltone FD-3; Kilt's ORDER toggle).
- Tap divisions read the switch legend: "1/8", "dotted 1/8", "1/4T", ♩ ♪ ♬ (quarter, eighth, sixteenth; Source Audio), "1 (3)" (Warped Vinyl: one LFO cycle per 1, 2 or 4 taps). Unlabelled switches: two positions are quarter / dotted eighth (Wampler Tape '89), three are quarter / eighth / sixteenth (unsourced for Thermae). Modulation rates divide by the same note value.
- TYPE/MODE encoders without a labelled scale step through the types their LEDs name (BigSky, Collider, Nemesis, Ventris, Cathedral). Delay types named analog, tape, oil can or DMM switch the analog or tape repeat path.

## Pedal-specific controls

- Strymon Volante: playback buttons 1–4 pick the heads, at 1/4…4/4 of the echo time. The latest head with feedback on sets the repeat period (with none, the latest playing head). SPEED half/normal/double doubles, keeps or halves the time (Volante manual).
- Chase Bliss Generation Loss MKII: DRY is none / small / unity (manual). VOLUME is the output level. MODEL moves from brighter, steadier decks to darker, wobblier ones (unsourced stand-in for the manual's list of machines).
- Chase Bliss Warped Vinyl MKII: MIX blends dry and vibrato (manual: "full clockwise is pure vibrato"). DIVISION divides the tapped tempo. SHAPE picks the LFO wave.
- Eventide TimeFactor REPEAT and similar footswitches hold the repeats (infinite feedback).
- Strymon Orbit: MIX is the flanger mix. The FEEDBACK switch's negative positions invert the regeneration (manual).
- Drive voicing switches add their gain and clipping to the drive core itself, relative to the default position. Clipping switches with unlabelled positions trade headroom: the hard position clips 4 dB sooner, at a 3 dB lower output. Switches with legends RIG cannot read (BRIL/NORM/VIB, BOOST/DRIVE/FUZZ without a level change) fall back to one voicing per position.
- Noise gates: DECAY/RELEASE is the gate's release, and runs without the generic compressor (main's noise fix). A GATE switch beside a THRESHOLD knob turns the gate on and off. A GATE knob without a threshold (Z.Vex Fuzz Factory) sets the threshold.
- EHX Micro Synth TRIGGER sets the re-trigger threshold of the filter sweep, from 0 dB (never) to −66 dB.

## Wet and dry stay sample-aligned

- Browsers delay the signal inside some nodes:
  - WaveShaper oversampling: 2x = 128 samples, 4x = 192 samples in Chrome.
  - DynamicsCompressor: 6 ms of look-ahead.
- A real pedal has no such delay. So every clean, dry or blend path that runs beside one of these nodes is delayed by the same amount (`src/audio/latency.ts`), measured once at start-up in the running browser.
- Without this, mixing clean and driven signal would comb-filter.
- `scripts/roles-test.mjs` checks for this in two ways:
  - It renders an impulse through every non-time pedal and fails if a second path arrives more than 1 ms later.
  - It cross-correlates every blend/mix/dry/section control at its two ends. Fuzz pedals are left out of this check, because heavy clipping decorrelates the signal; the impulse check covers them.
