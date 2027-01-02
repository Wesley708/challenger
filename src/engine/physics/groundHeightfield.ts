import {
  MeshBuilder,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeGroundMesh,
  Scene,
  TransformNode,
  VertexBuffer,
  Vector3,
} from '@babylonjs/core';
import {
  driveSurfaceHeightAtToRef,
  MAP_BOUNDS,
  type DriveSurfaceSample,
} from '../world/mapLayout';

/**
 * Collision category reserved for the ground heightfield. Chassis shapes in
 * locked (arcade) mode clear this bit from their collide mask so the almost
 * flat Havok box (only ~0.12 m of clearance, pitch-locked) cannot snag on
 * sloped ramps like the arched bridge deck. Entering dynamic (rollover/crash)
 * mode re-enables it so the tumbling chassis still lands on the real surface.
 */
export const GROUND_HEIGHTFIELD_MEMBERSHIP = 0x2;

/**
 * Static collision floor for the whole map, built as a Havok heightfield.
 *
 * Normal driving never touches it: the arcade solver samples the analytic
 * drive surface directly. The heightfield exists for the dynamic (rollover /
 * crash) mode, where the chassis becomes a free 3D rigid body and needs a real
 * floor to tumble, land and slide on — road, curbs, bridge deck, terrain and
 * seabed all come from the exact same surface function the wheels use.
 *
 * The mesh is generated with world-baked vertex positions (identity world
 * matrix) so the plugin rasterizes it without any transform ambiguity.
 */
export function createGroundHeightfieldBody(scene: Scene, cellSize = 4): PhysicsBody {
  const sizeX = MAP_BOUNDS.maxX - MAP_BOUNDS.minX;
  const sizeZ = MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ;
  const side = Math.max(sizeX, sizeZ);
  const centerX = (MAP_BOUNDS.minX + MAP_BOUNDS.maxX) / 2;
  const centerZ = (MAP_BOUNDS.minZ + MAP_BOUNDS.maxZ) / 2;
  const subdivisions = Math.max(8, Math.ceil(side / cellSize));

  const ground = MeshBuilder.CreateGround(
    'groundHeightfieldMesh',
    { width: side, height: side, subdivisions, updatable: true },
    scene,
  );
  ground.isVisible = false;
  ground.isPickable = false;

  const positions = ground.getVerticesData(VertexBuffer.PositionKind);
  if (!positions) {
    throw new Error('groundHeightfield: missing position data');
  }
  const sample: DriveSurfaceSample = { y: 0, curbFactor: 0 };
  for (let i = 0; i < positions.length; i += 3) {
    // CreateGround vertices are local (centered at origin) — sample the world
    // surface at the corresponding world XZ and bake the world height in.
    const wx = positions[i] + centerX;
    const wz = positions[i + 2] + centerZ;
    positions[i + 1] = driveSurfaceHeightAtToRef(wx, wz, sample).y;
  }
  ground.updateVerticesData(VertexBuffer.PositionKind, positions, false, false);
  ground.refreshBoundingInfo();

  const bounds = ground.getBoundingInfo().boundingBox;
  const node = new TransformNode('groundHeightfieldBody', scene);
  node.position.set(centerX, bounds.minimumWorld.y, centerZ);

  const body = new PhysicsBody(node, PhysicsMotionType.STATIC, false, scene);
  const shape = new PhysicsShapeGroundMesh(ground, scene);
  shape.material = { restitution: 0.18, friction: 0.62 };
  shape.filterMembershipMask = GROUND_HEIGHTFIELD_MEMBERSHIP;
  shape.filterCollideMask = 0xffffffff;
  body.shape = shape;
  return body;
}

/** Shared scratch vector exported for callers that need the map center. */
export const MAP_CENTER = new Vector3(
  (MAP_BOUNDS.minX + MAP_BOUNDS.maxX) / 2,
  0,
  (MAP_BOUNDS.minZ + MAP_BOUNDS.maxZ) / 2,
);
