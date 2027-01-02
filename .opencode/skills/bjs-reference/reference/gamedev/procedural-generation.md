# Procedural Generation & Determinism

A pattern worth adopting for any procedurally-generated content — galaxy/world layout, item generation, name generation, encounter tables, and similar.

## Seeded PRNG as the single source of randomness

Any procedural system (galaxy layout, item generation, name generation, encounter tables) should draw from **one** seeded PRNG primitive, never `Math.random()` directly — determinism is what makes seed-sharing, reproducible bug reports, and small save files possible at all.

A small, dependency-free PRNG (mulberry32 or equivalent — 32-bit state, fast, good-enough statistical quality for game content, not cryptography) is sufficient; don't reach for a heavyweight RNG library for this.

```ts
class PRNG {
  constructor(private state: number) {}
  next(): number { /* mulberry32 step */ return /* [0,1) */ 0;}
  nextInt(min: number, max: number): number { return Math.floor(this.next() * (max - min + 1)) + min; }
  pick<T>(arr: T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  shuffle<T>(arr: T[]): T[] { /* Fisher-Yates using this.next() */ return arr; }
  fork(salt: string): PRNG { /* derive an independent child stream, e.g. hash(this state + salt) */ return new PRNG(0); }
  static seedFromString(s: string): PRNG { /* hash string to a 32-bit seed */ return new PRNG(0); }
}
```

## Why `fork()` matters

Generating multiple independent things from one seed (e.g. one spiral arm per galaxy, one NPC per crew slot) by repeatedly calling `.next()` on a single shared stream means the *order* of generation affects every subsequent result — reordering unrelated generation calls (a refactor, a feature toggle) silently changes unrelated output. `fork(salt)` derives an independent child PRNG per logical sub-generator, so generation order between siblings stops mattering. Treat this as required, not optional, once a generator produces more than one kind of thing from a shared seed.

## What to persist vs. regenerate

Don't serialize procedurally-generated data as a save-game's primary state — persist the **seed** (and any player-caused deltas, see `save-load-systems.md`) and regenerate deterministically on load. This is what keeps save files small and what makes `?seed=...`-style sharing possible. The generation code itself is the thing that must stay deterministic and stable across versions for old seeds/saves to keep working — treat changing generation logic as a breaking change to existing seeds, not a free refactor.

## Sector/region streaming for large or "infinite" spaces

For worlds too large to generate upfront, generate lazily around the player (a `Map`-based per-sector cache keyed by sector coordinates), evict sectors once far enough away, and debounce regeneration triggers (e.g. via `requestIdleCallback`) rather than regenerating on every player-position update.
