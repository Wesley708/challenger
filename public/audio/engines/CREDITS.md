# Engine loop recordings — credits & license

The engine loop files in this folder are loop edits derived from the engine sound library of the
ACF-3 repository:

- Source: https://github.com/ACF-Team/ACF-3 — `sound/acf_base/engines/` (ACF-Team, MIT License)
- Derived files (neutral asset names; see `src/engine/audio/sampleEngine.ts`):
  - `muscle_v8.wav`   ← `v8_petrol.wav`
  - `urus.wav`        ← `v8_petrolmedium.wav`
  - `hatch_turbo.wav` ← `i4_petrolmedium.wav`
  - `flat6_boxer.wav` ← `v6_petrollarge.wav`
  - `buggy_v8.wav`    ← `v8_petrol2.wav`
- Processing: downmixed to mono, trimmed, 0.35 s equal-power loop crossfade, DC removed,
  RMS-normalised to 0.24 (peak ≤ 0.9), exported as 16-bit PCM WAV at the source sample rate.
- Playback: `src/engine/audio/sampleEngine.ts` (RPM → playback rate, throttle → gain + lowpass),
  layered under the procedural AudioWorklet textures.
