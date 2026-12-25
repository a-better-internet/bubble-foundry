# Bubble Foundry

A browser water synthesiser built from single bubbles (Minnaert pitch, van den Doel 2005 damping and chirp). Everything is synthesised in an AudioWorklet; nothing is sampled.

**Run:** open `index.html` in Chromium (double-click works, no server needed). Click once to start audio.

- Tools (keys 1–4): Bubble, Drip, Faucet (hold to pour, wheel = flow, Shift-click latches), Hand.
- Ambient sources: Rain, Boil, Vent. Six liquids (non-water ones are labelled *stylised*), five containers, air mic ↔ hydrophone.
- Bottom bar: spectrogram, presets (plus JSON save/load), live Record (mix + 3 stems, 48 kHz / 24-bit WAV), and seamless loop export rendered offline.

**Docs:** `SPEC.md` holds goals, decisions and acceptance criteria. `CLAUDE.md` holds the code and visual rules. The briefs are in `docs/`.

**Tests:** `node tests/acceptance.cjs` runs the automated acceptance criteria headlessly with Playwright Chromium. `node tests/presets.cjs <dir>` writes a screenshot of each preset and prints its levels.
