# Game Loop Patterns — Choosing the Right Ticker

There is rarely exactly one central update loop in a real Babylon.js game — different concerns legitimately want different tickers. Picking the wrong one for a given concern is a common source of either wasted CPU (updating every frame when unnecessary) or frame-rate-coupled bugs (simulation speed tied to display refresh rate).

## The three tickers, and when each is right

| Ticker | Use for | Why |
|---|---|---|
| `scene.registerBeforeRender()` / `scene.onBeforeRenderObservable` | Per-frame visual updates tied to what's rendered this frame (camera follow, mesh position sync, shader uniform updates, LOD transitions) | Runs exactly once per rendered frame, in sync with the render pipeline, with `scene.getEngine().getDeltaTime()` available for frame-rate-independent interpolation |
| `requestAnimationFrame` (separate from Babylon's loop) | Scripted/cinematic progress that should track wall-clock display refresh but is conceptually independent of scene rendering (a countdown UI, a DOM-based transition animation) | Decouples from Babylon's render loop lifecycle — useful when the animated thing isn't a Babylon scene object at all, or needs to keep running across a scene swap |
| `setInterval` | Game-simulation ticks that must be **frame-rate independent** by design (autosave timers, resource-regen ticks, quest-expiry checks, a fixed-timestep simulation step) | Explicitly decoupled from display refresh rate — a scene rendering at 30fps vs. 144fps must not change simulation speed; `setInterval` (or a manual fixed-timestep accumulator) guarantees that where `registerBeforeRender` alone does not |

## Self-unregistering callbacks — keep the render loop allocation-free at rest

For anything that animates *toward* a target and then stops (an LOD alpha crossfade, a camera-settle tween), register the callback only while actively converging, and unregister it once settled:

```ts
function tickLerp() {
  alpha = lerp(alpha, target, factor);
  if (Math.abs(target - alpha) < epsilon) {
    scene.unregisterBeforeRender(tickLerp); // stop paying the per-frame cost once converged
    return;
  }
}
scene.registerBeforeRender(tickLerp); // only registered while there's real work to do
```

This avoids a render loop that permanently accumulates per-frame callbacks for effects that finished long ago — a real, observed-in-production pattern, not a hypothetical optimization.

## Anti-pattern: fighting the engine's own loop

Don't run a second, independent `requestAnimationFrame` loop for something that's really a per-frame scene update (camera, mesh transforms) — it desyncs from Babylon's own render timing and duplicates delta-time handling. Reserve raw `rAF` for things genuinely outside the scene's render cycle.
