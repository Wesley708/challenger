# Physics — Havok

Applies to `@babylonjs/core` + `@babylonjs/havok` (WASM) v9.x. Physics is a first-class topic here, not an afterthought — the async WASM init ordering below is the single most common source of physics bugs in real projects.

## Setup — async WASM init, do this once at startup

```ts
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import HavokPhysics from "@babylonjs/havok";

const havokInstance = await HavokPhysics(); // loads and instantiates the WASM module — must be awaited before anything physics-related runs
const physicsPlugin = new HavokPlugin(true, havokInstance);
scene.enablePhysics(new Vector3(0, -9.81, 0), physicsPlugin);
```

The single most common physics bug is ordering: creating `PhysicsAggregate`s or calling physics APIs **before** `HavokPhysics()` has resolved and `scene.enablePhysics()` has run. Gate any physics-object creation behind this async init explicitly — don't assume it's ready just because the scene exists.

## V2 API: `PhysicsAggregate`, not the old "Impostor" API

```ts
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";

const aggregate = new PhysicsAggregate(mesh, PhysicsShapeType.BOX, { mass: 1, restitution: 0.3 }, scene);
```

If you find older Babylon.js code/tutorials using `PhysicsImpostor` (V1 API), treat it as legacy — `PhysicsAggregate`/V2 is current. The two APIs are not drop-in compatible; don't mix them in one project.

## Visual mesh vs. collision mesh

Use a separate, simplified collision shape for physics (`PhysicsShapeType.BOX`/`SPHERE`/`CAPSULE`/`MESH`/`CONVEX_HULL`) rather than the full-detail render mesh whenever the render geometry is complex — cheaper simulation, and avoids concave-mesh limitations (`MESH` shape type only works for **static** bodies; a dynamic body needs a convex shape).

## Character controllers & ragdoll

Havok Character Controller (capsule-based, handles slopes/steps) is the recommended path for player/NPC movement over hand-rolled physics-body-as-character logic. Ragdoll physics (v9-era feature) builds on the same aggregate system applied per-bone.

## Collisions vs. physics

Babylon.js's older built-in "collisions" system (`mesh.checkCollisions`, `scene.collisionsEnabled`) is a lightweight, non-physical collision-response system — fine for simple camera-vs-world collision, not a substitute for Havok when you need mass/forces/joints/realistic response. Don't enable both systems on the same objects expecting them to cooperate.
