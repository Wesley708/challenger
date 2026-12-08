import {
  AbstractMesh,
  AssetContainer,
  Color3,
  Mesh,
  PBRMaterial,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeBox,
  Quaternion,
  Scene,
  ShadowGenerator,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import {
  extractYawFromQuat,
  upgradeChallengerGeometryAndOutlines,
  upgradeChallengerPaintAndGlass,
} from './carMechanics';
import type { ExhaustVehicleSource } from './exhaustSmoke';
import {
  driveSurfaceHeightAt,
  findNearestWaypointIdx,
  FINISH_T,
  getCircuitLength,
  getTrackProgressFromXZ,
  TRACK_WAYPOINTS,
} from './mapLayout';
import { aplicarEstiloLowPoly, criarSombraContato } from './worldMap';

export interface NpcTelemetryDot {
  id: number;
  name: string;
  colorHex: string;
  posX: number;
  posZ: number;
  yawRad: number;
  totalProgress: number;
}

interface NpcSpec {
  id: number;
  name: string;
  cssHex: string;
  startX: number;
  startZ: number;
  baseTopSpeedMs: number;
  cornerSkill: number;
  preferredLane: number;
}

const NPC_SPECS: NpcSpec[] = [
  {
    id: 1,
    name: 'Vortex #17',
    cssHex: '#f97316',
    startX: -3.0,
    startZ: 14.5,
    baseTopSpeedMs: 56.5,
    cornerSkill: 1.12,
    preferredLane: 2.6, // +right = -X side (matches startX -3.0, zero crossing!)
  },
  {
    id: 2,
    name: 'Plum Fury #44',
    cssHex: '#a855f7',
    startX: 3.0,
    startZ: 9.5,
    baseTopSpeedMs: 54.5,
    cornerSkill: 1.07,
    preferredLane: -2.6, // -right = +X side (matches startX +3.0, zero crossing!)
  },
  {
    id: 3,
    name: 'Venom #08',
    cssHex: '#84cc16',
    startX: -3.0,
    startZ: -6.5,
    baseTopSpeedMs: 52.5,
    cornerSkill: 1.03,
    preferredLane: 2.2, // +right = -X side (matches startX -3.0, zero crossing!)
  },
  {
    id: 4,
    name: 'Cobalt #23',
    cssHex: '#3b82f6',
    startX: 3.0,
    startZ: -11.5,
    baseTopSpeedMs: 50.5,
    cornerSkill: 0.99,
    preferredLane: -2.2, // -right = +X side (matches startX +3.0, zero crossing!)
  },
];

const _tmpVel = new Vector3();

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

interface NpcCarInstance {
  spec: NpcSpec;
  root: TransformNode;
  blobShadow: Mesh;
  bodyShell: TransformNode | null;
  physNode: TransformNode;
  physBody: PhysicsBody;
  steerFL: TransformNode | null;
  steerFR: TransformNode | null;
  wheelFL: TransformNode | null;
  wheelFR: TransformNode | null;
  wheelRL: TransformNode | null;
  wheelRR: TransformNode | null;
  pos: { x: number; y: number; z: number };
  prevX: number;
  prevZ: number;
  yaw: number;
  speed: number;
  steerAngle: number;
  throttleEst: number;
  driftFactor: number;
  wheelSpin: number;
  trackIdx: number;
  laneOffset: number;
  avoidOffset: number;
  completedLaps: number;
  lapProgress: number;
  prevLapProgress: number;
  checkpointMask: number;
  pitchRad: number;
  rollRad: number;
  needsPreStepSync: boolean;
}

export class NpcRacerManager {
  private npcs: NpcCarInstance[] = [];
  private readonly totalLen = getCircuitLength();
  private raceElapsed = 0;
  private playerWpHint = 0;
  private playerTotalProgress = 0;

  constructor(scene: Scene, container: AssetContainer, shadowGenerator: ShadowGenerator | null = null) {
    this.spawnNpcs(scene, container, shadowGenerator);
  }

  public getProgressFromXZ(x: number, z: number, hintIdx?: number) {
    return getTrackProgressFromXZ(x, z, hintIdx);
  }

  public getShadowCasterMeshes(): AbstractMesh[] {
    const casters: AbstractMesh[] = [];
    for (const npc of this.npcs) {
      const prefix = `npc${npc.spec.id}_`;
      for (const mesh of npc.root.getChildMeshes(false)) {
        const clean = mesh.name.startsWith(prefix) ? mesh.name.slice(prefix.length) : mesh.name;
        if (clean.includes('Glass') || clean.includes('CreaseLines') || clean === 'blobShadow') continue;
        casters.push(mesh);
      }
    }
    return casters;
  }

  private spawnNpcs(scene: Scene, container: AssetContainer, shadowGenerator: ShadowGenerator | null) {
    for (const spec of NPC_SPECS) {
      const prefix = `npc${spec.id}_`;
      const inst = container.instantiateModelsToScene(
        (name) => `${prefix}${name}`,
        false,
        { doNotInstantiate: true },
      );

      const root = (inst.rootNodes[0] as TransformNode) ?? new TransformNode(`${prefix}root`, scene);
      root.rotationQuaternion = Quaternion.Identity();

      const allDescendants = [root, ...root.getDescendants(false)];
      const nodeByName = new Map<string, TransformNode>();

      // Clone only paint & lamp materials per NPC (share interior/chrome/rubber across all cars!)
      const customPaintCache = new Map<string, PBRMaterial>();

      for (const node of allDescendants) {
        const clean = node.name.startsWith(prefix) ? node.name.slice(prefix.length) : node.name;
        if (node instanceof TransformNode) {
          nodeByName.set(clean, node);
        }
        if (node instanceof AbstractMesh) {
          node.receiveShadows = true;
          const m = node.material;
          if (m && m instanceof PBRMaterial) {
            if (m.name === 'CarPaint_Crimson') {
              let painted = customPaintCache.get(m.name);
              if (!painted) {
                painted = m.clone(`${prefix}Paint`);
                painted.albedoColor = Color3.FromHexString(spec.cssHex);
                painted.roughness = 0.35;
                painted.metallic = 0.2;
                painted.environmentIntensity = 0.4;
                painted.clearCoat.isEnabled = false;
                customPaintCache.set(m.name, painted);
              }
              node.material = painted;
            } else if (m.name === 'Lamp_Headlight') {
              let hl = customPaintCache.get(m.name);
              if (!hl) {
                hl = m.clone(`${prefix}Headlight`);
                hl.emissiveColor = Color3.FromHexString('#ffeed2');
                hl.emissiveIntensity = 1.6;
                customPaintCache.set(m.name, hl);
              }
              node.material = hl;
            } else if (m.name === 'Lamp_Taillight') {
              let tl = customPaintCache.get(m.name);
              if (!tl) {
                tl = m.clone(`${prefix}Taillight`);
                tl.albedoColor = Color3.FromHexString('#4a0602');
                tl.emissiveColor = Color3.FromHexString('#ff2a00');
                tl.emissiveIntensity = 1.8;
                customPaintCache.set(m.name, tl);
              }
              node.material = tl;
            }
          }
        }
      }

      upgradeChallengerPaintAndGlass(root);
      upgradeChallengerGeometryAndOutlines(root, scene, prefix);
      aplicarEstiloLowPoly(root.getChildMeshes(false), {
        isCarro: true,
        gerarSombra: true,
        receberSombra: true,
        shadowGenerator,
        preserveEmissive: true,
      });

      for (const m of root.getChildMeshes(false)) {
        if (typeof m.disableEdgesRendering === 'function') {
          m.disableEdgesRendering();
        }
        if (m instanceof Mesh) {
          try {
            m.convertToFlatShadedMesh();
          } catch {
            // ignore
          }
        }
        if (m.material && 'wireframe' in m.material) {
          (m.material as { wireframe: boolean }).wireframe = false;
        }
      }

      const blobShadow = criarSombraContato(scene, 2.65, 5.45);
      blobShadow.parent = root;
      blobShadow.position.set(0, 0.02, 0);
      blobShadow.rotationQuaternion = Quaternion.Identity();

      const clearQuat = (n: TransformNode | null) => {
        if (!n) return;
        if (n.rotationQuaternion) {
          n.rotation = n.rotationQuaternion.toEulerAngles();
          n.rotationQuaternion = null;
        }
      };

      const bodyShell = nodeByName.get('BodyShell') ?? null;
      const steerFL = nodeByName.get('SteerKnuckle_FL') ?? null;
      const steerFR = nodeByName.get('SteerKnuckle_FR') ?? null;
      const wheelFL = nodeByName.get('Wheel_FL') ?? null;
      const wheelFR = nodeByName.get('Wheel_FR') ?? null;
      const wheelRL = nodeByName.get('Wheel_RL') ?? null;
      const wheelRR = nodeByName.get('Wheel_RR') ?? null;
      [steerFL, steerFR, wheelFL, wheelFR, wheelRL, wheelRR].forEach(clearQuat);

      const y = driveSurfaceHeightAt(spec.startX, spec.startZ).y;
      const startInfo = this.getProgressFromXZ(spec.startX, spec.startZ);

      // Havok Dynamic Body for real multi-car & barrier physics
      const physNode = new TransformNode(`${prefix}phys`, scene);
      physNode.position.set(spec.startX, y, spec.startZ);
      physNode.rotationQuaternion = Quaternion.Identity();

      const physBody = new PhysicsBody(physNode, PhysicsMotionType.DYNAMIC, false, scene);
      const shape = new PhysicsShapeBox(
        new Vector3(0, 0.72, 0),
        Quaternion.Identity(),
        new Vector3(2.08, 1.15, 4.84),
        scene,
      );
      shape.material = { restitution: 0.25, friction: 0.1 };
      physBody.shape = shape;
      physBody.setMassProperties({
        mass: 1650,
        centerOfMass: new Vector3(0, 0.55, 0),
        inertia: new Vector3(1e9, 3800, 1e9),
      });
      physBody.setGravityFactor(0);
      physBody.setLinearDamping(0);
      physBody.setAngularDamping(2.0);
      physBody.disablePreStep = true;

      const npc: NpcCarInstance = {
        spec,
        root,
        blobShadow,
        bodyShell,
        physNode,
        physBody,
        steerFL,
        steerFR,
        wheelFL,
        wheelFR,
        wheelRL,
        wheelRR,
        pos: { x: spec.startX, y, z: spec.startZ },
        prevX: spec.startX,
        prevZ: spec.startZ,
        yaw: 0,
        speed: 0,
        steerAngle: 0,
        throttleEst: 0.12,
        driftFactor: 0,
        wheelSpin: 0,
        trackIdx: startInfo.wpIdx,
        laneOffset: spec.preferredLane,
        avoidOffset: 0,
        completedLaps: 0,
        lapProgress: startInfo.progress > 0.85 ? startInfo.progress - 1 : startInfo.progress,
        prevLapProgress: startInfo.progress,
        checkpointMask: 0,
        pitchRad: 0,
        rollRad: 0,
        needsPreStepSync: false,
      };
      this.syncNpcVisuals(npc);
      this.npcs.push(npc);
    }
  }

  public resetRace() {
    this.raceElapsed = 0;
    this.playerWpHint = 0;
    this.playerTotalProgress = 0;
    for (const npc of this.npcs) {
      const y = driveSurfaceHeightAt(npc.spec.startX, npc.spec.startZ).y;
      npc.pos.x = npc.spec.startX;
      npc.pos.y = y;
      npc.pos.z = npc.spec.startZ;
      npc.prevX = npc.spec.startX;
      npc.prevZ = npc.spec.startZ;
      npc.yaw = 0;
      npc.speed = 0;
      npc.steerAngle = 0;
      npc.avoidOffset = 0;
      npc.completedLaps = 0;
      const startInfo = this.getProgressFromXZ(npc.spec.startX, npc.spec.startZ);
      npc.trackIdx = startInfo.wpIdx;
      npc.lapProgress = startInfo.progress > 0.85 ? startInfo.progress - 1 : startInfo.progress;
      npc.prevLapProgress = npc.lapProgress;
      npc.checkpointMask = 0;

      npc.physBody.disablePreStep = false;
      npc.needsPreStepSync = true;
      npc.physNode.position.set(npc.spec.startX, y, npc.spec.startZ);
      if (npc.physNode.rotationQuaternion) {
        npc.physNode.rotationQuaternion.copyFromFloats(0, 0, 0, 1);
      }
      npc.physBody.setLinearVelocity(Vector3.Zero());
      npc.physBody.setAngularVelocity(Vector3.Zero());
      this.syncNpcVisuals(npc);
    }
  }

  public prePhysicsStep(
    dt: number,
    playerPos: { x: number; z: number; speed: number },
    raceStarted: boolean,
    playerTotalProgress?: number,
  ) {
    const safeDt = Math.min(dt, 0.05);
    const n = TRACK_WAYPOINTS.length;
    const segLen = this.totalLen / n;

    if (raceStarted) {
      this.raceElapsed += safeDt;
      if (playerTotalProgress !== undefined) {
        this.playerTotalProgress = playerTotalProgress;
      } else {
        const pInfo = getTrackProgressFromXZ(playerPos.x, playerPos.z, this.playerWpHint);
        this.playerWpHint = pInfo.wpIdx;
        this.playerTotalProgress =
          pInfo.progress > 0.88 && this.raceElapsed < 15 ? pInfo.progress - 1 : pInfo.progress;
      }
    }

    const isLaunchPhase = raceStarted && this.raceElapsed < 3.6;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      if (npc.needsPreStepSync) {
        npc.needsPreStepSync = false;
      } else {
        npc.physBody.disablePreStep = true;
      }

      // Read post-Havok position & yaw from last physics step
      npc.prevX = npc.pos.x;
      npc.prevZ = npc.pos.z;
      npc.pos.x = npc.physNode.position.x;
      npc.pos.z = npc.physNode.position.z;
      if (npc.physNode.rotationQuaternion) {
        npc.yaw = extractYawFromQuat(npc.physNode.rotationQuaternion);
      }

      // Competitive pace adjustment (catch-up when trailing far behind, slight cap if way ahead)
      const npcTotalProg = npc.completedLaps + npc.lapProgress;
      const progDiff = this.playerTotalProgress - npcTotalProg;
      const paceMult =
        this.raceElapsed > 4.0
          ? progDiff > 0.015
            ? 1.0 + clamp((progDiff - 0.015) * 2.4, 0, 0.14)
            : progDiff < -0.055
              ? 1.0 - clamp((-progDiff - 0.055) * 0.8, 0, 0.05)
              : 1.0
          : 1.0;

      const effectiveTopSpeed = npc.spec.baseTopSpeedMs * paceMult;

      npc.physBody.getLinearVelocityToRef(_tmpVel);
      if (raceStarted) {
        const fwdSpeed = _tmpVel.x * Math.sin(npc.yaw) + _tmpVel.z * Math.cos(npc.yaw);
        if (Math.hypot(_tmpVel.x, _tmpVel.z) > 0.2) {
          npc.speed = clamp(fwdSpeed, 0, effectiveTopSpeed);
        }
      }

      npc.trackIdx = findNearestWaypointIdx(npc.pos.x, npc.pos.z, npc.trackIdx);
      const currWp = TRACK_WAYPOINTS[npc.trackIdx];
      const currLat = (npc.pos.x - currWp.x) * currWp.rightX + (npc.pos.z - currWp.z) * currWp.rightZ;

      // Safety recovery if violently knocked far off-track
      if (Math.abs(currLat) > 6.4) {
        const clampedLat = clamp(currLat, -5.6, 5.6);
        npc.physBody.disablePreStep = false;
        npc.needsPreStepSync = true;
        npc.pos.x = currWp.x + currWp.rightX * clampedLat;
        npc.pos.z = currWp.z + currWp.rightZ * clampedLat;
        npc.physNode.position.x = npc.pos.x;
        npc.physNode.position.z = npc.pos.z;
        const wpYaw = Math.atan2(currWp.tanX, currWp.tanZ);
        let yDiff = wpYaw - npc.yaw;
        while (yDiff > Math.PI) yDiff -= Math.PI * 2;
        while (yDiff < -Math.PI) yDiff += Math.PI * 2;
        npc.yaw += yDiff * 0.4;
        if (npc.physNode.rotationQuaternion) {
          Quaternion.RotationYawPitchRollToRef(npc.yaw, 0, 0, npc.physNode.rotationQuaternion);
        }
      }

      const lookMeters = isLaunchPhase ? 16.0 : 11.5 + Math.min(16.0, npc.speed * 0.34);
      const lookSteps = Math.max(2, Math.round(lookMeters / segLen));
      const targetWp = TRACK_WAYPOINTS[(npc.trackIdx + lookSteps) % n];

      // Sample upcoming track curvature 12m..105m ahead for aggressive competitive cornering speed
      let minCornerSpeed = effectiveTopSpeed;
      const maxCheckSteps = Math.round(105 / segLen);
      for (let k = 2; k <= maxCheckSteps; k += 2) {
        const w = TRACK_WAYPOINTS[(npc.trackIdx + k) % n];
        if (w.curvature > 0.0022) {
          const radius = 1 / w.curvature;
          const gripAccel = (10.8 + npc.spec.cornerSkill * 3.8) * Math.min(1.08, paceMult);
          const safeV = Math.sqrt(gripAccel * radius);
          if (safeV < minCornerSpeed) minCornerSpeed = safeV;
        }
      }
      const targetSpeed = raceStarted
        ? Math.max(16.0, Math.min(effectiveTopSpeed, minCornerSpeed))
        : 0;

      // Track-frame obstacle & side-by-side avoidance (zero coordinate-sign mismatch!)
      let targetAvoid = 0;
      let nearestBlockingDist = 999;

      if (!isLaunchPhase) {
        let highestThreat = 0;
        const checkObstacleCar = (ox: number, oz: number, oSpeed: number) => {
          const dx = ox - npc.pos.x;
          const dz = oz - npc.pos.z;
          const ahead = dx * currWp.tanX + dz * currWp.tanZ;
          const latDiff = dx * currWp.rightX + dz * currWp.rightZ; // + means obstacle is to track-right of us
          const absLat = Math.abs(latDiff);

          // Side-by-side door-to-door clearance: gentle separation without swerving across track
          if (ahead >= -3.8 && ahead <= 3.8 && absLat < 3.1) {
            const threat = (3.1 - absLat) * 1.4;
            if (threat > highestThreat) {
              highestThreat = threat;
              const pushSign = latDiff >= 0 ? -1 : 1; // push away from obstacle in currWp.right coords
              targetAvoid = pushSign * 2.2;
            }
          } else if (ahead > 3.8 && ahead < 24.0 && absLat < 2.8) {
            // Car ahead in our lane: pick clearest passing side cleanly
            if (ahead < nearestBlockingDist) {
              nearestBlockingDist = ahead;
            }
            const threat = (24.0 - ahead) / 20.0;
            if (threat > highestThreat && npc.speed >= oSpeed - 3.0) {
              highestThreat = threat;
              const spaceLeft = currLat + 4.8; // room toward -right (track left)
              const spaceRight = 4.8 - currLat; // room toward +right (track right)
              let passDir = latDiff >= 0 ? -1 : 1;
              if (passDir < 0 && spaceLeft < 2.2 && spaceRight > 2.2) passDir = 1;
              if (passDir > 0 && spaceRight < 2.2 && spaceLeft > 2.2) passDir = -1;
              targetAvoid = passDir * 2.9;
            }
          }
        };

        checkObstacleCar(playerPos.x, playerPos.z, playerPos.speed);
        for (let j = 0; j < this.npcs.length; j++) {
          if (i !== j) {
            checkObstacleCar(this.npcs[j].pos.x, this.npcs[j].pos.z, this.npcs[j].speed);
          }
        }
      }

      npc.avoidOffset = damp(npc.avoidOffset, targetAvoid, targetAvoid !== 0 ? 3.2 : 1.8, safeDt);

      // Hold straight grid lane cleanly off the start, then blend smoothly to preferred lane + avoidance
      const desiredLane = isLaunchPhase
        ? clamp(npc.spec.preferredLane, -4.4, 4.4)
        : Math.abs(currLat) > 4.6
          ? clamp(currLat * 0.35, -2.5, 2.5)
          : clamp(npc.laneOffset + npc.avoidOffset, -4.5, 4.5);

      const aimX = targetWp.x + targetWp.rightX * desiredLane;
      const aimZ = targetWp.z + targetWp.rightZ * desiredLane;

      const dxAim = aimX - npc.pos.x;
      const dzAim = aimZ - npc.pos.z;
      const lookDist = Math.max(4.5, Math.hypot(dxAim, dzAim));
      const desiredYaw = Math.atan2(dxAim, dzAim);
      let alpha = desiredYaw - npc.yaw;
      while (alpha > Math.PI) alpha -= Math.PI * 2;
      while (alpha < -Math.PI) alpha += Math.PI * 2;

      const purePursuitSteer = Math.atan((2 * 2.8 * Math.sin(alpha)) / lookDist);
      const maxSteerAtSpeed = 0.18 + 0.48 * Math.exp(-npc.speed / 24.0);
      const clampedSteer = clamp(purePursuitSteer, -maxSteerAtSpeed, maxSteerAtSpeed);
      npc.steerAngle = damp(npc.steerAngle, clampedSteer, 8.5, safeDt);

      if (raceStarted) {
        const closingPenalty = !isLaunchPhase && nearestBlockingDist < 5.8 ? 0.84 : 1.0;
        const offTrackPenalty = Math.abs(currLat) > 5.8 ? 0.72 : 1.0;
        const goalV = targetSpeed * closingPenalty * offTrackPenalty;
        const speedDiff = goalV - npc.speed;
        const accel =
          speedDiff >= 0 ? Math.min(14.8 * paceMult, speedDiff * 2.2) : Math.max(-24.0, speedDiff * 3.2);
        npc.speed = clamp(npc.speed + accel * safeDt, 0, effectiveTopSpeed);
        npc.throttleEst = clamp(
          accel > 0.2 ? 0.42 + accel / 14.5 : (npc.speed / effectiveTopSpeed) * 0.52,
          0.16,
          1.0,
        );
        npc.driftFactor =
          Math.abs(npc.steerAngle) > 0.14 && npc.speed > 26
            ? clamp((Math.abs(npc.steerAngle) - 0.14) * 3.0, 0, 0.48)
            : 0;
      } else {
        npc.speed = 0;
        npc.throttleEst = 0.12;
        npc.driftFactor = 0;
      }

      let yawRate = 0;
      if (Math.abs(npc.speed) > 0.1 && Math.abs(npc.steerAngle) > 0.0015) {
        yawRate = (npc.speed / 2.8) * Math.tan(npc.steerAngle);
      }

      const vy = (driveSurfaceHeightAt(npc.pos.x, npc.pos.z).y - npc.physNode.position.y) * 24.0;
      npc.physBody.setLinearVelocity(new Vector3(Math.sin(npc.yaw) * npc.speed, vy, Math.cos(npc.yaw) * npc.speed));
      npc.physBody.setAngularVelocity(new Vector3(0, yawRate, 0));
    }
  }

  public postPhysicsSync(dt: number) {
    const safeDt = Math.min(dt, 0.05);
    const n = TRACK_WAYPOINTS.length;

    for (let i = 0; i < this.npcs.length; i++) {
      const npc = this.npcs[i];
      npc.pos.x = npc.physNode.position.x;
      npc.pos.z = npc.physNode.position.z;
      if (npc.physNode.rotationQuaternion) {
        npc.yaw = extractYawFromQuat(npc.physNode.rotationQuaternion);
      }

      npc.trackIdx = findNearestWaypointIdx(npc.pos.x, npc.pos.z, npc.trackIdx);
      const rawU = (npc.trackIdx / n - FINISH_T + 1) % 1;
      if (npc.prevLapProgress > 0.9 && rawU < 0.15 && npc.checkpointMask === 0b111) {
        npc.completedLaps += 1;
        npc.checkpointMask = 0;
      } else if (npc.completedLaps === 0 && npc.prevLapProgress > 0.9 && rawU < 0.15) {
        npc.checkpointMask = 0;
      }
      if (rawU >= 0.2 && rawU < 0.45) npc.checkpointMask |= 0b001;
      if (rawU >= 0.45 && rawU < 0.7 && (npc.checkpointMask & 0b001)) npc.checkpointMask |= 0b010;
      if (rawU >= 0.7 && (npc.checkpointMask & 0b010)) npc.checkpointMask |= 0b100;

      npc.lapProgress =
        npc.completedLaps === 0 && npc.checkpointMask === 0 && rawU > 0.9 ? rawU - 1 : rawU;
      npc.prevLapProgress = rawU;

      npc.wheelSpin += (npc.speed * safeDt) / 0.35;
      const sinY = Math.sin(npc.yaw);
      const cosY = Math.cos(npc.yaw);
      const hFront = driveSurfaceHeightAt(npc.pos.x + sinY * 1.4, npc.pos.z + cosY * 1.4).y;
      const hRear = driveSurfaceHeightAt(npc.pos.x - sinY * 1.4, npc.pos.z - cosY * 1.4).y;
      const hLeft = driveSurfaceHeightAt(npc.pos.x + cosY * 0.92, npc.pos.z - sinY * 0.92).y;
      const hRight = driveSurfaceHeightAt(npc.pos.x - cosY * 0.92, npc.pos.z + sinY * 0.92).y;
      npc.pos.y = damp(npc.pos.y, (hFront + hRear + hLeft + hRight) * 0.25, 18, safeDt);

      const targetPitch = -Math.atan2(hFront - hRear, 2.8);
      const targetRoll =
        Math.atan2(hLeft - hRight, 1.84) + npc.steerAngle * Math.min(1, npc.speed / 28) * 0.055;
      npc.pitchRad = damp(npc.pitchRad, targetPitch, 10, safeDt);
      npc.rollRad = damp(npc.rollRad, targetRoll, 10, safeDt);

      this.syncNpcVisuals(npc);
    }
  }

  private syncNpcVisuals(npc: NpcCarInstance) {
    npc.root.position.set(npc.pos.x, npc.pos.y, npc.pos.z);
    if (npc.root.rotationQuaternion) {
      Quaternion.RotationYawPitchRollToRef(
        npc.yaw,
        npc.pitchRad,
        npc.rollRad,
        npc.root.rotationQuaternion,
      );
    }

    const groundDeltaY = driveSurfaceHeightAt(npc.pos.x, npc.pos.z).y - npc.pos.y;
    npc.blobShadow.position.y = Math.max(0.02, groundDeltaY + 0.02);

    if (npc.steerFL) npc.steerFL.rotation.y = npc.steerAngle;
    if (npc.steerFR) npc.steerFR.rotation.y = npc.steerAngle * 0.92;

    if (npc.wheelFL) npc.wheelFL.rotation.x = npc.wheelSpin;
    if (npc.wheelFR) npc.wheelFR.rotation.x = npc.wheelSpin;
    if (npc.wheelRL) npc.wheelRL.rotation.x = npc.wheelSpin;
    if (npc.wheelRR) npc.wheelRR.rotation.x = npc.wheelSpin;
  }

  public getExhaustSources(): ExhaustVehicleSource[] {
    return this.npcs.map((n) => ({
      id: `npc_${n.spec.id}`,
      bodyShell: n.bodyShell,
      root: n.root,
      speed: n.speed,
      rpmNorm: clamp((n.speed / n.spec.baseTopSpeedMs) * 0.85 + n.throttleEst * 0.25, 0.14, 1.0),
      throttle: n.throttleEst,
      driftFactor: n.driftFactor,
      heatBurst: n.throttleEst > 0.88 ? 0.35 : 0,
      isPlayer: false,
    }));
  }

  public getDestructibleColliders() {
    return this.npcs.map((n) => ({
      id: n.spec.id,
      x: n.pos.x,
      z: n.pos.z,
      prevX: n.prevX,
      prevZ: n.prevZ,
      yaw: n.yaw,
      speed: n.speed,
      vx: Math.sin(n.yaw) * n.speed,
      vz: Math.cos(n.yaw) * n.speed,
    }));
  }

  public applyPropSlowdown(npcId: number, speedFactor: number, flatLossMs: number) {
    const npc = this.npcs.find((n) => n.spec.id === npcId);
    if (!npc) return;
    const absSpd = Math.abs(npc.speed);
    if (absSpd > 0.3) {
      npc.speed = Math.max(0.8, absSpd * speedFactor - flatLossMs);
      const vy = (driveSurfaceHeightAt(npc.pos.x, npc.pos.z).y - npc.physNode.position.y) * 24.0;
      npc.physBody.setLinearVelocity(
        new Vector3(Math.sin(npc.yaw) * npc.speed, vy, Math.cos(npc.yaw) * npc.speed),
      );
    }
  }

  public getTelemetryDots(): NpcTelemetryDot[] {
    return this.npcs.map((n) => ({
      id: n.spec.id,
      name: n.spec.name,
      colorHex: n.spec.cssHex,
      posX: n.pos.x,
      posZ: n.pos.z,
      yawRad: n.yaw,
      totalProgress: n.completedLaps + n.lapProgress,
    }));
  }
}
