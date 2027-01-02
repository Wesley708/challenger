# Mobile / Desktop Platform Targeting

Used by `bjs-mobile-check`. Distinct concern from `rendering-performance.md`: this is about the **device/platform**, not the render pipeline.

## Input

- Never assume mouse-only. Handle both `PointerEventTypes` (works for mouse, touch, and pen uniformly in Babylon.js — prefer this over separate `touchstart`/`mousedown` handling) and design tap targets/UI at touch-friendly sizes when mobile is a target.
- Guard against unwanted browser gestures on the canvas — iOS Safari pinch-zoom and double-tap-zoom need explicit suppression (`touch-action: none` in CSS plus, on iOS specifically, additional gesture-event guards) or they fight with in-scene camera controls.

## Viewport & resize

Handle `window.resize` (and mobile browser chrome show/hide, which resizes the viewport without a device rotation) by calling `engine.resize()` — don't assume canvas size is static after initial setup. Respect safe-area insets (`env(safe-area-inset-*)`) for any HTML-overlay UI on notched devices.

## Device capability detection

Feature-detect WebGPU (`navigator.gpu`) before attempting `WebGPUEngine` — see `../babylonjs-full/core-concepts.md`'s fallback pattern (full engine only; Lite has no fallback path, see `../babylonjs-lite/overview.md`, so a Lite project targeting mobile must accept a hard WebGPU requirement). Detect low-end GPUs where possible (renderer string sniffing is unreliable but frame-time-based adaptive quality — start high, step down if frame time exceeds budget for N consecutive frames — is robust and engine-agnostic).

## Texture & asset budgets

Mobile GPUs are memory- and bandwidth-constrained relative to desktop — see `../performance/profiles.md`'s per-profile texture-size table, and prefer compressed formats (KTX2/Basis, DDS) over raw JPG/PNG at runtime regardless of profile; compression affects load time and GPU memory independent of the quality/performance trade-off itself.

## Scope note

This currently covers **mobile web browser vs. desktop web browser** — the same deployed app, rendering-and-input differences only. Native/installable packaging (PWA manifests, Electron, Capacitor/Cordova, Babylon Native) is out of scope for this skillkit's current version; revisit this file if that becomes a real requirement.

## Output

`bjs-mobile-check` produces a checklist report per selected `--target`, not automatic fixes — findings here are things to fix in code (input handling, resize, texture format), not product/packaging decisions.
