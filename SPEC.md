# Bubble Foundry — SPEC (first prototype)

Source brief: `docs/Bubble_Foundry_Brief.pdf`. Code and visual rules: `CLAUDE.md`. Deliverable: one self-contained `index.html`.
Status: **v2, approved by the user 2026-12-24** (critic's fixes folded in; see §2.12). Decisions marked **[tune]** are ear-tuned starting values; **[stylised]** marks non-water extrapolation.

## 1. Goals and non-goals

**Goals** (from the brief): every water sound is a population of synthesised bubbles; the faucet can be performed by hand; there are six liquids plus depth, all believable; and seamless loops and stems are ready for game ambience. Prototype scope: **M1–M4 in full, plus the core of M5**: live recording to WAV, seamless loop export, three stems (bubbles / splash / vessel) and six built-in presets.

**Non-goals for this prototype:** MIDI marimba, microphone flow control, Fracture link, carbonation/champagne mode, reference-recording auto-tuning, mobile/touch layout polish, Safari support guarantees, compressed export formats.
**Cheap extra (optional, not a gate):** a "snap to scale" toggle for the Bubble tool (chromatic / major pentatonic). It picks r so that f0 lands on the nearest note.

## 2. Critique of the brief, and decisions with reasons

### 2.1 Things the brief leaves ambiguous, resolved here
1. **Pointer conflict.** "Click to spawn" (M1), "click to drop" (Drip), "cursor aims faucet" and "drag through liquid" (Hand) all fight over the same pointer. → One **active pointer tool**: Bubble · Drip · Faucet · Hand (keys 1–4, buttons in the left panel). Rain, Boil and Vent are ambient sources with on/off switches and sliders, and they run alongside any tool.
2. **A rising bubble is mostly silent.** A bubble rings once when it forms (in the first tens of ms) and may sound again when it bursts. The audible chirp is van den Doel's term. The pressure change while the bubble rises is far too small to hear within one ring. → A voice's pitch is fixed when it spawns (from its depth at formation) and the chirp is added on top. The particle that rises afterwards is visual only until it bursts. The flash follows the voice envelope, not the particle's lifetime.
3. **Liquid density changes pitch.** Minnaert gives f0 = (1/2πr)·√(3γP/ρ). The brief's 3.26 m/s is that formula for water at 1 atm (γ=1.4 gives 3.28). → Pitch scales with √(ρ_water/ρ_liquid). Mud and lava therefore ring lower from physics alone, and the hydrostatic pressure term uses the liquid's own ρ. *(The brief's rule of "+1.4× at 10 m" holds for water.)*
4. **What "depth" means.** → For Pond and Open ocean, the Depth control (0.1–30 m) sets the real depth of the bottom. Glass, pot and tub use their real fill depth (fill × rim height) and the Depth control is disabled for them. A bubble formed at fraction y of the liquid depth has h = y·depth, and P = P0 + ρ·g·h.
5. **Real-time loop export is slow and not repeatable.** → Loop export is an **offline render** of the current settings. It is deterministic (seeded PRNG), runs faster than real time, and contains no live gestures. Live gestures are captured by the separate **Record** button (real time). See Q2.
6. **Sources start from silence.** A loop rendered from cold has a fade-in. → Loop render uses a 4 s pre-roll (sim and audio), which is thrown away.

### 2.2 Bubble model (after van den Doel 2005, "Physically based models for liquid sounds")
- `f0(r, h, liq) = (3.26 / r) · √(P/P0) · √(1000/ρ_liq)`, with r in m and P = P0 + ρ_liq·g·h, P0 = 101325 Pa. A 1 mm bubble at the surface in water gives 3260 Hz.
- Decay rate `d(r) = (0.13/r + 0.0072 · r^-1.5) · liq.dampMul` in s⁻¹, r in m (van den Doel 2005, r-form). At 1 mm d ≈ 358 s⁻¹ (e-fold 2.8 ms); at 0.5 mm ≈ 904 s⁻¹ (1.1 ms); at 3 mm ≈ 90 s⁻¹ (11 ms). The r-form is kept (not the f-form) so `dampMul` alone sets the liquid's damping ratio (M3.2 = ×3 for mud).
- Chirp: `f(t) = f0 · (1 + σ·t)`, with σ = ε·d. ε = 0.1 for formation bubbles, 0.25–0.6 for impact-entrained bubbles (drip/rain/faucet plinks) **[tune]**. Chirp is clamped at 2× f0. Implemented as a per-sample linear frequency ramp on a table oscillator (exact for the linear chirp). 0.3 ms attack on every voice so onsets never click.
- Amplitude: `a = gain_source · (r / 1mm)^α · jitter`, with α = 0.35 **[tune]** (bigger bubbles are already louder through their longer decay). Jitter: ±25 % on gain and ±3 % on f0 for every bubble (brief risk "too clean").
- Voice life ends when the envelope falls below −80 dB, or after 2.5 s at most.

### 2.3 Voice engine (AudioWorklet)
- **Pool: 1024 voices** in Struct-of-Arrays `Float32Array`s: cos/sin rotator state, rotator coefficients, amplitude, decay multiplier, chirp step, pan L/R, bus, id. If the pool is full, the new voice steals the quietest active voice.
- **Synthesis: complex rotator, not `Math.sin`.** Each voice costs about 6 multiply-adds per sample. The chirp updates the rotator coefficient once per 128-frame block, which is inaudible over a 3 ms step. The rotator is renormalised once per block. Nothing is allocated in `process()`.
- **Statistical fallback layer.** If the requested spawn rate exceeds the budget, the excess bubbles are not voiced. The budget is reached when active voices are above 75 % of the pool, or a source asks for more than 4000 bubbles/s. Each excess bubble's energy (a²/2d) goes into an 8-band noise bank instead. The bands are octaves centred 125 Hz–16 kHz and each band's gain is smoothed over 50 ms. Loudness is matched to the voiced path (AC M2.4).
- **Sample-accurate scheduling.** The main thread batches spawn events per animation frame. Each event carries `t` = audio time + 1 frame of lookahead (about 20 ms) + its offset within the frame. Events are not quantised to a 16 ms grid, which would make dense rain sound like a machine gun.
- **Buses (stems).** Every voice and layer writes to one bus:
  - **bubbles**: voices, the statistical layer and hydrophone rumble.
  - **splash**: impact and pop transients, sediment and lava hiss layers, and hand wash noise.
  - **vessel**: air-column resonator plus container body resonance. This is a parallel wet path fed by bubbles+splash.

  Everything is linear and post-listener, so **mix = bubbles + splash + vessel** exactly. The worklet has 4 stereo outputs (mix, bubbles, splash, vessel).

### 2.4 Listener crossfade
The listener position is a draggable mic marker in the tank, mirrored by the right-panel slider. m = smoothstep over ±4 % of tank height around the surface (0 = air, 1 = hydrophone). Gains are equal-power: air·cos(m·π/2), hydro·sin(m·π/2).
- **Air mic** (user decision): bubbles get a gentle muffle by default, about −6 dB above 4 kHz (dry·g + lowpass·(1−g)). A Muffle slider runs from that to a full 2-pole low-pass at 1.8 kHz. Air bubbles are at −3 dB; splash is at 0 dB.
- **Hydrophone**: bubbles are full band at +3 dB, splash is at −12 dB, and a rumble is added. The rumble is brown noise low-passed at 120 Hz, with level following a 1 s average of bubble activity.

### 2.5 Vessel and container
- **Air column** (glass, pot and tub only): a closed–open pipe. `f1 = c / (4·(L + 0.6·a))`, with c = 343 m/s, L = rim height − fill level, and a = vessel radius. It is two biquad band-passes at f1 and 3·f1, with Q 12 and 6 **[tune]**. The frequency glides with a 30 ms smoother. The fill level rises with faucet volume (flow integrated over time ÷ vessel cross-section). A 15 cm glass goes from about 520 Hz empty to over 3 kHz nearly full. A Reset fill button is provided.
- **Body resonance**: 3 short resonators per container (decay under 150 ms) **[tune]**.

| Container | Size (rim h × radius) | Body modes (Hz) | Air column |
|---|---|---|---|
| Glass | 0.15 × 0.035 m | 1250, 2900, 5100 | yes |
| Metal pot | 0.20 × 0.11 m | 420, 1180, 2650 | yes |
| Porcelain tub | 0.5 × 0.7 m | 180, 520, 1300 | yes (weak) |
| Pond | 1.5 m deep | none | no; extra low-mid diffuse damping |
| Open ocean | Depth control | none | no |

### 2.6 Liquid table (one marked constants table in the file)
| Liquid | ρ kg/m³ | μ Pa·s | dampMul | riseMul | sizeMul | dome (0–1) | Extra layers | Label |
|---|---|---|---|---|---|---|---|---|
| Water | 1000 | 0.001 | 1.0 | 1.0 | 1.0 | 0 | none | measured |
| Salt water | 1025 | 0.0011 | 1.0 | 1.0 | 0.8 (less coalescence) | 0 | none | measured |
| Oil | 900 | 0.05 | 2.5 | 0.7 | 1.2 | 0.1 | none | [stylised] |
| Honey | 1420 | 5 | 6.0 | 0.05 | 2.0 | 0.6 | none | [stylised] |
| Mud | 1600 | 2 | 3.0 | 0.15 | 2.5 | 0.8 | sediment noise (brown, low-passed at 400 Hz, on splash bus) | [stylised] |
| Lava | 2700 | 100 | 4.0 | 0.04 | 4.0 | 1.0 | hiss (high-passed at 3 kHz) + crackle impulses | [stylised] |

- **Rise speed** (physics): water uses a tabulated terminal-velocity curve for slightly contaminated water (Clift-style; ≈0.02 m/s at 0.1 mm, 0.2 m/s at 1 mm, ≈0.25 m/s at 1.5–5 mm, 0.31 m/s at 10 mm). Other liquids: v = min(v_water·riseMul, Stokes 2Δρgr²/(9μ)).
- **Rise speed** (simulation, user decision Q-viscous): in viscous liquids the drawn/simulated rise is floored at 50 % of water speed for r ≥ 2 mm (25 % below), and simulated motion treats the tank as at most 0.6 m deep, so bubbles surface and gloop within a few seconds. Labelled **[stylised]** in the UI. `BF.physics.riseSpeed` still returns the unfloored physical value.
- **Dome and gloop**: if dome > 0, a bubble with r > 3 mm that reaches the surface swells into a cap for (0.2–1.5 s)·dome. It then bursts: a pop transient goes to splash, and a low "gloop" voice goes to bubbles. The gloop is a voice with f = 40–200 Hz (∝ 1/cap radius) and heavy damping **[stylised]**.
- In water, a bubble with r > 2 mm that reaches the surface bursts with a small pop and splash.

### 2.7 Sources (size distributions)
Each source draws r from a log-normal distribution (median, spread), then reweights it by the editable **size curve**. The curve is 8 points over r = 0.2–10 mm on a log scale and acts as a multiplier on probability. It is global and applies to all sources. Rates and sizes below are **[tune]**.
- **Bubble tool**: a click spawns one bubble at the cursor. The radius slider runs 0.25–10 mm and the mouse wheel adjusts it.
- **Drip**: a click drops one drop, and an auto-rate slider runs 0–10 /s. Drop size is 1–6 mm. Impact gives a splash transient. The chance of an entrapped "plink" bubble is 0.6 **[tune]**, with r ≈ 0.4·drop r ±30 %.
- **Rain**: Poisson drops at intensity 0–10000 /s over the full width. Drop size 0.5–3 mm. Each drop is a smaller copy of the drip model. Rain on a pond must not be pure plinks: the entrapment chance falls with drop size.
- **Vent**: a bottom nozzle (position set by x slider). Rate is 0.5–50 bursts/s, burst size 2–15 mm, and an option adds a chain of smaller daughters.
- **Boil**, heat 0–100 %:
  - Below 40 %: sub-mm cavitation bubbles at the bottom that collapse on the spot. These are short, bright, crackling voices with dampMul ×3 and are never released to rise.
  - 40–70 %: a crossfade between the two.
  - Above 70 %: 2–8 mm bubbles that rise and burst, plus a rolling statistical layer.
- **Faucet**: the cursor x sets the stream position, and the height above the surface sets the fall height H. The wheel (and pointer pressure if present) sets flow Q from 0–1, shown as 0–8 L/min. Impact speed is v = √(2gH).
  - Below Q = 0.12, the stream breaks into drips at a rate ∝ Q (drip model).
  - Above that, it is a continuous stream: the entrainment rate is ∝ Q·v², the median r falls as v rises, and a continuous splash noise ∝ Q·v is added.
  - Fill rises with Q when the container has an air column.
- **Hand**: dragging below the surface entrains bubbles at a rate ∝ drag speed. Crossing the surface causes a splash burst plus a cluster of bubbles. Dragging creates surface ripples (visual).

### 2.8 Simulation and determinism
The main-thread sim is a pure `step(state, dt)` with a fixed dt of 1/120 s. It uses an accumulator under rAF and a seeded mulberry32 PRNG. Up to 4000 particles are drawn, and beyond that bubbles are audio-only. Offline export runs the same `step` headlessly and sends the worklet a timestamped event list before `startRendering()`.

### 2.9 Recording and loop export
- **Record**: the worklet copies its 4 outputs into preallocated 16384-frame chunks and transfers them to the main thread. Allocation happens once per chunk only. No SharedArrayBuffer, because the page must work from `file://` without COOP/COEP. On stop, the user downloads the mix WAV, plus the three stem WAVs if the Stems toggle is on.
- **Loop export**:
  1. Use an `OfflineAudioContext` with 8 channels at 48 kHz. The same worklet comes from the same Blob source, and a ChannelMerger feeds mix and stems into channels 0–7.
  2. Render pre-roll P (4 s), then the loop length N, then the crossfade X (default 2 s). Discard P.
  3. Seam: out[i] = render[i]·sin(θ) + render[N+i]·cos(θ), with θ = (π/2)·i/X for i < X, and out[i] = render[i] otherwise. The result has length N. This crossfade is equal power because bubble textures are uncorrelated. out[0] = render[N] continues render[N−1] exactly.
  4. Apply the same seam to every stem, so the stems still sum to the mix.
- **WAV**: RIFF PCM 24-bit stereo, written by hand. File names: `bubblefoundry_<preset>_<N>s_{mix,bubbles,splash,vessel}.wav`.

### 2.10 Presets (built in, JSON objects in one table)
Glass filling · Swamp (60 s loop) · Cave drip · Rain on a pond · Pot to the boil · Diver exhale (hydrophone). A preset sets liquid, depth, container, listener, size curve, source switches and settings, and loop length.

### 2.11 Test hooks
`window.BF` exposes:
- `physics.{f0, decayRate, riseSpeed}`;
- `spawn({r, x, y, bus})`, which returns an id;
- `lastSpawn` with the computed f0 and d;
- `state` and `activeVoices()`;
- `renderLoop({seconds, crossfade, seed})`, which returns `Promise<{mix,bubbles,splash,vessel: Float32Array[2]}>`;
- `encodeWav(channels, sr)`.

Tests drive these through Playwright Chromium (CLAUDE.md).

## 3. Architecture (single `index.html`, sections in this order)
1. **CSS**: the CLAUDE.md palette as CSS variables, and a grid layout with fixed panel widths so nothing shifts.
2. **HTML**: left sources panel, centre tank `<canvas>`, right liquid/vessel/listener panel with the size-curve `<canvas>`, bottom spectrogram `<canvas>` and transport.
3. **Worklet source** (`<script type="text/worklet">` → Blob URL → `addModule`): voice pool, statistical bank, splash/noise generators, listener filters, vessel resonators, bus summing, record tap, event queue sorted by sample time.
4. **Engine/physics**: the constants and liquid/container/preset tables, distributions, source spawners, the particle `step`, and the event batcher.
5. **Renderer**: tank (liquid by colour and opacity, surface ripples, faucet stream, drops, bubbles flashing with voice envelope, dome caps, fill level, mic marker) and spectrogram (AnalyserNode with FFT 2048, log frequency 50 Hz–16 kHz, scrolling). All rendering is DPR-aware.
6. **UI**: controls that each show value and unit, pointer tools, key bindings, and audio unlock on first gesture with a "click to start audio" overlay while suspended.
7. **Export**: recorder, offline loop renderer, seam, WAV encoder, downloads.

**Thread sync.** Messages from main to worklet:
- `{type:'spawn', events: Float32Array}` (packed fields: t, id, f0, d, σ, a, pan, bus, kind);
- `{type:'params', …}` (listener m, liquid layers, vessel f1, container modes, noise-layer drive, master gain), smoothed inside the worklet;
- `{type:'rec', on}`.

Messages from worklet to main: `{type:'env', ids, levels}` at about 30 Hz for bubble flashes, `{type:'chunk', …}` for recording, and `{type:'stats', active, dropped}`.

## 4. Interface (per brief §5)
- **Centre**: tank cross-section, with faucet and stream following the cursor in Faucet mode, and the draggable listener mic.
- **Left**: tool buttons (Bubble/Drip/Faucet/Hand) with each tool's settings, then switchable ambient sources (Rain, Boil, Vent) with their sliders.
- **Right**:
  - Liquid picker, with a "[stylised]" badge on non-water liquids.
  - Depth (m) and Container.
  - Listener slider (Air ↔ Hydrophone).
  - Size-distribution curve editor (drag points, double-click to reset).
  - Readouts: active voices, statistical %, vessel f1.
- **Bottom**: spectrogram, Preset picker, Record ● with time, Loop length (10/30/60/120 s), Crossfade, Stems toggle, Export loop, and a CPU/voice meter.

## 5. Acceptance criteria
Check types: **(T)** headless/automated, **(I)** code inspection, **(E)** by ear or eye (human).

**M1 — Bubble**
1. (T) The page loads from `file://` and from a local server in Chromium with zero console errors or warnings from the app.
2. (T) The AudioContext starts `suspended`. The first pointerdown/keydown resumes it, and the UI works before and after.
3. (T) `BF.physics.f0(0.001, 0, water)` = 3260 Hz ±1 %, and f0(0.003, 0) = 1087 ±1 %. A Bubble-tool click at the surface with r = 2 mm gives `lastSpawn.f0` = 1630 ±1 %.
4. (T) f0 at h = 10 m in water ÷ f0 at h = 0 is 1.41 ±2 %.
5. (T) A voice's measured decay time (−60 dB, from `renderLoop` on an isolated spawn) is within 10 % of 6.9/d. Its pitch at the end is higher than at onset (chirp is upward).
6. (I) There is no allocation in `process()` or in per-sample code. The voice pool is typed arrays of size 1024 with steal-quietest.
7. (E) Clicks at 0.5, 2 and 8 mm give clearly different, convincing plinks. Each bubble flashes while it sounds.

**M2 — Sources**
1. (T) Drip, Rain, Vent and Boil each produce spawn events once enabled. Rain at 500 /s gives 500 ±15 % drop impacts/s over 10 s.
2. (T) Editing the size curve to zero below 1 mm means no spawns with r < 1 mm over 2000 samples.
3. (T) Boil at 20 % spawns only bottom-collapse bubbles. At 90 % it spawns rising bubbles with r > 2 mm, and the statistical layer is active.
4. (T) Statistical layer is loudness-matched: rain ramped 1000 → 6000 /s with the fallback forced to engage mid-ramp tracks an all-voiced render of the same seed within 1.5 dB per 1 s window, and adds no extra step > 1.5 dB.
5. (T) Active voices never exceed 1024 (pool size, steal-quietest), and the offline render runs faster than real time at maximum rain plus boil.
6. (E) Rain on a pond is recognisable with eyes closed.

**M3 — Liquids**
1. (I) All liquids are in one marked table with the columns in §2.6. Every **[tune]** value is commented.
2. (T) Switching to mud lowers f0 for the same r by √(1000/1600) ±1 % and raises d by ×3.
3. (T) Rise speed: in water a 3 mm bubble rises faster than a 0.3 mm one. In honey a 3 mm bubble rises at under 10 % of its speed in water.
4. (T) In mud, a bubble with r > 3 mm that reaches the surface holds a dome for at least 0.2 s before its burst event (pop on splash plus gloop under 200 Hz on bubbles).
5. (T) The UI shows a "stylised" label for oil, honey, mud and lava.
6. (E) Mud and water are clearly different and both believable.

**M4 — Faucet**
1. (T) In Faucet mode the stream x follows the cursor, and H equals the cursor height above the surface (readout in cm).
2. (T) Flow below the breakup threshold produces discrete drop events. Above it, the stream is continuous and the entrainment rate rises with Q.
3. (T) Glass filling: vessel f1 rises monotonically as fill rises, and matches c/(4(L+0.6a)) ±2 %. The fill level drawn matches the fill state.
4. (T) Listener slider at the surface gives a gain sum where air² + hydro² = 1 ±0.01 over the whole sweep. Hydrophone has rumble present and splash at −12 dB relative to air.
5. (E) Filling a glass gives a rising-pitch pour that matches the picture. Air↔hydrophone has no clicks.

**M5 — Ship**
1. (T) Record for about 5 s, then stop. The result is a valid RIFF/WAVE 24-bit stereo file that decodes with `decodeAudioData`. Its length matches the time between the Record and Stop clicks as the page received them, ±0.1 s, and is within 5 s ±0.5 s. *(Reworded 2026-12-28: the recorder records exactly what was played between the two clicks; how late a scripted click lands is test-harness latency.)*
2. (T) For a 60 s swamp loop export: length is exactly 60·48000 frames. In both channels |out[0] − out[N−1]| is ≤ 3× the median adjacent-sample difference, and the level of the 2 s window centred on the seam lies within the 10th–90th percentile of all 2 s windows (±0.5 dB). (Sparse gloops make 50 ms RMS comparisons meaningless.)
3. (T) The same seed gives bit-identical exports.
4. (T) Stems: bubbles + splash + vessel = mix, with max abs error < 1e-4 (rendered and recorded).
5. (T) Each of the 6 presets loads without errors and sets every control it names, and the UI readouts update.
6. (E) A 60 s swamp loop played on repeat has no audible seam.

## 6. Questions put to the user (resolved 2026-12-24: all recommended defaults accepted)
1. ✅ **Pointer model**: one active tool at a time (keys 1–4). The faucet pours while held; the wheel sets flow; Shift-click latches.
2. **Loop export source**: offline render of the current settings (fast, deterministic, no hand gestures) vs looping a live take. → **Offline render. Record captures live takes.**
3. **Export format**: → **48 kHz, 24-bit PCM stereo WAV.** Float32 is a possible option.
4. **Stem definition**: post-listener stems that sum exactly to the mix vs dry pre-listener stems. → **Post-listener, summing to the mix.**
5. ✅ **Air-mic character**: gentle muffle by default (−6 dB shelf above 4 kHz), with a slider down to a 1.8 kHz low-pass.
6. **Target browsers**: → **Chromium desktop (primary) and Firefox (best effort). Safari untested.**
7. **User presets**: → **Built-ins only, plus save/load as a JSON file.** localStorage is not used, so behaviour stays the same under `file://`.
8. **Default loop length and crossfade**: → **60 s with a 2 s crossfade.** Options are 10/30/60/120 s and 0.5–5 s.
9. ✅ **Viscous rise time**: capped at a few seconds, labelled stylised (see §2.6).
10. ✅ The critic's other defaults: a small built-in space (none / room / cave FDN on the vessel stem); natural loudness with a linked gain rider only above −3 dBFS.

### 2.12 Changes after the critic's review (approved with the spec)
- Corrected the damping formula (§2.2) and the rise curve (§2.6); viscous rise floor (§2.6).
- **Headroom**: no limiter on the mix alone. A linked gain rider (−3 dBFS threshold, 128-sample look-ahead) multiplies all three stems by the same gain, so mix = sum of stems still holds.
- **Space**: a 4-line FDN reverb (none / room / cave) writes into the vessel stem.
- **Splash overload**: when too many splash bursts are requested (budget 200 of 256 noise voices), the excess energy goes to a continuous "splash bed" noise layer on the splash bus, the way excess bubbles go to the 8-band statistical layer.
- **AudioContext** is created on the first user gesture (Chrome warns otherwise). AC M1.2 becomes: before the gesture, the "start audio" overlay is shown and the UI and sim still run; after it the context is `running`.
- **Event queue**: the live worklet scans pending events every block (out-of-order safe); the offline render passes a pre-sorted event list through `processorOptions`, so it is deterministic.
- **The worklet sends no envelope messages**: the main thread computes the flash from the same a·e^(−dt).
- **ACs adjusted**: M1.5 uses `BF.renderOffline` with a setup hook. M2.4 ramps 1000 → 6000 /s, then checks that there are no >1.5 dB steps between adjacent 100 ms windows after 1 s smoothing. M2.5 checks the offline render-speed ratio is > 1 at max rain + boil (a worklet cannot see dropouts). M5.2 compares RMS over 1 s windows.
- **Deferred**: recorded stems are kept (cheap) but Firefox is best effort only; Hand has no splash spray beyond droplets and ripples.

### 2.13 Changes after the reviewer's pass on the first build (2026-12-25)
- **Fixed**:
  - The voice-budget estimate leaked voices that ended inside the current 10 ms bucket. Boil crackle pushed it near 670 phantom voices and sent about 40 % of all bubbles to the noise layer.
  - Audio start no longer hangs when the first gesture does not grant activation (`resume()` is retried on every gesture).
  - The sim runs on a 15 ms timer as well as rAF, so ambient sources keep going in background tabs.
  - The gain rider now ramps across each block. Its 128-sample look-ahead comes from computing the block peak before applying gain.
  - The faucet nozzle tracks a still cursor while the surface rises.
  - Faucet drips also fill the vessel.
  - Audition mutes the live engine.
  - The mic drag works in a nearly empty vessel.
  - Breathing pulse period is snapped to divide the loop length.
  - Reverb tail is cleared when space is switched off.
  - Boil's 2 mm floor respects the size curve.
  - Right-click is ignored in the tank.
  - Export file names are captured before rendering.
- **Recording** now runs at 48 kHz: the live AudioContext asks for 48 kHz, falling back to the device rate.
- **Bottom bar** gets a voice meter and an audio-thread load meter. The AudioWorklet scope has no `performance.now`, so load is estimated from a per-voice cost model and labelled "(est.)".
- **Known, accepted**: the worklet posts one small stats object every 100 ms, which structured clone allocates. This is outside the per-sample path, so M1.6 still holds for `process()`'s DSP.
- **Flash visibility**: the flash decay is clamped to ≥ 25 ms so very short bubbles are still visible for a frame. Rain draws only ~15 % of its bubbles to keep the view readable.
- **Deferred**: the separate "> 4000 bubbles/s per source" trigger (the voice budget covers it); extra low-mid damping for Pond; running the sim in a Worker.

### 2.14 Liquid look and tactile surface (2026-12-28)
- **Render only**: the tank's liquid drawing is new. Sound, sim state and determinism are unchanged.
  - Every new visual state lives in the renderer's `FX` object and uses `Math.random` (never the sim RNG).
  - The surface no longer comes from `sim.ripples` sums. A render-side 1-D spring/wave field (`waveEnsure/wavePoke/waveStep/waveAt`, one column per ~3 px, 2 substeps a frame, reflective walls) carries it instead.
  - The field is disturbed by:
    - new ripples (bursts, splashes, drops)
    - rain-count deltas
    - the faucet stream's impact
    - the hand crossing or stirring near the surface
- **Tactile hover**: a cursor within ~34 px of the surface pulls it gently toward itself, like a meniscus clinging to a fingertip. This is off while pouring or dragging the mic.
- **`LOOK` table** (renderer section, all values visual/tuned by eye). Per liquid:
  - top/deep colour and alpha, giving absorption with depth
  - wave speed² and damping, so honey, mud and lava carry slow, heavy waves
  - caustic and light-shaft strength
  - speck type: dust, plankton, oil droplets, micro-bubbles, sediment or embers
  - underside-mirror strength, meniscus height, grain texture, foam colour
  - lava glow
- **Layers inside the body (clipped)**:
  - depth gradient
  - lava convection glow
  - swaying light shafts
  - caustics from surface curvature: an under-surface shimmer plus focused light on the floor
  - a drifting floor caustic web
  - grain texture
  - suspended specks that the stream and the hand push around
  - bubble sprites
- **Bubble sprites**: pre-rendered per liquid tint. They have a refractive rim, a highlight and a crescent.
  - Bubbles over ~1.5 mm flatten and wobble.
  - The sound flash is an additive glow.
  - Domes are glossy caps that ride the wave. Lava gets dark crusted bubbles with glowing cracks.
- **Surface**:
  - Vessels show a perspective ellipse of the liquid plane and a meniscus at the walls.
  - On top of the surface line:
    - a total-internal-reflection mirror line underneath it
    - specular glints on wave faces that tilt toward the upper-left light
    - foam that sits on the wave and pops
    - lava crust plates
    - steam over a pot above 45 % heat, and heat shimmer over lava
- **Containers**:
  - Glass has thick walls, a base slab, highlight strips, light piped up the walls under the liquid, and a tinted caustic pool on the tabletop.
  - The pot has a brushed-metal wall gradient. The tub is porcelain.
  - The pond has shaded banks, pebbles and reeds that sway.
- **Small layout fixes**:
  - In a shallow vessel the depth scale shows only its end ticks, so labels no longer pile up.
  - The mic label flips side when it would cover the vessel rim.
  - The first-run hint sits clear of the HUD text.
- **Acceptance**: M1–M5 are unchanged and still pass. The by-eye check is the before/after screenshots in `docs/`.
- **Reviewer fixes (same day)**:
  - Bubbles are drawn outside the body clip, so shallow bubbles and their flashes are never hidden (M1.7). The front edge of the surface plane is now the fill level, and the plane recedes upward.
  - The wave field and its continuous pokes run at a fixed 120 Hz step, so behaviour does not depend on refresh rate.
  - Hand velocity resets between presses.
  - Lava crust plates oscillate about a home position instead of drifting.
  - Domes glow while they sound. The flash is warm on lava and pale on honey and oil.
  - Steam appears only over the pot. Transient effects reset on a liquid change. The surface is clamped above the floor.
- **Deferred**:
  - A pre-rendered dome sprite and batched glint strokes (perf, not yet measured).
  - A WebGL2 body shader, as a possible later upgrade.
- **Screenshots**: `docs/screenshot_liquid_before_*.png` (before), `docs/screenshot_liquid_*.png` (after).

### 2.15 Realistic liquid round: WebGL2 renderer, 3D vessels, working depth/fill (2026-12-28)
User feedback on §2.14: the depth and fill sliders "don't work", the liquid needed to look much more realistic, the light rays looked bad, and the container looked flat.
- **Depth / Fill level (bug fix)**:
  - **Before:** in every container one of the two sliders was greyed out, and in open water Depth changed the sound but nothing on screen.
  - **Now:** both sliders work in every container and stay linked.
  - **Vessels:** depth = fill × rim height (cm).
  - **Pond:** the water level rises in a fixed basin. Fill = depth / 1.6 m.
  - **Ocean:** the seabed rises into view as the depth gets shallower, on a log scale from 0.5 to 30 m.
  - **Ranges:** `CONTAINERS` gains `minD`/`maxD` for open water. Vessel geometry gets more bottom padding (13 % instead of 6 %) to leave room for the 3D base and table.
- **Renderer**: a WebGL2 scene shader now draws the tank. The old 2D canvas renderer remains as the fallback (no WebGL2, or `?gl=0`). The 2D `#tank` canvas stays on top for tools, the HUD, faucet, drops, rain, flames, the scale and the mic. Everything is render-only, as in §2.14.
  - **Glass**: a transparent cylinder seen from slightly above.
    - Absorption follows the chord length through the liquid (Beer–Lambert, `GL_OPT.sig`). The background is flipped and magnified by the liquid lens.
    - Dark total-internal-reflection edges, a focused back-light band, a meniscus and studio soft-box reflections.
    - A glossy table with a contact shadow, a cast shadow, a tinted lens caustic and a reflection of the vessel.
  - **Pot / tub**: cutaways (front half removed). They show the cut wall and floor faces with bevels, the top of the rim, and a concave brushed-steel or porcelain inner back wall seen through the liquid. The pot has handles. *(Replaced by §2.18: whole vessels with a see-through front.)*
  - **Surface**: the liquid top is a 3D plane with Fresnel reflection of the environment and specular glints.
    - The 1-D wave field (a texture) and up to 24 ring ripples bend it. Ripples come from bursts, drops and rain, with wavelength and speed set per liquid.
    - Lava gets crust plates with glowing cracks.
  - **Open water**: the pond is a basin cut into layered soil with stones, under a blue-hour sky. The ocean has a seabed: a lit sand plane on top of a cut face of sand. *(In the WebGL view, replaced by §2.19: a 3D terrain block.)*
  - **Caustics**: domain-warped Voronoi line networks, drawn only on surfaces (inner floor, back wall, seabed, table). **No light rays** (removed from the 2D fallback too).
  - **Bubbles**: instanced quads with a transparent core, a silvery rim and a highlight.
    - Inside the glass they are attenuated by the liquid in front of them.
    - Domes show thin-film colour on water; on mud and lava they are opaque. Mud bubbles are dull bumps.
    - The flash is an additive halo in the accent colour (warm on lava).
- **Scattering model**: lit scatter colour × (1 − mean transmittance). This replaces a per-channel weighting that turned honey olive.
- **Performance**: adaptive resolution. If the frame time averages over 24 ms for about 60 frames, the liquid renders at 0.8× density, never below 0.75×.
- **Test changes**:
  - M1.1 and the smoke test ignore Chrome's "GL Driver Message (OpenGL, Performance)" notes. Headless compositing reads the WebGL canvas back, and Chrome logs a note each time; these are not page errors.
  - **M5.1 is reworded in §5.** The recorded length must match the span between the Record and Stop clicks as the page received them (±0.1 s) and lie within 5 ±0.5 s. It is no longer compared with the test's scripted delay, because with software GL the scripted Stop click can land late.
  - **New `tests/sliders.cjs`:** Depth and Fill move the drawn level in every container. The 2D fallback (`?gl=0`) loads with no errors or warnings.
- **Not verified**: speed on a real GPU; the headless browser uses software GL.
- **Screenshots**: `docs/screenshot_r1_*.png` (previous round), `docs/screenshot_r2_*.png` (this round).
- **Reviewer fixes**:
  - **Pond:** sim x now spans the basin width at each depth (`toX(x, yf)`, inverted by `toSim`), so bubbles and their flashes never sit inside the soil (M1.7).
  - **Pot and tub:** bubbles are kept clear of the rounded floor corners.
  - **Loaded presets:** an unknown container or liquid, and a non-numeric or out-of-range fill or depth, are corrected before they reach the sim.
  - **Fallback notice:** it is `console.info`, not a warning (M1.1).
  - **Slider readouts:** they show the value actually applied after clamping.
  - **Adaptive resolution:** it follows DPR changes, ignores hidden tabs, and recovers when frames are fast again.
  - **Shaders:** they use an order-safe `ss()` instead of `smoothstep` with reversed edges, which GLSL leaves undefined.
  - **Heat strip:** it shows under open water in the WebGL path.
- **Deferred**: a shared per-container cross-section profile driving both the drawing and the mapping.

### 2.16 Boiling pot: gas hob and a live floor (2026-12-29)
User feedback: with boiling on, the bottom of the pot looked flatter than the rest of the scene. The changes are render-only and apply to the WebGL path.
- **Stove instead of a table:**
  - The pot stands on a black ceramic hob, 24 px above the burner on four cast-iron pan supports [visual].
  - A burner cap with slots and a ring of 20 gas flames is drawn in perspective; the flames behind the cap are drawn behind it and the ones in front in front.
  - Flame height and colour follow **Heat**: short and blue at low heat. At high heat they reach the base and spread along it, with orange tips.
  - Flame light pools on the hob, the supports and the pot base.
  - The 2D flame strip is now drawn only in the 2D fallback.
- **Pot floor:**
  - Faint spun-steel rings, a soft reflection, and shading where the floor meets the wall.
  - When boiling, the floor gets a straw heat tint over the burner.
  - Nucleation sites: small vapour bubbles cling to the floor and grow until they let go. Their number rises with Heat; they are drawn only and are not sim bubbles.
- **Hot water:**
  - Heat shimmer bends the view of the floor and lower walls.
  - At high heat a haze of micro-bubbles rolls near the floor.
  - Caustics brighten with the agitation.
- **Screenshots**: `docs/screenshot_r3_pot_heat.png` (boil off, then low, mid and high heat), `docs/screenshot_r2_pot.png` (before).
- **Scope:** the shimmer, nucleation and haze are pot-only, because only the pot sits on the hob. Open water keeps the plain heat strip. The 2D fallback draws its flame strip only when Heat > 0.
- **Pot underside (follow-up, 2026-12-29):**
  - **Base:** the front wall is now cut away only down to floor level, so the floor and base read as one solid steel disc. The front half of the floor is dry spun steel, because the liquid is cut at the centre plane. The wall's top edge is drawn at least about 2 px tall so it never breaks into dashes. The base side band has a rolled, darker bottom edge and a contact line. *(Replaced by §2.18: whole vessels with a see-through front.)*
  - **Supports and flames:** the pan supports meet that bottom edge, and the base hides most of the burner, as it would from above. Flame light reaches the base band, and at high heat flame tongues lick out from under the edge (additive light).
  - **Bubbles:** nothing new is drawn above the floor's centre line, so bubbles and flashes stay visible (M1.7).
  - **Burner gap:** the gap between the base and the burner is max(24 px, 0.8 × the base ellipse height), so the flames stay visible under the base at every canvas size. Checked at 1280×720 and 1920×1200.
  - **Bottom corners:** square, because the base continues below the cut section.
  - **Floor shadow:** the shading in front of the liquid's cut face appears only when the pot holds liquid.
  - **2D fallback:** unchanged.
  - **Screenshots:** `docs/screenshot_r4_pot_heat.png`.

### 2.17 Fluid surface and bubbles that burst at walls (2026-12-29)
User feedback: make the liquid's top surface look more fluid and realistic; bubbles must never stick out past their container, and the wall should pop them.
- **Surface waves (render only):**
  - The flat noise slopes on the top surface, which read as static blotches, are replaced by `swell()`: nine travelling capillary-gravity wave trains in spread directions.
  - Each train moves at its own dispersion speed, ω = √(g k + s k³) in px units, on a slowly warped domain so the pattern never repeats.
  - Thick liquids (honey, mud, lava; from `GL_OPT.ringV`) move slower and lose their short ripples.
  - Agitation (bursts, rain, boiling) raises the amplitude and brings in the fine ripples. Open water uses waves about 3× longer. All constants are tuned by eye [visual].
- **Reflection of the real scene:**
  - At this viewing angle the surface mostly mirrors what stands behind it, so vessels now reflect the scene itself instead of a generic studio: the back wall, the rim's top edge, then the room, mirrored about the surface's back edge and bent by the wave slopes.
  - The far part of the surface reflects more, as at a flatter angle (Fresnel).
  - Light seen through the surface is focused and spread by the waves.
- **Glints:**
  - A light behind and above the vessel makes moving sparkles on water.
  - Thick liquids get a broad, smooth gloss instead.
  - On the pond and ocean, the sky is mirrored and stretched in depth, so the moon leaves a glitter path broken up by the waves.
- **Wall pops (sim):**
  - **Sideways wander:** rising bubbles drift sideways in a slow, seeded zigzag at about 12 % of their rise speed [visual]; the phase is taken from the existing wobble phase, so there are no extra random draws. Before this, bubbles never moved sideways after spawning and so could never rise into a wall.
  - **Burst at the wall:** a bubble whose drawn half-width meets a wall bursts against it. `Sim.wallPop` makes a soft, low-passed underwater tick (`TUNE.wallPopGain` 0.025 [tune]) with no surface ripple, and shows a collapse flash. It adds `counters.wallPops` and a `wallPop` log event that includes the height.
  - **Drawn half-width:** `Sim.rEff(r)`, the radius ×(1 + 0.25 × flattening), as both renderers draw it. The renderers no longer add their own sideways wobble; the sim's wander replaces it.
  - **Domes:** a dome that grows into a wall bursts early.
  - **Spawning at a wall:** a bubble that spawns against a wall is placed just inside it, with a 3 % margin, so it is seen while it sounds.
  - **Pond:** bubbles burst at the drawn basin wall. The 6 px `basin.margin` applies only to how x maps across the basin (`Sim.xSpan`), exactly as `toX` draws it.
- **One wall shape:** `Sim.wallHalf(yf)` (sim units) and `wallHalfPx(g, y)` (renderers) share their constants from `CONTAINERS`:
  - **Vessels:** `corner`, the floor-corner radius as a fraction of the drawn inner radius (glass 0, pot 0.07, tub 0.32).
  - **Pond:** `bubblePx` and `basin` (top, wT, wB, exp, margin, refW).
  - **GLSL:** reads the corner and the basin exponent through the `uShape` uniform, so nothing is duplicated.
  - **Ocean:** has no walls.
  - **Canvas independence:** the sim's wall test does not depend on the canvas. The vessel width is exact unless the view caps it at 84 % of the tank width; the pond is exact at its 1100 px reference width.
- **Drawing guard:** both renderers keep every bubble, dome, wall-pop flash, surface foam bubble and the vent stone inside the walls at the actual canvas size, rounded corners included (`clampWall`). On canvases that differ from the reference, a bubble can then touch the wall slightly before or after the sim bursts it.
- **Surface details:** wave trains finer than about 3 screen px, after the plane's foreshortening, fade out so they never alias. The wave amplitude has a small floor, so lava and honey still move. A mirrored point that falls outside a cutaway vessel shows the room, not a smeared wall.
- **New test `tests/walls.cjs`:**
  - **Sim, stepped directly:** in glass, pot, tub and pond, bubbles burst at a wall after rising (not only at birth). No live bubble's drawn half-width crosses a wall at any step. The same seed gives identical events.
  - **Live page, in both the WebGL and 2D renderers:** every bubble actually drawn (`BF.drawn()`) lies inside `BF.wallHalfPx(y)` with a vent at either wall.
  - **Slot reuse:** over a 60 s boil, every newly added particle starts at age 0 with no dome.
- **Reviewer fixes, caught before commit:**
  - **Disabled resets:** a trailing comment had swallowed the `pl`/`pdome` reset in `addParticle`. Reused particle slots would have kept their old age, and in a long session new bubbles would have vanished on their first step. The new slot-reuse test covers this.
  - **Test settings:** the same slip had left rain and the faucet at their defaults in the walls test.
  - **Not clamped:** flash glows can spill a few px past a wall. They are light, not a bubble outline.
- **Screenshots:** `docs/screenshot_r5_surface.png` (before on the left, after on the right), `docs/screenshot_r5_walls.png`.

### 2.18 Whole 3D vessels with a see-through front (2026-12-30)
User feedback: the pot and tub mixed 2D and 3D. The cutaway removed the front half, so the liquid was cut flat at the centre plane and its top showed only as a half ellipse, which reads as flat. Asked how to see inside instead, the user chose a see-through front.
- **Whole vessels (render only):**
  - The pot and tub are now complete round vessels, drawn like the glass. The liquid is a full volume: its top is the whole surface ellipse, and its front edge and lower edge follow the vessel's curve.
  - **Pass 0:** each view ray is traced through the front wall and ends on the inner back wall or the floor. The liquid it crosses on the way, `L = R·si − z_hit`, colours it by absorption and scattering, as in the glass.
  - **The floor** is whole and under water: caustics, vapour bubbles (nucleation sites) and heat shimmer cover all of it. Below its front edge, the floor fillet (the curve where floor meets wall) is seen through the liquid.
- **See-through front wall (pass 1, over the bubbles):**
  - It is brushed steel or glazed porcelain, lit as a cylinder with soft-box and rim-light streaks.
  - It is faint at the centre (alpha 0.13 steel, 0.22 porcelain) and nearly opaque at the silhouettes, where the eye looks along the material.
  - The front half of the rim, the rolled lip, and an opaque base below the floor complete it. The base is the bottom edge the pan supports meet; flame light and flame tongues show on it.
  - `outerBottom(x)` and `floorFront(x)` give the vessel's lower silhouette and the floor's front edge, both rounded by `CONTAINERS.corner`. The tub's table reflection mirrors about `outerBottom`.
- **Depth inside the volume:**
  - Each particle has a depth `Sim.pz` across the vessel, from −1 (back) to +1 (front).
  - **Fixed sources:** bubbles from a vent stone or boil site share their source's depth (`Sim.srcDepth(x)`, a smooth function of x), plus a small jitter. One source therefore makes one column.
  - **Faucet, drips and the hand:** they enter at the centre plane, depth 0.
  - **Rain:** each drop gets its own depth.
  - **Tool:** a clicked bubble stays exactly where it was clicked.
  - Depth comes from the existing random wobble phase, with no extra random draws, so the sound is unchanged.
- **Drawing at depth:**
  - A bubble's screen position moves by `z·k`, within the chord of the wall half-width at its height. That keeps it inside the volume and the floor fillet.
  - It is dimmed by the liquid in front of it. Bubbles draw in two layers, back half then front half.
  - Domes, burst flashes and their surface rings use the same depth. Specks spread through the volume, foam covers the whole surface ellipse within its chord, and the vent stone sits at its column's depth on the floor.
  - The wall test still checks centre-plane positions; depth only moves bubbles inward from the wall.
- **Surface on a round vessel:**
  - The 1-D wave line bends the surface identically at every depth. On the pot and tub its slope is smoothed and turned down, otherwise it shows as ridges running front to back. Rings and `swell()` carry the 2-D detail; the line still moves the surface edges.
  - In the WebGL vessel view, rain feeds the line lightly and adds rings instead. Rain stops adding rings once 16 of the 24 slots are in use, so it never evicts burst and drip rings.
  - Reflection slopes are clamped, so steep drop waves don't throw the mirror image far off.
  - These rain and reflection changes apply to the glass too.
- **The 2D fallback is unchanged:** it still draws the old flat cross-section.
- **New static test `tests/comments.cjs`:**
  - A `//` comment must not swallow code that follows it on the same line.
  - **Why:** this mistake disabled code three times. Twice it happened during this work and was caught before commit. The third was an older bug: the Audition button never changed to "■ Stop audition" while playing. That is now fixed, and the test flags it on the previous version.
- **Screenshots:** `docs/screenshot_r6_vessels.png` (before above, after below).

### 2.19 Open water as a 3D terrain block (2026-12-30)
After the vessels became whole 3D objects (§2.18), the user asked for the same for the pond and ocean. Open water has no wall to look through, so the user chose a **3D terrain block**, like a museum diorama or geology block diagram.
- **The view (WebGL only, render only):**
  - A solid chunk of ground or sea stands on the studio table, seen from above and in front.
  - Its **front face** is the cut through the sim's plane. The bubbles live there, so the sim's geometry and its hit tests are unchanged.
  - Its **top face** recedes in perspective.
  - Its **right side face** shows the strata.
  - **Projection:** a world point (x, depth z behind the cut, on the level whose front edge is at screen y Y) draws at `x' = cx + (x−cx)·s(z) + z·ox`, `y' = Y − z·kz`, with `s(z) = 1 − (1−s0)·z/Z`. JS `blockProj` and GLSL `bUn` are exact inverses.
  - **Parameters:** `BLOCK_VIEW` in the constants table: margins, top-face height, block depth, back-edge shift and shrink, and the pond's depth behind the cut.
- **Pond:**
  - A meadow-topped block with a bowl dug into it. The bowl is oval on the top face, with the same profile as the basin on the cut.
  - Each view ray into the hollow is marched down level by level, so it ends on the far bank or on the water. The bank is weathered silt, mossy higher up and wet at the waterline; it is deliberately unlike the cut soil, so the hollow reads.
  - The water is a receding oval, with rings and foam on it in perspective.
- **Ocean:**
  - A block of sea: the top face is the whole sea surface. The front face shows the water column, the seabed receding behind the cut, and sand over strata below. The side face shows the water, then the sediment.
  - The block caps the seabed 12 px above its base. In shallow water the seabed plane never climbs above 60 % of the water column.
  - The hydrophone now hangs inside the block's water.
- **Pond basin table change:** `wT/wB 0.90/0.34 → 0.74/0.28`, `bottom 0.93 → 0.90`, so the pond fits inside the block with ground around it.
  - **This is not only visual:** the sim's `wallHalf`/`xSpan` use the same table. Pond wall pops and the x spread of pond events change with it; the sound of a pond preset differs slightly from before. The wall tests still pass.
  - The 2D fallback uses the same table, so its pond is narrower too; its banks and pebbles now follow the basin.
- **Surface:**
  - The 1-D wave line is the waves at the cut, so on open water its slope fades with depth behind the cut (`exp(zw/30)`). Otherwise it drew a ridge running back from the faucet.
  - Glints on open water are toned down (×0.35).
  - Rain rings spread over the whole top face.
- **Drawing guards:** in the block view, ocean bubbles and domes are drawn inside the front face (`clampWall`). Water colour never goes negative-depth in wave troughs (`openWater` clamps d ≥ 0, a reviewer finding). Grass tufts on the front edge stop at the basin mouth.
- **Not done:** the depth scale labels sit across the block's left edge. *(Top-face clicks: done in §2.20.)*
- **The 2D fallback is otherwise unchanged:** it still draws flat cross-sections.
- **Screenshots:** `docs/screenshot_r7_openwater.png` (before above, after below).

### 2.20 Clicks on open water's top face (2026-12-30)
The user asked for clicks on the top face to drop things where they point.
- **Mapping:** `g.toTop(px, py)` is the exact inverse of `blockProj` on the surface level.
  - It returns the clicked spot as sim x, with `x` for in-water use (the pond's basin margin applied) and `xd` for the surface line (drops, spray, rings).
  - It also returns the depth behind the cut, −1…0, the fraction `g.blkZ(x)` uses for rings.
  - It returns null off the water: the pond's meadow and bank, the air, the front face.
- **Drip tool:** the drop falls onto the clicked spot, drawn in perspective (`g.airAt`). Its splash ring and spray appear there.
  - Automatic drips keep falling at the last clicked depth (`sim.dripZ`, open water only).
  - The bubble a drip entrains still appears at the cut, where all bubbles live.
- **Bubble tool:** a top-face click spawns the bubble just under the surface at the clicked x, at the cut. The status line says so.
- **Faucet and hand:** unchanged; they still work in the cut plane.
- **Sound:** the depth is visual only. `impact`, `sprayAt` and `toolDrip` carry it without extra random draws, so the sound and determinism are unchanged.
- **Splash waves behind the cut:** they barely move the cut's 1-D wave line (`exp(−4|z|)`).
  - Only top-face splashes are damped (`ripple.top`).
  - **Reviewer fix:** at first, every ripple with a depth was damped, which included bubble bursts drawn at the cut.
- **Clamping at the back:** clicks in the back 5 % of the water land at the 95 % line that rings use. Drops aimed far back start above the canvas, so only the end of their fall shows.
- **Test:** `tests/topface.cjs`, for the ocean and the pond.
  - The click round-trips to x and depth, and the drop lands within 0.5 px of the clicked pixel.
  - The drop and its ring carry the clicked spot, and the splash is marked as a top-face ripple.
  - Meadow and air clicks return null.

