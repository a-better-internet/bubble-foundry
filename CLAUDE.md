# Bubble Foundry — agent rules

Read `SPEC.md` before starting any work. Update it after: record new decisions, the reasons for them, and any change to acceptance criteria. The original design brief is `docs/Bubble_Foundry_Brief.pdf`.

## Workflow
- One builder while the app is a single file. No parallel editing agents on `index.html`.
- After a build, run the `reviewer` subagent (`.claude/agents/reviewer.md`) against `SPEC.md`, fix what it finds, then report changes and open items.
- For UI changes, take before/after screenshots with the pre-installed Playwright Chromium.
- Do not enable agent teams without the user's approval.

## Code rules
- Ships as one self-contained `index.html`: no build step, no external network requests, no CDNs, no samples. Everything is synthesised.
- Vanilla JS (ES2020+), no frameworks. The AudioWorklet processor lives in the same file and is loaded via a Blob URL.
- Audio-thread code must not allocate per sample: preallocate voice pools (typed arrays), reuse slots.
- Physics constants and liquid presets live in one clearly marked table; tuned-by-ear values are commented as such.
- Non-water liquids are stylised extrapolations and must be labelled that way in the UI.
- Keep sections in the file ordered and headed: CSS → HTML → worklet source → engine/physics → renderer → UI → export.
- Must keep working if the AudioContext starts suspended (start on first user gesture).

## Visual rules
- Dark instrument look: near-black blue background (`#0f1a22`), panel `#15232d`, borders `#24384a`, text `#d8e6ee`, accent cyan `#2b9fd0` (from the brief), warm accent `#ff9a3c` for heat/lava.
- Layout per brief: left = sources, centre = tank cross-section, right = liquid/depth/container/listener/size-curve, bottom = spectrogram + transport/export.
- System UI font stack; numeric readouts in a monospace stack. Labels are small caps-ish uppercase, 11px, letter-spaced.
- Every control shows its current value with units. Each bubble flashes while it sounds.
- Canvas rendering is devicePixelRatio aware. No layout shift when panels toggle.
