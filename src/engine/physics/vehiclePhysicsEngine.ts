export type CarPhysicsEngineId = 'arcade' | 'jolt' | 'rapier' | 'ammo' | 'cannon';

export interface CarPhysicsEngineMeta {
  id: CarPhysicsEngineId;
  label: string;
  shortLabel: string;
  description: string;
  accentHex: string;
}

/**
 * Registry of independent car physics engines selectable in real time.
 * Each engine maintains its own isolated solver state and never alters the others.
 * All 5 independent engines are installed and selectable in real time.
 */
export const CAR_PHYSICS_ENGINES: readonly CarPhysicsEngineMeta[] = [
  {
    id: 'arcade',
    label: 'Havok + Arcade',
    shortLabel: 'HAVOK',
    description: 'Motor 1: Havok nas colisões + modelo raycast arcade calibrado.',
    accentHex: '#38bdf8',
  },
  {
    id: 'jolt',
    label: 'Jolt Physics',
    shortLabel: 'JOLT',
    description:
      'Motor 2: Jolt WASM independente com WheeledVehicleController, suspensão, pneus, câmbio, embreagem e diferencial.',
    accentHex: '#f59e0b',
  },
  {
    id: 'rapier',
    label: 'Rapier 3D',
    shortLabel: 'RAPIER',
    description:
      'Motor 3: Rapier 3D WASM (Rust) independente com DynamicRayCastVehicleController, molas, amortecimento e aderência própria.',
    accentHex: '#10b981',
  },
  {
    id: 'ammo',
    label: 'Ammo.js (Bullet)',
    shortLabel: 'AMMO',
    description:
      'Motor 4: Bullet Physics WASM independente com btRaycastVehicle, suspensão, roll influence, EBD/ABS e atrito por roda.',
    accentHex: '#a855f7',
  },
  {
    id: 'cannon',
    label: 'Cannon-es',
    shortLabel: 'CANNON',
    description:
      'Motor 5: Cannon-es (JS/TS puro, zero espera WASM) independente com RaycastVehicle, suspensão, roll influence e EBD/ABS.',
    accentHex: '#f43f5e',
  },
];

export const DEFAULT_CAR_PHYSICS_ENGINE: CarPhysicsEngineId = 'arcade';

export function isCarPhysicsEngineId(value: unknown): value is CarPhysicsEngineId {
  return CAR_PHYSICS_ENGINES.some((e) => e.id === value);
}

export function getCarPhysicsEngineMeta(id: CarPhysicsEngineId): CarPhysicsEngineMeta {
  return CAR_PHYSICS_ENGINES.find((e) => e.id === id) ?? CAR_PHYSICS_ENGINES[0];
}

export function getNextCarPhysicsEngineId(current: CarPhysicsEngineId): CarPhysicsEngineId {
  const idx = CAR_PHYSICS_ENGINES.findIndex((e) => e.id === current);
  if (idx < 0) return CAR_PHYSICS_ENGINES[0].id;
  return CAR_PHYSICS_ENGINES[(idx + 1) % CAR_PHYSICS_ENGINES.length].id;
}
