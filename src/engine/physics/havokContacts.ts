import type { IPhysicsEnginePluginV2, PhysicsBody, Scene } from '@babylonjs/core';

/**
 * Routes Havok chassis-vs-chassis contact events to the owning car
 * controllers. Only chassis bodies are registered, so any event pairing two
 * registered bodies is a car-to-car contact (walls, props and the ground
 * heightfield are not registered and are handled by the existing
 * wall-graze/impact machinery instead).
 *
 * Contact impulse feedback between the arcade planar solver and Havok runs
 * through here: mass-aware kicks, T-bone rollovers and rival 3D tumbles.
 */

export interface ChassisContactSink {
  /** Called when this chassis touches another registered chassis. */
  onChassisContact(
    other: CarContactInfo,
    pointX: number,
    pointY: number,
    pointZ: number,
    impulse: number,
    normalX?: number,
    normalZ?: number,
  ): void;
}

export interface CarContactInfo {
  body: PhysicsBody;
  /** Commanded planar velocity of the other car (world space, m/s). */
  vx: number;
  vz: number;
  vy: number;
  mass: number;
}

const sinks = new Map<PhysicsBody, ChassisContactSink>();
const infos = new Map<PhysicsBody, CarContactInfo>();

let routerAttached = false;

export function registerChassisBody(
  body: PhysicsBody,
  sink: ChassisContactSink,
  info: CarContactInfo,
): void {
  body.setCollisionCallbackEnabled(true);
  sinks.set(body, sink);
  infos.set(body, info);
}

export function unregisterChassisBody(body: PhysicsBody): void {
  sinks.delete(body);
  infos.delete(body);
}

/** Update the contact info (commanded velocity / mass) read by other cars. */
export function updateChassisInfo(body: PhysicsBody, vx: number, vy: number, vz: number): void {
  const info = infos.get(body);
  if (info) {
    info.vx = vx;
    info.vy = vy;
    info.vz = vz;
  }
}

/**
 * Attach the single global contact router. Must be called once after the
 * physics engine is enabled. Contacts not involving two registered chassis
 * bodies are ignored here (handled elsewhere).
 */
export function attachChassisContactRouter(scene: Scene): void {
  if (routerAttached) return;
  const engine = scene.getPhysicsEngine();
  const plugin = engine?.getPhysicsPlugin() as IPhysicsEnginePluginV2 | null;
  if (!plugin?.onCollisionObservable) return;
  routerAttached = true;
  plugin.onCollisionObservable.add((ev) => {
    const aSink = sinks.get(ev.collider);
    const bSink = sinks.get(ev.collidedAgainst);
    if (!aSink && !bSink) return;
    const aInfo = infos.get(ev.collider);
    const bInfo = infos.get(ev.collidedAgainst);
    const px = ev.point?.x ?? 0;
    const py = ev.point?.y ?? 0;
    const pz = ev.point?.z ?? 0;
    const nx = ev.normal?.x ?? 0;
    const nz = ev.normal?.z ?? 0;
    if (aSink && bInfo) {
      aSink.onChassisContact(bInfo, px, py, pz, ev.impulse, nx, nz);
    }
    if (bSink && aInfo) {
      bSink.onChassisContact(aInfo, px, py, pz, ev.impulse, -nx, -nz);
    }
  });
}
