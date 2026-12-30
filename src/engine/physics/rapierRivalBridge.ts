/**
 * Lightweight bridge between the main bundle and the lazily-loaded Rapier
 * physics module. The game core (npcRacers, studioScene) only needs the rival
 * proxy registry below; importing rapierVehiclePhysics directly would pull the
 * multi-megabyte Rapier WASM into the initial chunk, so this module forwards
 * calls to whichever shared world instance the Rapier engine registered.
 */

export interface RapierRivalSyncInput {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  yawRate: number;
  mass: number;
  halfW: number;
  halfH: number;
  halfL: number;
}

export interface RapierRivalImpulse {
  id: number;
  dvx: number;
  dvz: number;
  dYawRate: number;
  contactX: number;
  contactY: number;
  contactZ: number;
  impactSpeed: number;
  /** True while this rival is reacting as a full 3D rigid body in Rapier (sliding, spinning, tipping, flipping). */
  isDynamic3D: boolean;
  /** True on the single frame the rival settles and smoothly returns to AI control. */
  recovered: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  yawRate: number;
  quat: [number, number, number, number];
  centerLocalY: number;
  isFlipped: boolean;
  isAirborne: boolean;
  scrapeIntensity: number;
  scrapeX: number;
  scrapeY: number;
  scrapeZ: number;
  groundImpactSpeed: number;
}

export interface RapierRivalWorld {
  syncRivals(rivals: readonly RapierRivalSyncInput[]): void;
  collectRivalImpulses(dt: number): RapierRivalImpulse[];
  resetRivals(): void;
  bounceRival(id: number, nx: number, nz: number, clampX: number, clampZ: number): number;
}

let rivalWorld: RapierRivalWorld | null = null;

/** Called by the Rapier module when its shared world is created or disposed. */
export function setRapierRivalWorld(world: RapierRivalWorld | null): void {
  rivalWorld = world;
}

/** Sync active rival vehicles into the shared Rapier 3D world before stepping. */
export function syncRapierRivals(rivals: readonly RapierRivalSyncInput[]): void {
  rivalWorld?.syncRivals(rivals);
}

/** Retrieve rigid-body velocity impulses and 3D dynamic rollover states for rival cars. */
export function consumeRapierRivalImpulses(dt = 1 / 60): RapierRivalImpulse[] {
  if (!rivalWorld) return [];
  return rivalWorld.collectRivalImpulses(dt);
}

/** Reset all rival proxy bodies back to upright flat driving mode. */
export function resetRapierRivals(): void {
  rivalWorld?.resetRivals();
}

/** Bounce a dynamic 3D rival body off a track guardrail barrier. */
export function bounceRapierRival(
  id: number,
  nx: number,
  nz: number,
  clampX: number,
  clampZ: number,
): number {
  return rivalWorld?.bounceRival(id, nx, nz, clampX, clampZ) ?? 0;
}
