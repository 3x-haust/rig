# Photo control audit

Every control of every pedal and amp with photo controls, rendered natively through the chain the app builds (`scripts/audit-specs.mjs` → `rig audit`, `scripts/audit-report.mjs` writes this page).

- Input: 2 s of plucked notes and chords, a 0.75 s log sine sweep (40 Hz–12 kHz), then 1.25 s of one quiet note dying away (from −24 dB, so gates and envelope controls have something to act on, and tails show); 48 kHz. The "before" run had silence there instead.
- Each control is swept min → max (5 points, or every position of a switch/selector) with the others at their defaults.
- A control is **live** when two of its positions differ by at least −20 dB (residual relative to the louder render; a 1 dB level change gives about −19 dB), measured separately over the notes, the sweep and the quiet note and taking the largest. −20 to −40 dB is **near-dead**, below is **dead**. The "before" run measured the whole signal at once; the line "after, whole-signal measure" applies that older measure to the new run so the two can be compared.
- Controls that only matter with another control moved (a mid frequency with the mid at noon, a channel-2 knob on channel 1) are retried with each other control at its ends; those count as live and are marked "with …".
- **Inert** controls do nothing to the sound on the real unit either (power, standby, presets, tuner display, MIDI). The app shows them as fixed.
- The sound path is the one the app uses: the pedal's circuit family, or its capture with the remaining controls around it; amps use their (or the nearest) capture.

## Totals

- Before: 2800/3820 live (73.3 %), 22 near-dead, 998 dead; 302 inert by design
- After: 3639/3820 live (95.3 %), 10 near-dead, 171 dead; 302 inert by design
- After, whole-signal measure: 3600/3820 live (94.2 %), 42 near-dead, 178 dead; 302 inert by design
- Live only together with another control: 166

## Dead or near-dead now

### amp (60)

- amp: level not applied around the capture (13): amp:boss-katana-50-gen-3 POWER CONTROL (dead, -200 dB); amp:boss-katana-artist-gen-3 POWER CONTROL (dead, -200 dB); amp:ceriatone-king-kong MASTER (dead, -200 dB); amp:diezel-hagen MAS2 (dead, -200 dB); amp:engl-powerball-ii CRUNCH VOL-2 (dead, -200 dB); amp:engl-powerball-ii MASTER B (dead, -200 dB); amp:engl-savage-120-mkii MASTER A/B (dead, -200 dB); amp:engl-savage-120-mkii MASTER B (dead, -200 dB); amp:fender-bassman-800 MASTER (dead, -200 dB); amp:fender-super-bassman MASTER (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 POWER MODE (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 POWER MODE 2 (dead, -200 dB); amp:roland-blues-cube-hot POWER CONTROL (dead, -200 dB)
- amp: character not applied around the capture (9): amp:boss-katana-50-gen-3 BOOSTER MOD (dead, -200 dB); amp:boss-katana-artist-gen-3 BOOSTER MOD (dead, -200 dB); amp:ceriatone-king-kong ERA (dead, -200 dB); amp:ceriatone-king-kong SOLO (dead, -200 dB); amp:darkglass-microtubes-900-v2 250 HZ (dead, -200 dB); amp:darkglass-microtubes-900-v2 500 HZ (dead, -200 dB); amp:darkglass-microtubes-900-v2 1.5 KHZ (dead, -200 dB); amp:darkglass-microtubes-900-v2 3 KHZ (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 SOLO (dead, -200 dB)
- amp: bass not applied around the capture (8): amp:boss-katana-artist-gen-3 CONTOUR (dead, -200 dB); amp:ceriatone-king-kong BASS (dead, -200 dB); amp:diezel-hagen BASS (dead, -200 dB); amp:engl-e530 CONTOUR (dead, -200 dB); amp:engl-powerball-ii BASS (dead, -200 dB); amp:engl-savage-120-mkii CONTOUR (dead, -200 dB); amp:engl-savage-120-mkii CONTOUR (dead, -200 dB); amp:gallien-krueger-legacy-800 CONTOUR (dead, -200 dB)
- amp: gain not applied around the capture (7): amp:ashdown-abm-600-evo-iv VALVE DRIVE (dead, -200 dB); amp:ceriatone-king-kong GAIN 2 (dead, -200 dB); amp:engl-powerball-ii CRUNCH GAIN-2 (dead, -200 dB); amp:engl-savage-120-mkii GAIN LO/HI (dead, -200 dB); amp:gallien-krueger-legacy-800 OVER DRIVE (dead, -200 dB); amp:marshall-jvm410h CRUNCH MODE (dead, -200 dB); amp:two-rock-classic-reverb-signature GAIN STRUCTURE (dead, -200 dB)
- amp: bright not applied around the capture (7): amp:ceriatone-king-kong BRIGHT 2 (dead, -200 dB); amp:ceriatone-king-kong BRIGHT 1 (dead, -200 dB); amp:diezel-vh4-amp BRIGHT (dead, -200 dB); amp:fender-64-vibroverb BRIGHT (dead, -200 dB); amp:fender-65-super-reverb BRIGHT (dead, -200 dB); amp:fender-65-twin-reverb BRIGHT (dead, -200 dB); amp:roland-jc-120 BRI (dead, -200 dB)
- amp: treble not applied around the capture (4): amp:ceriatone-king-kong TREBLE (dead, -200 dB); amp:diezel-hagen TREBLE (dead, -200 dB); amp:engl-powerball-ii TREBLE-CRUNCH (dead, -200 dB); amp:engl-savage-120-mkii PRES. A/B (dead, -200 dB)
- amp: mid not applied around the capture (3): amp:ceriatone-king-kong MIDDLE (dead, -200 dB); amp:diezel-herbert-amp MIDCUT (dead, -200 dB); amp:engl-powerball-ii MIDDLE (dead, -200 dB)
- amp: resonance not applied around the capture (3): amp:engl-powerball-ii BOTTOM (dead, -200 dB); amp:engl-powerball-ii LEAD (3) BOTTOM (dead, -200 dB); amp:engl-powerball-ii LEAD (4) BOTTOM (dead, -200 dB)
- amp: mid_freq not applied around the capture (2): amp:fender-bassman-800 FREQ (dead, -200 dB); amp:fender-super-bassman FREQ (dead, -200 dB)
- amp: presence not applied around the capture (1): amp:engl-savage-120-mkii PRESENCE B (dead, -200 dB)
- amp: mode not applied around the capture (1): amp:fender-champion-40 FX SELECT (dead, -200 dB)
- amp: boost_on not applied around the capture (1): amp:peavey-invective-120 ENABLE (dead, -200 dB)
- amp: gate not applied around the capture (1): amp:peavey-invective-120 ENABLE (dead, -200 dB)

### bass-preamp (5)

- positions do nothing (bite) (2): darkglass-alpha-omega BITE (near-dead, -22.5 dB); tech21-vtbassdi BITE (near-dead, -21.8 dB)
- positions do nothing (mid) (2): darkglass-microtubes-b7k-ultra LO MIDS (dead, -200 dB); darkglass-vintage-ultra LO MIDS (dead, -200 dB)
- positions do nothing (gate) (1): mxr-m80 GATE (dead, -200 dB)

### chorus (2)

- positions do nothing (stage2_on) (1): keeley-super-mod-workstation MOD 2 (dead, -200 dB)
- positions do nothing (subdiv) (1): walrus-julianna DIV (dead, -200 dB)

### compressor (5)

- positions do nothing (order) (1): keeley-aria FX ORDER (dead, -200 dB)
- positions do nothing (amount) (1): keeley-aria DRIVE RANGE (dead, -200 dB)
- role clip not used by the family (1): keeley-compressor-4-knob CLIPPING (dead, -200 dB)
- positions do nothing (boost) (1): strymon-compadre BOOST (dead, -200 dB)
- positions do nothing (stage2_on) (1): ua-max COMP 2 (dead, -200 dB)

### delay-analog (1)

- role echo_time not used by the family (1): analogman-ardx20 TIME (dead, -200 dB)

### delay-digital (22)

- positions do nothing (time) (6): earthquaker-disaster-transport-sr DELAY A (dead, -200 dB); earthquaker-disaster-transport-sr DELAY B (dead, -200 dB); mooer-ocean-machine DELAYB (dead, -200 dB); mooer-ocean-machine DELAYA (dead, -200 dB); mooer-ocean-machine DELAYB (dead, -200 dB); mooer-ocean-machine DELAYA (dead, -200 dB)
- positions do nothing (feedback) (5): eventide-timefactor REPEAT (dead, -200 dB); strymon-volante FEEDBACK 1 (dead, -200 dB); strymon-volante FEEDBACK 2 (dead, -200 dB); strymon-volante FEEDBACK 3 (dead, -200 dB); strymon-volante FEEDBACK 4 (dead, -200 dB)
- positions do nothing (subdiv) (3): chasebliss-thermae (TAP) (dead, -200 dB); source-audio-collider SUBDIVISION (dead, -200 dB); source-audio-nemesis SUBDIVISION (dead, -200 dB)
- role type not used by the family (2): source-audio-collider TYPE (dead, -200 dB); source-audio-nemesis TYPE (dead, -200 dB)
- positions do nothing (stage2_on) (1): boss-dd500 B (dead, -200 dB)
- role rate not used by the family (1): danelectro-back-talk SPEED (dead, -200 dB)
- positions do nothing (decay) (1): mooer-ocean-machine REVERB (dead, -200 dB)
- role voice not used by the family (1): mxr-joshua VOICE (dead, -200 dB)
- positions do nothing (amb_on) (1): source-audio-collider REVERB (dead, -200 dB)
- positions do nothing (rate) (1): strymon-volante SPEED (dead, -200 dB)

### delay-tape (5)

- role mix not used by the family (1): chasebliss-generation-loss-mk2 VOLUME (RAMP) (dead, -200 dB)
- role voice not used by the family (1): chasebliss-generation-loss-mk2 MODEL (dead, -200 dB)
- positions do nothing (dry) (1): chasebliss-generation-loss-mk2 DRY (dead, -200 dB)
- positions do nothing (stage2_on) (1): keeley-halo B (dead, -200 dB)
- positions do nothing (subdiv) (1): wampler-tapeecho SUB DIVISIONS (dead, -200 dB)

### distortion-hard (6)

- positions do nothing (boost) (2): fender-mtgla-tube BOOST (dead, -200 dB); wampler-triplewreck BOOST (dead, -200 dB)
- role mode not used by the family (1): boss-ds2 TURBO (dead, -200 dB)
- positions do nothing (gain_range) (1): jhs-3-series-dist GAIN (dead, -200 dB)
- positions do nothing (gain) (1): wampler-ratsbane GAIN (dead, -200 dB)
- positions do nothing (voice) (1): wampler-triplewreck VOICING (dead, -200 dB)

### flanger (2)

- positions do nothing (feedback) (1): strymon-orbit FEEDBACK (dead, -200 dB)
- role mix not used by the family (1): strymon-orbit MIX (dead, -200 dB)

### fuzz-germanium (5)

- positions do nothing (order) (2): jhs-kilt-v1 ORDER (dead, -200 dB); keeley-monterey ORDER (dead, -200 dB)
- role gate not used by the family (2): zvex-fuzzfactory GATE (near-dead, -28.6 dB); zvex-fuzzfactory-vexter GATE (near-dead, -28.6 dB)
- positions do nothing (mode) (1): behringer-sf300 MODE (dead, -200 dB)

### fuzz-muff (3)

- positions do nothing (tone) (1): ehx-big-muff-pi-tone-wicker TONE (dead, -200 dB)
- positions do nothing (gain) (1): ehx-germanium-big-muff-pi OVERDRIVE (dead, -200 dB)
- positions do nothing (order) (1): keeley-dark-side ORDER (dead, -200 dB)

### multi (1)

- role mode not used by the family (1): ua-astra MODE (dead, -200 dB)

### noise-gate (2)

- role release not used by the family (2): behringer-nr300 DECAY (dead, -200 dB); boss-ns2 DECAY (near-dead, -33.1 dB)

### overdrive-amp (23)

- positions do nothing (boost) (4): wampler-plexideluxe BOOST (dead, -200 dB); wampler-sovereign BOOST (dead, -200 dB); zvex-boxofrock BOOST (dead, -200 dB); zvex-boxofrock-vexter BOOST (dead, -200 dB)
- positions do nothing (voice) (3): chasebliss-brothers VOICE (dead, -200 dB); chasebliss-brothers VOICE 2 (dead, -200 dB); strymon-sunset B (dead, -200 dB)
- positions do nothing (gain) (3): jhs-superbolt-v2 GAIN (dead, -200 dB); strymon-riverside GAIN (dead, -200 dB); tech21-sansamp-classic 3 (dead, -200 dB)
- capture: not wired to the capture or around it (3): origin-revivaldrive MID FREQ (dead, -200 dB); origin-revivaldrive BRIGHT-CAP (dead, -200 dB); ua-ruby CHANNEL (dead, -200 dB)
- role mid_freq not used by the family (1): ampeg-sgt-di MID / FREQ (dead, -200 dB)
- positions do nothing (bass_boost) (1): ampeg-sgt-di ULTRA LO (dead, -200 dB)
- positions do nothing (bright) (1): ampeg-sgt-di ULTRA HI (dead, -200 dB)
- role mode not used by the family (1): boss-bc2 SOUND (dead, -200 dB)
- positions do nothing (tone) (1): ehx-hot-tubes TONE (dead, -200 dB)
- positions do nothing (mid_boost) (1): tech21-sansamp-classic 2 (dead, -200 dB)
- positions do nothing (treble) (1): tech21-sansamp-classic 5 (dead, -200 dB)
- positions do nothing (mode) (1): wampler-euphoria MODE (dead, -200 dB)
- positions do nothing (order) (1): xotic-bbplus ORDER (dead, -200 dB)
- positions do nothing (amount) (1): xotic-bbplus COMP (dead, -200 dB)

### overdrive-soft (3)

- positions do nothing (gain) (2): jhs-3-series-overdrive GAIN (dead, -200 dB); jhs-3-series-screamer +/- (dead, -200 dB)
- positions do nothing (clip) (1): wampler-belle CLIPPING (near-dead, -30.7 dB)

### overdrive-transparent (13)

- positions do nothing (order) (3): fulltone-full-drive-fd-3 ORDER (dead, -200 dB); jhs-double-barrel-v4 ORDER (dead, -200 dB); xotic-acplus ORDER (dead, -200 dB)
- positions do nothing (gain) (3): jhs-double-barrel-v4 GAIN 2 (dead, -200 dB); jhs-double-barrel-v4 GAIN (dead, -200 dB); jhs-morning-glory-v4 GAIN (dead, -200 dB)
- positions do nothing (clip) (2): fulltone-full-drive-v2 CLIPPING (near-dead, -31.5 dB); keeley-oxblood CLIPPING (near-dead, -28.6 dB)
- positions do nothing (mode) (2): jhs-notaklon -/+ (dead, -200 dB); wampler-tumnus-deluxe MODE (dead, -200 dB)
- positions do nothing (boost) (1): fulltone-full-drive-fd-3 BOOST (dead, -200 dB)
- positions do nothing (amount) (1): xotic-acplus COMP (near-dead, -33.8 dB)
- positions do nothing (boost_on) (1): xotic-acplus BOOST (dead, -200 dB)

### reverb (5)

- positions do nothing (stage2_on) (2): chasebliss-dark-world W (dead, -200 dB); strymon-bigsky-mx B (dead, -200 dB)
- role type not used by the family (2): source-audio-ventris TYPE (dead, -200 dB); strymon-bigsky-mx TYPE (dead, -200 dB)
- role mode not used by the family (1): ehx-cathedral MODE (dead, -200 dB)

### synth (1)

- role trigger not used by the family (1): ehx-micro-synth TRIGGER (near-dead, -32.8 dB)

### thru (8)

- no DSP family (sound passes through) (8): chasebliss-mood BYPASS 2 (dead, -200 dB); chasebliss-mood-mk2 BYPASS 2 (dead, -200 dB); line6-helix BYPASS 2 (dead, -200 dB); line6-helix-lt BYPASS 2 (dead, -200 dB); tech21-flyrig-5 BOOST (dead, -200 dB); tech21-flyrig-5 PLEXI (dead, -200 dB); ua-del-verb DELAY (dead, -200 dB); ua-del-verb REVERB | TAP (dead, -200 dB)

### tremolo (2)

- positions do nothing (decay) (1): strymon-flint-v2 REVERB (dead, -200 dB)
- positions do nothing (stage2_on) (1): strymon-flint-v2 BYPASS 2 (dead, -200 dB)

### vibe (5)

- role mix not used by the family (1): chasebliss-warped-vinyl-mk2 MIX (dead, -200 dB)
- positions do nothing (subdiv) (1): chasebliss-warped-vinyl-mk2 DIVISION (dead, -200 dB)
- positions do nothing (shape) (1): chasebliss-warped-vinyl-mk2 SHAPE 2 (dead, -200 dB)
- positions do nothing (rate) (1): strymon-lex SPEED TOGGLE (dead, -200 dB)
- positions do nothing (mode) (1): tcelectronic-shaker MODE (dead, -200 dB)

### wah (2)

- role mode not used by the family (1): line6-fm4 MODE (dead, -200 dB)
- role sens not used by the family (1): vox-bigbadwah DRIVE (dead, -200 dB)

## Inert by design

- preset or bank selection on the unit (92): amp:darkglass-exponent-500 PRESET; amp:marshall-jvm410h FOOTSWITCH MIDI PROGRAM; analogman-ardx20 A/B; analogman-bi-chorus A·B; chasebliss-brothers PRESET; digitech-jamman-stereo SELECT; earthquaker-astral-destiny PRESET; earthquaker-swiss-things A/B; ehx-pog2 HOLD TO SAVE PRESETS; ehx-pog2 PRESET; eventide-h9-dark PRESETS; eventide-h90 SELECT; eventide-h90 PRESETS; eventide-rose PRESET; eventide-space PRESET; line6-dl4 B; line6-dl4 C; line6-dl4-mk2 B; line6-dl4-mk2 C; line6-dm4 A; line6-dm4 B; line6-dm4 C; line6-fm4 A; line6-fm4 B; line6-fm4 C; line6-helix PRESET; line6-helix BYPASS BUTTON; line6-helix BANK UP; line6-helix FS 1; line6-helix FS 2; line6-helix FS 3; line6-helix FS 4; line6-helix BANK DOWN; line6-helix FS 5; line6-helix FS 6; line6-helix FS 7; line6-helix FS 8; line6-helix-lt PRESET; line6-helix-lt BYPASS BUTTON; line6-helix-lt BANK UP; line6-helix-lt FS 1; line6-helix-lt FS 2; line6-helix-lt FS 3; line6-helix-lt FS 4; line6-helix-lt BANK DOWN; line6-helix-lt A; line6-helix-lt B; line6-helix-lt C; line6-helix-lt D; line6-hx-stomp FS 1; line6-hx-stomp FS 2; line6-hx-stomp-xl BANK UP; line6-hx-stomp-xl C; line6-hx-stomp-xl D; line6-hx-stomp-xl BANK DOWN; line6-hx-stomp-xl A; line6-hx-stomp-xl B; line6-mm4 PRESET B; line6-mm4 PRESET C; mooer-ocean-machine PRESET; mooer-radar SELECT; source-audio-collider SELECT; source-audio-eq2 SELECT; source-audio-nemesis SELECT; source-audio-ventris SELECT; strymon-bigsky B; strymon-bigsky C; strymon-bluesky FAVORITE; strymon-bluesky-v2 FAV; strymon-iridium FAVORITE; strymon-mobius B; strymon-nightsky FAVORITE; strymon-ola FAVORITE; strymon-orbit FAVORITE; strymon-riverside FAVORITE; strymon-timeline B; strymon-volante FAVORITE; tech21-sansamp-bass-driver PRESET 1; tech21-sansamp-bass-driver PRESET 2; tech21-sansamp-bass-driver PRESET 3; ua-astra PRESET; ua-astra PRESET; ua-dream PRESET; ua-golden PRESET; ua-golden PRESET; ua-lion PRESET; ua-max COMP SELECT; ua-ruby PRESET; ua-starlight PRESET; ua-woodrow PRESET; walrus-descent PRESET; wampler-terraform PRESET / SAVE
- tap tempo (RIG sets tempo with the TAP footswitch) (55): amp:boss-katana-50-gen-3 TAP; amp:boss-katana-artist-gen-3 TAP; amp:boss-katana-artist-gen-3 TAP; amp:fender-champion-40 TAP; boss-dd500 TAP/CTL; chasebliss-habit TAP/HOLD; chasebliss-thermae TAP/HOLD; chasebliss-warped-vinyl-mk2 TAP; digitech-jamman-stereo TEMPO/STOP; digitech-trio TEMPO; earthquaker-avalanche-run TAP; ehx-canyon TAP DIVIDE; ehx-cathedral TAP / INFINITE; ehx-memory-man-550-tt TAP; eventide-h9-dark TAP; eventide-modfactor TEMPO; eventide-modfactor TAP; eventide-pitchfactor TEMPO; eventide-pitchfactor TAP; eventide-space TAP; eventide-timefactor TEMPO; eventide-timefactor TAP; eventide-ultratap TAP; jhs-lucky-cat-pink TAP; jhs-panther-cub TAP; jhs-panther-cup-2 TAP; keeley-eccos TAP; keeley-super-mod-workstation TAP; line6-dl4 TAP TEMPO; line6-dl4-mk2 TAP; line6-helix TAP; line6-helix-lt TAP; line6-hx-one TAP | FLUX; line6-hx-stomp TAP; line6-hx-stomp-xl TAP; line6-mm4 TAP; mxr-m292 TAP-BEAT; source-audio-nemesis TAP; strymon-brigadier TAP; strymon-dig TAP; strymon-dig-v2 TAP; strymon-elcap TAP; strymon-elcap-v2 TAP; strymon-mobius TAP; strymon-timeline TAP; strymon-volante TAP; tech21-flyrig-5 TAP/REVERB; ua-galaxy TAP | HOLD; ua-starlight TAP TEMPO | PRESET; walrus-arp87 TAP; walrus-julianna TAP; walrus-monument TAP; wampler-tapeecho TAP TEMPO; wampler-terraform TAP TEMPO; wayhuge-whe707 TAP TEMPO / HOLD FOR TRAILS
- screen navigation on the unit (55): boss-dd500 EDIT; boss-tu3 STREAM/CENT; eventide-h9-dark VALUE; line6-helix MENU; line6-helix PAGE LEFT; line6-helix PAGE RIGHT; line6-helix JOYSTICK; line6-helix HOME; line6-helix ACTION; line6-helix ENCODER 1; line6-helix ENCODER 2; line6-helix ENCODER 3; line6-helix ENCODER 4; line6-helix ENCODER 5; line6-helix ENCODER 6; line6-helix EXPRESSION; line6-helix-lt MENU; line6-helix-lt PAGE LEFT; line6-helix-lt PAGE RIGHT; line6-helix-lt JOYSTICK; line6-helix-lt HOME; line6-helix-lt ACTION; line6-helix-lt ENCODER 1; line6-helix-lt ENCODER 2; line6-helix-lt ENCODER 3; line6-helix-lt ENCODER 4; line6-helix-lt ENCODER 5; line6-helix-lt ENCODER 6; line6-helix-lt EXPRESSION; line6-hx-one ENCODER 1; line6-hx-one ENCODER 2; line6-hx-one ENCODER 3; line6-hx-one PAGE LEFT; line6-hx-one PAGE RIGHT; line6-hx-one HOME; line6-hx-stomp VIEW; line6-hx-stomp ACTION; line6-hx-stomp PAGE; line6-hx-stomp PAGE; line6-hx-stomp ENCODER 1; line6-hx-stomp ENCODER 2; line6-hx-stomp ENCODER 3; line6-hx-stomp-xl VIEW; line6-hx-stomp-xl ACTION; line6-hx-stomp-xl PAGE; line6-hx-stomp-xl PAGE; line6-hx-stomp-xl ENCODER 1; line6-hx-stomp-xl ENCODER 2; line6-hx-stomp-xl ENCODER 3; mooer-ocean-machine MENU; mooer-radar MENU; strymon-bigsky VALUE; strymon-bigsky-mx VALUE; strymon-mobius VALUE; strymon-timeline VALUE
- routing, jacks and outputs (no effect on this signal) (32): chasebliss-clean AUX; chasebliss-dark-world ROUTING; chasebliss-generation-loss-mk2 AUX; chasebliss-generation-loss-mk2 AUX; chasebliss-mood ROUTING; chasebliss-mood-mk2 ROUTING; danelectro-spring-king KICK PAD; earthquaker-palisades OFF | BUFFER | ON; earthquaker-swiss-things BOTH; earthquaker-swiss-things OUTPUT B PHASE; earthquaker-swiss-things LOOP 2; earthquaker-swiss-things LOOP 1; eventide-h90 ROUTING; eventide-rose HOTSWITCH; eventide-space HOTSWITCH; line6-echo-park TRAILS; line6-verbzilla TRAILS; mxr-joshua TRAILS; mxr-m173 BUFFER; mxr-m80 PHANTOM/ GROUND; origin-bassrig DI CAB SIM; origin-bassrig DI GROUND; origin-bassrig-64 DI CAB SIM; origin-bassrig-64 DI GROUND; source-audio-ventris ROUTING; tech21-bass-driver-di PHANTOM & GROUND CONNECT XLR; tech21-bass-driver-di -20DB XLR; tech21-sansamp-bass-driver PHANTOM & GROUND CONNECT; tech21-sansamp-bass-driver XLR OUT PAD; tech21-vtbassdi PHANTOM & GROUND CONNECT; wampler-dualfusion ROUTING; wampler-tumnus-deluxe BUFFER
- no effect on the sound (28): amp:bugera-333xl-infinium FX LOOP/ BOOST; amp:ceriatone-king-kong FXL; amp:diezel-hagen LOOP; amp:diezel-herbert-amp LOOP; amp:diezel-herbert-amp BUTTON; amp:diezel-herbert-amp BUTTON 2; amp:diezel-herbert-amp BUTTON 3; amp:diezel-herbert-amp BUTTON 4; amp:diezel-vh4-amp VOLUME PARALLEL LOOP; amp:diezel-vh4-amp LOOP; amp:diezel-vh4-amp CHANNEL INSERT; amp:eden-wt800 BI-AMP MODE; amp:eden-wt800 BALANCE; amp:eden-wt800 CROSSOVER; amp:eden-wt800 BRIDGED MONO; amp:engl-e530 PREAMP DEFEAT; amp:engl-savage-120-mkii SHIFT/COPY; amp:engl-savage-120-mkii FX LOOP I/II; amp:marshall-dsl100hr LOOP ON/OFF; amp:marshall-dsl40cr LOOP ON/OFF; amp:marshall-jvm410h FX LOOP; amp:soldano-astro-20 CABINET; boss-dd500 ▼; boss-dd500 ▲; eventide-blackhole BUTTON; eventide-knife-drop BUTTON; eventide-riptide BUTTON; eventide-ultratap BUTTON
- looper or preset memory buttons (23): amp:diezel-hagen STORE; amp:diezel-herbert-amp STORE; amp:diezel-vh4-amp STORE; boss-dd500 EXIT; chasebliss-blooper ●; digitech-jamman-stereo EXIT; digitech-jamman-stereo STORE; digitech-jamman-stereo AUTO REC; digitech-jamman-stereo REC MODE; digitech-jamman-stereo LOOP DOWN; digitech-jamman-stereo LOOP UP; digitech-jamman-stereo REC/PLAY/OVERDUB; line6-helix SAVE; line6-helix-lt SAVE; mooer-ocean-machine STORE; tc-ditto RECORD; tc-ditto-2 RECORD; tc-ditto2 STORE; tc-ditto2 LOOP; ua-astra STORE; ua-golden STORE; ua-starlight STORE; ua-woodrow STORE
- acts only while the effect is switched on or between speeds (rise/ramp time) (5): behringer-uv300 RISE; boss-vb2w RISE TIME; chasebliss-thermae GLIDE; strymon-ola RAMP SPEED | ENV SENS; tcelectronic-shaker RISE TIME
- footswitch latch, momentary or performance (FLEX) behaviour (5): digitech-drop MOMENTARY; digitech-ricochet MOMENTARY; digitech-whammy-dt MOMENTARY; ehx-pitchfork LATCH; eventide-pitchfactor FLEX
- headphone output level (3): darkglass-element PHONES 1; darkglass-element PHONES 2; line6-helix PHONES
- footswitch latch or momentary behaviour (2): behringer-uv300 MODE; boss-vb2w MODE
- backing band level (RIG does not generate the accompaniment) (1): digitech-trio DRUMS
- power or standby (1): ehx-og-memory-man POWER

## Before the fixes

### amp (742)

- amp: level not applied around the capture (145): amp:aguilar-ag-700 VOLUME (dead, -200 dB); amp:aguilar-tone-hammer-500 VOLUME (dead, -200 dB); amp:ampeg-svt-7-pro MASTER (dead, -200 dB); amp:ampeg-svt-cl MASTER (dead, -200 dB); amp:ampeg-svt-vr VOLUME (dead, -200 dB); amp:ashdown-abm-600-evo-iv OUTPUT (dead, -200 dB); amp:ashdown-abm-600-evo-iv OUTPUT MUTE (dead, -200 dB); amp:bad-cat-hot-cat-50 VOLUME 1 (dead, -200 dB); amp:bad-cat-hot-cat-50 MASTER (dead, -200 dB); amp:boss-katana-50-gen-3 VOLUME (dead, -200 dB); amp:boss-katana-50-gen-3 MASTER (dead, -200 dB); amp:boss-katana-artist-gen-3 VOLUME (dead, -200 dB); amp:boss-katana-artist-gen-3 MASTER (dead, -200 dB); amp:bugera-333xl-infinium MASTER (dead, -200 dB); amp:bugera-333xl-infinium VOLUME (dead, -200 dB); amp:bugera-333xl-infinium VOLUME (dead, -200 dB); amp:bugera-6262-infinium VOLUME (dead, -200 dB); amp:ceriatone-king-kong MASTER (dead, -200 dB); amp:ceriatone-king-kong MASTER (dead, -200 dB); amp:ceriatone-molecular-50 MASTER (dead, -200 dB); amp:darkglass-alpha-omega-900 LEVEL (dead, -200 dB); amp:darkglass-alpha-omega-900 MASTER (dead, -200 dB); amp:darkglass-exponent-500 MASTER (dead, -200 dB); amp:darkglass-microtubes-900-v2 LEVEL (dead, -200 dB); amp:darkglass-microtubes-900-v2 MASTER (dead, -200 dB); amp:diezel-hagen VOLUME (dead, -200 dB); amp:diezel-hagen MASTER 1 (dead, -200 dB); amp:diezel-hagen MASTER 2 (dead, -200 dB); amp:diezel-hagen VOLUME (dead, -200 dB); amp:diezel-hagen VOLUME (dead, -200 dB); amp:diezel-hagen MAS2 (dead, -200 dB); amp:diezel-herbert-amp VOLUME (dead, -200 dB); amp:diezel-herbert-amp VOLUME (dead, -200 dB); amp:diezel-herbert-amp LEVEL (dead, -200 dB); amp:diezel-herbert-amp VOLUME 2 (dead, -200 dB); amp:diezel-herbert-amp VOLUME 1 (dead, -200 dB); amp:diezel-vh4-amp VOLUME (dead, -200 dB); amp:diezel-vh4-amp VOLUME (dead, -200 dB); amp:diezel-vh4-amp VOLUME (dead, -200 dB); amp:diezel-vh4-amp VOLUME (dead, -200 dB); amp:dr-z-maz-38 MASTER (dead, -200 dB); amp:dr-z-maz-38 VOLUME (dead, -200 dB); amp:driftwood-purple-nightmare-amp VOLUME (dead, -200 dB); amp:driftwood-purple-nightmare-amp MASTER (dead, -200 dB); amp:driftwood-purple-nightmare-amp MASTER 2 (dead, -200 dB); amp:driftwood-purple-nightmare-amp VOLUME (dead, -200 dB); amp:ebs-reidmar-752 VOLUME (dead, -200 dB); amp:eden-wt800 MASTER (dead, -200 dB); amp:engl-fireball-100 MASTER A (dead, -200 dB); amp:engl-fireball-100 MASTER B (dead, -200 dB); amp:engl-ironball MASTER (dead, -200 dB); amp:engl-powerball-ii LEAD VOL-3 (dead, -200 dB); amp:engl-powerball-ii LEAD VOL-4 (dead, -200 dB); amp:engl-powerball-ii MASTER A (dead, -200 dB); amp:engl-powerball-ii MASTER B (dead, -200 dB); amp:engl-savage-120-mkii CRUNCH II VOL. (dead, -200 dB); amp:engl-savage-120-mkii LEAD VOL. (dead, -200 dB); amp:engl-savage-120-mkii MASTER A (dead, -200 dB); amp:engl-savage-120-mkii MASTER A/B (dead, -200 dB); amp:engl-savage-120-mkii MASTER B (dead, -200 dB); amp:evh-5150iii-50w-6l6 VOLUME (dead, -200 dB); amp:fender-64-vibroverb VOLUME (dead, -200 dB); amp:fender-64-vibroverb VOLUME (dead, -200 dB); amp:fender-65-deluxe-reverb VOLUME (dead, -40.9 dB); amp:fender-65-deluxe-reverb VOLUME (dead, -200 dB); amp:fender-65-princeton-reverb VOLUME (dead, -200 dB); amp:fender-65-super-reverb VOLUME (dead, -200 dB); amp:fender-65-super-reverb VOLUME (dead, -200 dB); amp:fender-65-twin-reverb VOLUME (dead, -200 dB); amp:fender-65-twin-reverb VOLUME (dead, -200 dB); amp:fender-bassman-800 MASTER (dead, -200 dB); amp:fender-super-bassman MASTER (dead, -200 dB); amp:fender-tone-master-deluxe-reverb VOLUME (dead, -200 dB); amp:fender-tone-master-deluxe-reverb VOLUME (dead, -200 dB); amp:friedman-be-100-deluxe SYSTEM VOL (dead, -200 dB); amp:friedman-be-100-deluxe MASTER 2 (dead, -200 dB); amp:friedman-be-100-deluxe MASTER 1 (dead, -200 dB); amp:friedman-dirty-shirley-amp MASTER (dead, -200 dB); amp:gallien-krueger-legacy-800 LEVEL (dead, -200 dB); amp:gallien-krueger-legacy-800 MASTER (dead, -200 dB); amp:gallien-krueger-mb800 LEVEL-B (dead, -200 dB); amp:gallien-krueger-mb800 MASTER (dead, -200 dB); amp:hartke-lh500 VOLUME (dead, -200 dB); amp:magnatone-super-fifty-nine-m-80 MASTER (dead, -200 dB); amp:markbass-little-mark-iv MASTER (dead, -200 dB); amp:markbass-little-mark-vintage MASTER (dead, -200 dB); amp:marshall-1959slp LOUDNESS 1 (dead, -200 dB); amp:marshall-dsl100hr MASTER 2 (dead, -200 dB); amp:marshall-dsl100hr MASTER 1 (dead, -200 dB); amp:marshall-dsl100hr MASTER SELECT (dead, -200 dB); amp:marshall-dsl100hr VOLUME (dead, -200 dB); amp:marshall-dsl40cr VOLUME (dead, -200 dB); amp:marshall-dsl40cr MASTER SELECT (dead, -200 dB); amp:marshall-dsl40cr MASTER 1 (dead, -200 dB); amp:marshall-dsl40cr MASTER 2 (dead, -200 dB); amp:marshall-jcm800-2203 MASTER (dead, -200 dB); amp:marshall-jcm900-4100 VOLUME (dead, -200 dB); amp:marshall-jtm45-2245 LOUDNESS 1 (dead, -200 dB); amp:marshall-jvm410h MASTER 2 (dead, -200 dB); amp:marshall-jvm410h MASTER 1 (dead, -200 dB); amp:marshall-jvm410h VOLUME (dead, -200 dB); amp:marshall-jvm410h VOLUME (dead, -200 dB); amp:marshall-jvm410h MASTER (dead, -200 dB); amp:marshall-jvm410h VOLUME (dead, -200 dB); amp:marshall-origin20h MASTER (dead, -200 dB); amp:marshall-origin50h MASTER (dead, -200 dB); amp:marshall-silver-jubilee-2555x OUTPUT MASTER (dead, -200 dB); amp:marshall-silver-jubilee-2555x LEAD MASTER (dead, -200 dB); amp:marshall-studio-vintage-sv20h LOUDNESS 1 (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 MASTER (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 MASTER (dead, -200 dB); amp:mesa-boogie-subway-d-800 MASTER (dead, -200 dB); amp:morgan-ac20 VOL (dead, -200 dB); amp:orange-dual-terror VOLUME (dead, -200 dB); amp:orange-or15 VOLUME (dead, -200 dB); amp:orange-rockerverb-50-mkiii VOLUME (dead, -200 dB); amp:orange-super-crush-100h MASTER (dead, -200 dB); amp:orange-super-crush-100h VOLUME (dead, -200 dB); amp:orange-th30 VOLUME (dead, -200 dB); amp:orange-thunderverb-50 VOLUME (dead, -200 dB); amp:orange-tiny-terror VOLUME (dead, -200 dB); amp:peavey-6505-1992-original POST-GAIN (dead, -200 dB); amp:peavey-bandit-112 VOLUME (dead, -200 dB); amp:peavey-invective-120 POST (dead, -200 dB); amp:peavey-invective-120 LEVEL (dead, -200 dB); amp:peavey-invective-120 VOLUME 3 (dead, -200 dB); amp:peavey-invective-120 VOLUME (dead, -200 dB); amp:roland-blues-cube-hot VOLUME (dead, -200 dB); amp:roland-blues-cube-hot MASTER (dead, -200 dB); amp:roland-jc-120 VOLUME (dead, -200 dB); amp:roland-jc-40 VOLUME (dead, -200 dB); amp:soldano-astro-20 VOLUME (dead, -200 dB); amp:soldano-astro-20 VOL 2 (dead, -200 dB); amp:soldano-astro-20 MASTER (dead, -200 dB); amp:soldano-slo-100 NORMAL (dead, -200 dB); amp:soldano-slo-100 OVERDRIVE (dead, -200 dB); amp:soldano-slo-30 NORMAL (dead, -200 dB); amp:soldano-slo-30 OVERDRIVE (dead, -200 dB); amp:tone-king-imperial-mkii VOLUME (dead, -200 dB); amp:trace-elliot-elf VOLUME (dead, -200 dB); amp:two-rock-classic-reverb-signature MASTER (dead, -200 dB); amp:vox-ac15c1 VOLUME (dead, -200 dB); amp:vox-ac15c1 VOLUME (dead, -200 dB); amp:vox-ac30cc2 VOLUME (dead, -200 dB); amp:vox-ac30cc2 NORMAL VOLUME (dead, -200 dB)
- amp: character not applied around the capture (118): amp:aguilar-ag-700 DEEP (dead, -200 dB); amp:aguilar-ag-700 -10DB (dead, -200 dB); amp:aguilar-ag-700 LIFT GND (dead, -200 dB); amp:aguilar-ag-700 MUTE (dead, -200 dB); amp:aguilar-tone-hammer-500 -10DB (dead, -200 dB); amp:aguilar-tone-hammer-500 LIFT GND (dead, -200 dB); amp:aguilar-tone-hammer-500 MUTE (dead, -200 dB); amp:ampeg-svt-7-pro MUTE (dead, -200 dB); amp:ampeg-svt-7-pro -15DB (dead, -200 dB); amp:ashdown-abm-600-evo-iv EQ BAND 1 (dead, -200 dB); amp:ashdown-abm-600-evo-iv EQ BAND 2 (dead, -200 dB); amp:ashdown-abm-600-evo-iv EQ BAND 3 (dead, -200 dB); amp:ashdown-abm-600-evo-iv EQ BAND 4 (dead, -200 dB); amp:ashdown-abm-600-evo-iv EQ BAND 5 (dead, -200 dB); amp:ashdown-abm-600-evo-iv EQ BAND 6 (dead, -200 dB); amp:ashdown-abm-600-evo-iv SUB HARMONICS (dead, -200 dB); amp:ashdown-abm-600-evo-iv INPUT MODE (dead, -200 dB); amp:ashdown-abm-600-evo-iv 7 BAND EQUALISATION (dead, -200 dB); amp:ashdown-abm-600-evo-iv DYNAMIC COMPRESSION (dead, -200 dB); amp:ashdown-abm-600-evo-iv SUB HARMONICS (dead, -200 dB); amp:ashdown-abm-600-evo-iv GROUND LIFT (dead, -200 dB); amp:boss-katana-50-gen-3 BOOSTER (dead, -200 dB); amp:boss-katana-50-gen-3 MOD (dead, -200 dB); amp:boss-katana-50-gen-3 FX (dead, -200 dB); amp:boss-katana-50-gen-3 CH1 (dead, -200 dB); amp:boss-katana-50-gen-3 CH2 (dead, -200 dB); amp:boss-katana-50-gen-3 PANEL (dead, -200 dB); amp:boss-katana-50-gen-3 BOOSTER MOD (dead, -200 dB); amp:boss-katana-50-gen-3 POWER CONTROL (dead, -200 dB); amp:boss-katana-artist-gen-3 BLOOM (dead, -200 dB); amp:boss-katana-artist-gen-3 BOOSTER (dead, -200 dB); amp:boss-katana-artist-gen-3 MOD (dead, -200 dB); amp:boss-katana-artist-gen-3 FX (dead, -200 dB); amp:boss-katana-artist-gen-3 BANK (dead, -200 dB); amp:boss-katana-artist-gen-3 CH1 (dead, -200 dB); amp:boss-katana-artist-gen-3 CH2 (dead, -200 dB); amp:boss-katana-artist-gen-3 CH3 (dead, -200 dB); amp:boss-katana-artist-gen-3 CH4 (dead, -200 dB); amp:boss-katana-artist-gen-3 PANEL (dead, -200 dB); amp:boss-katana-artist-gen-3 SOLO (dead, -200 dB); amp:boss-katana-artist-gen-3 CAB RESONANCE (dead, -200 dB); amp:boss-katana-artist-gen-3 BOOSTER MOD (dead, -200 dB); amp:boss-katana-artist-gen-3 AIR FEEL (dead, -200 dB); amp:boss-katana-artist-gen-3 POWER CONTROL (dead, -200 dB); amp:bugera-333xl-infinium LEAD (dead, -200 dB); amp:ceriatone-king-kong CHARACTER (dead, -200 dB); amp:ceriatone-king-kong ERA (dead, -200 dB); amp:ceriatone-king-kong ERA (dead, -200 dB); amp:ceriatone-king-kong ERA (dead, -200 dB); amp:ceriatone-king-kong SOLO (dead, -200 dB); amp:ceriatone-molecular-50 CHAR (dead, -200 dB); amp:ceriatone-molecular-50 ERA (dead, -200 dB); amp:ceriatone-molecular-50 EDGE (dead, -200 dB); amp:darkglass-alpha-omega-900 250 HZ (dead, -200 dB); amp:darkglass-alpha-omega-900 500 HZ (dead, -200 dB); amp:darkglass-alpha-omega-900 1.5 KHZ (dead, -200 dB); amp:darkglass-alpha-omega-900 3 KHZ (dead, -200 dB); amp:darkglass-alpha-omega-900 MUTE (dead, -200 dB); amp:darkglass-alpha-omega-900 PASSIVE ACTIVE (dead, -200 dB); amp:darkglass-alpha-omega-900 MOD (dead, -200 dB); amp:darkglass-exponent-500 B (dead, -200 dB); amp:darkglass-exponent-500 D (dead, -200 dB); amp:darkglass-exponent-500 A (dead, -200 dB); amp:darkglass-exponent-500 C (dead, -200 dB); amp:darkglass-exponent-500 E (dead, -200 dB); amp:darkglass-exponent-500 MUTE (dead, -200 dB); amp:darkglass-microtubes-900-v2 250 HZ (dead, -200 dB); amp:darkglass-microtubes-900-v2 500 HZ (dead, -200 dB); amp:darkglass-microtubes-900-v2 1.5 KHZ (dead, -200 dB); amp:darkglass-microtubes-900-v2 3 KHZ (dead, -200 dB); amp:darkglass-microtubes-900-v2 MUTE (dead, -200 dB); amp:darkglass-microtubes-900-v2 PASSIVE ACTIVE (dead, -200 dB); amp:darkglass-microtubes-900-v2 MICROTUBES (dead, -200 dB); amp:diezel-hagen MUTE (dead, -200 dB); amp:diezel-herbert-amp V2 (dead, -200 dB); amp:diezel-herbert-amp MUTE (dead, -200 dB); amp:diezel-vh4-amp MUTE (dead, -200 dB); amp:dr-z-maz-38 CUT (dead, -200 dB); amp:ebs-reidmar-752 CHARACTER (dead, -200 dB); amp:eden-wt800 INPUT PAD (dead, -200 dB); amp:eden-wt800 COMPRESSOR (dead, -200 dB); amp:eden-wt800 ENHANCE (dead, -200 dB); amp:engl-savage-120-mkii PRESHAPE (dead, -200 dB); amp:engl-savage-120-mkii NOISE GATE (dead, -200 dB); amp:engl-savage-120-mkii ROUGH/SMOOTH (dead, -200 dB); amp:friedman-be-100-deluxe THUMP (dead, -200 dB); amp:friedman-be-100-deluxe RESPONSE (dead, -200 dB); amp:gallien-krueger-legacy-800 EDGE (dead, -200 dB); amp:gallien-krueger-legacy-800 MUTE (dead, -200 dB); amp:gallien-krueger-mb800 -10DB (dead, -200 dB); amp:gallien-krueger-mb800 MUTE (dead, -200 dB); amp:hartke-lh500 LIMITER (dead, -200 dB); amp:markbass-little-mark-iv MUTE (dead, -200 dB); amp:markbass-little-mark-iv OLD SCHOOL (dead, -200 dB); amp:markbass-little-mark-vintage LIMITER (dead, -200 dB); amp:marshall-jvm410h OD1 MODE (dead, -200 dB); amp:marshall-jvm410h OD2 MODE (dead, -200 dB); amp:marshall-origin20h TILT (dead, -200 dB); amp:marshall-origin50h TILT (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 CH1 MODE (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 POWER MODE (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 SOLO (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 CH2 MODE (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 POWER MODE 2 (dead, -200 dB); amp:mesa-boogie-subway-d-800 PLAY (dead, -200 dB); amp:mesa-boogie-subway-d-800 PASSIVE (dead, -200 dB); amp:mesa-boogie-subway-d-800 DEEP (dead, -200 dB); amp:mesa-boogie-subway-d-800 VOICING (dead, -200 dB); amp:morgan-ac20 POWER (dead, -200 dB); amp:morgan-ac20 CUT (dead, -200 dB); amp:orange-rockerverb-50-mkiii ATTENUATOR (dead, -200 dB); amp:orange-thunderverb-50 ATTENUATOR (dead, -200 dB); amp:roland-blues-cube-hot POWER CONTROL (dead, -200 dB); amp:soldano-astro-20 GALAXY (dead, -200 dB); amp:two-rock-classic-reverb-signature FET (dead, -200 dB); amp:two-rock-classic-reverb-signature DEEP (dead, -200 dB); amp:two-rock-classic-reverb-signature BYPASS (dead, -200 dB); amp:vox-ac30cc2 INPUT LINK (dead, -200 dB)
- amp: gain not applied around the capture (62): amp:aguilar-tone-hammer-500 DRIVE (dead, -200 dB); amp:ashdown-abm-600-evo-iv DRIVE (dead, -200 dB); amp:ashdown-abm-600-evo-iv VALVE DRIVE (dead, -200 dB); amp:bad-cat-hot-cat-50 GAIN 2 (dead, -200 dB); amp:bugera-333xl-infinium GAIN (dead, -200 dB); amp:bugera-6262-infinium GAIN (dead, -200 dB); amp:ceriatone-king-kong GAIN 2 (dead, -200 dB); amp:ceriatone-king-kong GAIN 1 (dead, -200 dB); amp:darkglass-alpha-omega-900 GAIN (dead, -200 dB); amp:darkglass-microtubes-900-v2 GAIN (dead, -200 dB); amp:diezel-hagen GAIN (dead, -200 dB); amp:diezel-hagen GAIN (dead, -200 dB); amp:diezel-hagen GAIN (dead, -200 dB); amp:diezel-herbert-amp GAIN (dead, -200 dB); amp:diezel-vh4-amp GAIN (dead, -200 dB); amp:diezel-vh4-amp GAIN (dead, -200 dB); amp:diezel-vh4-amp GAIN (dead, -200 dB); amp:driftwood-purple-nightmare-amp GAIN (dead, -200 dB); amp:driftwood-purple-nightmare-amp GAIN (dead, -200 dB); amp:ebs-reidmar-752 DRIVE (dead, -200 dB); amp:engl-e530 LEAD GAIN (dead, -200 dB); amp:engl-fireball-100 LEAD GAIN (dead, -200 dB); amp:engl-ironball LEAD GAIN (dead, -200 dB); amp:engl-powerball-ii CRUNCH GAIN-2 (dead, -200 dB); amp:engl-powerball-ii LEAD GAIN-3 (dead, -200 dB); amp:engl-powerball-ii LEAD GAIN-4 (dead, -200 dB); amp:engl-savage-120-mkii CRUNCH I GAIN (dead, -200 dB); amp:engl-savage-120-mkii CRUNCH II GAIN (dead, -200 dB); amp:engl-savage-120-mkii GAIN LO/HI (dead, -200 dB); amp:engl-savage-120-mkii LEAD GAIN (dead, -200 dB); amp:evh-5150iii-50w-6l6 GAIN (dead, -200 dB); amp:friedman-be-100-deluxe GAIN 1 (dead, -200 dB); amp:friedman-be-100-deluxe GAIN (dead, -200 dB); amp:gallien-krueger-legacy-800 DRIVE (dead, -200 dB); amp:gallien-krueger-legacy-800 OVER DRIVE (dead, -200 dB); amp:gallien-krueger-mb800 GAIN B (dead, -200 dB); amp:magnatone-super-fifty-nine-m-80 HI GAIN (dead, -200 dB); amp:marshall-dsl100hr GAIN (dead, -200 dB); amp:marshall-dsl40cr GAIN (dead, -200 dB); amp:marshall-jcm900-4100 GAIN (dead, -200 dB); amp:marshall-jvm410h GAIN (dead, -200 dB); amp:marshall-jvm410h RVB CRUNCH (dead, -200 dB); amp:marshall-jvm410h GAIN (dead, -200 dB); amp:marshall-jvm410h VOLUME (dead, -200 dB); amp:marshall-jvm410h BASS (dead, -200 dB); amp:marshall-jvm410h MIDDLE (dead, -200 dB); amp:marshall-jvm410h TREBLE (dead, -200 dB); amp:marshall-jvm410h GAIN (dead, -200 dB); amp:marshall-jvm410h CRUNCH MODE (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 DRIVE (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 GAIN (dead, -200 dB); amp:orange-dual-terror GAIN (dead, -200 dB); amp:orange-thunderverb-50 GAIN (dead, -200 dB); amp:peavey-6505-1992-original PRE-GAIN (dead, -200 dB); amp:peavey-invective-120 GAIN 2 (dead, -200 dB); amp:peavey-invective-120 DRIVE (dead, -200 dB); amp:peavey-invective-120 GAIN 3 (dead, -200 dB); amp:soldano-astro-20 GAIN 2 (dead, -200 dB); amp:soldano-slo-100 OVERDRIVE (dead, -200 dB); amp:soldano-slo-30 OVERDRIVE (dead, -200 dB); amp:two-rock-classic-reverb-signature FET GAIN (dead, -200 dB); amp:two-rock-classic-reverb-signature GAIN (dead, -200 dB)
- amp: voice not applied around the capture (52): amp:bad-cat-hot-cat-50 CHANNEL (dead, -200 dB); amp:boss-katana-50-gen-3 VARIATION (dead, -200 dB); amp:boss-katana-50-gen-3 AMP TYPE (dead, -200 dB); amp:boss-katana-artist-gen-3 VARIATION (dead, -200 dB); amp:boss-katana-artist-gen-3 AMP TYPE (dead, -200 dB); amp:ceriatone-king-kong CHANNEL (dead, -200 dB); amp:diezel-hagen CH1 (dead, -200 dB); amp:diezel-hagen CH2 (dead, -200 dB); amp:diezel-hagen CH3 (dead, -200 dB); amp:diezel-hagen CH4 (dead, -200 dB); amp:diezel-herbert-amp CHANNEL (dead, -200 dB); amp:diezel-herbert-amp CHANNEL 2 (dead, -200 dB); amp:diezel-herbert-amp CHANNEL 3 (dead, -200 dB); amp:diezel-vh4-amp CH 1 (dead, -200 dB); amp:diezel-vh4-amp CH 2 (dead, -200 dB); amp:diezel-vh4-amp CH 3 (dead, -200 dB); amp:diezel-vh4-amp CH 4 (dead, -200 dB); amp:driftwood-purple-nightmare-amp CHANNEL (dead, -200 dB); amp:engl-e530 CLEAN LEAD (dead, -200 dB); amp:engl-fireball-100 CLEAN LEAD (dead, -200 dB); amp:engl-ironball CLEAN LEAD (dead, -200 dB); amp:engl-powerball-ii CHANNEL UP / DOWN (dead, -200 dB); amp:engl-powerball-ii CHANNEL 1/2 3/4 (dead, -200 dB); amp:engl-savage-120-mkii CLEAN (dead, -200 dB); amp:engl-savage-120-mkii CRUNCH I (dead, -200 dB); amp:engl-savage-120-mkii CRUNCH II (dead, -200 dB); amp:engl-savage-120-mkii LEAD (dead, -200 dB); amp:evh-5150iii-50w-6l6 SELECT (dead, -200 dB); amp:evh-5150iii-50w-6l6 SELECT (dead, -200 dB); amp:fender-bassman-800 CHANNEL (dead, -200 dB); amp:fender-champion-40 VOICE (dead, -200 dB); amp:fender-champion-40 CH SELECT (dead, -200 dB); amp:fender-super-bassman CHANNEL (dead, -200 dB); amp:friedman-be-100-deluxe VOICE (dead, -200 dB); amp:friedman-be-100-deluxe CHANNEL (dead, -200 dB); amp:magnatone-super-fifty-nine-m-80 GAIN SELECT (dead, -200 dB); amp:marshall-jcm900-4100 PUSH ON (CH B) (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 CHANNEL (dead, -200 dB); amp:morgan-ac20 VOICE (dead, -200 dB); amp:orange-dual-terror CHANNEL (dead, -200 dB); amp:orange-super-crush-100h CHANNEL (dead, -200 dB); amp:orange-th30 CHANNEL (dead, -200 dB); amp:orange-thunderverb-50 CHANNEL (dead, -200 dB); amp:peavey-6505-1992-original CHANNEL (dead, -200 dB); amp:peavey-bandit-112 VOICE (dead, -200 dB); amp:peavey-bandit-112 CH SEL (dead, -200 dB); amp:peavey-invective-120 SEL (dead, -200 dB); amp:soldano-astro-20 CHANNEL (dead, -200 dB); amp:soldano-slo-100 CHANNEL (dead, -200 dB); amp:soldano-slo-30 CHANNEL (dead, -200 dB); amp:tone-king-imperial-mkii CHANNEL (dead, -200 dB); amp:vox-ac30cc2 VOICE (dead, -200 dB)
- amp: bass not applied around the capture (48): amp:ampeg-svt-vr BASS (dead, -200 dB); amp:boss-katana-artist-gen-3 BASS (dead, -200 dB); amp:bugera-333xl-infinium BASS (dead, -200 dB); amp:bugera-333xl-infinium BASS (dead, -200 dB); amp:bugera-6262-infinium BASS (dead, -200 dB); amp:ceriatone-king-kong BASS (dead, -200 dB); amp:ceriatone-molecular-50 BASS (dead, -200 dB); amp:diezel-hagen BASS (dead, -200 dB); amp:diezel-hagen BASS (dead, -200 dB); amp:diezel-hagen BASS (dead, -200 dB); amp:diezel-herbert-amp BASS (dead, -200 dB); amp:diezel-herbert-amp BASS (dead, -200 dB); amp:diezel-vh4-amp BASS (dead, -200 dB); amp:diezel-vh4-amp BASS (dead, -200 dB); amp:diezel-vh4-amp BASS (dead, -200 dB); amp:driftwood-purple-nightmare-amp BASS (dead, -200 dB); amp:eden-wt800 BASS (dead, -200 dB); amp:eden-wt800 LOW (dead, -200 dB); amp:engl-e530 BASS (dead, -200 dB); amp:engl-e530 CONTOUR (dead, -200 dB); amp:engl-fireball-100 BOTTOM (dead, -200 dB); amp:engl-powerball-ii BASS (dead, -200 dB); amp:engl-powerball-ii LEAD (3) BOTTOM (dead, -200 dB); amp:engl-powerball-ii LEAD (4) BOTTOM (dead, -200 dB); amp:engl-powerball-ii BASS (dead, -200 dB); amp:engl-savage-120-mkii CONTOUR (dead, -200 dB); amp:engl-savage-120-mkii CONTOUR (dead, -200 dB); amp:engl-savage-120-mkii BASS (dead, -200 dB); amp:evh-5150iii-50w-6l6 LOW (dead, -200 dB); amp:fender-64-vibroverb BASS (dead, -200 dB); amp:fender-65-deluxe-reverb BASS (dead, -200 dB); amp:fender-65-super-reverb BASS (dead, -200 dB); amp:fender-65-twin-reverb BASS (dead, -200 dB); amp:fender-bassman-800 BASS (dead, -200 dB); amp:fender-super-bassman BASS (dead, -200 dB); amp:fender-tone-master-deluxe-reverb BASS (dead, -200 dB); amp:friedman-be-100-deluxe BASS (dead, -200 dB); amp:gallien-krueger-legacy-800 CONTOUR (dead, -200 dB); amp:gallien-krueger-mb800 BASS (dead, -200 dB); amp:marshall-jvm410h BASS (dead, -200 dB); amp:marshall-jvm410h BASS (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 BASS (dead, -200 dB); amp:orange-rockerverb-50-mkiii BASS (dead, -200 dB); amp:orange-super-crush-100h BASS 2 (dead, -200 dB); amp:peavey-bandit-112 LOW (dead, -200 dB); amp:peavey-invective-120 LOW (dead, -200 dB); amp:roland-jc-120 BASS (dead, -200 dB); amp:two-rock-classic-reverb-signature CONTOUR (dead, -200 dB)
- amp: treble not applied around the capture (38): amp:ampeg-svt-vr TREBLE (dead, -200 dB); amp:bugera-333xl-infinium TREBLE (dead, -200 dB); amp:bugera-333xl-infinium TREBLE (dead, -200 dB); amp:bugera-6262-infinium TREBLE (dead, -200 dB); amp:ceriatone-king-kong TREBLE (dead, -200 dB); amp:diezel-hagen TREBLE (dead, -200 dB); amp:diezel-hagen TREBLE (dead, -200 dB); amp:diezel-hagen TREBLE (dead, -200 dB); amp:diezel-herbert-amp TREBLE (dead, -200 dB); amp:diezel-herbert-amp TREBLE (dead, -200 dB); amp:diezel-vh4-amp TREBLE (dead, -200 dB); amp:diezel-vh4-amp TREBLE (dead, -200 dB); amp:diezel-vh4-amp TREBLE (dead, -200 dB); amp:driftwood-purple-nightmare-amp TREBLE (dead, -200 dB); amp:eden-wt800 HIGH (dead, -200 dB); amp:eden-wt800 TREBLE (dead, -200 dB); amp:engl-e530 TREBLE (dead, -200 dB); amp:engl-powerball-ii TREBLE-CRUNCH (dead, -200 dB); amp:engl-powerball-ii TREBLE (dead, -200 dB); amp:engl-savage-120-mkii PRES. A/B (dead, -200 dB); amp:engl-savage-120-mkii TREBLE (dead, -200 dB); amp:evh-5150iii-50w-6l6 HIGH (dead, -200 dB); amp:fender-64-vibroverb TREBLE (dead, -200 dB); amp:fender-65-deluxe-reverb TREBLE (dead, -200 dB); amp:fender-65-super-reverb TREBLE (dead, -200 dB); amp:fender-65-twin-reverb TREBLE (dead, -200 dB); amp:fender-bassman-800 TREBLE (dead, -200 dB); amp:fender-super-bassman TREBLE (dead, -200 dB); amp:fender-tone-master-deluxe-reverb TREBLE (dead, -200 dB); amp:friedman-be-100-deluxe TREBLE (dead, -200 dB); amp:marshall-jvm410h TREBLE (dead, -200 dB); amp:marshall-jvm410h TREBLE (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 TREBLE (dead, -200 dB); amp:orange-rockerverb-50-mkiii TREBLE (dead, -200 dB); amp:orange-super-crush-100h TREBLE 2 (dead, -200 dB); amp:peavey-bandit-112 HIGH (dead, -200 dB); amp:peavey-invective-120 HIGH (dead, -200 dB); amp:roland-jc-120 TREBLE (dead, -200 dB)
- amp: level2 not applied around the capture (37): amp:ampeg-svt-vr VOLUME (dead, -200 dB); amp:bad-cat-hot-cat-50 VOLUME 2 (dead, -200 dB); amp:bugera-333xl-infinium VOLUME (dead, -200 dB); amp:bugera-6262-infinium VOLUME (dead, -200 dB); amp:diezel-hagen VOLUME (dead, -200 dB); amp:diezel-herbert-amp VOLUME (dead, -200 dB); amp:diezel-vh4-amp VOLUME (dead, -200 dB); amp:driftwood-purple-nightmare-amp VOLUME (dead, -200 dB); amp:engl-e530 LEAD VOLUME (dead, -200 dB); amp:engl-fireball-100 LEAD VOLUME (dead, -200 dB); amp:engl-ironball LEAD VOLUME (dead, -200 dB); amp:engl-powerball-ii CRUNCH VOL-2 (dead, -200 dB); amp:engl-savage-120-mkii CRUNCH I VOL. (dead, -200 dB); amp:evh-5150iii-50w-6l6 VOLUME (dead, -200 dB); amp:fender-bassman-800 VOLUME (dead, -200 dB); amp:fender-champion-40 VOLUME 2 (dead, -200 dB); amp:fender-super-bassman VOLUME (dead, -200 dB); amp:friedman-be-100-deluxe VOLUME (dead, -200 dB); amp:marshall-1959slp LOUDNESS 2 (dead, -200 dB); amp:marshall-dsl100hr VOLUME (dead, -200 dB); amp:marshall-dsl40cr VOLUME (dead, -200 dB); amp:marshall-jcm900-4100 VOLUME (dead, -200 dB); amp:marshall-jtm45-2245 LOUDNESS 2 (dead, -200 dB); amp:marshall-studio-vintage-sv20h LOUDNESS 2 (dead, -200 dB); amp:orange-dual-terror VOLUME (dead, -200 dB); amp:orange-rockerverb-50-mkiii VOLUME 2 (dead, -200 dB); amp:orange-super-crush-100h VOLUME 2 (dead, -200 dB); amp:orange-th30 VOLUME (dead, -200 dB); amp:orange-thunderverb-50 VOLUME (dead, -200 dB); amp:peavey-6505-1992-original POST-GAIN (dead, -200 dB); amp:peavey-bandit-112 POST GAIN (dead, -200 dB); amp:peavey-invective-120 VOLUME 2 (dead, -200 dB); amp:roland-jc-120 VOLUME (dead, -200 dB); amp:soldano-astro-20 VOL 1 (dead, -200 dB); amp:tone-king-imperial-mkii VOLUME (dead, -200 dB); amp:vox-ac15c1 VOLUME (dead, -200 dB); amp:vox-ac30cc2 VOLUME 2 (dead, -200 dB)
- amp: decay not applied around the capture (37): amp:bad-cat-hot-cat-50 REVERB (dead, -200 dB); amp:boss-katana-50-gen-3 REVERB (dead, -200 dB); amp:boss-katana-50-gen-3 REVERB (dead, -200 dB); amp:boss-katana-artist-gen-3 REVERB (dead, -200 dB); amp:boss-katana-artist-gen-3 REVERB (dead, -200 dB); amp:bugera-333xl-infinium REVERB (dead, -200 dB); amp:bugera-6262-infinium REVERB (dead, -200 dB); amp:bugera-6262-infinium REVERB (dead, -200 dB); amp:dr-z-maz-38 REVERB (dead, -200 dB); amp:fender-64-vibroverb REVERB (dead, -200 dB); amp:fender-65-deluxe-reverb REVERB (dead, -200 dB); amp:fender-65-princeton-reverb REVERB (dead, -200 dB); amp:fender-65-super-reverb REVERB (dead, -200 dB); amp:fender-65-twin-reverb REVERB (dead, -200 dB); amp:fender-tone-master-deluxe-reverb REVERB (dead, -200 dB); amp:marshall-dsl100hr ULTRA (dead, -200 dB); amp:marshall-dsl100hr CLASSIC (dead, -200 dB); amp:marshall-dsl40cr CLASSIC (dead, -200 dB); amp:marshall-dsl40cr ULTRA (dead, -200 dB); amp:marshall-jcm900-4100 REVERB (dead, -200 dB); amp:marshall-jcm900-4100 REVERB (dead, -200 dB); amp:marshall-jvm410h RVB OD1 (dead, -200 dB); amp:marshall-jvm410h RVB CLEAN (dead, -200 dB); amp:marshall-jvm410h REVERB (dead, -200 dB); amp:marshall-jvm410h RVB OD2 (dead, -200 dB); amp:orange-rockerverb-50-mkiii REVERB (dead, -200 dB); amp:orange-super-crush-100h REVERB (dead, -200 dB); amp:orange-thunderverb-50 REVERB (dead, -200 dB); amp:peavey-bandit-112 REVERB (dead, -200 dB); amp:roland-blues-cube-hot REVERB (dead, -200 dB); amp:roland-jc-120 REVERB (dead, -200 dB); amp:roland-jc-40 REVERB (dead, -200 dB); amp:tone-king-imperial-mkii REVERB (dead, -200 dB); amp:two-rock-classic-reverb-signature SEND (dead, -200 dB); amp:two-rock-classic-reverb-signature RETURN (dead, -200 dB); amp:vox-ac15c1 LEVEL (dead, -200 dB); amp:vox-ac30cc2 REVERB (dead, -200 dB)
- amp: mid not applied around the capture (34): amp:bugera-333xl-infinium MID (dead, -200 dB); amp:bugera-333xl-infinium MID (dead, -200 dB); amp:bugera-6262-infinium MID (dead, -200 dB); amp:ceriatone-king-kong MIDDLE (dead, -200 dB); amp:diezel-hagen MIDDLE (dead, -200 dB); amp:diezel-hagen MIDDLE (dead, -200 dB); amp:diezel-hagen MIDDLE (dead, -200 dB); amp:diezel-herbert-amp MIDDLE (dead, -200 dB); amp:diezel-herbert-amp MIDDLE (dead, -200 dB); amp:diezel-herbert-amp MIDCUT (dead, -200 dB); amp:diezel-vh4-amp MIDDLE (dead, -200 dB); amp:diezel-vh4-amp MIDDLE (dead, -200 dB); amp:diezel-vh4-amp MIDDLE (dead, -200 dB); amp:driftwood-purple-nightmare-amp MID (dead, -200 dB); amp:engl-e530 LO MID (dead, -200 dB); amp:engl-e530 HI MID (dead, -200 dB); amp:engl-powerball-ii MIDDLE (dead, -200 dB); amp:engl-powerball-ii MIDDLE-BOOSTED (dead, -200 dB); amp:engl-savage-120-mkii MID BOLD (dead, -200 dB); amp:engl-savage-120-mkii MID LE./BO. (dead, -200 dB); amp:engl-savage-120-mkii MIDDLE (dead, -200 dB); amp:evh-5150iii-50w-6l6 MID (dead, -200 dB); amp:fender-65-twin-reverb MIDDLE (dead, -200 dB); amp:fender-bassman-800 LEVEL (dead, -200 dB); amp:fender-super-bassman LEVEL (dead, -200 dB); amp:friedman-be-100-deluxe MIDDLE (dead, -200 dB); amp:marshall-jvm410h MIDDLE (dead, -200 dB); amp:marshall-jvm410h MIDDLE (dead, -200 dB); amp:marshall-jvm410h MIDDLE (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 MID (dead, -200 dB); amp:peavey-bandit-112 MID (dead, -200 dB); amp:peavey-invective-120 MID (dead, -200 dB); amp:roland-jc-120 MIDDLE (dead, -200 dB); amp:two-rock-classic-reverb-signature MIDDLE (dead, -200 dB)
- amp: bright not applied around the capture (32): amp:aguilar-ag-700 BRIGHT (dead, -200 dB); amp:ampeg-svt-7-pro ULTRA HI (dead, -200 dB); amp:ampeg-svt-cl HI (dead, -200 dB); amp:ceriatone-king-kong BRIGHT (dead, -200 dB); amp:ceriatone-king-kong BRIGHT 2 (dead, -200 dB); amp:ceriatone-king-kong BRIGHT 1 (dead, -200 dB); amp:diezel-vh4-amp BRIGHT (dead, -200 dB); amp:diezel-vh4-amp BRIGHT (dead, -200 dB); amp:driftwood-purple-nightmare-amp BRIGHT (dead, -200 dB); amp:ebs-reidmar-752 BRIGHT (dead, -200 dB); amp:engl-e530 BRIGHT (dead, -200 dB); amp:engl-fireball-100 BRIGHT (dead, -200 dB); amp:engl-powerball-ii BRIGHT (dead, -200 dB); amp:engl-savage-120-mkii BRIGHT (dead, -200 dB); amp:fender-64-vibroverb BRIGHT (dead, -200 dB); amp:fender-64-vibroverb BRIGHT (dead, -200 dB); amp:fender-65-super-reverb BRIGHT (dead, -200 dB); amp:fender-65-super-reverb BRIGHT (dead, -200 dB); amp:fender-65-twin-reverb BRIGHT (dead, -200 dB); amp:fender-65-twin-reverb BRIGHT (dead, -200 dB); amp:friedman-be-100-deluxe BRIGHT (dead, -200 dB); amp:hartke-lh500 BRITE (dead, -200 dB); amp:morgan-ac20 BRIGHT (dead, -200 dB); amp:peavey-6505-1992-original BRIGHT (dead, -200 dB); amp:roland-jc-120 BRI (dead, -200 dB); amp:roland-jc-120 BRI (dead, -200 dB); amp:roland-jc-40 BRI (dead, -200 dB); amp:soldano-astro-20 BRIGHT (dead, -200 dB); amp:soldano-slo-100 BRIGHT (dead, -200 dB); amp:soldano-slo-30 BRIGHT (dead, -200 dB); amp:two-rock-classic-reverb-signature BRIGHT (dead, -200 dB); amp:vox-ac30cc2 BRILLIANCE (dead, -200 dB)
- amp: depth not applied around the capture (22): amp:ceriatone-king-kong DEEP (dead, -200 dB); amp:ceriatone-molecular-50 DEPTH (dead, -200 dB); amp:diezel-hagen DEEP (dead, -200 dB); amp:diezel-herbert-amp INTENSITY (dead, -200 dB); amp:diezel-herbert-amp DEEP (dead, -200 dB); amp:diezel-vh4-amp DEEP (dead, -200 dB); amp:engl-powerball-ii DEPTH PUNCH (dead, -200 dB); amp:engl-savage-120-mkii DEPTH BOOST (dead, -200 dB); amp:fender-64-vibroverb INTENSITY (dead, -200 dB); amp:fender-65-deluxe-reverb INTENSITY (dead, -200 dB); amp:fender-65-princeton-reverb INTENSITY (dead, -200 dB); amp:fender-65-super-reverb INTENSITY (dead, -200 dB); amp:fender-65-twin-reverb INTENSITY (dead, -200 dB); amp:fender-tone-master-deluxe-reverb INTENSITY (dead, -200 dB); amp:roland-jc-120 DEPTH (dead, -200 dB); amp:roland-jc-40 DEPTH (dead, -200 dB); amp:soldano-astro-20 DEPTH (dead, -200 dB); amp:soldano-slo-100 DEPTH (dead, -200 dB); amp:soldano-slo-30 DEPTH (dead, -200 dB); amp:tone-king-imperial-mkii DEPTH (dead, -200 dB); amp:vox-ac15c1 DEPTH (dead, -200 dB); amp:vox-ac30cc2 DEPTH (dead, -200 dB)
- amp: mode not applied around the capture (15): amp:darkglass-microtubes-900-v2 VMT B3K (dead, -200 dB); amp:driftwood-purple-nightmare-amp MODE (dead, -200 dB); amp:fender-champion-40 FX SELECT (dead, -200 dB); amp:friedman-be-100-deluxe MODE (dead, -200 dB); amp:marshall-dsl100hr OD1 OD2 (dead, -200 dB); amp:marshall-dsl100hr CLEAN CRUNCH (dead, -200 dB); amp:marshall-dsl40cr CLEAN CRUNCH (dead, -200 dB); amp:marshall-dsl40cr OD1 OD2 (dead, -200 dB); amp:marshall-jvm410h CLEAN MODE (dead, -200 dB); amp:orange-rockerverb-50-mkiii MODE (dead, -200 dB); amp:peavey-bandit-112 MODE (dead, -200 dB); amp:roland-jc-120 MODE (dead, -200 dB); amp:roland-jc-40 VIB/CHORUS (dead, -200 dB); amp:soldano-slo-100 MODE (dead, -200 dB); amp:soldano-slo-30 MODE (dead, -200 dB)
- amp: tone not applied around the capture (14): amp:boss-katana-artist-gen-3 GLOBAL EQ (dead, -200 dB); amp:darkglass-microtubes-900-v2 TONE (dead, -200 dB); amp:driftwood-purple-nightmare-amp TONE (dead, -200 dB); amp:engl-savage-120-mkii TONE BALANCE (dead, -200 dB); amp:orange-dual-terror TONE (dead, -200 dB); amp:orange-tiny-terror TONE (dead, -200 dB); amp:peavey-invective-120 TONE (dead, -200 dB); amp:roland-blues-cube-hot TONE (dead, -200 dB); amp:soldano-astro-20 TONE (dead, -200 dB); amp:tone-king-imperial-mkii TONE (dead, -200 dB); amp:two-rock-classic-reverb-signature EQ1 (dead, -200 dB); amp:vox-ac15c1 TONE CUT (dead, -200 dB); amp:vox-ac30cc2 REVERB TONE (dead, -200 dB); amp:vox-ac30cc2 TONE (dead, -200 dB)
- amp: rate not applied around the capture (11): amp:fender-64-vibroverb SPEED (dead, -200 dB); amp:fender-65-deluxe-reverb SPEED (dead, -200 dB); amp:fender-65-princeton-reverb SPEED (dead, -200 dB); amp:fender-65-super-reverb SPEED (dead, -200 dB); amp:fender-65-twin-reverb SPEED (dead, -200 dB); amp:fender-tone-master-deluxe-reverb SPEED (dead, -200 dB); amp:roland-jc-120 SPEED (dead, -200 dB); amp:roland-jc-40 SPEED (dead, -200 dB); amp:tone-king-imperial-mkii SPEED (dead, -200 dB); amp:vox-ac15c1 SPEED (dead, -200 dB); amp:vox-ac30cc2 SPEED (dead, -200 dB)
- amp: mid_freq not applied around the capture (8): amp:aguilar-tone-hammer-500 MID FREQ (dead, -200 dB); amp:ampeg-svt-7-pro FREQUENCY (dead, -200 dB); amp:ampeg-svt-cl FREQUENCY (dead, -200 dB); amp:ashdown-abm-600-evo-iv MID FREQ (dead, -200 dB); amp:ebs-reidmar-752 FREQ. (dead, -200 dB); amp:eden-wt800 MID FREQ (dead, -200 dB); amp:fender-bassman-800 FREQ (dead, -200 dB); amp:fender-super-bassman FREQ (dead, -200 dB)
- amp: q not applied around the capture (7): amp:boss-katana-artist-gen-3 RESONANCE (dead, -200 dB); amp:driftwood-purple-nightmare-amp RUMBLE (dead, -200 dB); amp:marshall-dsl100hr RESONANCE (dead, -200 dB); amp:marshall-dsl40cr RESONANCE (dead, -200 dB); amp:marshall-jvm410h RESONANCE (dead, -200 dB); amp:peavey-6505-1992-original RESONANCE (dead, -200 dB); amp:peavey-invective-120 RESONANCE (dead, -200 dB)
- amp: lomid not applied around the capture (6): amp:aguilar-ag-700 LOW MID (dead, -200 dB); amp:gallien-krueger-legacy-800 LO MID (dead, -200 dB); amp:gallien-krueger-mb800 LO-MID (dead, -200 dB); amp:markbass-little-mark-iv MID LOW (dead, -200 dB); amp:markbass-little-mark-vintage MID LOW (dead, -200 dB); amp:mesa-boogie-subway-d-800 LOW MID (dead, -200 dB)
- amp: shape not applied around the capture (5): amp:ashdown-abm-600-evo-iv SHAPE (dead, -200 dB); amp:marshall-dsl100hr TONE SHIFT (dead, -200 dB); amp:marshall-dsl40cr TONE SHIFT (dead, -200 dB); amp:orange-th30 SHAPE (dead, -200 dB); amp:orange-thunderverb-50 SHAPE (dead, -200 dB)
- amp: gain_range not applied around the capture (4): amp:bad-cat-hot-cat-50 GAIN RANGE (dead, -200 dB); amp:diezel-herbert-amp GAIN RANGE (dead, -200 dB); amp:driftwood-purple-nightmare-amp GAIN RANGE (dead, -200 dB); amp:engl-e530 GAIN LO/HI (dead, -200 dB)
- amp: time not applied around the capture (4): amp:boss-katana-50-gen-3 DELAY (dead, -200 dB); amp:boss-katana-50-gen-3 FX DELAY (dead, -200 dB); amp:boss-katana-artist-gen-3 DELAY (dead, -200 dB); amp:boss-katana-artist-gen-3 FX DELAY (dead, -200 dB)
- amp: blend not applied around the capture (4): amp:darkglass-alpha-omega-900 BLEND (dead, -200 dB); amp:darkglass-microtubes-900-v2 BLEND (dead, -200 dB); amp:fender-bassman-800 BLEND (dead, -200 dB); amp:fender-super-bassman BLEND (dead, -200 dB)
- amp: wet not applied around the capture (3): amp:ampeg-svt-7-pro FX MIX (dead, -200 dB); amp:boss-katana-artist-gen-3 DELAY LEVEL (dead, -200 dB); amp:fender-champion-40 FX LEVEL (dead, -200 dB)
- amp: threshold not applied around the capture (3): amp:bugera-333xl-infinium NOISE GATE (dead, -200 dB); amp:ebs-reidmar-752 COMP/LIMIT (dead, -200 dB); amp:peavey-invective-120 THRESHOLD (dead, -200 dB)
- amp: presence not applied around the capture (3): amp:bugera-6262-infinium PRESENCE (dead, -200 dB); amp:engl-savage-120-mkii PRESENCE B (dead, -200 dB); amp:mesa-boogie-lone-star-2x12 PRESENCE (dead, -200 dB)
- amp: filter not applied around the capture (3): amp:ebs-reidmar-752 FILTER ACTIVE (dead, -200 dB); amp:markbass-little-mark-iv FILTER (dead, -200 dB); amp:markbass-little-mark-vintage FILTER (dead, -200 dB)
- amp: dry not applied around the capture (3): amp:engl-e530 CLEAN VOLUME (dead, -200 dB); amp:engl-powerball-ii CLEAN VOL-1 (dead, -200 dB); amp:engl-savage-120-mkii CLEAN VOL. (dead, -200 dB)
- amp: mid_boost not applied around the capture (3): amp:engl-fireball-100 MID BOOST (dead, -200 dB); amp:engl-powerball-ii MIDDLE BOOSTED (dead, -200 dB); amp:gallien-krueger-legacy-800 BUMP (dead, -200 dB)
- amp: boost not applied around the capture (3): amp:engl-ironball GAIN BOOST (dead, -200 dB); amp:peavey-bandit-112 BOOST (dead, -200 dB); amp:peavey-invective-120 ENABLE (dead, -200 dB)
- amp: bass_boost not applied around the capture (2): amp:ampeg-svt-7-pro ULTRA LO (dead, -200 dB); amp:ampeg-svt-cl LO (dead, -200 dB)
- amp: crunch not applied around the capture (2): amp:bugera-333xl-infinium CRUNCH (dead, -200 dB); amp:peavey-6505-1992-original CRUNCH (dead, -200 dB)
- amp: bite not applied around the capture (2): amp:ceriatone-king-kong BITE (dead, -200 dB); amp:darkglass-alpha-omega-900 BITE (dead, -200 dB)
- amp: ratio not applied around the capture (2): amp:darkglass-alpha-omega-900 COMP (dead, -200 dB); amp:darkglass-microtubes-900-v2 COMP (dead, -200 dB)
- amp: input not applied around the capture (2): amp:darkglass-exponent-500 INPUT (dead, -200 dB); amp:engl-savage-120-mkii INPUT LO/HI (dead, -200 dB)
- amp: tone2 not applied around the capture (2): amp:orange-dual-terror TONE (dead, -200 dB); amp:peavey-invective-120 TONE (dead, -200 dB)
- amp: boost_on not applied around the capture (2): amp:peavey-invective-120 ENABLE (dead, -200 dB); amp:roland-blues-cube-hot BOOST (dead, -200 dB)
- amp: amount not applied around the capture (1): amp:ampeg-svt-7-pro COMPRESSION (dead, -200 dB)
- amp: core_on not applied around the capture (1): amp:darkglass-alpha-omega-900 DISTORTION (dead, -200 dB)
- amp: growl not applied around the capture (1): amp:darkglass-alpha-omega-900 GROWL (dead, -200 dB)
- amp: gate not applied around the capture (1): amp:peavey-invective-120 ENABLE (dead, -200 dB)

### bass-preamp (6)

- positions do nothing (bite) (2): darkglass-alpha-omega BITE (near-dead, -24.5 dB); tech21-vtbassdi BITE (near-dead, -23.4 dB)
- positions do nothing (mid) (2): darkglass-microtubes-b7k-ultra LO MIDS (dead, -200 dB); darkglass-vintage-ultra LO MIDS (dead, -200 dB)
- role threshold not used by the family (1): mxr-m80 TRIGGER (dead, -54.1 dB)
- positions do nothing (gate) (1): mxr-m80 GATE (dead, -200 dB)

### boost (2)

- capture: not wired to the capture or around it (2): ehx-lpb1 BOOST (dead, -200 dB); xotic-ep VOLUME (dead, -200 dB)

### chorus (6)

- positions do nothing (mode) (4): fender-ht-chorus TYPE (dead, -200 dB); keeley-super-mod-workstation MOD SELECT 2 (dead, -200 dB); keeley-super-mod-workstation MOD SELECT 1 (dead, -200 dB); strymon-ola MODE (dead, -200 dB)
- positions do nothing (stage2_on) (1): keeley-super-mod-workstation MOD 2 (dead, -200 dB)
- positions do nothing (subdiv) (1): walrus-julianna DIV (dead, -200 dB)

### compressor (20)

- role attack not used by the family (6): mxr-m87 ATTACK (near-dead, -22.9 dB); origin-cali76-compact-deluxe ATTACK (near-dead, -32.6 dB); origin-cali76-fet-comp ATTACK (near-dead, -32.2 dB); ua-1176 ATTACK (near-dead, -22.6 dB); walrus-deepsix ATTACK (near-dead, -23.7 dB); wampler-ego ATTACK (near-dead, -24.4 dB)
- role ratio not used by the family (4): mxr-m87 RATIO (near-dead, -23.9 dB); origin-cali76-bass RATIO (near-dead, -35 dB); origin-cali76-compact-deluxe RATIO (near-dead, -35.1 dB); origin-cali76-fet-comp RATIO (near-dead, -33.8 dB)
- capture: not wired to the capture or around it (3): xotic-sp BLEND (dead, -200 dB); xotic-sp VOLUME (dead, -200 dB); xotic-sp COMPRESSION (dead, -200 dB)
- positions do nothing (ratio) (2): darkglass-hyper-luminal RATIO (near-dead, -28.3 dB); ua-1176 RATIO (near-dead, -24 dB)
- positions do nothing (order) (1): keeley-aria FX ORDER (dead, -200 dB)
- positions do nothing (amount) (1): keeley-aria DRIVE RANGE (dead, -200 dB)
- role clip not used by the family (1): keeley-compressor-4-knob CLIPPING (dead, -200 dB)
- positions do nothing (boost) (1): strymon-compadre BOOST (dead, -200 dB)
- positions do nothing (stage2_on) (1): ua-max COMP 2 (dead, -200 dB)

### delay-analog (2)

- role echo_time not used by the family (1): analogman-ardx20 TIME (dead, -200 dB)
- positions do nothing (mode) (1): boss-dm2w MODE (dead, -200 dB)

### delay-digital (31)

- positions do nothing (mode) (7): chasebliss-habit MODE (dead, -200 dB); chasebliss-habit MODE 2 (dead, -200 dB); chasebliss-habit MODE 3 (dead, -200 dB); chasebliss-thermae MODE (dead, -200 dB); chasebliss-thermae MODE 2 (dead, -200 dB); earthquaker-avalanche-run MODE (dead, -200 dB); keeley-eccos MODE (dead, -200 dB)
- positions do nothing (time) (6): earthquaker-disaster-transport-sr DELAY A (dead, -200 dB); earthquaker-disaster-transport-sr DELAY B (dead, -200 dB); mooer-ocean-machine DELAYB (dead, -200 dB); mooer-ocean-machine DELAYA (dead, -200 dB); mooer-ocean-machine DELAYB (dead, -200 dB); mooer-ocean-machine DELAYA (dead, -200 dB)
- positions do nothing (feedback) (5): eventide-timefactor REPEAT (dead, -200 dB); strymon-volante FEEDBACK 1 (dead, -200 dB); strymon-volante FEEDBACK 2 (dead, -200 dB); strymon-volante FEEDBACK 3 (dead, -200 dB); strymon-volante FEEDBACK 4 (dead, -200 dB)
- positions do nothing (subdiv) (3): chasebliss-thermae (TAP) (dead, -200 dB); source-audio-collider SUBDIVISION (dead, -200 dB); source-audio-nemesis SUBDIVISION (dead, -200 dB)
- positions do nothing (type) (2): jhs-3-series-delay TYPE (dead, -200 dB); mooer-ocean-machine REVERB (dead, -200 dB)
- role type not used by the family (2): source-audio-collider TYPE (dead, -200 dB); source-audio-nemesis TYPE (dead, -200 dB)
- positions do nothing (stage2_on) (1): boss-dd500 B (dead, -200 dB)
- role rate not used by the family (1): danelectro-back-talk SPEED (dead, -200 dB)
- positions do nothing (decay) (1): mooer-ocean-machine REVERB (dead, -200 dB)
- role voice not used by the family (1): mxr-joshua VOICE (dead, -200 dB)
- positions do nothing (amb_on) (1): source-audio-collider REVERB (dead, -200 dB)
- positions do nothing (rate) (1): strymon-volante SPEED (dead, -200 dB)

### delay-tape (12)

- positions do nothing (mode) (7): boss-re2 MODE (dead, -200 dB); catalinbread-echorec PROGRAM SELECT (dead, -200 dB); fender-ht-delay TYPE (dead, -200 dB); keeley-halo MODE (dead, -200 dB); strymon-elcap MODE (dead, -200 dB); strymon-elcap-v2 MODE (dead, -200 dB); ua-galaxy MODE (dead, -200 dB)
- role mix not used by the family (1): chasebliss-generation-loss-mk2 VOLUME (RAMP) (dead, -200 dB)
- role voice not used by the family (1): chasebliss-generation-loss-mk2 MODEL (dead, -200 dB)
- positions do nothing (dry) (1): chasebliss-generation-loss-mk2 DRY (dead, -200 dB)
- positions do nothing (stage2_on) (1): keeley-halo B (dead, -200 dB)
- positions do nothing (subdiv) (1): wampler-tapeecho SUB DIVISIONS (dead, -200 dB)

### distortion-hard (26)

- capture: not wired to the capture or around it (19): boss-ds1 TONE (dead, -200 dB); boss-ds1 DIST (dead, -200 dB); boss-ds1 LEVEL (dead, -200 dB); boss-hm2w LEVEL (dead, -200 dB); boss-hm2w L (dead, -200 dB); boss-hm2w H (dead, -200 dB); boss-hm2w DIST. (dead, -200 dB); boss-mt2 LEVEL (dead, -200 dB); boss-mt2 LOW (dead, -200 dB); boss-mt2 HIGH (dead, -200 dB); boss-mt2 MID FREQ (dead, -200 dB); boss-mt2 MIDDLE (dead, -200 dB); boss-mt2 DIST (dead, -200 dB); mxr-m78 CRUNCH (dead, -200 dB); mxr-m78 TONE (dead, -200 dB); mxr-m78 OUTPUT (dead, -200 dB); proco-rat-2 DISTORTION (dead, -200 dB); proco-rat-2 FILTER (dead, -200 dB); proco-rat-2 VOLUME (dead, -200 dB)
- positions do nothing (boost) (2): fender-mtgla-tube BOOST (dead, -200 dB); wampler-triplewreck BOOST (dead, -200 dB)
- role mode not used by the family (1): boss-ds2 TURBO (dead, -200 dB)
- positions do nothing (gain_range) (1): jhs-3-series-dist GAIN (dead, -200 dB)
- positions do nothing (gate) (1): mxr-m116 GATE (dead, -200 dB)
- positions do nothing (gain) (1): wampler-ratsbane GAIN (dead, -200 dB)
- positions do nothing (voice) (1): wampler-triplewreck VOICING (dead, -200 dB)

### flanger (3)

- role mode not used by the family (1): boss-bf3 MODE (dead, -200 dB)
- positions do nothing (feedback) (1): strymon-orbit FEEDBACK (dead, -200 dB)
- role mix not used by the family (1): strymon-orbit MIX (dead, -200 dB)

### fuzz-germanium (8)

- capture: not wired to the capture or around it (3): jhs-bender VOLUME (dead, -200 dB); jhs-bender TONE (dead, -200 dB); jhs-bender ATTACK (dead, -200 dB)
- positions do nothing (order) (2): jhs-kilt-v1 ORDER (dead, -200 dB); keeley-monterey ORDER (dead, -200 dB)
- role gate not used by the family (2): zvex-fuzzfactory GATE (dead, -200 dB); zvex-fuzzfactory-vexter GATE (dead, -200 dB)
- positions do nothing (mode) (1): behringer-sf300 MODE (dead, -200 dB)

### fuzz-muff (6)

- capture: not wired to the capture or around it (3): ehx-little-big-muff-pi VOLUME (dead, -200 dB); ehx-little-big-muff-pi TONE (dead, -200 dB); ehx-little-big-muff-pi SUSTAIN (dead, -200 dB)
- positions do nothing (tone) (1): ehx-big-muff-pi-tone-wicker TONE (dead, -200 dB)
- positions do nothing (gain) (1): ehx-germanium-big-muff-pi OVERDRIVE (dead, -200 dB)
- positions do nothing (order) (1): keeley-dark-side ORDER (dead, -200 dB)

### noise-gate (12)

- role threshold not used by the family (5): behringer-nr300 THRESH (dead, -45.5 dB); boss-ns2 THRESHOLD (near-dead, -37.2 dB); mxr-m195 TRIGGER (near-dead, -32.5 dB); tc-iron-curtain THRESHOLD (dead, -45.5 dB); tc-sentry THRESHOLD (dead, -45.5 dB)
- role release not used by the family (4): behringer-nr300 DECAY (dead, -200 dB); boss-ns2 DECAY (dead, -200 dB); tc-iron-curtain DECAY (dead, -200 dB); tc-sentry DECAY (dead, -200 dB)
- positions do nothing (mode) (2): behringer-nr300 MODE (dead, -200 dB); boss-ns2 MODE (dead, -200 dB)
- positions do nothing (range) (1): mxr-m135 HI TRIGGER RANGE (dead, -52 dB)

### octave (7)

- synth pedal rendered by the octave family (4): boss-sy1 TYPE (dead, -200 dB); earthquaker-bit-commander UP (dead, -200 dB); ehx-micro-synth OCTAVE (dead, -200 dB); source-audio-c4 PRESET (dead, -200 dB)
- pitch pedal rendered by the octave family (2): digitech-whammy-dt PITCH (dead, -200 dB); digitech-whammy-dt DROP TUNE (dead, -200 dB)
- octave pedal rendered by the octave family (1): ehx-pog2 DRY FX (dead, -200 dB)

### overdrive-amp (61)

- capture: not wired to the capture or around it (40): mxr-m77 TONE (dead, -200 dB); mxr-m77 100HZ (dead, -200 dB); mxr-m77 OUTPUT (dead, -200 dB); mxr-m77 BUMP (dead, -200 dB); mxr-m77 GAIN (dead, -200 dB); origin-revivaldrive VOLUME (dead, -200 dB); origin-revivaldrive LOWS (dead, -200 dB); origin-revivaldrive MORE|PRES (dead, -200 dB); origin-revivaldrive MORE|PRES (dead, -200 dB); origin-revivaldrive LOWS (dead, -200 dB); origin-revivaldrive VOLUME (dead, -200 dB); origin-revivaldrive OUTPUT (dead, -200 dB); origin-revivaldrive BLEND (dead, -200 dB); origin-revivaldrive GHOST (dead, -200 dB); origin-revivaldrive GHOST (dead, -200 dB); origin-revivaldrive BLEND (dead, -200 dB); origin-revivaldrive OUTPUT (dead, -200 dB); origin-revivaldrive BRIGHT-CAP (dead, -200 dB); origin-revivaldrive MID LEVEL (dead, -200 dB); origin-revivaldrive PREAMP (dead, -200 dB); origin-revivaldrive MID FREQ (dead, -200 dB); origin-revivaldrive MID ASSIGN (dead, -200 dB); origin-revivaldrive DRY GAIN (dead, -200 dB); origin-revivaldrive RE-AMP EQ (dead, -200 dB); origin-revivaldrive HI SHELF (dead, -200 dB); origin-revivaldrive PREAMP (dead, -200 dB); origin-revivaldrive BRI-CAP CUT (dead, -200 dB); origin-revivaldrive BRIGHT-CAP (dead, -200 dB); origin-revivaldrive CHANNEL (dead, -200 dB); ua-ruby VOLUME (dead, -200 dB); ua-ruby CUT (dead, -200 dB); ua-ruby OUTPUT (dead, -200 dB); ua-ruby SPEAKER (dead, -200 dB); ua-ruby MODE (dead, -200 dB); ua-ruby CHANNEL (dead, -200 dB); ua-ruby BASS (dead, -200 dB); ua-ruby TREBLE (dead, -200 dB); xotic-bb TREBLE (dead, -200 dB); xotic-bb VOLUME (dead, -200 dB); xotic-bb BASS (dead, -200 dB)
- positions do nothing (boost) (4): wampler-plexideluxe BOOST (dead, -200 dB); wampler-sovereign BOOST (dead, -200 dB); zvex-boxofrock BOOST (dead, -200 dB); zvex-boxofrock-vexter BOOST (dead, -200 dB)
- positions do nothing (voice) (3): chasebliss-brothers VOICE (dead, -200 dB); chasebliss-brothers VOICE 2 (dead, -200 dB); strymon-sunset B (dead, -200 dB)
- positions do nothing (gain) (3): jhs-superbolt-v2 GAIN (dead, -200 dB); strymon-riverside GAIN (dead, -200 dB); tech21-sansamp-classic 3 (dead, -200 dB)
- positions do nothing (mode) (2): tech21-sansamp-classic MODE (near-dead, -22.7 dB); wampler-euphoria MODE (dead, -200 dB)
- role mid_freq not used by the family (1): ampeg-sgt-di MID / FREQ (dead, -200 dB)
- positions do nothing (bass_boost) (1): ampeg-sgt-di ULTRA LO (dead, -200 dB)
- positions do nothing (bright) (1): ampeg-sgt-di ULTRA HI (dead, -200 dB)
- role mode not used by the family (1): boss-bc2 SOUND (dead, -200 dB)
- positions do nothing (tone) (1): ehx-hot-tubes TONE (dead, -200 dB)
- positions do nothing (mid_boost) (1): tech21-sansamp-classic 2 (dead, -200 dB)
- positions do nothing (treble) (1): tech21-sansamp-classic 5 (dead, -200 dB)
- positions do nothing (order) (1): xotic-bbplus ORDER (dead, -200 dB)
- positions do nothing (amount) (1): xotic-bbplus COMP (dead, -200 dB)

### overdrive-soft (17)

- capture: not wired to the capture or around it (14): boss-sd1 LEVEL (dead, -200 dB); boss-sd1 DRIVE (dead, -200 dB); boss-sd1 TONE (dead, -200 dB); earthquaker-plumes LEVEL (dead, -200 dB); earthquaker-plumes MODE (dead, -200 dB); earthquaker-plumes GAIN (dead, -200 dB); earthquaker-plumes TONE (dead, -200 dB); ibanez-ts9 LEVEL (dead, -200 dB); ibanez-tube-screamer-mini TONE (dead, -200 dB); ibanez-tube-screamer-mini LEVEL (dead, -200 dB); ibanez-tube-screamer-mini OVERDRIVE (dead, -200 dB); maxon-od808 DRIVE (dead, -200 dB); maxon-od808 BALANCE (dead, -200 dB); maxon-od808 TONE (dead, -200 dB)
- positions do nothing (gain) (2): jhs-3-series-overdrive GAIN (dead, -200 dB); jhs-3-series-screamer +/- (dead, -200 dB)
- positions do nothing (clip) (1): wampler-belle CLIPPING (near-dead, -31.5 dB)

### overdrive-transparent (28)

- capture: not wired to the capture or around it (15): analogman-prince-of-tone V (dead, -200 dB); analogman-prince-of-tone MODE (dead, -200 dB); klon-centaur GAIN (dead, -200 dB); klon-centaur TREBLE (dead, -200 dB); klon-centaur OUTPUT (dead, -200 dB); wampler-pantheon BASS (dead, -200 dB); wampler-pantheon TREBLE (dead, -200 dB); wampler-pantheon PRESENCE (dead, -200 dB); wampler-pantheon VOLUME (dead, -200 dB); wampler-pantheon GAIN (dead, -200 dB); wampler-pantheon GAIN LEVEL (dead, -200 dB); wampler-pantheon OVERDRIVE VOICE (dead, -200 dB); wampler-tumnus GAIN (dead, -200 dB); wampler-tumnus TREBLE (dead, -200 dB); wampler-tumnus VOLUME (dead, -200 dB)
- positions do nothing (order) (3): fulltone-full-drive-fd-3 ORDER (dead, -200 dB); jhs-double-barrel-v4 ORDER (dead, -200 dB); xotic-acplus ORDER (dead, -200 dB)
- positions do nothing (gain) (3): jhs-double-barrel-v4 GAIN 2 (dead, -200 dB); jhs-double-barrel-v4 GAIN (dead, -200 dB); jhs-morning-glory-v4 GAIN (dead, -200 dB)
- positions do nothing (clip) (2): fulltone-full-drive-v2 CLIPPING (near-dead, -32.4 dB); keeley-oxblood CLIPPING (near-dead, -30 dB)
- positions do nothing (mode) (2): jhs-notaklon -/+ (dead, -200 dB); wampler-tumnus-deluxe MODE (dead, -200 dB)
- positions do nothing (boost) (1): fulltone-full-drive-fd-3 BOOST (dead, -200 dB)
- positions do nothing (amount) (1): xotic-acplus COMP (near-dead, -35.1 dB)
- positions do nothing (boost_on) (1): xotic-acplus BOOST (dead, -200 dB)

### reverb (9)

- positions do nothing (mode) (3): chasebliss-dark-world MODE 2 (dead, -200 dB); fender-ht-reverb TYPE (dead, -200 dB); source-audio-true-spring MODE (dead, -200 dB)
- positions do nothing (stage2_on) (2): chasebliss-dark-world W (dead, -200 dB); strymon-bigsky-mx B (dead, -200 dB)
- role type not used by the family (2): source-audio-ventris TYPE (dead, -200 dB); strymon-bigsky-mx TYPE (dead, -200 dB)
- role mode not used by the family (1): ehx-cathedral MODE (dead, -200 dB)
- positions do nothing (freeze) (1): eventide-blackhole FREEZE (dead, -200 dB)

### thru (12)

- no DSP family (sound passes through) (12): chasebliss-lossy FREEZE (dead, -200 dB); chasebliss-mood BYPASS 2 (dead, -200 dB); chasebliss-mood-mk2 BYPASS 2 (dead, -200 dB); chasebliss-onward FREEZE (dead, -200 dB); eventide-modfactor TYPE (dead, -200 dB); line6-helix BYPASS 2 (dead, -200 dB); line6-helix-lt BYPASS 2 (dead, -200 dB); tech21-flyrig-5 BOOST (dead, -200 dB); tech21-flyrig-5 PLEXI (dead, -200 dB); ua-astra MODE (dead, -200 dB); ua-del-verb DELAY (dead, -200 dB); ua-del-verb REVERB | TAP (dead, -200 dB)

### tremolo (2)

- positions do nothing (decay) (1): strymon-flint-v2 REVERB (dead, -200 dB)
- positions do nothing (stage2_on) (1): strymon-flint-v2 BYPASS 2 (dead, -200 dB)

### vibe (5)

- role mix not used by the family (1): chasebliss-warped-vinyl-mk2 MIX (dead, -200 dB)
- positions do nothing (subdiv) (1): chasebliss-warped-vinyl-mk2 DIVISION (dead, -200 dB)
- positions do nothing (shape) (1): chasebliss-warped-vinyl-mk2 SHAPE 2 (dead, -200 dB)
- positions do nothing (rate) (1): strymon-lex SPEED TOGGLE (dead, -200 dB)
- positions do nothing (mode) (1): tcelectronic-shaker MODE (dead, -200 dB)

### wah (3)

- role threshold not used by the family (1): aguilar-filter-twin THRESHOLD (near-dead, -39.8 dB)
- role mode not used by the family (1): line6-fm4 MODE (dead, -200 dB)
- role sens not used by the family (1): vox-bigbadwah DRIVE (dead, -200 dB)
