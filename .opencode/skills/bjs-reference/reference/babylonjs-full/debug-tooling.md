# Dev-Time Debug Tooling — Inspector Toggle & FPS Overlay

Scaffolded by default in every `bjs-scaffold`/`bjs-sketch` project (opt out with `--no-debug-tools`) — this is cheap, dev-only, and directly serves "try it, see it, tweak it" iteration. Gated behind `import.meta.env.DEV` (`bjs-scaffold`) or simply never referenced from a production path at all (`bjs-sketch` has no build step to gate) so none of it ships in a production bundle.

## Inspector toggle (full engine only)

The Babylon.js Inspector (`@babylonjs/inspector`) is dynamically imported on first toggle, not bundled eagerly — a `import("@babylonjs/inspector")` at module scope would pull its cost into the main chunk even for users who never open it:

```ts
import type { Scene } from "@babylonjs/core/scene";

export function installInspectorToggle(scene: Scene, key = "i"): void {
  window.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() !== key) return;
    void (async () => {
      if (scene.debugLayer.isVisible()) {
        scene.debugLayer.hide();
      } else {
        await import("@babylonjs/inspector");
        await scene.debugLayer.show({ embedMode: true });
      }
    })();
  });
}
```

Requires `@babylonjs/inspector` as a devDependency (full engine only — Babylon Lite has no documented Inspector equivalent as of this skillkit's verification date; a Lite project gets the FPS overlay below without the Inspector half, not a silent no-op — say so rather than pretending parity).

## FPS overlay (both engines)

Deliberately **not** wired through `scene.registerBeforeRender()` or any engine-specific instrumentation API (`SceneInstrumentation`/`EngineInstrumentation`, full engine only — see `performance.md`) — a plain, independent `requestAnimationFrame` loop is the right tool here per `../gamedev/game-loop-patterns.md`'s own guidance ("useful when the animated thing isn't a Babylon scene object at all"): an on-screen FPS counter is a DOM overlay, not scene state, and this way the exact same code works unchanged for `--engine full` and `--engine lite` without depending on either engine's internals:

```ts
export function installFpsOverlay(): void {
  const el = document.createElement("div");
  el.id = "fps-overlay";
  Object.assign(el.style, {
    position: "fixed", top: "8px", right: "8px", padding: "2px 6px",
    font: "12px monospace", color: "#0f0", background: "rgba(0,0,0,0.5)",
    zIndex: "9999", pointerEvents: "none",
  });
  document.body.appendChild(el);

  let frames = 0;
  let lastTime = performance.now();

  function tick(now: number): void {
    frames++;
    if (now - lastTime >= 1000) {
      el.textContent = `${frames} fps`;
      frames = 0;
      lastTime = now;
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
```

## Wiring

`bjs-scaffold` calls both (Lite: `installFpsOverlay()` only) from the composition root, guarded by `if (import.meta.env.DEV) { ... }` so neither function is even reachable in a production build regardless of whether the Inspector's own dynamic import would otherwise tree-shake it. `bjs-sketch` (no bundler, no `import.meta.env`) just calls them unconditionally — a sketch has no production build to protect.

Once a real performance investigation is needed (not just "does this look right"), reach for `performance.md`'s `SceneInstrumentation`/`EngineInstrumentation` instead — this overlay is a glance-at-it convenience, not a profiling tool.
