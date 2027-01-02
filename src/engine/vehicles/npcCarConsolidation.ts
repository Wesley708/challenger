import { Mesh, PBRMaterial, Quaternion, TransformNode, Vector3 } from '@babylonjs/core';
import { isCarShadowCasterMesh } from './carMechanics';
import { shouldGlowMesh } from '../scene/glowFilters';
import type { CarRig } from './vehicleSpecs';

/**
 * Static pivot groups that keep their own local transform in the car hierarchy. Parts below them are
 * rigid relative to that group, so they may be merged into a single mesh parented to the group.
 */
const STATIC_ANCHOR_NAMES = new Set([
  'BodyShell',
  'InteriorGroup',
  'MechanicsGroup',
  'EngineAssembly',
  'RearAxleAssembly',
  'DriveshaftPivot',
  'SteeringWheelPivot',
]);

function cleanNodeName(name: string | null | undefined, prefix: string): string {
  const raw = name || '';
  return prefix && raw.startsWith(prefix) ? raw.slice(prefix.length) : raw;
}

/**
 * Consolidates the rigid, static body parts of an NPC car mesh hierarchy by material, cutting the
 * per-car draw calls roughly in half with pixel-identical output.
 *
 * Kept as separate nodes/meshes (never merged, and nothing below them is merged across them):
 *   Wheel_FL/FR/RL/RR, SteerKnuckle_FL/FR, Suspension_FL/FR/RL/RR, Door_FL/FR_Pivot.
 * Inside each of those animated pivots, same-material children ARE merged together (they move as a
 * rigid unit), e.g. the three dark pockets of one wheel rim.
 *
 * Buckets are keyed by (anchor node, material, sideOrientation, mirrored determinant, shadow-caster
 * eligibility, glow eligibility) so the merged mesh keeps the exact material reference, winding,
 * shadow-casting and glow-layer behaviour of every source mesh. Alpha-blended (glass) and
 * non-PBR meshes are left untouched so transparent sorting and custom shaders stay identical.
 */
export function consolidateNpcCarMeshes(
  root: TransformNode,
  rig: CarRig,
  prefix: string,
): { before: number; after: number; mergedMeshes: number } {
  const dynamicAnchors = new Set<TransformNode>();
  for (const node of [
    rig.wheelFL,
    rig.wheelFR,
    rig.wheelRL,
    rig.wheelRR,
    rig.steerFL,
    rig.steerFR,
    rig.suspFL,
    rig.suspFR,
    rig.suspRL,
    rig.suspRR,
    rig.doorFL,
    rig.doorFR,
  ]) {
    if (node instanceof TransformNode) dynamicAnchors.add(node);
  }

  const childMeshes = root.getChildMeshes(false).filter((m): m is Mesh => m instanceof Mesh);
  const before = childMeshes.length;

  interface Bucket {
    anchor: TransformNode;
    meshes: Mesh[];
  }
  const buckets = new Map<string, Bucket>();

  for (const m of childMeshes) {
    if (m.isDisposed() || !m.isVisible || !m.isEnabled()) continue;
    if (m.getTotalVertices() === 0 || m.hasThinInstances || m.skeleton) continue;
    if (m.subMeshes && m.subMeshes.length > 1) continue;
    const mat = m.material;
    if (!(mat instanceof PBRMaterial)) continue;
    if (mat.needAlphaBlendingForMesh(m)) continue;

    // Nearest animated pivot wins; otherwise the nearest static anchor group; otherwise the car root.
    let dynamicAnchor: TransformNode | null = null;
    let staticAnchor: TransformNode | null = null;
    let p = m.parent as TransformNode | null;
    while (p && p !== root) {
      if (dynamicAnchors.has(p)) {
        dynamicAnchor = p;
        break;
      }
      if (!staticAnchor && STATIC_ANCHOR_NAMES.has(cleanNodeName(p.name, prefix))) {
        staticAnchor = p;
      }
      p = p.parent as TransformNode | null;
    }
    const anchor = dynamicAnchor ?? staticAnchor ?? root;

    const det = m.getWorldMatrix().determinant() < 0 ? 1 : 0;
    const shadowFlag = isCarShadowCasterMesh(m, prefix) ? 1 : 0;
    const glowFlag = shouldGlowMesh(m) ? 1 : 0;
    // Só meshes com o mesmo conjunto de atributos de vértice podem ser fundidas
    // (GLBs de carros diferentes variam em UV2/cor/tangentes; misturar quebra o MergeMeshes).
    const vertexAttrs = m.getVerticesDataKinds().slice().sort().join(',');
    const key = [
      anchor.uniqueId,
      mat.uniqueId,
      m.sideOrientation,
      det,
      shadowFlag,
      glowFlag,
      m.receiveShadows ? 1 : 0,
      vertexAttrs,
    ].join('|');
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { anchor, meshes: [] };
      buckets.set(key, bucket);
    }
    bucket.meshes.push(m);
  }

  let mergedMeshes = 0;
  for (const bucket of buckets.values()) {
    const list = bucket.meshes;
    if (list.length < 2) continue;
    const { anchor } = bucket;

    const anchorWorld = anchor.computeWorldMatrix(true).clone();
    for (const m of list) m.computeWorldMatrix(true);

    const mergedName = list[0].name;
    const sideOrientation = list[0].sideOrientation;
    const receiveShadows = list[0].receiveShadows;
    const isVisible = list[0].isVisible;

    let merged: Mesh | null = null;
    try {
      merged = Mesh.MergeMeshes(list, true, true, undefined, false, false);
    } catch {
      // Fallback seguro: mantém as malhas originais se o driver recusar a fusão deste bucket.
      merged = null;
    }
    if (!merged) continue;

    merged.name = mergedName;
    merged.parent = anchor;

    // MergeMeshes bakes world-space vertices: cancel the anchor's world matrix so the merged mesh
    // sits exactly where the parts were, then follows the anchor as it moves/rotates.
    const inv = anchorWorld.clone().invert();
    const pos = Vector3.Zero();
    const rot = new Quaternion();
    const scl = Vector3.One();
    inv.decompose(scl, rot, pos);
    merged.position.copyFrom(pos);
    merged.rotationQuaternion = rot;
    merged.scaling.copyFrom(scl);
    merged.sideOrientation = sideOrientation;
    merged.isVisible = isVisible;
    merged.isPickable = false;
    merged.checkCollisions = false;
    merged.receiveShadows = receiveShadows;
    merged.disableEdgesRendering();
    merged.refreshBoundingInfo();
    merged.computeWorldMatrix(true);
    mergedMeshes++;
  }

  const after = root.getChildMeshes(false).filter((m) => m instanceof Mesh).length;
  return { before, after, mergedMeshes };
}
