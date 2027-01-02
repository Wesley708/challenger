import {
  Color3,
  Light,
  Matrix,
  Mesh,
  MeshBuilder,
  PhysicsBody,
  PhysicsMotionType,
  PhysicsShapeBox,
  Quaternion,
  Scene,
  ShaderMaterial,
  SpotLight,
  TransformNode,
  Vector3,
} from '@babylonjs/core';
import type { CollisionSparkEvent } from '../effects/collisionSparks';
import {
  type CarContactInfo,
  attachChassisContactRouter,
  registerChassisBody,
  unregisterChassisBody,
  updateChassisInfo,
} from '../physics/havokContacts';
import {
  ArcadeRaycastVehicle,
  ArcadeRaycastWheel,
  type ArcadeVehicleConfig,
} from '../physics/arcadeRaycastVehicle';
import {
  DEFAULT_ENGINE_NATIVE_PARAMS,
  type EngineNativeParams,
  normalizeEngineNativeParams,
} from '../physics/vehiclePhysicsEngine';
import { GROUND_HEIGHTFIELD_MEMBERSHIP } from '../physics/groundHeightfield';
import {
  distToRoadXZ,
  driveSurfaceHeightAt,
  driveSurfaceHeightAtToRef,
  type DriveSurfaceSample,
  findNearestWaypointIdx,
  groundHeightAt,
  MAP_BOUNDS,
  TRACK_WAYPOINTS,
} from '../world/mapLayout';
import {
  buildHeadlightBeamMesh,
  buildHeadlightFlareMesh,
  FRONT_RADIUS,
  getHeadlightProfile,
  REAR_RADIUS,
  TAILLIGHT_BRAKE_EMISSIVE,
  TAILLIGHT_NORMAL_EMISSIVE,
  type VehicleHeadlightProfile,
} from './carRig';
import {
  CAR_SPECS,
  type CarControlFlags,
  type CarHandlingTuning,
  type CarInputState,
  type CarRig,
  type CarTelemetry,
  DEFAULT_HANDLING_TUNING,
  extractYawFromQuat,
  normalizeHandlingTuning,
  type VehicleSpec,
} from './vehicleSpecs';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// Capotamento: pedido do usuário — 50% mais difícil de capotar.
// Os gatilhos (T-bone, batida oblíqua em muro e derrapagem lateral extrema)
// exigem 1,5x mais intensidade e os impulsos de rotação/altura entram
// reduzidos (~20%); só batidas realmente violentas viram o carro.
// A zebra (curb) nunca dispara capotamento.
const ROLLOVER_TRIGGER_SCALE = 1.5;
const ROLLOVER_KICK_SCALE = 0.8;
const ROLLOVER_POP_SCALE = 0.8;

// Peso/realismo do capotamento: o carro tomba e assenta rápido, sem parecer leve.
// Gravidade efetiva maior, mais amortecimento, pouco quique e teto de giro/impulso vertical.
const ROLLOVER_GRAVITY_FACTOR = 1.8;
const ROLLOVER_MAX_VY_POP = 1.7;
const ROLLOVER_MAX_ROLL_RATE = 4.0;
const ROLLOVER_MAX_PITCH_RATE = 1.9;
const ROLLOVER_MAX_YAW_RATE = 1.1;
const ROLLOVER_MAX_ANGULAR_SPEED = 4.6;

// Locked (arcade) mode must not collide with the terrain heightfield: its
// yaw-only box has ~0.12 m clearance and snags on sloped decks (bridge ramps).
// Dynamic rollover/crash mode re-enables the heightfield collision so the
// tumbling chassis still lands on the real surface.
const ALL_COLLIDE_MASK = 0xffffffff;
const LOCKED_COLLIDE_MASK = (ALL_COLLIDE_MASK ^ GROUND_HEIGHTFIELD_MEMBERSHIP) >>> 0;

function buildArcadeVehicleConfig(spec: VehicleSpec, isNpc: boolean): ArcadeVehicleConfig {
  if (isNpc) {
    return {
      drivetrain: 'awd',
      frontWeight: 0.52,
      centerHeight: 0.44,
      suspensionRestLength: 0.42,
      suspensionForce: 40000,
      suspensionDamping: 0.20,
      frontAntiRollForce: 13500,
      rearAntiRollForce: 13500,
      frontSideGrip: 1.15,
      rearSideGrip: 1.15,
      frontArea: 2.25,
      dragCoefficient: 0.30,
      frontDownforceCoeff: 0.16,
      rearDownforceCoeff: 0.24,
    };
  }
  switch (spec.id) {
    case 'flat6':
      return {
        drivetrain: 'rwd',
        frontWeight: 0.42,
        centerHeight: 0.46,
        suspensionRestLength: 0.39,
        suspensionForce: 42000,
        suspensionDamping: 0.20,
        frontAntiRollForce: 11500,
        rearAntiRollForce: 12500,
        frontSideGrip: 1.03,
        rearSideGrip: 1.04,
        frontArea: 2.02,
        dragCoefficient: 0.32,
        frontDownforceCoeff: 0.16,
        rearDownforceCoeff: 0.34,
      };
    case 'hatch':
      return {
        drivetrain: 'fwd',
        frontWeight: 0.60,
        centerHeight: 0.50,
        suspensionRestLength: 0.41,
        suspensionForce: 36000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 10000,
        rearAntiRollForce: 12000,
        frontSideGrip: 1.01,
        rearSideGrip: 1.00,
        frontArea: 2.20,
        dragCoefficient: 0.32,
        frontDownforceCoeff: 0.08,
        rearDownforceCoeff: 0.14,
      };
    case 'buggy':
      return {
        drivetrain: 'rwd',
        frontWeight: 0.43,
        centerHeight: 0.56,
        suspensionRestLength: 0.56,
        suspensionForce: 28000,
        suspensionDamping: 0.21,
        frontAntiRollForce: 6200,
        rearAntiRollForce: 7200,
        frontSideGrip: 1.02,
        rearSideGrip: 1.00,
        frontArea: 2.42,
        dragCoefficient: 0.41,
        frontDownforceCoeff: 0.05,
        rearDownforceCoeff: 0.12,
      };
    case 'rally':
      return {
        drivetrain: 'awd',
        frontWeight: 0.53,
        centerHeight: 0.48,
        suspensionRestLength: 0.43,
        suspensionForce: 38000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 11200,
        rearAntiRollForce: 10200,
        frontSideGrip: 1.04,
        rearSideGrip: 1.03,
        frontArea: 2.08,
        dragCoefficient: 0.33,
        frontDownforceCoeff: 0.12,
        rearDownforceCoeff: 0.28,
      };
    case 'goblin':
    case 'goblin_ps2':
      return {
        drivetrain: 'rwd',
        // V12 6.0 central-traseiro: 43% do peso na frente, CoM baixo, suspensão firme,
        // downforce alta e pneus largos; traseira solta no limite.
        frontWeight: 0.43,
        centerHeight: 0.44,
        suspensionRestLength: 0.37,
        suspensionForce: 47000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 12800,
        rearAntiRollForce: 14200,
        frontSideGrip: 1.05,
        rearSideGrip: 1.07,
        frontArea: 1.96,
        dragCoefficient: 0.29,
        frontDownforceCoeff: 0.22,
        rearDownforceCoeff: 0.46,
      };
    case 'sialia':
      return {
        drivetrain: 'rwd',
        // Perua clássica 1.5 dianteira + tração traseira: peso à frente, suspensão macia,
        // traseira leve, aerodinâmica de perua (arrasto alto), sem downforce relevante.
        frontWeight: 0.56,
        centerHeight: 0.5,
        suspensionRestLength: 0.42,
        suspensionForce: 31000,
        suspensionDamping: 0.18,
        frontAntiRollForce: 8600,
        rearAntiRollForce: 9800,
        frontSideGrip: 1.02,
        rearSideGrip: 1.01,
        frontArea: 2.05,
        dragCoefficient: 0.4,
        frontDownforceCoeff: 0.04,
        rearDownforceCoeff: 0.08,
      };
    case 'sanremo':
      return {
        drivetrain: 'rwd',
        // Cupê italiano clássico 1.6: motor dianteiro leve, RWD, suspensão macia de época.
        frontWeight: 0.54,
        centerHeight: 0.47,
        suspensionRestLength: 0.4,
        suspensionForce: 33000,
        suspensionDamping: 0.185,
        frontAntiRollForce: 9600,
        rearAntiRollForce: 8800,
        frontSideGrip: 1.02,
        rearSideGrip: 0.99,
        frontArea: 1.9,
        dragCoefficient: 0.34,
        frontDownforceCoeff: 0.05,
        rearDownforceCoeff: 0.11,
      };
    case 'hotrod':
      return {
        drivetrain: 'rwd',
        // V8 sobrealimentado dianteiro num cupê leve: muito peso na frente, suspensão rígida,
        // dianteiras finas (pouca mordida) e traseira que solta fácil; aerodinâmica de tijolo.
        frontWeight: 0.59,
        centerHeight: 0.49,
        suspensionRestLength: 0.37,
        suspensionForce: 38000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 11800,
        rearAntiRollForce: 6800,
        frontSideGrip: 0.98,
        rearSideGrip: 0.93,
        frontArea: 2.45,
        dragCoefficient: 0.6,
        frontDownforceCoeff: 0.02,
        rearDownforceCoeff: 0.05,
      };
    case 'hotrod33':
      return {
        drivetrain: 'rwd',
        // Hot rod V8 cupê anos 30 (variante #3): motor V8 dianteiro, RWD, 1.280 kg, muito
        // peso na frente, suspensão firme e curta, dianteiras finas / traseiras largas e
        // altas, aceleração muito forte e aerodinâmica de tijolo (downforce mínima).
        frontWeight: 0.6,
        centerHeight: 0.5,
        suspensionRestLength: 0.36,
        suspensionForce: 39000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 11800,
        rearAntiRollForce: 7600,
        frontSideGrip: 1.02,
        rearSideGrip: 0.99,
        frontArea: 2.35,
        dragCoefficient: 0.55,
        frontDownforceCoeff: 0.03,
        rearDownforceCoeff: 0.07,
      };
    case 'thunderbolt':
      return {
        drivetrain: 'awd',
        // Sedã/cupê de rali japonês: 2.0 turbo dianteiro transversal + AWD, asa traseira.
        frontWeight: 0.56,
        centerHeight: 0.49,
        suspensionRestLength: 0.43,
        suspensionForce: 38000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 11000,
        rearAntiRollForce: 10400,
        frontSideGrip: 1.04,
        rearSideGrip: 1.03,
        frontArea: 2.12,
        dragCoefficient: 0.33,
        frontDownforceCoeff: 0.11,
        rearDownforceCoeff: 0.28,
      };
    case 'lasley':
      return {
        drivetrain: 'fwd',
        // Mini clássico: motor 1.3 dianteiro transversal, carro leve e curto.
        frontWeight: 0.62,
        centerHeight: 0.47,
        suspensionRestLength: 0.39,
        suspensionForce: 28000,
        suspensionDamping: 0.18,
        frontAntiRollForce: 9200,
        rearAntiRollForce: 10600,
        frontSideGrip: 1.02,
        rearSideGrip: 1.01,
        frontArea: 1.62,
        dragCoefficient: 0.36,
        frontDownforceCoeff: 0.04,
        rearDownforceCoeff: 0.08,
      };
case 'jdm':
      return {
        drivetrain: 'rwd',
        // Cupê esportivo JDM: motor 6 cilindros dianteiro, tração traseira, acerto firme.
        frontWeight: 0.53,
        centerHeight: 0.47,
        suspensionRestLength: 0.39,
        suspensionForce: 41000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 11800,
        rearAntiRollForce: 12000,
        frontSideGrip: 1.03,
        rearSideGrip: 1.02,
        frontArea: 2.06,
        dragCoefficient: 0.31,
        frontDownforceCoeff: 0.12,
        rearDownforceCoeff: 0.28,
      };
    case 'stinger':
      return {
        drivetrain: 'rwd',
        // Cupê boxer traseiro dos anos 90: peso levemente atrás, acerto esportivo de rua.
        frontWeight: 0.45,
        centerHeight: 0.47,
        suspensionRestLength: 0.4,
        suspensionForce: 40000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 11000,
        rearAntiRollForce: 12200,
        frontSideGrip: 1.03,
        rearSideGrip: 1.04,
        frontArea: 2.0,
        dragCoefficient: 0.31,
        frontDownforceCoeff: 0.14,
        rearDownforceCoeff: 0.32,
      };
    case 'asti':
      return {
        drivetrain: 'awd',
        // Hatch de rali italiano: motor turbo dianteiro transversal + AWD.
        frontWeight: 0.56,
        centerHeight: 0.5,
        suspensionRestLength: 0.42,
        suspensionForce: 37000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 10500,
        rearAntiRollForce: 10800,
        frontSideGrip: 1.03,
        rearSideGrip: 1.02,
        frontArea: 2.12,
        dragCoefficient: 0.34,
        frontDownforceCoeff: 0.1,
        rearDownforceCoeff: 0.22,
      };
    case 'phoenix':
      return {
        drivetrain: 'rwd',
        // V8 7.5 grande na frente: peso dianteiro, suspensão firme de muscle car.
        frontWeight: 0.57,
        centerHeight: 0.50,
        suspensionRestLength: 0.42,
        suspensionForce: 36000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 10400,
        rearAntiRollForce: 7600,
        frontSideGrip: 1.01,
        rearSideGrip: 0.96,
        frontArea: 2.28,
        dragCoefficient: 0.35,
        frontDownforceCoeff: 0.05,
        rearDownforceCoeff: 0.10,
      };
case 'palomino':
    case 'palomino_ps2':
      return {
        drivetrain: 'rwd',
        // Muscle V8 aspirado 1967: motor dianteiro pesado, RWD, suspensão de época,
        // traseira larga e downforce mínima.
        frontWeight: 0.56,
        centerHeight: 0.5,
        suspensionRestLength: 0.42,
        suspensionForce: 35000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 9800,
        rearAntiRollForce: 7600,
        frontSideGrip: 1.0,
        rearSideGrip: 0.97,
        frontArea: 2.22,
        dragCoefficient: 0.35,
        frontDownforceCoeff: 0.05,
        rearDownforceCoeff: 0.1,
      };
    case 'duntov':
      return {
        drivetrain: 'rwd',
        // Esportivo clássico 1957: V8 small-block leve na frente, baixo, pneus estreitos,
        // pouca aerodinâmica e suspensão macia de época.
        frontWeight: 0.54,
        centerHeight: 0.45,
        suspensionRestLength: 0.4,
        suspensionForce: 33000,
        suspensionDamping: 0.185,
        frontAntiRollForce: 9200,
        rearAntiRollForce: 8600,
        frontSideGrip: 1.01,
        rearSideGrip: 0.99,
        frontArea: 1.88,
        dragCoefficient: 0.36,
        frontDownforceCoeff: 0.04,
        rearDownforceCoeff: 0.09,
      };
    case 'milano':
      return {
        drivetrain: 'fwd',
        // Hatch italiano 1.4 turbo: motor transversal dianteiro, FWD, frente carregada
        // e barra traseira mais rígida para conter o subesterço.
        frontWeight: 0.62,
        centerHeight: 0.49,
        suspensionRestLength: 0.4,
        suspensionForce: 32000,
        suspensionDamping: 0.185,
        frontAntiRollForce: 10200,
        rearAntiRollForce: 11800,
        frontSideGrip: 1.01,
        rearSideGrip: 0.99,
        frontArea: 2.02,
        dragCoefficient: 0.34,
        frontDownforceCoeff: 0.06,
        rearDownforceCoeff: 0.12,
      };
    case 'kiri':
      return {
        drivetrain: 'rwd',
        // Sedã 2.0 aspirado dos anos 80: motor dianteiro longitudinal, RWD, carroceria
        // alta e quadrada (arrasto maior), acerto neutro e macio.
        frontWeight: 0.55,
        centerHeight: 0.49,
        suspensionRestLength: 0.41,
        suspensionForce: 32000,
        suspensionDamping: 0.185,
        frontAntiRollForce: 9000,
        rearAntiRollForce: 8800,
        frontSideGrip: 1.01,
        rearSideGrip: 1.0,
        frontArea: 2.08,
        dragCoefficient: 0.38,
        frontDownforceCoeff: 0.04,
        rearDownforceCoeff: 0.08,
      };
    case 'libeccio':
      return {
        drivetrain: 'rwd',
        // Cupê V6 3.0 aspirado 1991: V6 longitudinal dianteiro + RWD/transaxle, centro de
        // gravidade baixo, suspensão firme de rua e aerodinâmica de cupê.
        frontWeight: 0.53,
        centerHeight: 0.46,
        suspensionRestLength: 0.39,
        suspensionForce: 40000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 11200,
        rearAntiRollForce: 11800,
        frontSideGrip: 1.03,
        rearSideGrip: 1.04,
        frontArea: 2.02,
        dragCoefficient: 0.31,
        frontDownforceCoeff: 0.12,
        rearDownforceCoeff: 0.3,
      };
    case 'exterminator':
      return {
        drivetrain: 'awd',
        // Supercarro 2000 com motor central-traseiro e AWD: 42% do peso na frente,
        // CoM muito baixo, suspensão rígida, pneus largos e alta downforce.
        frontWeight: 0.42,
        centerHeight: 0.43,
        suspensionRestLength: 0.37,
        suspensionForce: 47000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 12500,
        rearAntiRollForce: 13800,
        frontSideGrip: 1.05,
        rearSideGrip: 1.06,
        frontArea: 1.94,
        dragCoefficient: 0.3,
        frontDownforceCoeff: 0.2,
        rearDownforceCoeff: 0.42,
      };
    case 'lightbody':
      return {
        drivetrain: 'awd',
        // Picape 4x4 off-road japonesa dos anos 80: 4 cil./V6 aspirado dianteiro + 4x4,
        // centro de gravidade alto, suspensão elevada e macia, pneus off-road (muita rolagem
        // de carroceria), aerodinâmica de tijolo e downforce praticamente nula.
        frontWeight: 0.55,
        centerHeight: 0.64,
        suspensionRestLength: 0.52,
        suspensionForce: 33000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 9000,
        rearAntiRollForce: 8500,
        frontSideGrip: 1.0,
        rearSideGrip: 0.99,
        frontArea: 2.5,
        dragCoefficient: 0.44,
        frontDownforceCoeff: 0.02,
        rearDownforceCoeff: 0.05,
      };
    case 'bokaroo':
      return {
        drivetrain: 'awd',
        // 4x4 off-road clássico dos anos 60 (estilo Scout/Bronco): motor dianteiro
        // 4 cil. aspirado + tração 4x4, CG alto, suspensão alta e macia, pneus off-road
        // (muita rolagem de carroceria), aerodinâmica de caixa e downforce mínima.
        frontWeight: 0.54,
        centerHeight: 0.62,
        suspensionRestLength: 0.52,
        suspensionForce: 34000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 8600,
        rearAntiRollForce: 7800,
        frontSideGrip: 1.0,
        rearSideGrip: 0.98,
        frontArea: 2.38,
        dragCoefficient: 0.42,
        frontDownforceCoeff: 0.02,
        rearDownforceCoeff: 0.05,
      };
    case 'shvantraveller':
      return {
        drivetrain: 'rwd',
        // Van/motorhome V8 anos 90: motor dianteiro longitudinal + tração traseira,
        // 2.050 kg, CG alto, suspensão macia de curso longo, pneus altos de van
        // (pouca mordida), aerodinâmica de caixa grande e downforce mínima.
        frontWeight: 0.55,
        centerHeight: 0.66,
        suspensionRestLength: 0.50,
        suspensionForce: 32000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 8800,
        rearAntiRollForce: 8200,
        frontSideGrip: 1.0,
        rearSideGrip: 0.99,
        frontArea: 2.8,
        dragCoefficient: 0.45,
        frontDownforceCoeff: 0.02,
        rearDownforceCoeff: 0.05,
      };
    case 'eugene':
      return {
        drivetrain: 'awd',
        // SUV 4x4 clássico anos 60 de entre-eixos alongado: motor 2.8 dianteiro
        // aspirado + tração 4x4, 1.600 kg, CG alto, suspensão alta e macia, pneus
        // off-road (muita rolagem de carroceria), aerodinâmica de caixa e
        // downforce mínima.
        frontWeight: 0.55,
        centerHeight: 0.6,
        suspensionRestLength: 0.5,
        suspensionForce: 34000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 8800,
        rearAntiRollForce: 8000,
        frontSideGrip: 1.0,
        rearSideGrip: 0.98,
        frontArea: 2.28,
        dragCoefficient: 0.42,
        frontDownforceCoeff: 0.02,
        rearDownforceCoeff: 0.05,
      };
    case 'shvancustom':
      return {
        drivetrain: 'rwd',
        // Van de painel V8 5.7 aspirado dianteiro + RWD, preparação custom de rua:
        // motor V8 pesado na frente (55%), CG alto de van mas rebaixado em relação à stock,
        // suspensão curta e firme (custom rebaixado com saias), barras anti-rolagem reforçadas
        // para conter a rolagem da carroceria alta, pneus de rua e aerodinâmica de tijolo.
        frontWeight: 0.55,
        centerHeight: 0.66,
        suspensionRestLength: 0.44,
        suspensionForce: 35000,
        suspensionDamping: 0.20,
        frontAntiRollForce: 10500,
        rearAntiRollForce: 9500,
        frontSideGrip: 1.02,
        rearSideGrip: 1.00,
        frontArea: 2.55,
        dragCoefficient: 0.40,
        frontDownforceCoeff: 0.04,
        rearDownforceCoeff: 0.08,
      };
    case 'shvan92':
      return {
        drivetrain: 'rwd',
        // Van de painel V8 anos 90: motor dianteiro longitudinal + tração
        // traseira, 1.950 kg, CG alto, suspensão macia de curso longo, pneus
        // altos de van (pouca mordida), aerodinâmica de caixa e downforce mínima.
        frontWeight: 0.55,
        centerHeight: 0.63,
        suspensionRestLength: 0.48,
        suspensionForce: 33000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 9200,
        rearAntiRollForce: 8600,
        frontSideGrip: 1.0,
        rearSideGrip: 0.99,
        frontArea: 2.65,
        dragCoefficient: 0.43,
        frontDownforceCoeff: 0.02,
        rearDownforceCoeff: 0.05,
      };
    case 'conquer':
      return {
        drivetrain: 'rwd',
        // Picape leve 2 portas anos 80: V8 dianteiro longitudinal + RWD, 1.680 kg,
        // frente carregada, caçamba vazia (traseira solta), CG alto, suspensão macia
        // de curso médio, aerodinâmica de tijolo e downforce quase nula.
        frontWeight: 0.58,
        centerHeight: 0.58,
        suspensionRestLength: 0.48,
        suspensionForce: 34000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 9200,
        rearAntiRollForce: 7400,
        frontSideGrip: 1.0,
        rearSideGrip: 0.96,
        frontArea: 2.4,
        dragCoefficient: 0.43,
        frontDownforceCoeff: 0.02,
        rearDownforceCoeff: 0.05,
      };
    case 'fairheavensw80':
      return {
        drivetrain: 'rwd',
        // Perua V8 5.0 aspirada dianteira de 1980: motor longitudinal + tração traseira,
        // 1.660 kg, frente carregada (V8 + cabine), traseira longa de perua (balanço traseiro
        // 1,28 m), suspensão macia de curso médio, pneus estreitos de época (pouca mordida),
        // aerodinâmica de caixa grande (área frontal alta, Cd alto) e downforce mínima.
        frontWeight: 0.57,
        centerHeight: 0.51,
        suspensionRestLength: 0.44,
        suspensionForce: 33000,
        suspensionDamping: 0.18,
        frontAntiRollForce: 9200,
        rearAntiRollForce: 8000,
        frontSideGrip: 1.0,
        rearSideGrip: 0.98,
        frontArea: 2.3,
        dragCoefficient: 0.42,
        frontDownforceCoeff: 0.03,
        rearDownforceCoeff: 0.07,
      };
    case 'fairheavensw84':
      return {
        drivetrain: 'rwd',
        // Perua V8 5.0 aspirada dianteira longitudinal (facelift 1984 da plataforma
        // Fairheaven): tração traseira, 1.650 kg, frente carregada (V8 + cabine),
        // traseira longa de perua (balanço traseiro 1,30 m), suspensão macia de curso
        // médio, pneus estreitos de época, aerodinâmica de caixa grande e downforce mínima.
        frontWeight: 0.57,
        centerHeight: 0.51,
        suspensionRestLength: 0.44,
        suspensionForce: 33000,
        suspensionDamping: 0.18,
        frontAntiRollForce: 9200,
        rearAntiRollForce: 8000,
        frontSideGrip: 1.0,
        rearSideGrip: 0.98,
        frontArea: 2.3,
        dragCoefficient: 0.41,
        frontDownforceCoeff: 0.03,
        rearDownforceCoeff: 0.07,
      };
    case 'doutrive':
      return {
        drivetrain: 'rwd',
        // Picape esportiva V8 aspirado dianteiro dos anos 70: RWD, 58% do peso na frente
        // (cabine + V8 na frente, caçamba vazia atrás), suspensão firme e baixa para picape,
        // traseira leve que solta no acelerador, arrasto de caçamba aberta e downforce mínima.
        frontWeight: 0.58,
        centerHeight: 0.52,
        suspensionRestLength: 0.42,
        suspensionForce: 39000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 10500,
        rearAntiRollForce: 7800,
        frontSideGrip: 1.01,
        rearSideGrip: 0.97,
        frontArea: 2.32,
        dragCoefficient: 0.4,
        frontDownforceCoeff: 0.04,
        rearDownforceCoeff: 0.08,
      };
    case 'negotiator':
      return {
        drivetrain: 'rwd',
        // Sedã americano V8 5.0 anos 80: motor dianteiro longitudinal + RWD, 1.650 kg,
        // carroceria longa e quadrada, suspensão macia de curso médio, pneus estreitos
        // de época (pouca mordida), arrasto alto e downforce mínima.
        frontWeight: 0.56,
        centerHeight: 0.5,
        suspensionRestLength: 0.42,
        suspensionForce: 34000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 9200,
        rearAntiRollForce: 8200,
        frontSideGrip: 1.0,
        rearSideGrip: 0.98,
        frontArea: 2.38,
        dragCoefficient: 0.42,
        frontDownforceCoeff: 0.03,
        rearDownforceCoeff: 0.06,
      };
    case 'apx':
      return {
        drivetrain: 'rwd',
        // Concept wedge americano 1970: V8 dianteiro longitudinal + RWD, 1.420 kg, CG baixo,
        // suspensão firme de esportivo de época, barras equilibradas, aerodinâmica de cunha.
        frontWeight: 0.56,
        centerHeight: 0.46,
        suspensionRestLength: 0.4,
        suspensionForce: 39000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 10800,
        rearAntiRollForce: 11200,
        frontSideGrip: 1.03,
        rearSideGrip: 1.01,
        frontArea: 2.04,
        dragCoefficient: 0.31,
        frontDownforceCoeff: 0.1,
        rearDownforceCoeff: 0.24,
      };
    case 'trinity':
      return {
        drivetrain: 'rwd',
        // Sedã esportivo americano 2003: V8 4.6 aspirado dianteiro-longitudinal + RWD,
        // 1.560 kg, 54% do peso na frente, CG baixo para sedã, suspensão firme e
        // independente (barras dianteira/traseira próximas), pneus largos de 18"
        // (mordida boa, traseira progressiva), aerodinâmica de sedã moderno com
        // downforce leve de spoiler de porta-malas.
        frontWeight: 0.54,
        centerHeight: 0.49,
        suspensionRestLength: 0.4,
        suspensionForce: 39000,
        suspensionDamping: 0.2,
        frontAntiRollForce: 10800,
        rearAntiRollForce: 10200,
        frontSideGrip: 1.03,
        rearSideGrip: 1.02,
        frontArea: 2.14,
        dragCoefficient: 0.32,
        frontDownforceCoeff: 0.1,
        rearDownforceCoeff: 0.24,
      };
    case 'canyon':
      return {
        drivetrain: 'rwd',
        // Táxi americano full-size anos 70 levemente customizado como hot rod
        // "obeso": V8 dianteiro longitudinal + RWD, 1.650 kg, CG alto, suspensão
        // firme de custom, pneus traseiros maiores (r=0,384 m), aerodinâmica de
        // tijolo e downforce mínima.
        frontWeight: 0.58,
        centerHeight: 0.58,
        suspensionRestLength: 0.44,
        suspensionForce: 34000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 9600,
        rearAntiRollForce: 6800,
        frontSideGrip: 1.0,
        rearSideGrip: 0.95,
        frontArea: 2.48,
        dragCoefficient: 0.42,
        frontDownforceCoeff: 0.03,
        rearDownforceCoeff: 0.06,
      };
    case 'carter':
      return {
        drivetrain: 'fwd',
        // Sedã médio americano/europeu do fim dos anos 90: V6 3.0 dianteiro
        // transversal + FWD, 1.500 kg, frente carregada, suspensão macia de
        // carro de família, aerodinâmica de sedã (Cd 0,33) e downforce mínima.
        frontWeight: 0.61,
        centerHeight: 0.5,
        suspensionRestLength: 0.42,
        suspensionForce: 34000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 9800,
        rearAntiRollForce: 11200,
        frontSideGrip: 1.01,
        rearSideGrip: 1.0,
        frontArea: 2.24,
        dragCoefficient: 0.33,
        frontDownforceCoeff: 0.04,
        rearDownforceCoeff: 0.08,
      };
    case 'fairheavenlt':
      return {
        drivetrain: 'rwd',
        // Sedã V8 5.0 aspirado dianteiro de 1980 (plataforma Fairheaven, mesma da perua SW):
        // motor longitudinal + tração traseira, 1.540 kg (120 kg mais leve que a SW), carroceria
        // mais baixa e menos arrastada que a perua (CdA ≈ 0,86 vs 0,97 m²), suspensão de conforto
        // um pouco mais firme que a da SW, pneus estreitos de época (pouca mordida) e downforce mínima.
        frontWeight: 0.56,
        centerHeight: 0.5,
        suspensionRestLength: 0.42,
        suspensionForce: 33000,
        suspensionDamping: 0.185,
        frontAntiRollForce: 9200,
        rearAntiRollForce: 8400,
        frontSideGrip: 1.0,
        rearSideGrip: 0.98,
        frontArea: 2.14,
        dragCoefficient: 0.4,
        frontDownforceCoeff: 0.03,
        rearDownforceCoeff: 0.07,
      };
    case 'muscle':
    default:
      return {
        drivetrain: 'rwd',
        frontWeight: 0.56,
        centerHeight: 0.52,
        suspensionRestLength: 0.44,
        suspensionForce: 34000,
        suspensionDamping: 0.19,
        frontAntiRollForce: 9800,
        rearAntiRollForce: 7200,
        frontSideGrip: 1.00,
        rearSideGrip: 0.96,
        frontArea: 2.34,
        dragCoefficient: 0.36,
        frontDownforceCoeff: 0.05,
        rearDownforceCoeff: 0.10,
      };
  }
}

function createArcadeRaycastVehicle(spec: VehicleSpec, isNpc: boolean): ArcadeRaycastVehicle {
  const cfg = buildArcadeVehicleConfig(spec, isNpc);
  const vehicle = new ArcadeRaycastVehicle(cfg);
  const makeWheel = (x: number, z: number, radius: number, isFront: boolean) =>
    new ArcadeRaycastWheel({
      positionLocal: new Vector3(x, 0, z),
      suspensionRestLength: cfg.suspensionRestLength,
      suspensionForce: cfg.suspensionForce,
      suspensionDamping: cfg.suspensionDamping,
      sideForce: isFront ? 42 : 40,
      sideForcePositionRatio: 0.1,
      radius,
      isFront,
    });
  vehicle.addWheel(makeWheel(spec.frontHalfTrack, spec.frontTireZ, spec.frontRadius, true));
  vehicle.addWheel(makeWheel(-spec.frontHalfTrack, spec.frontTireZ, spec.frontRadius, true));
  vehicle.addWheel(makeWheel(spec.rearHalfTrack, spec.rearTireZ, spec.rearRadius, false));
  vehicle.addWheel(makeWheel(-spec.rearHalfTrack, spec.rearTireZ, spec.rearRadius, false));
  vehicle.addAntiRollAxle({ wheelA: 0, wheelB: 1, force: cfg.frontAntiRollForce });
  vehicle.addAntiRollAxle({ wheelA: 2, wheelB: 3, force: cfg.rearAntiRollForce });
  return vehicle;
}

const _tmpVel = new Vector3();
const _tmpFwd = new Vector3();
const _tmpLinVel = new Vector3();
const _tmpAngVel = new Vector3();
const _tmpSurfSample: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sFL: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sFR: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sRL: DriveSurfaceSample = { y: 0, curbFactor: 0 };
const _sRR: DriveSurfaceSample = { y: 0, curbFactor: 0 };

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Deterministic procedural asphalt micro-roughness (wavelengths ~2-4 m, sum in [-1, 1]).
 * Used only by the visual/suspension/camera path (never by grip or physics ground sampling),
 * so the car and wheels tremble subtly at speed without destabilising handling.
 */
function roadMicroBumpAt(wx: number, wz: number): number {
  return (
    Math.sin(wx * 2.31 + wz * 1.17 + 0.7) * 0.44 +
    Math.sin(wx * -1.67 + wz * 2.53 + 2.1) * 0.33 +
    Math.sin(wx * 3.85 - wz * 3.31 + 4.2) * 0.23
  );
}

export interface CarControllerOptions {
  enableHeadlightSpots?: boolean;
  initialX?: number;
  initialZ?: number;
  physPrefix?: string;
}

export class CarMechanicsController {
  public readonly spec: VehicleSpec;
  public rig: CarRig;
  public physNode: TransformNode;
  public physBody: PhysicsBody;
  private readonly lockedBoxShape: PhysicsShapeBox;
  private readonly dynamicBoxShape: PhysicsShapeBox;

  public pos = new Vector3(0, groundHeightAt(0, 0), 0);
  public yaw = 0; // radians, 0 = facing +Z
  public speed = 0; // m/s signed (+ forward, - reverse)
  public latVel = 0; // m/s along local +X (left axis)
  public slipAngleRad = 0; // signed slip angle (>0 when tail swings right)
  public yawRate = 0; // current yaw rate (rad/s)
  public steer = 0; // -1..1 speed-sensitive smoothed
  public rpm = 840;
  public gear = 1; // 1..6, 0 = N, -1 = R

  private doorAnim = 0;
  private pitchRad = 0;
  private rollRad = 0;
  public slipRatio = 0;
  public slopePitchRad = 0;
  public slopeRollRad = 0;
  private heaveY = groundHeightAt(0, 0);
  private prevGroundY = groundHeightAt(0, 0);
  private smoothVy = 0;
  private prevSpeed = 0;
  private smoothLongAccel = 0;
  private smoothLatAccel = 0;
  private smoothBrake = 0;
  private prevSteer = 0;
  private flickYawBoost = 0;
  private shiftDipTimer = 0;
  private revMatchTimer = 0;
  private autoShiftCooldown = 0;
  private lastGear = 1;
  private curbBlend = 0;
  private offRoadBlend = 0;
  public wheelspinSlip = 0;
  /** Per-axle tire work (0..1) used for wheel visuals, smoke, skid marks and tire audio. */
  public wheelSlipFront = 0;
  public wheelSlipRear = 0;
  public brakeLock = 0;
  /**
   * Telemetria física de deslizamento dos pneus (0..1) usada pelo sistema de fumaça/poeira.
   * lat = sin(ângulo de deriva), long = spin de tração ou travamento de freio.
   */
  public tireFrontLatSlip = 0;
  public tireRearLatSlip = 0;
  public tireFrontLongSlip = 0;
  public tireRearLongSlip = 0;
  public tireFrontGripUse = 0;
  public tireRearGripUse = 0;
  public tireWheelspinRaw = 0;
  public tireBrakeLock = 0;
  public tireHandbrakeLock = 0;
  /** Signed visual wheel angular velocity (rad/s) after lock/spin/ABS treatment. */
  public readonly wheelVisualOmega: [number, number, number, number] = [0, 0, 0, 0];
  private visualSteer = 0;
  private debugRollReason = '';
  private debugLastImpact = '';
  private debugLastContact = '';
  private wheelAngleFront = 0;
  private wheelAngleRear = 0;
  private elapsed = 0;
  private suspOffsets: [number, number, number, number] = [0, 0, 0, 0];

  private readonly isPlayerHeadlights: boolean;
  private readonly headlightProfile: VehicleHeadlightProfile;
  private nightFactor = 0;
  private forwardObstacleDist = 132;
  private leftSpotLight: SpotLight | null = null;
  private rightSpotLight: SpotLight | null = null;
  private headlightFlareMesh: Mesh | null = null;
  private headlightFlareMat: ShaderMaterial | null = null;
  private headlightBeamMesh: Mesh | null = null;
  private headlightBeamMat: ShaderMaterial | null = null;
  private readonly initialX: number;
  private readonly initialZ: number;
  private impactCooldown = 0;
  private sparkCooldown = 0;
  private wallGrazeCooldown = 0;
  private wallScrapeIntensity = 0;
  private trackWpHint = 0;
  private lastCommandedVx = 0;
  private lastCommandedVz = 0;
  private lastCommandedYaw = 0;
  private hasPrevCommand = false;
  private pendingImpactSpeed = 0;
  private pendingImpactScrape = 0;
  public pendingCameraImpact = 0;
  public pendingCameraImpactSide = 0;
  public readonly pendingSpark: CollisionSparkEvent = {
    active: false,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    normalX: 0,
    normalZ: 0,
    carVx: 0,
    carVz: 0,
    deltaV: 0,
    scrapeFactor: 0,
  };
  private needsPreStepSync = false;
  private impactPitchJolt = 0;
  private impactRollJolt = 0;
  private prevWheelCurb: [number, number, number, number] = [0, 0, 0, 0];
  private handlingTuning: CarHandlingTuning = { ...DEFAULT_HANDLING_TUNING };
  private nativePhysicsParams: EngineNativeParams = { ...DEFAULT_ENGINE_NATIVE_PARAMS };
  private readonly isNpcController: boolean;
  private readonly drivetrain: 'rwd' | 'fwd' | 'awd';
  private readonly arcadeVehicle: ArcadeRaycastVehicle;
  private externalPitchRad = 0;
  private externalRollRad = 0;
  private externalUseFullQuat = false;
  private readonly externalFullQuat: [number, number, number, number] = [0, 0, 0, 1];
  private externalBodyOffsetY = 0;
  private externalBodyHeightAboveGround = 0.78;
  private externalBodyCenterLocalY = 0.78;
  private externalIsFlipped = false;
  private externalIsAirborne = false;
  private externalCanRightCar = false;
  private externalBodyScrape = 0;
  private externalBodyImpactSpeed = 0;
  private readonly externalScrapeContact = { x: 0, y: 0, z: 0, vx: 0, vz: 0 };
  private externalIsBurnoutOrDonut = false;
  private externalTireHeatRear = 0;
  private externalTireHeatFront = 0;
  private externalCurbRumble = 0;
  private externalActiveRpm: number | null = null;
  private externalUsingEngine = false;

  // ---- Dynamic (rollover / hard-crash) free 3D chassis mode ----
  // While active, the planar arcade solver idles and Havok integrates the
  // chassis as a real 6-DOF rigid body (finite inertia, gravity, floor
  // heightfield) so the car tumbles, bounces, slides on its roof and
  // settles — then hands control smoothly back to the simcade model.
  private chassisDynamic = false;
  private dynamicTimer = 0;
  private settledTimer = 0;
  private flippedTimer = 0;
  private upsideDownTimer = 0;
  private rightingTimer = 0;
  private contactKickCooldown = 0;
  /** Set by onChassisContact (during Havok step) so postPhysicsSync knows this frame's velocity delta came from a car, not a wall. */
  private chassisContactThisStep = false;
  private pendingCarImpactSpeed = 0;
  private pendingCarCameraImpact = 0;
  private pendingCarImpactSide = 0;
  private pendingCarSpark = false;
  private pendingCarSparkX = 0;
  private pendingCarSparkY = 0;
  private pendingCarSparkZ = 0;
  private pendingCarSparkNx = 0;
  private pendingCarSparkNz = 0;
  private pendingCarSparkDv = 0;
  private prevDynamicVy = 0;
  private prevDynamicAirborne = false;
  private dynamicReentryCooldown = 0;
  private uprightStillTimer = 0;
  private tireTempRear = 0;
  private tireTempFront = 0;
  private readonly realInertia: Vector3;
  private readonly realComOffset: Vector3;
  private readonly chassisCenterLocalY: number;
  private readonly lockedInertia: Vector3;
  private static readonly _axesMatrix = new Matrix();
  private disposed = false;
  private wheelOmega: [number, number, number, number] = [0, 0, 0, 0];
  private wheelTravelM: [number, number, number, number] = [0, 0, 0, 0];
  private heaveOffset = 0;
  private cachedCornerGround: {
    gFL: number;
    gFR: number;
    gRL: number;
    gRR: number;
    cFL: number;
    cFR: number;
    cRL: number;
    cRR: number;
    avgGroundY: number;
    slopePitch: number;
    slopeRoll: number;
  } = {
    gFL: 0,
    gFR: 0,
    gRL: 0,
    gRR: 0,
    cFL: 0,
    cFR: 0,
    cRL: 0,
    cRR: 0,
    avgGroundY: 0,
    slopePitch: 0,
    slopeRoll: 0,
  };
  private hasSampledCornersThisStep = false;
  private readonly telemetryBuf: CarTelemetry = {
    speedKmh: 0,
    rpm: 840,
    gear: 1,
    gearLabel: 'P',
    steerDeg: 0,
    pitchDeg: 0,
    rollDeg: 0,
    suspTravelMm: [0, 0, 0, 0],
    isBraking: false,
    throttle: 0,
    brake: 0,
    posX: 0,
    posZ: 0,
    yawRad: 0,
    impactSpeed: 0,
    impactLateralScrape: 0,
    lap: 1,
    totalLaps: 3,
    position: 1,
    totalRacers: 5,
    lapTimeMs: 0,
    bestLapMs: null,
    totalRaceMs: 0,
    racePhase: 'ready',
    countdownLights: 0,
    raceStarted: false,
    raceFinished: false,
    isVictory: false,
    latAccel: 0,
    npcDots: [],
    standings: [],
    isFlipped: false,
    canRightCar: false,
  };

  constructor(
    rig: CarRig,
    scene: Scene,
    isSoftwareGl: boolean,
    spec: VehicleSpec = CAR_SPECS.muscle,
    options: CarControllerOptions = {},
  ) {
    this.spec = spec;
    this.rig = rig;
    this.initialX = options.initialX ?? 0;
    this.initialZ = options.initialZ ?? 0;
    const physPrefix = options.physPrefix ?? 'player_';
    this.isNpcController = physPrefix.startsWith('npc') || spec.peakLatAccel.sport > 40;
    this.drivetrain =
      spec.id === 'hatch' ||
      spec.id === 'lasley' ||
      spec.id === 'milano' ||
      spec.id === 'carter'
        ? 'fwd'
        : spec.id === 'buggy' ||
            spec.id === 'rally' ||
            spec.id === 'asti' ||
            spec.id === 'thunderbolt' ||
            spec.id === 'exterminator' ||
            spec.id === 'lightbody' ||
            spec.id === 'bokaroo' ||
            spec.id === 'eugene'
          ? 'awd'
          : 'rwd';
    this.arcadeVehicle = createArcadeRaycastVehicle(spec, this.isNpcController);
    const enableHeadlightSpots = options.enableHeadlightSpots ?? true;
    const startY = driveSurfaceHeightAt(this.initialX, this.initialZ).y;
    this.pos.set(this.initialX, startY, this.initialZ);
    this.heaveY = startY;
    this.prevGroundY = startY;
    this.smoothVy = 0;

    // Dedicated Havok Dynamic Rigid Body node
    this.physNode = new TransformNode(`${physPrefix}phys_${spec.id}`, scene);
    this.physNode.position.set(this.initialX, startY, this.initialZ);
    this.physNode.rotationQuaternion = Quaternion.Identity();

    const [bx, by, bz] = spec.physBoxSize;
    const [cmX, cmY, cmZ] = spec.centerOfMassOffset;
    this.physBody = new PhysicsBody(this.physNode, PhysicsMotionType.DYNAMIC, false, scene);
    // Two shapes with identical geometry: one for locked (arcade) mode, which
    // ignores the terrain heightfield, and one for dynamic (rollover/crash)
    // mode, which collides with it. Swapping the shape handle (instead of just
    // flipping masks) is required because Havok keeps cached contact pairs
    // filtered with the mask that was active when the pair was created.
    this.lockedBoxShape = new PhysicsShapeBox(
      new Vector3(0, 0.56 + spec.rideHeight, 0),
      Quaternion.Identity(),
      new Vector3(bx, by, bz),
      scene,
    );
    this.lockedBoxShape.material = { restitution: 0.12, friction: 0.03 };
    this.lockedBoxShape.filterCollideMask = LOCKED_COLLIDE_MASK;
    this.dynamicBoxShape = new PhysicsShapeBox(
      new Vector3(0, 0.56 + spec.rideHeight, 0),
      Quaternion.Identity(),
      new Vector3(bx, by, bz),
      scene,
    );
    this.dynamicBoxShape.material = { restitution: 0.06, friction: 0.58 };
    this.dynamicBoxShape.filterCollideMask = ALL_COLLIDE_MASK;
    this.physBody.shape = this.lockedBoxShape;
    this.physBody.setMassProperties({
      mass: spec.mass,
      centerOfMass: new Vector3(cmX, cmY, cmZ),
      // Infinite pitch/roll inertia so Havok never flips the car, only yaws on impacts
      inertia: new Vector3(1e9, spec.yawInertia, 1e9),
    });
    this.physBody.setGravityFactor(0);
    this.physBody.setLinearDamping(0);
    this.physBody.setAngularDamping(2.0);
    this.physBody.disablePreStep = true;

    // Real 3D rigid-body properties, applied only while the chassis is in
    // dynamic (rollover/crash) mode. Locked mode keeps the infinite
    // pitch/roll inertia above so normal driving never flips the car.
    this.realComOffset = new Vector3(cmX, cmY, cmZ);
    this.realInertia = new Vector3(spec.mass * 1.45, spec.yawInertia, spec.mass * 0.68);
    this.lockedInertia = new Vector3(1e9, spec.yawInertia, 1e9);
    this.chassisCenterLocalY = 0.56 + spec.rideHeight;

    // Chassis-vs-chassis contact routing (mass-aware crash kicks + rollovers)
    attachChassisContactRouter(scene);
    registerChassisBody(
      this.physBody,
      this,
      { body: this.physBody, vx: 0, vy: 0, vz: 0, mass: spec.mass },
    );

    this.isPlayerHeadlights = enableHeadlightSpots;
    this.headlightProfile = getHeadlightProfile(spec.id);

    if (!isSoftwareGl) {
      // 1. Optical starburst lens flares anchored to exact pods
      const lightParent = rig.bodyShell ?? rig.root;
      const flare = buildHeadlightFlareMesh(
        `${physPrefix}headlightFlare`,
        scene,
        this.headlightProfile,
      );
      flare.mesh.parent = lightParent;
      flare.mesh.position.set(0, 0, 0);
      flare.mesh.rotationQuaternion = Quaternion.Identity();
      this.headlightFlareMesh = flare.mesh;
      this.headlightFlareMat = flare.mat;

      // 2. Real dynamic dual SpotLights illuminating road, guardrails, terrain, props & NPCs straight ahead
      if (enableHeadlightSpots) {
        const beam = buildHeadlightBeamMesh(
          `${physPrefix}headlightBeam`,
          scene,
          spec.headlightPos,
          this.headlightProfile.spotHex,
        );
        beam.mesh.parent = lightParent;
        beam.mesh.position.set(0, 0, 0);
        beam.mesh.rotationQuaternion = Quaternion.Identity();
        this.headlightBeamMesh = beam.mesh;
        this.headlightBeamMat = beam.mat;

        const spotCol = Color3.FromHexString(this.headlightProfile.spotHex).toLinearSpace();
        const [hx, hy, hz] = spec.headlightPos;
        const spotY = hy + 0.05;
        const spotZ = hz + 0.30;
        const carOwnMeshes = rig.root.getChildMeshes(false);
        const makeSpot = (sideName: string, sideSign: number) => {
          const spot = new SpotLight(
            `${physPrefix}headlightSpot_${sideName}`,
            new Vector3(sideSign * hx, spotY, spotZ),
            new Vector3(sideSign * 0.010, -0.105, 1.0).normalize(),
            1.28,
            2.2,
            scene,
          );
          spot.parent = lightParent;
          spot.falloffType = Light.FALLOFF_STANDARD;
          spot.range = 132;
          spot.diffuse = spotCol.clone();
          spot.specular = spotCol.clone();
          spot.intensity = 0;
          spot.renderPriority = 8;
          spot.excludedMeshes = carOwnMeshes;
          // Keep always enabled (intensity=0 when off) so dusk toggles never recompile or reorder shaders.
          spot.setEnabled(true);
          return spot;
        };
        this.leftSpotLight = makeSpot('L', -1);
        this.rightSpotLight = makeSpot('R', 1);
        scene.requireLightSorting = true;
        scene.sortLightsByPriority();
        for (const m of scene.meshes) {
          const resync = (m as unknown as { _resyncLightSources?: () => void })._resyncLightSources;
          if (typeof resync === 'function') {
            resync.call(m);
          }
        }
      }
    }
  }

  public setNightFactor(nightFactor: number) {
    this.nightFactor = clamp(nightFactor, 0, 1);
  }

  public setForwardObstacleDistance(dist: number) {
    this.forwardObstacleDist = Math.max(2.5, dist);
  }

  public dispose() {
    this.disposed = true;
    unregisterChassisBody(this.physBody);
    this.leftSpotLight?.dispose();
    this.leftSpotLight = null;
    this.rightSpotLight?.dispose();
    this.rightSpotLight = null;
    this.headlightFlareMesh?.dispose();
    this.headlightFlareMesh = null;
    this.headlightFlareMat?.dispose();
    this.headlightFlareMat = null;
    this.headlightBeamMesh?.dispose();
    this.headlightBeamMesh = null;
    this.headlightBeamMat?.dispose();
    this.headlightBeamMat = null;
    this.lockedBoxShape.dispose();
    this.dynamicBoxShape.dispose();
    this.physBody.dispose();
    this.physNode.dispose();
    this.rig.root.dispose(false, false);
  }

  public resetPosition(x = this.initialX, z = this.initialZ, yaw = 0) {
    const startY = driveSurfaceHeightAt(x, z).y;
    this.pos.set(x, startY, z);
    this.yaw = yaw;
    this.speed = 0;
    this.latVel = 0;
    this.slipAngleRad = 0;
    this.yawRate = 0;
    this.prevSpeed = 0;
    this.smoothLongAccel = 0;
    this.smoothLatAccel = 0;
    this.smoothBrake = 0;
    this.prevSteer = 0;
    this.flickYawBoost = 0;
    this.shiftDipTimer = 0;
    this.revMatchTimer = 0;
    this.autoShiftCooldown = 0;
    this.lastGear = 1;
    this.curbBlend = 0;
    this.offRoadBlend = 0;
    this.wheelspinSlip = 0;
    this.slipRatio = 0;
    this.wheelSlipFront = 0;
    this.wheelSlipRear = 0;
    this.brakeLock = 0;
    this.tireFrontLatSlip = 0;
    this.tireRearLatSlip = 0;
    this.tireFrontLongSlip = 0;
    this.tireRearLongSlip = 0;
    this.tireFrontGripUse = 0;
    this.tireRearGripUse = 0;
    this.tireWheelspinRaw = 0;
    this.tireBrakeLock = 0;
    this.tireHandbrakeLock = 0;
    this.wheelVisualOmega[0] = 0;
    this.wheelVisualOmega[1] = 0;
    this.wheelVisualOmega[2] = 0;
    this.wheelVisualOmega[3] = 0;
    this.steer = 0;
    this.visualSteer = 0;
    this.gear = 1;
    this.pitchRad = 0;
    this.rollRad = 0;
    this.slopePitchRad = 0;
    this.slopeRollRad = 0;
    this.heaveY = startY;
    this.prevGroundY = startY;
    this.smoothVy = 0;
    this.hasPrevCommand = false;
    this.lastCommandedVx = 0;
    this.lastCommandedVz = 0;
    this.lastCommandedYaw = 0;
    this.wallGrazeCooldown = 0;
    this.wallScrapeIntensity = 0;
    this.trackWpHint = 0;
    this.pendingImpactSpeed = 0;
    this.pendingImpactScrape = 0;
    this.pendingCameraImpact = 0;
    this.pendingCameraImpactSide = 0;
    this.pendingSpark.active = false;
    this.sparkCooldown = 0;
    this.impactPitchJolt = 0;
    this.impactRollJolt = 0;
    this.chassisContactThisStep = false;
    this.pendingCarImpactSpeed = 0;
    this.pendingCarCameraImpact = 0;
    this.pendingCarImpactSide = 0;
    this.pendingCarSpark = false;
    this.prevWheelCurb = [0, 0, 0, 0];
    this.suspOffsets = [0, 0, 0, 0];
    if (this.rig.suspFL) this.rig.suspFL.rotation.z = 0;
    if (this.rig.suspFR) this.rig.suspFR.rotation.z = 0;
    if (this.rig.suspRL) this.rig.suspRL.rotation.z = 0;
    if (this.rig.suspRR) this.rig.suspRR.rotation.z = 0;
    if (this.rig.bodyShell) {
      const staticPitchRad =
        this.spec.id === 'muscle'
          ? -0.015
          : this.spec.id === 'buggy'
            ? 0.004
            : this.spec.id === 'flat6'
              ? -0.006
              : -0.008;
      const staticBodyLiftY =
        this.spec.id === 'muscle'
          ? 0.021
          : this.spec.id === 'buggy'
            ? 0.0
            : this.spec.id === 'flat6'
              ? 0.008
              : 0.011;
      this.rig.bodyShell.position.y = this.rig.baseHeights.bodyY + staticBodyLiftY;
      this.rig.bodyShell.rotation.x = staticPitchRad;
    }

    // Se o carro estava em modo dinâmico (capotado/voando), devolve o corpo Havok ao
    // modo travado antes de teleportá-lo (usado pelo auto-retorno à pista e pelo U).
    if (this.chassisDynamic) {
      this.chassisDynamic = false;
      this.dynamicTimer = 0;
      this.settledTimer = 0;
      this.flippedTimer = 0;
      this.uprightStillTimer = 0;
      this.upsideDownTimer = 0;
      this.rightingTimer = 0;
      this.prevDynamicVy = 0;
      this.prevDynamicAirborne = false;
      this.physBody.shape = this.lockedBoxShape;
      this.lockedBoxShape.material = { restitution: 0.12, friction: 0.03 };
      this.physBody.setMassProperties({
        mass: this.spec.mass,
        centerOfMass: this.realComOffset,
        inertia: this.lockedInertia,
      });
      this.physBody.setGravityFactor(0);
      this.physBody.setLinearDamping(0);
      this.physBody.setAngularDamping(2.0);
    }
    this.dynamicReentryCooldown = 0;

    this.physBody.disablePreStep = false;
    this.needsPreStepSync = true;
    this.physNode.position.set(x, startY, z);
    if (this.physNode.rotationQuaternion) {
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.physNode.rotationQuaternion);
    }
    this.physBody.setLinearVelocity(Vector3.Zero());
    this.physBody.setAngularVelocity(Vector3.Zero());
    this.arcadeVehicle.reset();
    this.externalPitchRad = 0;
    this.externalRollRad = 0;
    this.externalUseFullQuat = false;
    this.externalBodyOffsetY = 0;
    this.externalIsFlipped = false;
    this.externalIsAirborne = false;
    this.externalCanRightCar = false;
    this.externalBodyScrape = 0;
    this.externalBodyImpactSpeed = 0;
    this.externalIsBurnoutOrDonut = false;
    this.externalTireHeatRear = 0;
    this.externalTireHeatFront = 0;
    this.externalCurbRumble = 0;
    this.externalFullQuat[0] = 0;
    this.externalFullQuat[1] = Math.sin(yaw * 0.5);
    this.externalFullQuat[2] = 0;
    this.externalFullQuat[3] = Math.cos(yaw * 0.5);
    this.externalActiveRpm = null;
    this.wheelOmega = [0, 0, 0, 0];
    this.wheelTravelM = [0, 0, 0, 0];
    this.heaveOffset = 0;
    this.hasSampledCornersThisStep = false;
  }

  /** Apply an immediate world-space velocity & spin impulse (used when Rapier collides rigidly with another car). */
  public applyExternalImpulse(dvx: number, dvz: number, dYawRate: number): void {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const dFwd = dvx * sinY + dvz * cosY;
    const dLat = dvx * cosY - dvz * sinY;
    this.speed = clamp(this.speed + dFwd, -24, 95);
    this.latVel = clamp(this.latVel + dLat, -36, 36);
    this.yawRate = clamp(this.yawRate + dYawRate, -6.5, 6.5);
    const impStrength = Math.min(1.5, Math.hypot(dvx, dvz) * 0.14);
    this.impactPitchJolt = clamp(this.impactPitchJolt + Math.sign(dFwd || 1) * impStrength * 0.028, -0.06, 0.06);
    this.impactRollJolt = clamp(this.impactRollJolt + Math.sign(dLat || 1) * impStrength * 0.032, -0.06, 0.06);
    const vx = sinY * this.speed + cosY * this.latVel;
    const vz = cosY * this.speed - sinY * this.latVel;
    this.lastCommandedVx = vx;
    this.lastCommandedVz = vz;
    _tmpLinVel.set(vx, 0, vz);
    _tmpAngVel.set(0, this.yawRate, 0);
    this.physBody.setLinearVelocity(_tmpLinVel);
    this.physBody.setAngularVelocity(_tmpAngVel);
    this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
  }

  public syncExternalPose(x: number, z: number, yaw: number, speedScale = 0.85) {
    const y = driveSurfaceHeightAt(x, z).y;
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.speed *= speedScale;
    this.latVel *= 0.4;
    this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
    this.hasSampledCornersThisStep = false;
    this.physBody.disablePreStep = false;
    this.needsPreStepSync = true;
    this.physNode.position.set(x, y, z);
    if (this.physNode.rotationQuaternion) {
      Quaternion.RotationYawPitchRollToRef(yaw, 0, 0, this.physNode.rotationQuaternion);
    }
  }

  public getCommandedVelocity(): { vx: number; vz: number } {
    return { vx: this.lastCommandedVx, vz: this.lastCommandedVz };
  }

  /**
   * Applies realistic mild deceleration, lateral deflection, and suspension jolt
   * when breaking through roadside poles, bollards, or stakes.
   */
  public applyPropImpact(
    speedFactor: number,
    flatLossMs: number,
    lateralOffsetNorm: number,
    joltStrength: number,
  ) {
    const absSpd = Math.abs(this.speed);
    if (absSpd > 0.25) {
      const sign = Math.sign(this.speed);
      const reduced = Math.max(absSpd > 1.2 ? 0.85 : 0, absSpd * speedFactor - flatLossMs);
      this.speed = sign * reduced;
    }

    const sideDir = Math.abs(lateralOffsetNorm) > 0.08 ? Math.sign(lateralOffsetNorm) : 0;
    this.latVel += sideDir * joltStrength * 0.45;
    this.impactPitchJolt = clamp(
      this.impactPitchJolt + Math.sign(this.speed || 1) * joltStrength * 0.024,
      -0.048,
      0.048,
    );
    this.impactRollJolt = clamp(
      this.impactRollJolt + sideDir * joltStrength * 0.02,
      -0.04,
      0.04,
    );

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const vx = sinY * this.speed + cosY * this.latVel;
    const vz = cosY * this.speed - sinY * this.latVel;
    this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
    const targetGroundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    const vy = clamp((targetGroundY - this.physNode.position.y) * 18.0, -12, 12);
    this.lastCommandedVx = vx;
    this.lastCommandedVz = vz;
    _tmpLinVel.set(vx, vy, vz);
    this.physBody.setLinearVelocity(_tmpLinVel);
  }

  public shiftUp() {
    if (this.gear < this.spec.gearMaxSpeeds.length) {
      this.gear += 1;
    }
  }

  public shiftDown() {
    if (this.gear > 0) {
      this.gear -= 1;
    } else if (this.gear === 0 && this.speed < 2.2) {
      this.gear = -1;
    }
  }

  public isVehicleRolloverActive(): boolean {
    return this.externalUseFullQuat;
  }

  public isVehicleFlipped(): boolean {
    return this.externalIsFlipped;
  }

  public isVehicleAirborne(): boolean {
    return this.externalIsAirborne;
  }

  public canRightVehicle(): boolean {
    return this.externalCanRightCar;
  }

  public get bodyScrape(): number {
    return this.externalBodyScrape;
  }

  public get bodyScrapeContact(): { x: number; y: number; z: number; vx: number; vz: number } {
    return this.externalScrapeContact;
  }

  public get bodyImpactSpeed(): number {
    return this.externalBodyImpactSpeed;
  }

  public get tireHeatRear(): number {
    return this.externalTireHeatRear;
  }

  public get tireHeatFront(): number {
    return this.externalTireHeatFront;
  }

  public get curbRumble(): number {
    return this.externalCurbRumble;
  }

  /** Instant upright recovery in place (dynamic rollover mode only). */
  public rightVehicle(): boolean {
    if (this.disposed || !this.chassisDynamic) {
      return false;
    }
    const groundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    this.physBody.getLinearVelocityToRef(_tmpVel);
    const horizSpd = Math.hypot(_tmpVel.x, _tmpVel.z);
    const keepYaw = horizSpd > 2.5
      ? Math.atan2(_tmpVel.x, _tmpVel.z)
      : this.yaw;
    this.yaw = keepYaw;
    this.exitDynamicMode(false);
    this.physNode.position.y = groundY + 0.14;
    _tmpVel.set(_tmpVel.x * 0.35, 1.5, _tmpVel.z * 0.35);
    this.physBody.setLinearVelocity(_tmpVel);
    this.pendingCameraImpact = Math.max(this.pendingCameraImpact, 0.22);
    return true;
  }

  // =================================================================================
  // Dynamic (rollover / hard-crash) free 3D chassis mode
  // =================================================================================

  /**
   * Car-vs-car contact response (fires during the Havok step, before postPhysicsSync).
   *
   * Speed- and geometry-aware arcade bump:
   *  - the contact normal (oriented into my car) gives the push direction; only the relative
   *    closing speed along that normal is used, so a slow touch barely nudges while a fast
   *    hit shoves hard;
   *  - momentum exchange uses both masses: Δv = (1 + e) * closing * m_other / (m_self + m_other);
   *  - the contact point relative to my center gives the torque arm: hits on a corner spin the
   *    car, dead-center hits push it sideways without spinning;
   *  - tangential rubbing transfers some speed along the contact plane;
   *  - rollover only happens in a genuinely brutal lateral hit (closing > 10.5 m/s with a
   *    strong lateral component); ordinary contacts just deflect the car off its line.
   */
  public onChassisContact(
    other: CarContactInfo,
    pointX: number,
    pointY: number,
    pointZ: number,
    impulse: number,
    normalX = 0,
    normalZ = 0,
  ): void {
    if (this.disposed) return;
    const m1 = Math.max(1, this.spec.mass);
    const m2 = Math.max(1, other.mass);
    const myVx = this.lastCommandedVx;
    const myVz = this.lastCommandedVz;
    const relX = other.vx - myVx;
    const relZ = other.vz - myVz;
    const relSpeed = Math.hypot(relX, relZ);

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    // Local axes in world XZ: forward = (sinY, cosY), lateral (+X local) = (cosY, -sinY)
    const fwdX = sinY;
    const fwdZ = cosY;
    const latX = cosY;
    const latZ = -sinY;

    // Contact point relative to my center; direction from me toward the contact surface.
    const rX = pointX - this.pos.x;
    const rZ = pointZ - this.pos.z;
    const toLen = Math.hypot(rX, rZ);
    let toX = 0;
    let toZ = 0;
    if (toLen > 0.05) {
      toX = rX / toLen;
      toZ = rZ / toLen;
    }

    // Push direction (normal pointing INTO my car). Prefer the Havok contact normal,
    // oriented inward using the contact-point direction (fallback: relative velocity / contact).
    let nX = 0;
    let nZ = 0;
    const nLen = Math.hypot(normalX, normalZ);
    if (nLen > 0.2) {
      nX = normalX / nLen;
      nZ = normalZ / nLen;
      if (toLen > 0.05 && nX * toX + nZ * toZ > 0) {
        nX = -nX;
        nZ = -nZ;
      }
    } else if (relSpeed > 0.05) {
      nX = relX / relSpeed;
      nZ = relZ / relSpeed;
    } else if (toLen > 0.05) {
      nX = -toX;
      nZ = -toZ;
    } else {
      return;
    }

    const relAlongN = relX * nX + relZ * nZ;
    const closing = Math.max(0, relAlongN);
    // Tangential relative motion (door-to-door rub): component perpendicular to the normal.
    const tanX = relX - relAlongN * nX;
    const tanZ = relZ - relAlongN * nZ;
    const tanSpeed = Math.hypot(tanX, tanZ);

    const nLat = nX * latX + nZ * latZ;
    const nLong = nX * fwdX + nZ * fwdZ;
    const toLat = toLen > 0.05 ? toX * latX + toZ * latZ : nLat * -1;
    const toLong = toLen > 0.05 ? toX * fwdX + toZ * fwdZ : nLong * -1;
    const sideHit = Math.abs(nLat) > Math.abs(nLong) * 0.85 && Math.abs(nLat) > 0.45;
    const lateralClosing = closing * Math.abs(nLat);

    this.debugLastContact = `chassis closing=${closing.toFixed(1)} latClosing=${lateralClosing.toFixed(1)} rel=${relSpeed.toFixed(1)} side=${sideHit ? 1 : 0} nLat=${nLat.toFixed(2)} pos=(${pointX.toFixed(1)},${pointZ.toFixed(1)}) imp=${impulse.toFixed(1)}`;
    this.chassisContactThisStep = true;

    // Already tumbling: only a modest extra shove, never extra launch/spin.
    if (this.chassisDynamic) {
      if (closing > 1.5 && this.dynamicTimer > 0.2) {
        const share = m2 / (m1 + m2);
        const push = clamp(closing * 0.35 * share, 0, 1.6);
        this.physBody.getLinearVelocityToRef(_tmpVel);
        _tmpVel.x += nX * push;
        _tmpVel.z += nZ * push;
        this.physBody.setLinearVelocity(_tmpVel);
      }
      if (closing > 2.5) {
        this.pendingCarImpactSpeed = Math.max(this.pendingCarImpactSpeed, Math.min(12, closing));
        this.pendingCarCameraImpact = Math.max(
          this.pendingCarCameraImpact,
          clamp(closing / 60, 0.02, 0.25),
        );
      }
      return;
    }

    // Ignore zero-energy contacts (resting side by side, tiny numerical jitter).
    if (closing < 0.2 && tanSpeed < 0.6 && impulse < 1.0) return;
    if (this.contactKickCooldown > 0) return;

    const totalMass = m1 + m2;
    const otherShare = m2 / totalMass;

    // --- Momentum exchange (arcade, speed- and mass-aware) along the contact normal ---
    const restitution = 0.22;
    const friction = 0.2;
    const normalKick = closing * (1 + restitution) * otherShare;
    let dvx = nX * normalKick + tanX * friction * otherShare;
    let dvz = nZ * normalKick + tanZ * friction * otherShare;

    // Low-speed touching but overlapping: gently separate so cars don't stick together.
    if (closing < 0.6 && impulse > 1.0) {
      const sep = clamp(impulse * 0.004, 0.08, 0.6) * otherShare * 2;
      dvx += nX * sep;
      dvz += nZ * sep;
    }

    const dvMag = Math.hypot(dvx, dvz);
    const maxKnock = 13;
    if (dvMag > maxKnock) {
      const k = maxKnock / dvMag;
      dvx *= k;
      dvz *= k;
    }

    // --- Yaw from where the hit landed on my body (corner hits spin, center hits push) ---
    // Torque about +Y: (r x F)_y = r.z * F.x - r.x * F.z, with F = m1 * dv.
    const invYawInertia = 1 / Math.max(400, this.spec.yawInertia);
    let yawKick = (rZ * dvx - rX * dvz) * m1 * invYawInertia * 0.75;
    yawKick = clamp(yawKick, -2.4, 2.4);

    this.applyExternalImpulse(
      clamp(dvx, -26, 26),
      clamp(dvz, -26, 26),
      yawKick,
    );
    this.contactKickCooldown = 0.13;

    // --- Feedback (sound/camera/sparks), scaled by impact energy ---
    this.pendingCarImpactSpeed = Math.max(
      this.pendingCarImpactSpeed,
      Math.min(14, Math.max(closing, tanSpeed * 0.3)),
    );
    this.pendingCarCameraImpact = Math.max(
      this.pendingCarCameraImpact,
      clamp(closing / 42 + tanSpeed / 80, 0.02, 0.3),
    );
    this.pendingCarImpactSide = Math.sign(toLat || nLat || 1);

    if (closing > 5.0 && this.sparkCooldown <= 0) {
      const inv = 1 / Math.max(1, closing);
      this.pendingCarSpark = true;
      this.pendingCarSparkX = pointX;
      this.pendingCarSparkY = pointY;
      this.pendingCarSparkZ = pointZ;
      this.pendingCarSparkNx = -relX * inv;
      this.pendingCarSparkNz = -relZ * inv;
      this.pendingCarSparkDv = Math.max(2.2, closing);
      this.sparkCooldown = 0.14;
    }

    // --- Rollover: only a truly brutal side impact (t-bone) should flip the car ---
    if (
      sideHit &&
      Math.abs(nLat) > 0.55 &&
      closing > 10.5 &&
      lateralClosing > 8.0 &&
      this.dynamicReentryCooldown <= 0
    ) {
      const kickStrength = clamp(closing / 18, 0, 1.3);
      const rollDir = -Math.sign(nLat || 1);
      const rollRate =
        rollDir *
        clamp(lateralClosing * 0.26, 0, 3.2) *
        (0.6 + 0.4 * kickStrength) *
        ROLLOVER_KICK_SCALE;
      const relLong = relX * fwdX + relZ * fwdZ;
      const pitchRate =
        Math.sign(relLong) * clamp(Math.abs(relLong) * 0.1, 0, 1.4) * ROLLOVER_KICK_SCALE;
      const vyPop = clamp((closing - 8.5) * 0.16, 0.15, 1.4) * ROLLOVER_POP_SCALE;
      this.debugRollReason = `tbone closing=${closing.toFixed(1)} latClosing=${lateralClosing.toFixed(1)}`;
      this.enterDynamicMode(rollRate, pitchRate, 0, vyPop);
      this.contactKickCooldown = 0.35;
    }
    void toLong;
  }

  /** Switch the chassis to a free 6-DOF Havok rigid body with an initial spin. */
  private enterDynamicMode(
    rollRate: number,
    pitchRate: number,
    yawRate: number,
    vyPop: number,
    carryVx?: number,
    carryVz?: number,
  ): void {
    if (this.chassisDynamic || this.disposed) return;
    // Peso no capotamento: limita giro/impulso iniciais para o carro não "voar" como se não tivesse massa.
    rollRate = clamp(rollRate, -ROLLOVER_MAX_ROLL_RATE, ROLLOVER_MAX_ROLL_RATE);
    pitchRate = clamp(pitchRate, -ROLLOVER_MAX_PITCH_RATE, ROLLOVER_MAX_PITCH_RATE);
    yawRate = clamp(yawRate, -ROLLOVER_MAX_YAW_RATE, ROLLOVER_MAX_YAW_RATE);
    vyPop = clamp(vyPop, 0, ROLLOVER_MAX_VY_POP);
    this.chassisDynamic = true;
    this.dynamicTimer = 0;
    this.settledTimer = 0;
    this.flippedTimer = 0;
    this.uprightStillTimer = 0;
    this.upsideDownTimer = 0;
    this.rightingTimer = 0;
    this.prevDynamicVy = 0;
    this.prevDynamicAirborne = false;
    this.externalUsingEngine = false;

    this.physBody.shape = this.dynamicBoxShape;
    // Pouco quique e atrito moderado: o carro tomba, rola e desliza com peso em vez de quicar/grudar.
    this.dynamicBoxShape.material = { restitution: 0.04, friction: 0.46 };
    this.physBody.setMassProperties({
      mass: this.spec.mass,
      centerOfMass: this.realComOffset,
      inertia: this.realInertia,
    });
    this.physBody.setGravityFactor(ROLLOVER_GRAVITY_FACTOR);
    this.physBody.setLinearDamping(0.02);
    this.physBody.setAngularDamping(0.22);

    // Initial angular velocity: car-frame (roll, pitch, yaw) rotated to world.
    // Set (not +=) so stale locked-mode yaw spin does not stack with the crash spin.
    const q = this.physNode.rotationQuaternion ?? Quaternion.Identity();
    q.toRotationMatrix(CarMechanicsController._axesMatrix);
    const m = CarMechanicsController._axesMatrix;
    // columns of the rotation matrix = world direction of local x/y/z axes
    const fwdX = m.m[8], fwdY = m.m[9], fwdZ = m.m[10];
    const upX = m.m[4], upY = m.m[5], upZ = m.m[6];
    const leftX = m.m[0], leftY = m.m[1], leftZ = m.m[2];
    _tmpAngVel.set(
      fwdX * rollRate + leftX * pitchRate + upX * yawRate,
      fwdY * rollRate + leftY * pitchRate + upY * yawRate,
      fwdZ * rollRate + leftZ * pitchRate + upZ * yawRate,
    );
    this.physBody.setAngularVelocity(_tmpAngVel);

    // Preserve the speed carried into the crash (inertia): the arcade solver's pre-impact
    // velocity (or an explicit pre-collision velocity for wall slams) becomes the rigid body's
    // linear momentum, so the car keeps travelling/tumbling forward instead of stopping in place.
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const worldVx = carryVx ?? (sinY * this.speed + cosY * this.latVel);
    const worldVz = carryVz ?? (cosY * this.speed - sinY * this.latVel);
    this.physBody.getLinearVelocityToRef(_tmpVel);
    const newVy = clamp(_tmpVel.y + vyPop, -4, ROLLOVER_MAX_VY_POP);
    _tmpVel.set(worldVx, newVy, worldVz);
    this.physBody.setLinearVelocity(_tmpVel);
    this.lastCommandedVx = worldVx;
    this.lastCommandedVz = worldVz;
  }

  /** Hand the chassis back to the arcade planar solver, upright on the road. */
  private exitDynamicMode(recovered: boolean): void {
    if (!this.chassisDynamic) return;
    this.chassisDynamic = false;
    this.dynamicReentryCooldown = 1.8;

    this.physBody.getLinearVelocityToRef(_tmpVel);
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const fwdSpeed = _tmpVel.x * sinY + _tmpVel.z * cosY;
    const latSpeed = _tmpVel.x * cosY - _tmpVel.z * sinY;
    this.physBody.getAngularVelocityToRef(_tmpAngVel);
    const scale = recovered ? 0.72 : 1.0;
    this.speed = clamp(fwdSpeed * scale, -24, 95);
    this.latVel = clamp(latSpeed * (recovered ? 0.4 : 0.8), -36, 36);
    this.yawRate = clamp(_tmpAngVel.y * 0.5, -6.5, 6.5);
    this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);

    // Restore the locked (never-flip) chassis configuration.
    this.physBody.shape = this.lockedBoxShape;
    this.lockedBoxShape.material = { restitution: 0.12, friction: 0.03 };
    this.physBody.setMassProperties({
      mass: this.spec.mass,
      centerOfMass: this.realComOffset,
      inertia: this.lockedInertia,
    });
    this.physBody.setGravityFactor(0);
    this.physBody.setLinearDamping(0);
    this.physBody.setAngularDamping(2.0);

    // Snap upright at the correct ride height and push the pose into the body.
    const groundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;
    this.physNode.position.set(this.pos.x, groundY, this.pos.z);
    if (this.physNode.rotationQuaternion) {
      Quaternion.RotationYawPitchRollToRef(this.yaw, 0, 0, this.physNode.rotationQuaternion);
    }
    this.physBody.disablePreStep = false;
    this.needsPreStepSync = true;
    const vx = sinY * this.speed + cosY * this.latVel;
    const vz = cosY * this.speed - sinY * this.latVel;
    _tmpVel.set(vx, 0, vz);
    this.physBody.setLinearVelocity(_tmpVel);
    _tmpAngVel.set(0, this.yawRate, 0);
    this.physBody.setAngularVelocity(_tmpAngVel);
    this.lastCommandedVx = vx;
    this.lastCommandedVz = vz;
    this.lastCommandedYaw = this.yaw;
    this.hasPrevCommand = true;

    this.externalUseFullQuat = false;
    this.externalIsFlipped = false;
    this.externalIsAirborne = false;
    this.externalCanRightCar = false;
    this.externalBodyScrape = 0;
    this.externalBodyImpactSpeed = 0;
    this.externalBodyOffsetY = 0;
    if (this.rig.root.rotationQuaternion) {
      Quaternion.RotationYawPitchRollToRef(
        this.yaw,
        this.slopePitchRad,
        this.slopeRollRad,
        this.rig.root.rotationQuaternion,
      );
    }
    this.pendingCameraImpact = Math.max(this.pendingCameraImpact, 0.22);
  }

  /** prePhysicsStep path while the chassis tumbles freely (planar solver idle). */
  private stepDynamicPre(dt: number): void {
    const safeDt = Math.min(dt, 0.05);
    this.dynamicTimer += safeDt;
    if (this.impactCooldown > 0) this.impactCooldown = Math.max(0, this.impactCooldown - safeDt);
    if (this.sparkCooldown > 0) this.sparkCooldown = Math.max(0, this.sparkCooldown - safeDt);
    if (this.contactKickCooldown > 0) {
      this.contactKickCooldown = Math.max(0, this.contactKickCooldown - safeDt);
    }
    this.pendingImpactSpeed = 0;
    this.pendingImpactScrape = 0;
    this.pendingCameraImpact = 0;
    this.pendingCameraImpactSide = 0;
    this.pendingSpark.active = false;

    // Peso no capotamento: teto no impulso vertical (evita "pulo de mola") e no giro.
    this.physBody.getLinearVelocityToRef(_tmpVel);
    const maxDynVy = ROLLOVER_MAX_VY_POP + 0.35;
    if (_tmpVel.y > maxDynVy) {
      _tmpVel.y = maxDynVy;
      this.physBody.setLinearVelocity(_tmpVel);
    }
    this.physBody.getAngularVelocityToRef(_tmpAngVel);
    const angSpeed0 = Math.hypot(_tmpAngVel.x, _tmpAngVel.y, _tmpAngVel.z);
    const maxAngSpeed = this.rightingTimer > 0 ? 6.0 : ROLLOVER_MAX_ANGULAR_SPEED;
    if (angSpeed0 > maxAngSpeed) {
      _tmpAngVel.scaleInPlace(maxAngSpeed / angSpeed0);
      this.physBody.setAngularVelocity(_tmpAngVel);
    }

    // Mirror the body velocity into the planar state + contact router.
    this.physBody.getLinearVelocityToRef(_tmpVel);
    const worldVx = _tmpVel.x;
    const worldVz = _tmpVel.z;
    updateChassisInfo(this.physBody, worldVx, _tmpVel.y, worldVz);
    this.lastCommandedVx = worldVx;
    this.lastCommandedVz = worldVz;
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    this.speed = worldVx * sinY + worldVz * cosY;
    this.latVel = worldVx * cosY - worldVz * sinY;

    const q = this.physNode.rotationQuaternion;
    const buY = q ? 1 - 2 * (q.x * q.x + q.z * q.z) : 1;
    const horizSpd = Math.hypot(worldVx, worldVz);

    // Auto-right: upside down and slow for 3.2 s -> one-shot righting kick.
    if (buY < 0.35) {
      this.upsideDownTimer += safeDt;
      if (this.upsideDownTimer > 2.0 && horizSpd < 5.0 && this.rightingTimer <= 0) {
        this.rightingTimer = 0.6;
        this.upsideDownTimer = 0;
        // Pop up + a single decisive roll toward upright (axis = up_car x world_up).
        this.physBody.getLinearVelocityToRef(_tmpVel);
        _tmpVel.x *= 0.7;
        _tmpVel.z *= 0.7;
        _tmpVel.y = 2.2;
        this.physBody.setLinearVelocity(_tmpVel);
        if (q) {
          q.toRotationMatrix(CarMechanicsController._axesMatrix);
          const m = CarMechanicsController._axesMatrix;
          const upX = m.m[4], upZ = m.m[6];
          let axX = -upZ, axZ = upX;
          const axMag = Math.hypot(axX, axZ);
          if (axMag < 1e-3) {
            axX = m.m[8];
            axZ = m.m[10];
          } else {
            axX /= axMag;
            axZ /= axMag;
          }
          this.physBody.getAngularVelocityToRef(_tmpAngVel);
          _tmpAngVel.x = axX * 5.8;
          _tmpAngVel.y = 0;
          _tmpAngVel.z = axZ * 5.8;
          this.physBody.setAngularVelocity(_tmpAngVel);
        }
      }
    } else {
      this.upsideDownTimer = 0;
    }
    if (this.rightingTimer > 0) {
      this.rightingTimer = Math.max(0, this.rightingTimer - safeDt);
    }

    // Upright stabilization: once mostly upright and nearly stopped, kill the
    // residual tilt spin so the car settles on its floor instead of rocking
    // back over on slopes (same idea as the rival proxy's auto-stabilize).
    if (buY > 0.8 && this.dynamicTimer > 0.4 && horizSpd < 6.0) {
      this.physBody.getAngularVelocityToRef(_tmpAngVel);
      const dampUpright = Math.exp(-6.0 * safeDt);
      _tmpAngVel.x *= dampUpright;
      _tmpAngVel.z *= dampUpright;
      this.physBody.setAngularVelocity(_tmpAngVel);
    }
  }

  /** postPhysicsSync path while the chassis tumbles freely. */
  private postPhysicsSyncDynamic(dt: number, input: CarInputState, flags: CarControlFlags): CarTelemetry {
    const safeDt = Math.min(dt, 0.05);
    // Em modo dinâmico (capotamento/colisão) não há contato de pneu confiável: zera a telemetria
    // para o efeito de fumaça não continuar emitindo com valores antigos.
    this.tireFrontLatSlip = 0;
    this.tireRearLatSlip = 0;
    this.tireFrontLongSlip = 0;
    this.tireRearLongSlip = 0;
    this.tireFrontGripUse = 0;
    this.tireRearGripUse = 0;
    this.tireWheelspinRaw = 0;
    this.tireBrakeLock = 0;
    this.tireHandbrakeLock = 0;
    const q = this.physNode.rotationQuaternion ?? Quaternion.Identity();
    this.pos.x = this.physNode.position.x;
    this.pos.z = this.physNode.position.z;
    this.yaw = extractYawFromQuat(q);

    const buY = 1 - 2 * (q.x * q.x + q.z * q.z);
    const groundY = driveSurfaceHeightAtToRef(this.pos.x, this.pos.z, _tmpSurfSample).y;

    // Chassis-box center in world space (shape offset rotated by the quat).
    const c = this.chassisCenterLocalY;
    const offX = 2 * (q.x * q.y - q.w * q.z) * c;
    const offY = (1 - 2 * (q.x * q.x + q.z * q.z)) * c;
    const offZ = 2 * (q.y * q.z + q.w * q.x) * c;
    const centerX = this.pos.x + offX;
    const centerY = this.physNode.position.y + offY;
    const centerZ = this.pos.z + offZ;
    this.pos.x = centerX;
    this.pos.z = centerZ;

    // Box support height: vertical extent of the tilted box (axes' Y components).
    q.toRotationMatrix(CarMechanicsController._axesMatrix);
    const axes = CarMechanicsController._axesMatrix;
    const halfW = this.spec.physBoxSize[0] * 0.5;
    const halfH = this.spec.physBoxSize[1] * 0.5;
    const halfL = this.spec.physBoxSize[2] * 0.5;
    const supportY =
      Math.abs(axes.m[1]) * halfW +
      Math.abs(axes.m[5]) * halfH +
      Math.abs(axes.m[9]) * halfL;
    const centerAboveGround = centerY - groundY;
    const contactHeight = centerAboveGround - supportY;
    const nowAirborne = contactHeight > 0.25;

    this.physBody.getLinearVelocityToRef(_tmpVel);
    // Peso: o solver de contato não pode catapultar o carro para cima ao bater um canto no chão.
    const maxBounceVy = ROLLOVER_MAX_VY_POP * 0.85;
    if (_tmpVel.y > maxBounceVy) {
      _tmpVel.y = maxBounceVy;
      this.physBody.setLinearVelocity(_tmpVel);
    }
    const horizSpd = Math.hypot(_tmpVel.x, _tmpVel.z);

    // Full-pose readback for the render path (same contract the old Rapier
    // path used): root pivots around the real chassis center.
    this.externalFullQuat[0] = q.x;
    this.externalFullQuat[1] = q.y;
    this.externalFullQuat[2] = q.z;
    this.externalFullQuat[3] = q.w;
    this.externalUseFullQuat = true;
    this.externalBodyCenterLocalY = this.chassisCenterLocalY;
    this.heaveY = groundY;
    this.pos.y = groundY;
    this.externalBodyHeightAboveGround = centerY - groundY;
    this.externalBodyOffsetY = clamp(centerY - (groundY + this.chassisCenterLocalY), -0.45, 5.0);
    this.externalIsFlipped = buY < 0.35;
    this.externalCanRightCar = buY < 0.58;
    this.externalIsAirborne = nowAirborne;

    // Landing impact: was airborne, now near the floor with real downward speed.
    if (this.prevDynamicAirborne && !nowAirborne && this.prevDynamicVy < -2.2) {
      this.externalBodyImpactSpeed = Math.abs(this.prevDynamicVy);
      this.pendingImpactSpeed = Math.max(this.pendingImpactSpeed, this.externalBodyImpactSpeed);
      this.pendingCameraImpact = Math.max(
        this.pendingCameraImpact,
        clamp(this.externalBodyImpactSpeed / 13.5, 0.12, 0.85),
      );
      this.pendingCameraImpactSide = Math.sign(this.externalFullQuat[1]) || (Math.random() > 0.5 ? 1 : -1);
    }
    this.prevDynamicVy = _tmpVel.y;
    this.prevDynamicAirborne = nowAirborne;

    // Body scrape while sliding near the ground on a tilted face.
    if (contactHeight < 0.14 && buY < 0.82 && horizSpd > 0.9) {
      const tiltFactor = clamp((0.82 - buY) / 0.55, 0.25, 1.0);
      const spdFactor = clamp(horizSpd / 18.0, 0, 1.0);
      this.externalBodyScrape = clamp(spdFactor * tiltFactor, 0, 1);
      if (horizSpd > 0.5) {
        this.externalScrapeContact.x = centerX - (_tmpVel.x / horizSpd) * 1.4;
        this.externalScrapeContact.y = groundY + 0.05;
        this.externalScrapeContact.z = centerZ - (_tmpVel.z / horizSpd) * 1.4;
      }
      this.externalScrapeContact.vx = _tmpVel.x;
      this.externalScrapeContact.vz = _tmpVel.z;
    } else {
      this.externalBodyScrape = 0;
    }

    // Engine & wheel visuals idle while tumbling.
    this.rpm = damp(this.rpm, 840, 6.0, safeDt);
    this.externalIsBurnoutOrDonut = false;
    for (let i = 0; i < 4; i++) {
      this.wheelOmega[i] *= Math.exp(-6.0 * safeDt);
      this.suspOffsets[i] = 0;
    }
    if (this.rig.steerFL) this.rig.steerFL.rotation.y *= Math.exp(-8.0 * safeDt);
    if (this.rig.steerFR) this.rig.steerFR.rotation.y *= Math.exp(-8.0 * safeDt);

    // Recovery bookkeeping (mirrors the rival proxy timers).
    this.physBody.getAngularVelocityToRef(_tmpAngVel);
    const angMag = Math.hypot(_tmpAngVel.x, _tmpAngVel.y, _tmpAngVel.z);
    if (buY < 0.55) {
      this.flippedTimer += safeDt;
      this.settledTimer = 0;
      this.uprightStillTimer = 0;
    } else {
      this.flippedTimer = Math.max(0, this.flippedTimer - safeDt * 0.5);
      if (!nowAirborne && buY > 0.86 && angMag < 0.85) {
        this.settledTimer += safeDt;
      } else {
        this.settledTimer = 0;
      }
      // Forgiving fallback path: upright, calm and nearly stopped settles even
      // if the analytic ground and the heightfield disagree slightly.
      if (buY > 0.72 && angMag < 1.2 && horizSpd < 2.5) {
        this.uprightStillTimer += safeDt;
      } else {
        this.uprightStillTimer = 0;
      }
    }
    const shouldRecover =
      (this.dynamicTimer > 1.35 && this.settledTimer > 0.85) ||
      this.uprightStillTimer > 0.9 ||
      (this.flippedTimer > 3.6 && horizSpd < 4.5) ||
      this.dynamicTimer > 8.5;
    if (shouldRecover) {
      this.exitDynamicMode(true);
    }

    // Render the real 3D tumbling pose (the old early-return path skipped the
    // visual sync, freezing the car mesh in place while camera/shadow followed
    // the physics body).
    this.applyDynamicVisualPose(safeDt);

    this.chassisContactThisStep = false;
    if (this.pendingCarImpactSpeed > 0) {
      this.pendingImpactSpeed = Math.max(this.pendingImpactSpeed, this.pendingCarImpactSpeed);
      this.pendingCameraImpact = Math.max(this.pendingCameraImpact, this.pendingCarCameraImpact);
      this.pendingCarImpactSpeed = 0;
      this.pendingCarCameraImpact = 0;
    }

    const buf = this.telemetryBuf;
    buf.speedKmh = Math.round(Math.abs(this.speed) * 3.6);
    buf.rpm = Math.round(this.rpm);
    buf.gear = 0;
    buf.gearLabel = 'N';
    buf.steerDeg = 0;
    buf.pitchDeg = 0;
    buf.rollDeg = 0;
    buf.isBraking = false;
    buf.throttle = 0;
    buf.brake = input.brake;
    buf.posX = this.pos.x;
    buf.posZ = this.pos.z;
    buf.yawRad = this.yaw;
    buf.impactSpeed = this.pendingImpactSpeed;
    buf.impactLateralScrape = this.pendingImpactScrape;
    buf.isFlipped = this.externalIsFlipped;
    buf.canRightCar = this.externalCanRightCar;
    return buf;
  }

  /**
   * Dynamic (rollover/airborne) render sync: puts the player car root exactly on the
   * free Havok body pose, keeps the body shell neutral and lets the wheels spin down
   * by inertia. Without this the mesh froze at the pre-rollover pose while the camera
   * and contact shadow kept following the physics body.
   */
  private applyDynamicVisualPose(safeDt: number): void {
    const root = this.rig.root;
    const q = this.physNode.rotationQuaternion;
    if (!root.rotationQuaternion) {
      root.rotationQuaternion = Quaternion.Identity();
    }
    root.position.copyFrom(this.physNode.position);
    if (q) {
      root.rotationQuaternion.copyFrom(q);
    }

    if (this.rig.bodyShell) {
      const staticPitchRad = -0.008;
      const staticBodyLiftY = 0.011;
      this.rig.bodyShell.position.y = this.rig.baseHeights.bodyY + staticBodyLiftY;
      this.rig.bodyShell.rotation.x = staticPitchRad;
      this.rig.bodyShell.rotation.z = 0;
    }

    const bh = this.rig.baseHeights;
    if (this.rig.suspFL) {
      this.rig.suspFL.position.y = bh.suspFL;
      this.rig.suspFL.rotation.z = 0;
    }
    if (this.rig.suspFR) {
      this.rig.suspFR.position.y = bh.suspFR;
      this.rig.suspFR.rotation.z = 0;
    }
    if (this.rig.suspRL) {
      this.rig.suspRL.position.y = bh.suspRL;
      this.rig.suspRL.rotation.z = 0;
    }
    if (this.rig.suspRR) {
      this.rig.suspRR.position.y = bh.suspRR;
      this.rig.suspRR.rotation.z = 0;
    }
    if (this.rig.steerFL) {
      this.rig.steerFL.rotation.x = 0;
      this.rig.steerFL.rotation.z = 0;
    }
    if (this.rig.steerFR) {
      this.rig.steerFR.rotation.x = 0;
      this.rig.steerFR.rotation.z = 0;
    }

    // Wheels keep spinning by inertia while the car tumbles.
    const spinDecay = Math.exp(-1.8 * safeDt);
    for (let i = 0; i < 4; i++) {
      this.wheelVisualOmega[i] *= spinDecay;
    }
    this.wheelAngleFront += this.wheelVisualOmega[0] * safeDt;
    this.wheelAngleRear += this.wheelVisualOmega[2] * safeDt;
    if (this.rig.wheelFL) this.rig.wheelFL.rotation.x = this.wheelAngleFront;
    if (this.rig.wheelFR) this.rig.wheelFR.rotation.x = this.wheelAngleFront;
    if (this.rig.wheelRL) this.rig.wheelRL.rotation.x = this.wheelAngleRear;
    if (this.rig.wheelRR) this.rig.wheelRR.rotation.x = this.wheelAngleRear;
  }

  /** DEV/QA: força o início de um capotamento para validar o visual 3D. */
  public debugEnterRollover(rollRate = 5.5, pitchRate = 0.4, vyPop = 2.0): void {
    this.debugRollReason = 'debug';
    this.enterDynamicMode(rollRate, pitchRate, 0.3, vyPop);
  }

  public getBodyHeightAboveGround(): number {
    return this.externalBodyHeightAboveGround;
  }

  /** World Y of the chassis body origin (wheels bottom plane when upright). */
  public get chassisBaseY(): number {
    return this.physNode.position.y;
  }

  /** DEV/QA: simula uma batida de outro carro (para testar a resposta de contato sem depender da IA). */
  public debugSimulateCarHit(opts: {
    closing: number;
    side: 'left' | 'right' | 'rear' | 'front' | 'rear-left' | 'front-right';
    otherMass?: number;
    impulse?: number;
  }): void {
    const latX = Math.cos(this.yaw);
    const latZ = -Math.sin(this.yaw);
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const halfW = this.spec.physBoxSize[0] * 0.5;
    const halfL = this.spec.physBoxSize[2] * 0.5;
    let ox = 0;
    let oz = 0;
    let dirX = 0;
    let dirZ = 0;
    let nX = 0;
    let nZ = 0;
    switch (opts.side) {
      case 'left':
        ox = halfW;
        dirX = -latX;
        dirZ = -latZ;
        nX = -latX;
        nZ = -latZ;
        break;
      case 'right':
        ox = -halfW;
        dirX = latX;
        dirZ = latZ;
        nX = latX;
        nZ = latZ;
        break;
      case 'rear':
        oz = -halfL;
        dirX = fwdX;
        dirZ = fwdZ;
        nX = fwdX;
        nZ = fwdZ;
        break;
      case 'front':
        oz = halfL;
        dirX = -fwdX;
        dirZ = -fwdZ;
        nX = -fwdX;
        nZ = -fwdZ;
        break;
      case 'rear-left': {
        ox = halfW * 0.75;
        oz = -halfL * 0.9;
        // other car behind-left rams forward-right into my rear-left corner
        const inv = 1 / Math.hypot(0.55, 0.83);
        dirX = (fwdX * 0.83 - latX * 0.55) * inv;
        dirZ = (fwdZ * 0.83 - latZ * 0.55) * inv;
        nX = dirX;
        nZ = dirZ;
        break;
      }
      case 'front-right': {
        ox = -halfW * 0.75;
        oz = halfL * 0.9;
        // other car ahead-right cuts left/back into my front-right corner
        const inv = 1 / Math.hypot(0.55, 0.83);
        dirX = (-fwdX * 0.83 + latX * 0.55) * inv;
        dirZ = (-fwdZ * 0.83 + latZ * 0.55) * inv;
        nX = dirX;
        nZ = dirZ;
        break;
      }
    }
    const px = this.pos.x + latX * ox + fwdX * oz;
    const pz = this.pos.z + latZ * ox + fwdZ * oz;
    this.contactKickCooldown = 0;
    this.onChassisContact(
      {
        body: this.physBody,
        vx: this.lastCommandedVx + dirX * opts.closing,
        vz: this.lastCommandedVz + dirZ * opts.closing,
        vy: 0,
        mass: opts.otherMass ?? 1300,
      },
      px,
      this.pos.y + 0.5,
      pz,
      opts.impulse ?? 60,
      nX,
      nZ,
    );
  }

  /** DEV/QA: estado do modo dinâmico para validar peso/auto-desvirar nos testes. */
  public debugGetDynamicState(): {
    dynamic: boolean;
    upY: number;
    flipped: boolean;
    y: number;
    vy: number;
    angSpeed: number;
    x: number;
    z: number;
    speed: number;
    latVel: number;
    yaw: number;
    yawRate: number;
    lastRollReason: string;
    lastImpact: string;
    lastContact: string;
  } {
    const q = this.physNode.rotationQuaternion;
    const upY = q ? 1 - 2 * (q.x * q.x + q.z * q.z) : 1;
    this.physBody.getLinearVelocityToRef(_tmpVel);
    this.physBody.getAngularVelocityToRef(_tmpAngVel);
    return {
      dynamic: this.chassisDynamic,
      upY,
      flipped: this.externalIsFlipped,
      y: this.physNode.position.y,
      vy: _tmpVel.y,
      angSpeed: Math.hypot(_tmpAngVel.x, _tmpAngVel.y, _tmpAngVel.z),
      x: this.physNode.position.x,
      z: this.physNode.position.z,
      speed: this.speed,
      latVel: this.latVel,
      yaw: this.yaw,
      yawRate: this.yawRate,
      lastRollReason: this.debugRollReason,
      lastImpact: this.debugLastImpact,
      lastContact: this.debugLastContact,
    };
  }

  /** DEV/QA: define a velocidade longitudinal atual (para testar a ponte em alta velocidade). */
  public debugSetSpeed(targetSpeed: number): void {
    this.speed = targetSpeed;
    this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    this.physBody.getLinearVelocityToRef(_tmpVel);
    _tmpLinVel.set(
      sinY * this.speed + cosY * this.latVel,
      _tmpVel.y,
      cosY * this.speed - sinY * this.latVel,
    );
    this.physBody.setLinearVelocity(_tmpLinVel);
  }

  /** DEV/QA: teleporta o chassi alguns metros abaixo da pista para testar o auto-retorno. */
  public debugDropBelowTrack(drop = 6): void {
    const body = this.physBody;
    this.physNode.position.y -= drop;
    if (this.chassisDynamic) {
      body.disablePreStep = false;
      this.needsPreStepSync = true;
    } else {
      body.disablePreStep = false;
      this.needsPreStepSync = true;
    }
  }

  public get surfaceCurb(): number {
    return this.curbBlend;
  }

  /** Visual chassis lean (rad) applied to BodyShell this frame: +pitch = nose down, +roll = top toward right. */
  public get visualPitchRad(): number {
    return this.pitchRad;
  }

  public get visualRollRad(): number {
    return this.rollRad;
  }

  /** Absolute world ground height sampled under each tire patch [FL, FR, RL, RR] this frame. */
  public getWheelGroundHeights(): [number, number, number, number] {
    const cg = this.cachedCornerGround;
    return [cg.gFL, cg.gFR, cg.gRL, cg.gRR];
  }

  public get surfaceOffRoad(): number {
    return this.offRoadBlend;
  }

  public get wallScrape(): number {
    return this.wallScrapeIntensity;
  }

  public get smoothedLongAccel(): number {
    return this.smoothLongAccel;
  }

  public setHandlingTuning(next: Partial<CarHandlingTuning>) {
    this.handlingTuning = normalizeHandlingTuning({ ...this.handlingTuning, ...next });
  }

  public getHandlingTuning(): CarHandlingTuning {
    return { ...this.handlingTuning };
  }

  public setEngineNativeParams(next: Partial<EngineNativeParams>) {
    this.nativePhysicsParams = normalizeEngineNativeParams({
      ...this.nativePhysicsParams,
      ...next,
    });
  }

  public getEngineNativeParams(): EngineNativeParams {
    return { ...this.nativePhysicsParams };
  }

  private sampleCornerGrounds(px: number, pz: number, sinY: number, cosY: number) {
    const frontHalfTrack = this.spec.frontHalfTrack;
    const rearHalfTrack = this.spec.rearHalfTrack;
    const effectiveTrackWidth = frontHalfTrack + rearHalfTrack;
    const wheelbase = this.spec.wheelbase;

    const sampleTirePatchInto = (
      lx: number,
      lz: number,
      halfTireW: number,
      out: DriveSurfaceSample,
    ): DriveSurfaceSample => {
      const sign = lx >= 0 ? 1 : -1;
      let bestY = -Infinity;
      let maxCurb = 0;

      for (let i = 0; i < 3; i++) {
        const latOff = i === 0 ? 0 : i === 1 ? sign * halfTireW * 0.78 : -sign * halfTireW * 0.65;
        const clx = lx + latOff;
        const wx = px + clx * cosY + lz * sinY;
        const wz = pz - clx * sinY + lz * cosY;
        driveSurfaceHeightAtToRef(wx, wz, _tmpSurfSample);
        if (_tmpSurfSample.y > bestY) bestY = _tmpSurfSample.y;
        if (_tmpSurfSample.curbFactor > maxCurb) maxCurb = _tmpSurfSample.curbFactor;
      }
      const edgeLx = lx + sign * halfTireW * 0.35;
      for (let i = 0; i < 2; i++) {
        const clz = lz + (i === 0 ? 0.15 : -0.15);
        const wx = px + edgeLx * cosY + clz * sinY;
        const wz = pz - edgeLx * sinY + clz * cosY;
        driveSurfaceHeightAtToRef(wx, wz, _tmpSurfSample);
        const arcDropY = _tmpSurfSample.y - 0.032;
        if (arcDropY > bestY) bestY = arcDropY;
        if (_tmpSurfSample.curbFactor > maxCurb) maxCurb = _tmpSurfSample.curbFactor;
      }
      out.y = bestY;
      out.curbFactor = maxCurb;
      return out;
    };

    const sFL = sampleTirePatchInto(frontHalfTrack, this.spec.frontTireZ, this.spec.frontHalfTireW, _sFL);
    const sFR = sampleTirePatchInto(-frontHalfTrack, this.spec.frontTireZ, this.spec.frontHalfTireW, _sFR);
    const sRL = sampleTirePatchInto(rearHalfTrack, this.spec.rearTireZ, this.spec.rearHalfTireW, _sRL);
    const sRR = sampleTirePatchInto(-rearHalfTrack, this.spec.rearTireZ, this.spec.rearHalfTireW, _sRR);

    const gFL = sFL.y;
    const gFR = sFR.y;
    const gRL = sRL.y;
    const gRR = sRR.y;
    const gFront = (gFL + gFR) * 0.5;
    const gRear = (gRL + gRR) * 0.5;
    const gLeft = (gFL + gRL) * 0.5;
    const gRight = (gFR + gRR) * 0.5;

    this.cachedCornerGround.gFL = gFL;
    this.cachedCornerGround.gFR = gFR;
    this.cachedCornerGround.gRL = gRL;
    this.cachedCornerGround.gRR = gRR;
    this.cachedCornerGround.cFL = sFL.curbFactor;
    this.cachedCornerGround.cFR = sFR.curbFactor;
    this.cachedCornerGround.cRL = sRL.curbFactor;
    this.cachedCornerGround.cRR = sRR.curbFactor;
    this.cachedCornerGround.avgGroundY = (gFL + gFR + gRL + gRR) * 0.25;
    this.cachedCornerGround.slopePitch = -Math.atan2(gFront - gRear, wheelbase);
    this.cachedCornerGround.slopeRoll = Math.atan2(gLeft - gRight, effectiveTrackWidth);
    this.hasSampledCornersThisStep = true;
  }

  /**
   * Called BEFORE scene.render() steps Havok physics.
   * Reads post-collision Havok state from last step, solves ArcadeRaycastVehicle 4-wheel
   * suspension/anti-roll/skid dynamics, and feeds linear & angular velocity into Havok.
   */
  public prePhysicsStep(dt: number, input: CarInputState, flags: CarControlFlags) {
    if (this.chassisDynamic) {
      // Chassis tumbling freely under Havok: planar solver idles this step.
      this.stepDynamicPre(dt);
      return;
    }
    const safeDt = Math.min(dt, 0.05);
    this.elapsed += safeDt;
    if (this.impactCooldown > 0) this.impactCooldown = Math.max(0, this.impactCooldown - safeDt);
    if (this.sparkCooldown > 0) this.sparkCooldown = Math.max(0, this.sparkCooldown - safeDt);
    if (this.wallGrazeCooldown > 0) this.wallGrazeCooldown = Math.max(0, this.wallGrazeCooldown - safeDt);
    if (this.contactKickCooldown > 0) {
      this.contactKickCooldown = Math.max(0, this.contactKickCooldown - safeDt);
    }
    if (this.dynamicReentryCooldown > 0) {
      this.dynamicReentryCooldown = Math.max(0, this.dynamicReentryCooldown - safeDt);
    }
    if (this.wallScrapeIntensity > 0) {
      this.wallScrapeIntensity = Math.max(0, this.wallScrapeIntensity - safeDt * 7.5);
    }
    if (this.autoShiftCooldown > 0) this.autoShiftCooldown = Math.max(0, this.autoShiftCooldown - safeDt);

    if (this.needsPreStepSync) {
      this.needsPreStepSync = false;
    } else {
      this.physBody.disablePreStep = true;
    }

    // Read Havok post-collision position, orientation, and linear velocity
    this.pos.x = this.physNode.position.x;
    this.pos.z = this.physNode.position.z;
    if (this.physNode.rotationQuaternion) {
      this.yaw = extractYawFromQuat(this.physNode.rotationQuaternion);
    }

    this.physBody.getLinearVelocityToRef(_tmpVel);
    const hadChassisContact = this.chassisContactThisStep;
    this.chassisContactThisStep = false;
    this.pendingImpactSpeed = 0;
    this.pendingImpactScrape = 0;
    this.pendingCameraImpact = 0;
    this.pendingCameraImpactSide = 0;
    this.pendingSpark.active = false;
    this.externalBodyImpactSpeed = 0;
    this.externalBodyScrape = 0;
    this.externalIsAirborne = false;
    this.externalCanRightCar = false;
    this.externalTireHeatRear = 0;
    this.externalTireHeatFront = 0;
    this.externalCurbRumble = 0;
    // Car-to-car contact response is resolved in onChassisContact (speed/mass/geometry-aware);
    // merge its feedback here, after the per-frame resets above.
    if (this.pendingCarImpactSpeed > 0) {
      this.pendingImpactSpeed = Math.max(this.pendingImpactSpeed, this.pendingCarImpactSpeed);
      this.pendingCameraImpact = Math.max(this.pendingCameraImpact, this.pendingCarCameraImpact);
      this.pendingCameraImpactSide = this.pendingCarImpactSide || this.pendingCameraImpactSide;
      this.pendingCarImpactSpeed = 0;
      this.pendingCarCameraImpact = 0;
      this.pendingCarImpactSide = 0;
    }
    if (hadChassisContact && this.pendingCarSpark) {
      this.pendingSpark.active = true;
      this.pendingSpark.worldX = this.pendingCarSparkX;
      this.pendingSpark.worldY = this.pendingCarSparkY;
      this.pendingSpark.worldZ = this.pendingCarSparkZ;
      this.pendingSpark.normalX = this.pendingCarSparkNx;
      this.pendingSpark.normalZ = this.pendingCarSparkNz;
      this.pendingSpark.carVx = this.lastCommandedVx;
      this.pendingSpark.carVz = this.lastCommandedVz;
      this.pendingSpark.deltaV = this.pendingCarSparkDv;
      this.pendingSpark.scrapeFactor = clamp(this.pendingCarSparkDv / 10, 0.35, 1);
    }
    this.pendingCarSpark = false;
    const roadDist = distToRoadXZ(this.pos.x, this.pos.z);
    let wallGrazeNormalX = 0;
    let wallGrazeNormalZ = 0;
    let hadExternalVelocityEvent = false;
    // Havok also changes our velocity when we touch another car. That velocity change is
    // handled by the arcade bump in onChassisContact — never treat it as a wall/barrier hit.
    if (this.hasPrevCommand && !hadChassisContact) {
      const preVx = this.lastCommandedVx;
      const preVz = this.lastCommandedVz;
      const preVelMag = Math.hypot(preVx, preVz);
      const dvx = _tmpVel.x - preVx;
      const dvz = _tmpVel.z - preVz;
      const deltaV = Math.hypot(dvx, dvz);
      const nearBarrier = roadDist >= 6.8;
      const minReprojDeltaV = this.wallGrazeCooldown > 0 ? 0.45 : 1.15;
      if (deltaV > minReprojDeltaV && preVelMag > 1.5) {
        this.debugLastImpact = `wall? dV=${deltaV.toFixed(1)} pre=(${preVx.toFixed(1)},${preVz.toFixed(1)}) post=(${_tmpVel.x.toFixed(1)},${_tmpVel.z.toFixed(1)}) pos=(${this.pos.x.toFixed(1)},${this.pos.z.toFixed(1)}) road=${roadDist.toFixed(1)} nearB=${nearBarrier} y=${this.physNode.position.y.toFixed(2)}`;
      }

      let resolvedWallNx = 0;
      let resolvedWallNz = 0;
      let grazingAngleDeg = 90;

      if (deltaV > minReprojDeltaV && preVelMag > 1.5) {
        const impNx = dvx / deltaV;
        const impNz = dvz / deltaV;
        const vDotImpN = (preVx * impNx + preVz * impNz) / preVelMag;
        const angleToNormalDeg = Math.acos(clamp(Math.abs(vDotImpN), 0, 1)) * RAD2DEG;
        grazingAngleDeg = 90 - angleToNormalDeg;
        resolvedWallNx = impNx;
        resolvedWallNz = impNz;

        // Guard against curved segmented barrier seams falsely reporting a frontal impulse on shallow wall slides
        if (nearBarrier) {
          this.trackWpHint = findNearestWaypointIdx(this.pos.x, this.pos.z, this.trackWpHint);
          const wp = TRACK_WAYPOINTS[this.trackWpHint];
          const trackLat = (this.pos.x - wp.x) * wp.rightX + (this.pos.z - wp.z) * wp.rightZ;
          const inPitYard =
            Math.abs(this.pos.x) < 35 && this.pos.z > -62 && this.pos.z < 68 && Math.abs(trackLat) > 10.5;
          if (!inPitYard && Math.abs(trackLat) >= 7.55) {
            const barNx = -Math.sign(trackLat) * wp.rightX;
            const barNz = -Math.sign(trackLat) * wp.rightZ;
            const impIntoTrack = dvx * barNx + dvz * barNz;
            const vDotBarN = (preVx * barNx + preVz * barNz) / preVelMag;
            if (impIntoTrack >= -0.15 * deltaV && vDotBarN <= 0.35) {
              const barGrazingDeg = 90 - Math.acos(clamp(Math.abs(vDotBarN), 0, 1)) * RAD2DEG;
              if (barGrazingDeg < 34 && barGrazingDeg < grazingAngleDeg) {
                resolvedWallNx = barNx;
                resolvedWallNz = barNz;
                grazingAngleDeg = barGrazingDeg;
              }
            }
          }
        }
      }

      if (deltaV > 1.15) {
        const sinPre = Math.sin(this.yaw);
        const cosPre = Math.cos(this.yaw);
        const dvLocalX = dvx * cosPre - dvz * sinPre;
        const dvLocalZ = dvx * sinPre + dvz * cosPre;
        const longImpulseRatio = Math.abs(dvLocalZ) / deltaV;
        const latImpulseRatio = Math.abs(dvLocalX) / deltaV;
        const preSpeed = preVx * sinPre + preVz * cosPre;
        const lateralContact = (longImpulseRatio < 0.84 && latImpulseRatio > 0.30) || grazingAngleDeg < 34;
        const slideFactor = clamp((Math.abs(preSpeed) - 1.5) / 14.0, 0, 1);

        if (this.sparkCooldown <= 0 && (nearBarrier || lateralContact || deltaV > 2.0)) {
          const halfW = this.spec.physBoxSize[0] * 0.5;
          const halfL = this.spec.physBoxSize[2] * 0.5;
          const wallSideLocal =
            nearBarrier && (resolvedWallNx !== 0 || resolvedWallNz !== 0)
              ? -(resolvedWallNx * cosPre - resolvedWallNz * sinPre)
              : 0;
          const localX =
            Math.abs(dvLocalX) > 0.25
              ? -Math.sign(dvLocalX) * halfW
              : Math.abs(wallSideLocal) > 0.15
                ? Math.sign(wallSideLocal) * halfW
                : (Math.random() - 0.5) * halfW * 1.1;
          const localZ =
            Math.abs(dvLocalX) > 0.25 || Math.abs(wallSideLocal) > 0.15
              ? dvLocalZ < -0.35
                ? halfL * 0.62
                : dvLocalZ > 0.35
                  ? -halfL * 0.58
                  : (Math.random() - 0.5) * halfL * 0.85
              : dvLocalZ < 0
                ? halfL * 0.92
                : -halfL * 0.92;

          this.pendingSpark.active = true;
          this.pendingSpark.worldX = this.pos.x + localX * cosPre + localZ * sinPre;
          this.pendingSpark.worldY = this.pos.y + 0.36 + Math.random() * 0.24;
          this.pendingSpark.worldZ = this.pos.z - localX * sinPre + localZ * cosPre;
          this.pendingSpark.normalX = resolvedWallNx || dvx / deltaV;
          this.pendingSpark.normalZ = resolvedWallNz || dvz / deltaV;
          this.pendingSpark.carVx = preVx;
          this.pendingSpark.carVz = preVz;
          this.pendingSpark.deltaV = deltaV;
          this.pendingSpark.scrapeFactor =
            nearBarrier || lateralContact
              ? clamp(Math.max(latImpulseRatio, grazingAngleDeg < 34 ? 0.65 : 0.35) * (0.4 + 0.6 * slideFactor), 0.2, 1.0)
              : 0.25;
          this.sparkCooldown = 0.028;
        }

        if (deltaV > 1.15 && this.impactCooldown <= 0) {
          this.pendingImpactSpeed = deltaV;
          const strictLateral = (longImpulseRatio < 0.78 && latImpulseRatio > 0.40) || grazingAngleDeg < 34;
          this.pendingImpactScrape =
            (nearBarrier || strictLateral) && slideFactor > 0.05
              ? clamp(Math.max(latImpulseRatio, grazingAngleDeg < 34 ? 0.60 : 0.45) * (0.45 + 0.55 * slideFactor), 0.15, 1.0)
              : 0;
          this.impactCooldown = 0.15;
        }
      }

      if (nearBarrier && deltaV > 0.35 && preVelMag > 1.5) {
        const scrapeTarget = clamp(
          (preVelMag / 24.0) * (0.45 + 0.55 * clamp(deltaV / 5.0, 0.25, 1.0)),
          0.16,
          1.0,
        );
        this.wallScrapeIntensity = Math.max(this.wallScrapeIntensity, scrapeTarget);
      }

      if (deltaV > minReprojDeltaV) {
        const sinPre = Math.sin(this.yaw);
        const cosPre = Math.cos(this.yaw);
        const preSpeed = preVx * sinPre + preVz * cosPre;
        const postLongSpeed = _tmpVel.x * sinPre + _tmpVel.z * cosPre;
        const postLatVel = _tmpVel.x * cosPre - _tmpVel.z * sinPre;

        const maxAllowedPostSpeed = Math.max(
          78.0,
          this.spec.gearMaxSpeeds[this.spec.gearMaxSpeeds.length - 1] * 1.2,
        );

        if (grazingAngleDeg < 34 && Math.abs(preSpeed) > 2.0 && preVelMag > 1.5) {
          // Shallow (<34 deg) lateral barrier graze: project tangential velocity, preserve 88% on entry,
          // apply light sliding friction on sustained contact, apply 0.45 m/s lateral separation away from guardrail
          const scrapeStrength = clamp(
            (preVelMag / 24.0) * (0.5 + 0.5 * clamp(deltaV / 4.5, 0.25, 1.0)),
            0.22,
            1.0,
          );
          this.wallScrapeIntensity = Math.max(this.wallScrapeIntensity, scrapeStrength);

          const vDotWallN = preVx * resolvedWallNx + preVz * resolvedWallNz;
          const vTangX = preVx - vDotWallN * resolvedWallNx;
          const vTangZ = preVz - vDotWallN * resolvedWallNz;
          const tangLongSpeed = vTangX * sinPre + vTangZ * cosPre;
          const tangMag = Math.hypot(vTangX, vTangZ);
          const baseTangSpeed = Math.max(Math.abs(tangLongSpeed), tangMag * 0.90);

          const isInitialGraze = this.wallGrazeCooldown <= 0;
          const sideSign =
            Math.sign(resolvedWallNx * cosPre - resolvedWallNz * sinPre) ||
            Math.sign(dvx * cosPre - dvz * sinPre);

          if (isInitialGraze) {
            const preservedSpeed =
              Math.sign(preSpeed) * Math.max(Math.abs(postLongSpeed), baseTangSpeed * 0.88);
            this.speed = clamp(preservedSpeed, -15, maxAllowedPostSpeed);
            this.wallGrazeCooldown = 0.24;

            const camStrength =
              clamp((deltaV - 0.6) / 14.0, 0.22, 0.68) * clamp(preVelMag / 22.0, 0.35, 1.0);
            this.pendingCameraImpact = Math.max(this.pendingCameraImpact, camStrength);
            this.pendingCameraImpactSide = sideSign;
            this.impactRollJolt = clamp(
              this.impactRollJolt - sideSign * camStrength * 0.024,
              -0.045,
              0.045,
            );
            this.impactPitchJolt = clamp(
              this.impactPitchJolt + Math.sign(preSpeed || 1) * camStrength * 0.015,
              -0.048,
              0.048,
            );
          } else {
            const slideFriction = Math.exp(-0.95 * safeDt);
            const slideSpeed =
              Math.sign(preSpeed) * Math.max(Math.abs(postLongSpeed), baseTangSpeed * slideFriction);
            this.speed = clamp(slideSpeed, -15, maxAllowedPostSpeed);
            this.wallGrazeCooldown = 0.16;

            const scrapeTremor = 0.10 * clamp(preVelMag / 28.0, 0.25, 0.80);
            this.pendingCameraImpact = Math.max(this.pendingCameraImpact, scrapeTremor);
            this.pendingCameraImpactSide = sideSign || this.pendingCameraImpactSide;
          }

          wallGrazeNormalX = resolvedWallNx;
          wallGrazeNormalZ = resolvedWallNz;
          hadExternalVelocityEvent = true;
          this.latVel = clamp(postLatVel * 0.16 + sideSign * 0.45, -3.2, 3.2);
          this.yawRate *= 0.22;
          const yawKick = wrapAngle(this.yaw - this.lastCommandedYaw);
          if (Math.abs(yawKick) > 0.065) {
            this.yaw = wrapAngle(this.lastCommandedYaw + Math.sign(yawKick) * 0.065);
            this.physBody.disablePreStep = false;
            this.needsPreStepSync = true;
            if (this.physNode.rotationQuaternion) {
              Quaternion.RotationYawPitchRollToRef(this.yaw, 0, 0, this.physNode.rotationQuaternion);
            }
          }
        } else if (deltaV > 1.15) {
          this.speed = clamp(postLongSpeed, -15, maxAllowedPostSpeed);
          this.latVel = clamp(postLatVel, -24, 24);
          hadExternalVelocityEvent = true;
          if (deltaV > 2.2) {
            const heavyStrength = clamp((deltaV - 1.5) / 16.0, 0.28, 1.0);
            this.pendingCameraImpact = Math.max(this.pendingCameraImpact, heavyStrength);
            this.pendingCameraImpactSide = Math.sign(dvx * cosPre - dvz * sinPre);
            // Oblique wall slam at high closing speed: the car can tumble.
            // (Escala de dificuldade: fechamento e componente lateral 1,5x maiores.)
            if (
              deltaV > 5.5 * ROLLOVER_TRIGGER_SCALE &&
              Math.abs(postLatVel) > 3.0 * ROLLOVER_TRIGGER_SCALE &&
              this.dynamicReentryCooldown <= 0
            ) {
              const tripDir = -Math.sign(postLatVel);
              this.debugRollReason = `wallslam deltaV=${deltaV.toFixed(1)} latV=${postLatVel.toFixed(1)}`;
              this.enterDynamicMode(
                tripDir * clamp(Math.abs(postLatVel) * 0.42, 0, 4.6) * ROLLOVER_KICK_SCALE,
                Math.sign(postLongSpeed) *
                  clamp(Math.abs(postLongSpeed) * 0.10, 0, 2.2) *
                  ROLLOVER_KICK_SCALE,
                tripDir * 0.6 * ROLLOVER_KICK_SCALE,
                clamp((deltaV - 4.0) * 0.30, 0.2, 3.2) * ROLLOVER_POP_SCALE,
                preVx * 0.94,
                preVz * 0.94,
              );
              return;
            }
          }
        }
      }
    }

    // Hard map perimeter containment
    const minX = MAP_BOUNDS.minX + 12;
    const maxX = MAP_BOUNDS.maxX - 12;
    const minZ = MAP_BOUNDS.minZ + 12;
    const maxZ = MAP_BOUNDS.maxZ - 12;
    if (this.pos.x < minX || this.pos.x > maxX || this.pos.z < minZ || this.pos.z > maxZ) {
      this.physBody.disablePreStep = false;
      this.needsPreStepSync = true;
      this.pos.x = clamp(this.pos.x, minX, maxX);
      this.pos.z = clamp(this.pos.z, minZ, maxZ);
      this.physNode.position.x = this.pos.x;
      this.physNode.position.z = this.pos.z;
      this.speed *= 0.6;
      this.latVel *= 0.4;
      hadExternalVelocityEvent = true;
    }

    // Keep the arcade solver synchronized with Havok impact/wall-graze/containment changes.
    this.arcadeVehicle.syncExternalVelocities(this.speed, this.latVel, this.yawRate);

    const absSpeed = Math.abs(this.speed);
    const isSport = flags.driveMode === 'sport';
    const isDrift = flags.driveMode === 'drift';
    const isManual = flags.transmissionMode === 'manual';
    const tune = this.handlingTuning;

    // Surface detection: crisp asphalt vs curbs ("zebras") vs Horizon off-road grass/verge
    // Zebra agora tem 1,296 m de largura (borda externa em 8,55 m): faixa de rumble acompanha.
    this.curbBlend = clamp(1.0 - Math.abs(roadDist - 7.9) / 0.65, 0, 1);
    this.offRoadBlend = clamp((roadDist - 8.55) / 2.1, 0, 1);
    const offRoadRetention = clamp(this.spec.offRoadRetention, 0, 0.9);
    const offRoadPenaltyFactor = 1.0 - offRoadRetention;
    const offRoadPenalty =
      (this.offRoadBlend * 0.18 * offRoadPenaltyFactor +
        this.curbBlend * 0.02 * offRoadPenaltyFactor) /
      Math.max(0.45, tune.offRoadGripScale);
    const minSurfaceGrip = 0.82 + 0.14 * offRoadRetention;
    const surfaceGrip = clamp(1.0 - offRoadPenalty, minSurfaceGrip, 1.0);

    // 1. Progressive Non-Linear Steering + Speed-Sensitive Authority & Caster Auto-Align
    const rawSteer = input.steerInput;
    const absRawSteer = Math.abs(rawSteer);
    const linWeight = clamp(tune.steerLinearity, 0.1, 1.0);
    const shapedSteer =
      Math.sign(rawSteer) * (linWeight * absRawSteer + (1 - linWeight) * absRawSteer * absRawSteer);
    const playerTurnScale = this.isNpcController ? 1.0 : 0.72;
    const maxSteerDeg = clamp(
      (isDrift ? 55.4 : this.spec.maxSteerDeg) * tune.steerAngleScale * playerTurnScale,
      16,
      72,
    );
    const maxSteerRad = maxSteerDeg * DEG2RAD;
    const rawBaseSteerSpeedFactor =
      (isDrift ? 0.80 : isSport ? 0.60 : 0.55) +
      (isDrift ? 0.20 : isSport ? 0.40 : 0.45) *
        Math.exp(-absSpeed / (isDrift ? 40.0 : isSport ? 35.5 : 32.0));
    const baseSteerSpeedFactor = clamp(
      1.0 - (1.0 - rawBaseSteerSpeedFactor) / Math.max(0.4, tune.highSpeedSteerAuthority * playerTurnScale),
      0.16,
      1.0,
    );
    const trailBrakeLevel = clamp(Math.max(input.brake, this.smoothBrake), 0, 1);
    const brakeTurnAuthority =
      trailBrakeLevel > 0.08 && this.speed > 2.0
        ? (0.68 + 0.16 * smoothstep(0.08, 0.65, trailBrakeLevel)) *
          Math.min(1.15, tune.trailBrakeTurnIn)
        : 0;
    const steerSpeedFactor = Math.max(baseSteerSpeedFactor, brakeTurnAuthority);
    const currentSlipAngle = absSpeed > 1.8 ? Math.atan2(-this.latVel, absSpeed) : 0;
    const absSlip = Math.abs(currentSlipAngle);
    const slipAssistBlend = smoothstep(0.025, 0.11, absSlip);
    const steerInputPresence = smoothstep(0.03, 0.18, absRawSteer);
    const opposingSteer =
      absSlip > 0.01 &&
      absRawSteer > 0.01 &&
      Math.sign(rawSteer) !== Math.sign(currentSlipAngle)
        ? 1
        : 0;
    const counterBlend = opposingSteer * steerInputPresence * slipAssistBlend;
    const handsOffBlend =
      (1 - smoothstep(0.02, 0.13, absRawSteer)) * smoothstep(0.04, 0.14, absSlip);

    const assistGain = clamp(tune.counterSteerAssist, 0, 1.5);
    const targetCounterSteer = clamp(
      (-currentSlipAngle * 0.82) / Math.max(0.15, maxSteerRad),
      -1,
      1,
    );
    const counterSpeedFloor = isDrift ? 0.96 : 0.88;
    const effectiveSteerSpeedFactor =
      steerSpeedFactor +
      (Math.max(steerSpeedFactor, counterSpeedFloor) - steerSpeedFactor) *
        counterBlend *
        Math.min(1.0, assistGain);
    const driverTargetSteer = shapedSteer * effectiveSteerSpeedFactor;
    const autoCounterSteer =
      targetCounterSteer * (isDrift ? 0.82 : isSport ? 0.74 : 0.66) * clamp(assistGain, 0, 1.35);
    const targetSteer =
      driverTargetSteer +
      (autoCounterSteer - driverTargetSteer) * handsOffBlend * Math.min(1.0, assistGain);

    const speedNorm = clamp(absSpeed / 52.0, 0, 1);
    const turnInLambda = (17.4 - speedNorm * 4.0) * this.spec.steerRespBoost;
    const centerReturnBlend = 1 - smoothstep(0.02, 0.14, absRawSteer);
    const baseDriverLambda = isDrift
      ? Math.max(12.0, turnInLambda + 1.0)
      : turnInLambda;
    const activeSteerLambda =
      baseDriverLambda + (15.5 - baseDriverLambda) * centerReturnBlend;
    const handsOffLambda = isDrift ? 14.5 : 16.5;
    const steerLambda =
      (activeSteerLambda +
        (handsOffLambda - activeSteerLambda) * handsOffBlend +
        (19.0 - activeSteerLambda) * counterBlend * (1 - handsOffBlend)) *
      tune.steerSpeedScale;
    this.steer = damp(this.steer, targetSteer, steerLambda, safeDt);

    // Visual front wheels show driver steering + smooth caster alignment during drifts
    const casterRatio = clamp(-currentSlipAngle / (32 * DEG2RAD), -0.65, 0.65);
    const visualCasterWeight =
      (1 - smoothstep(0.03, 0.20, absRawSteer)) * (1 - handsOffBlend);
    const targetVisualSteer = clamp(
      this.steer + casterRatio * 0.52 * visualCasterWeight,
      -1,
      1,
    );
    this.visualSteer = damp(this.visualSteer, targetVisualSteer, 14.5 * tune.steerSpeedScale, safeDt);

    // 2. 6-Speed Gearbox (Auto OR Pushbutton Manual) + Progressive ABS Braking
    if (input.throttle > 0.02 && input.brake <= 0.02) {
      this.smoothBrake = 0;
    } else {
      const brakeBuildRate =
        (input.brake > this.smoothBrake ? 14.5 : 19.0) * clamp(tune.brakeForceScale, 0.7, 1.5);
      this.smoothBrake = damp(this.smoothBrake, input.brake, brakeBuildRate, safeDt);
    }
    const absMod = 0.965 + 0.035 * Math.exp(-absSpeed / 28.0);
    const peakBrakeDecel =
      (isSport ? 16.8 : isDrift ? 13.5 : 15.5) * absMod * surfaceGrip * tune.brakeForceScale;

    const draftFactor = clamp(input.slipstreamDraft ?? 0, 0, 1.65);
    const slipstreamSpeedMult = 1.0 + draftFactor * 0.06;
    const driveThrottle = input.throttle;

    const maxReverseSpeed = 13.5 * clamp(tune.topSpeedScale, 0.8, 1.25);
    const torqueMult = (isSport ? 1.15 : isDrift ? 1.12 : 1.0) * tune.engineTorqueScale;
    const topSpeedScale = tune.topSpeedScale;
    const gearMaxSpeeds = this.spec.gearMaxSpeeds;
    const gearTorque = this.spec.gearTorque;
    const numGears = gearMaxSpeeds.length;
    const topGearIdx = numGears - 1;
    const maxCarSpeed =
      (isSport ? gearMaxSpeeds[topGearIdx] * 1.05 : gearMaxSpeeds[topGearIdx]) *
      topSpeedScale *
      slipstreamSpeedMult;
    let engineAccel = 0;
    let brakeDecel = 0;
    const kickdown = driveThrottle > 0.85 ? 1.0 : 0.0;

    const evalV8TorqueCurve = (rawRatio: number): number => {
      const r = clamp(rawRatio, 0.15, 1.0);
      if (this.spec.torqueProfile === 'buggy_offroad') {
        if (r < 0.42) {
          const t = (r - 0.15) / 0.27;
          return 0.96 + 0.22 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.74) {
          return 1.18 - 0.06 * ((r - 0.42) / 0.32);
        }
        const t = (r - 0.74) / 0.26;
        return 1.12 - 0.20 * (t * t);
      }
      if (this.spec.torqueProfile === 'rally_turbo') {
        if (r < 0.38) {
          const t = (r - 0.15) / 0.23;
          return 0.82 + 0.22 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.84) {
          const mid = 1.0 - Math.abs((r - 0.68) / 0.16);
          return 1.06 + 0.09 * Math.max(0, mid);
        }
        const t = (r - 0.84) / 0.16;
        return 1.06 - 0.13 * (t * t);
      }
      if (this.spec.torqueProfile === 'flat6_sport') {
        if (r < 0.50) {
          const t = (r - 0.15) / 0.35;
          return 0.76 + 0.34 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.88) {
          const mid = 1.0 - Math.abs((r - 0.72) / 0.18);
          return 1.10 + 0.08 * Math.max(0, mid);
        }
        const t = (r - 0.88) / 0.12;
        return 1.10 - 0.10 * (t * t);
      }
      if (this.spec.torqueProfile === 'flat4_classic') {
        // Flat-4 a ar: torque cheio já em giro baixo e queda suave perto do limitador.
        if (r < 0.46) {
          const t = (r - 0.15) / 0.31;
          return 0.98 + 0.16 * Math.sin(t * Math.PI * 0.5);
        }
        if (r <= 0.78) {
          return 1.14 - 0.05 * ((r - 0.46) / 0.32);
        }
        const t = (r - 0.78) / 0.22;
        return 1.09 - 0.27 * (t * t);
      }
      if (r < 0.55) {
        const t = (r - 0.15) / 0.40;
        return 0.74 + 0.38 * Math.sin(t * Math.PI * 0.5);
      }
      if (r <= 0.82) {
        const mid = 1.0 - Math.abs((r - 0.685) / 0.135);
        return 1.10 + 0.04 * Math.max(0, mid);
      }
      const t = (r - 0.82) / 0.18;
      return 1.10 - 0.18 * (t * t);
    };

    // Handbrake locks the rear axle (handled inside ArcadeRaycastVehicle); the service brake is
    // suppressed, but engine torque stays available so throttle + handbrake can hold a drift.
    if (isManual) {
      if (!input.handbrake && (input.brake > 0.02 || (this.smoothBrake > 0.02 && driveThrottle <= 0.02))) {
        brakeDecel = peakBrakeDecel * this.smoothBrake;
      } else if (this.gear === 0) {
        engineAccel = 0;
      } else if (this.gear === -1) {
        if (input.throttle > 0.01) {
          if (this.speed > 0.45) {
            brakeDecel = 15.5 * tune.brakeForceScale * input.throttle;
          } else {
            const revRatio = clamp(-this.speed / maxReverseSpeed, 0, 1);
            engineAccel = -10.2 * torqueMult * (1.0 - 0.68 * revRatio) * input.throttle;
          }
        }
      } else {
        const gearIdx = clamp(this.gear - 1, 0, topGearIdx);
        const maxGearSpd =
          gearMaxSpeeds[gearIdx] *
          topSpeedScale *
          (isSport ? 1.05 : 1.0) *
          (gearIdx === topGearIdx ? slipstreamSpeedMult : 1.0);
        const baseTorque = gearTorque[gearIdx] * torqueMult;
        if (driveThrottle > 0.01) {
          if (this.speed < -0.45) {
            brakeDecel = 16.0 * tune.brakeForceScale * driveThrottle;
          } else {
            const fwd = Math.max(0, this.speed);
            const speedRatio = fwd / maxGearSpd;
            const rpmRatio = clamp(0.15 + 0.85 * clamp(speedRatio, 0, 1) + this.wheelspinSlip * 0.18, 0.15, 1.0);
            const torqueCurve = evalV8TorqueCurve(rpmRatio);
            const limiterFade = speedRatio > 0.94 ? Math.max(-0.4, 1.0 - (speedRatio - 0.94) / 0.06) : 1.0;
            engineAccel = baseTorque * torqueCurve * limiterFade * driveThrottle;
          }
        } else {
          // Gentle engine compression braking when off-throttle in gear
          engineAccel = this.speed > 0.5 ? -(numGears - gearIdx) * 0.24 : 0;
        }
      }
    } else if (!input.handbrake && (input.brake > 0.02 || (this.smoothBrake > 0.02 && this.speed > 0.45 && driveThrottle <= 0.02))) {
      if (this.gear !== -1 && this.speed > 0.45) {
        brakeDecel = peakBrakeDecel * this.smoothBrake;
        let targetBrakeGear = numGears;
        for (let g = 1; g <= numGears; g++) {
          if (this.speed < gearMaxSpeeds[g - 1] * topSpeedScale * 0.74) {
            targetBrakeGear = g;
            break;
          }
        }
        if (targetBrakeGear < this.gear) this.gear = targetBrakeGear;
      } else {
        this.gear = -1;
        const revRatio = clamp(-this.speed / maxReverseSpeed, 0, 1);
        engineAccel = -9.2 * torqueMult * (1.0 - 0.68 * revRatio) * input.brake;
      }
    } else if (driveThrottle > 0.01) {
      if (this.gear === -1 && this.speed < -0.35) {
        brakeDecel = 16.5 * tune.brakeForceScale * driveThrottle;
      } else {
        if (this.gear < 1) this.gear = 1;
        const fwd = Math.max(0, this.speed);
        const shiftBias = isSport || isDrift ? 1.04 : 1.0;
        if (this.autoShiftCooldown <= 0) {
          const prevGear = this.gear;
          if (this.gear < numGears && fwd > gearMaxSpeeds[this.gear - 1] * topSpeedScale * 0.93 * shiftBias) {
            this.gear += 1;
          } else if (
            this.gear > 1 &&
            fwd < gearMaxSpeeds[this.gear - 2] * topSpeedScale * (0.76 + kickdown * 0.08)
          ) {
            this.gear -= 1;
          }
          if (this.gear !== prevGear) {
            this.autoShiftCooldown = isSport || isDrift ? 0.28 : 0.36;
          }
        }

        const gearIdx = clamp(this.gear - 1, 0, topGearIdx);
        const maxGearSpd =
          gearMaxSpeeds[gearIdx] *
          topSpeedScale *
          (isSport ? 1.05 : 1.0) *
          (gearIdx === topGearIdx ? slipstreamSpeedMult : 1.0);
        const baseTorque = gearTorque[gearIdx] * torqueMult;
        const speedRatio = clamp(fwd / maxGearSpd, 0, 1.04);
        const rpmRatio = clamp(0.15 + 0.85 * clamp(speedRatio, 0, 1) + this.wheelspinSlip * 0.18, 0.15, 1.0);
        const limiterFade =
          gearIdx === topGearIdx && speedRatio > 0.96
            ? Math.max(0, 1.0 - (speedRatio - 0.96) / 0.045)
            : 1.0;
        engineAccel = baseTorque * evalV8TorqueCurve(rpmRatio) * limiterFade * driveThrottle;
      }
    } else if (this.speed >= 0) {
      for (let g = 1; g <= numGears; g++) {
        if (this.speed < gearMaxSpeeds[g - 1] * topSpeedScale * 0.72 || g === numGears) {
          this.gear = g;
          break;
        }
      }
      if (this.speed > 0.5) {
        engineAccel = -0.35;
      }
    }

    if (draftFactor > 0 && engineAccel > 0) {
      engineAccel *= 1.0 + draftFactor * 0.08;
    }
    if (this.offRoadBlend > 0 && engineAccel > 0) {
      engineAccel *= 1.0 - this.offRoadBlend * 0.22 * offRoadPenaltyFactor;
    }

    // Crisp 0.05 s physical gear-engagement ignition cut on every shift + downshift rev-match blip
    if (this.gear !== this.lastGear && this.gear >= 1 && this.lastGear >= 1) {
      this.shiftDipTimer = 0.05;
      if (this.gear < this.lastGear && this.speed > 4.0) {
        this.revMatchTimer = 0.22;
      }
    }
    this.lastGear = this.gear;
    if (this.shiftDipTimer > 0) {
      this.shiftDipTimer = Math.max(0, this.shiftDipTimer - safeDt);
      engineAccel *= 0.08;
    }
    if (this.revMatchTimer > 0) {
      this.revMatchTimer = Math.max(0, this.revMatchTimer - safeDt);
    }

    // 3. Speed-Sensitive Physical Steering Lock & Ackermann Angles for Front Brush Tires
    const wheelbase = this.spec.wheelbase;
    const trackWidth = this.spec.trackWidth;
    const frontHalfTrack = this.spec.frontHalfTrack;
    const rearHalfTrack = this.spec.rearHalfTrack;
    const latSpec = this.spec.peakLatAccel;
    const modePeakLatAccel = isDrift ? latSpec.drift : isSport ? latSpec.sport : latSpec.normal;
    const idealMaxLat = modePeakLatAccel * tune.lateralGripScale * 1.15 * playerTurnScale;
    const highSpeedLockCap =
      absSpeed > 6.0 && this.speed >= -0.5
        ? Math.atan2(wheelbase * idealMaxLat, absSpeed * absSpeed) +
          (isDrift ? 0.26 : isSport ? 0.12 : 0.11) * playerTurnScale +
          absSlip * (0.90 + counterBlend * 0.20) +
          brakeTurnAuthority * 0.12 +
          (input.handbrake ? 0.12 : 0)
        : maxSteerRad;
    const effectiveSteerCap = clamp(
      highSpeedLockCap * clamp(tune.highSpeedSteerAuthority * playerTurnScale, 0.45, 1.4),
      0.09,
      maxSteerRad,
    );
    const physCenterSteerRad = clamp(
      this.steer * maxSteerRad,
      -effectiveSteerCap,
      effectiveSteerCap,
    );

    let physFlAngle = physCenterSteerRad;
    let physFrAngle = physCenterSteerRad;
    if (Math.abs(physCenterSteerRad) > 0.005) {
      const rTurn = wheelbase / Math.tan(Math.abs(physCenterSteerRad));
      const inner = Math.atan(wheelbase / Math.max(0.55, rTurn - trackWidth * 0.5));
      const outer = Math.atan(wheelbase / (rTurn + trackWidth * 0.5));
      if (physCenterSteerRad > 0) {
        physFlAngle = inner;
        physFrAngle = outer;
      } else {
        physFlAngle = -outer;
        physFrAngle = -inner;
      }
    }

    // 4. Sample 4-Corner Ground & Off-Road Patches for ArcadeRaycastVehicle
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    this.sampleCornerGrounds(this.pos.x, this.pos.z, sinY, cosY);
    const cg = this.cachedCornerGround;

    const cornerOffRoad = (lx: number, lz: number, curbF: number): number => {
      if (roadDist <= 5.8) return 0;
      if (curbF > 0.15) return 0;
      const wx = this.pos.x + lx * cosY + lz * sinY;
      const wz = this.pos.z - lx * sinY + lz * cosY;
      return clamp((distToRoadXZ(wx, wz) - 8.55) / 2.1, 0, 1);
    };

    const flOffRoad = cornerOffRoad(frontHalfTrack, this.spec.frontTireZ, cg.cFL);
    const frOffRoad = cornerOffRoad(-frontHalfTrack, this.spec.frontTireZ, cg.cFR);
    const rlOffRoad = cornerOffRoad(rearHalfTrack, this.spec.rearTireZ, cg.cRL);
    const rrOffRoad = cornerOffRoad(-rearHalfTrack, this.spec.rearTireZ, cg.cRR);

    const stabilityControl = this.isNpcController ? 1.35 : clamp(tune.stabilityControl, 0, 1.5);
    const maxDriftAngleRad =
      (this.isNpcController ? 12.0 : isDrift ? 42.0 : isSport ? 24.0 : 18.0) *
        tune.maxDriftAngleScale *
        DEG2RAD +
      (input.handbrake ? 16.0 * clamp(tune.maxDriftAngleScale, 0.7, 1.5) * DEG2RAD : 0);

    let resSpeed: number;
    let resLatVel: number;
    let resYawRate: number;
    let resLongAccel: number;
    let resLatAccel: number;
    let resWheelOmega: [number, number, number, number];
    let resWheelTravelM: [number, number, number, number];
    let resHeaveOffset: number;
    let resWheelspinSlip: number;
    let resSlipRatio: number;
    let resSlipAngleFront: number;
    let resSlipAngleRear: number;
    let resBrakeLock: number;
    let resDriveSpinRaw: number;
    let resGripUseFront: number;
    let resGripUseRear: number;

      const arcadeRes = this.arcadeVehicle.step({
        dt: safeDt,
        mass: this.spec.mass,
        yawInertia: this.spec.yawInertia,
        wheelbase,
        frontHalfTrack,
        rearHalfTrack,
        engineAccelMps2: engineAccel,
        brakeDecelMps2: brakeDecel,
        handbrake: input.handbrake,
        isDriftMode: isDrift,
        isSportMode: isSport,
        isNpc: this.isNpcController,
        peakLatAccelMps2: modePeakLatAccel * tune.lateralGripScale * playerTurnScale,
        offRoadRetention,
        offRoadGripScale: tune.offRoadGripScale,
        suspensionStiffnessScale: tune.suspensionStiffnessScale,
        weightTransferScale: tune.weightTransferScale,
        driftSlideScale: this.isNpcController ? 0.35 : tune.driftSlideScale,
        launchWheelspinScale: tune.launchWheelspinScale,
        handbrakePowerScale: tune.handbrakePowerScale,
        stabilityControl,
        maxDriftAngleRad,
        speedLimitMps: maxCarSpeed,
        maxReverseSpeedMps: maxReverseSpeed,
        draftFactor,
        nativeParams: this.nativePhysicsParams,
        wheels: [
          { steerAngleRad: physFlAngle, groundY: cg.gFL, offRoadBlend: flOffRoad },
          { steerAngleRad: physFrAngle, groundY: cg.gFR, offRoadBlend: frOffRoad },
          { steerAngleRad: 0, groundY: cg.gRL, offRoadBlend: rlOffRoad },
          { steerAngleRad: 0, groundY: cg.gRR, offRoadBlend: rrOffRoad },
        ],
      });
      resSpeed = arcadeRes.speed;
      resLatVel = arcadeRes.latVel;
      resYawRate = arcadeRes.yawRate;
      resLongAccel = arcadeRes.longAccel;
      resLatAccel = arcadeRes.latAccel;
      resWheelOmega = arcadeRes.wheelOmega;
      resWheelTravelM = arcadeRes.wheelTravelM;
      resHeaveOffset = arcadeRes.heaveOffset;
      resWheelspinSlip = arcadeRes.wheelspinSlip;
      resSlipRatio = arcadeRes.slipRatio;
      resSlipAngleFront = arcadeRes.slipAngleFront;
      resSlipAngleRear = arcadeRes.slipAngleRear;
      resBrakeLock = arcadeRes.brakeLock;
      resDriveSpinRaw = arcadeRes.driveSpinRaw;
      resGripUseFront = arcadeRes.gripUseFront;
      resGripUseRear = arcadeRes.gripUseRear;
      this.externalActiveRpm = null;
      this.externalUsingEngine = false;

    this.speed = clamp(resSpeed, -maxReverseSpeed, maxCarSpeed);
    this.latVel = resLatVel;
    this.yawRate = resYawRate;
    const nextAbsSpeed = Math.abs(this.speed);
    this.slipAngleRad = nextAbsSpeed > 1.8 ? Math.atan2(-this.latVel, nextAbsSpeed) : 0;
    this.smoothLongAccel = damp(this.smoothLongAccel, resLongAccel, 10.0, safeDt);
    this.smoothLatAccel = damp(this.smoothLatAccel, resLatAccel, 10.0, safeDt);

    this.wheelOmega = resWheelOmega;
    this.wheelTravelM = resWheelTravelM;
    this.heaveOffset = resHeaveOffset;

    const handbrakeSlip = input.handbrake && nextAbsSpeed > 3.5 ? 0.88 : 0;
    const throttleSpinGate = input.throttle > 0.20 ? 1 : 0;
    const movingWheelspin =
      resWheelspinSlip * Math.max(throttleSpinGate, clamp((nextAbsSpeed - 2.2) / 3.0, 0, 1));
    this.wheelspinSlip = damp(
      this.wheelspinSlip,
      movingWheelspin,
      12.0,
      safeDt,
    );
    this.slipRatio = damp(
      this.slipRatio,
      Math.max(
        nextAbsSpeed > 1.8 ? resSlipRatio : 0,
        movingWheelspin,
        handbrakeSlip,
      ),
      12.0,
      safeDt,
    );

    // Per-axle tire slip: lateral slip angle (understeer front / oversteer rear),
    // longitudinal brake lock / ABS (front & rear) and driven wheel spin (including standing burnout & donuts).
    const frontSlipAngle = Math.abs(resSlipAngleFront);
    const rearSlipAngle = Math.abs(resSlipAngleRear);
    const frontCornerSlip = nextAbsSpeed > 6.0 ? smoothstep(0.08, 0.24, frontSlipAngle) : 0;
    const rearCornerSlip = nextAbsSpeed > 2.8 ? smoothstep(0.065, 0.22, rearSlipAngle) : 0;
    const brakeLockRaw =
      input.brake > 0.55 && nextAbsSpeed > 4.5
        ? clamp((input.brake - 0.50) / 0.35, 0, 1) *
          Math.max(resBrakeLock, 0.35 + 0.65 * smoothstep(0.60, 0.95, input.brake))
        : 0;
    const handbrakeLock = input.handbrake && nextAbsSpeed > 3.5 ? 0.92 : 0;
    const activeDrivetrain = this.drivetrain;
    const driveFront = activeDrivetrain !== 'rwd';
    const driveRear = activeDrivetrain !== 'fwd';
    const frontTargetSlip = clamp(
      Math.max(
        frontCornerSlip,
        nextAbsSpeed > 4.5 ? brakeLockRaw * 0.85 : 0,
        driveFront && (nextAbsSpeed > 7.5 || input.throttle > 0.20)
          ? movingWheelspin * (activeDrivetrain === 'fwd' ? 0.95 : 0.55)
          : 0,
      ),
      0,
      1,
    );
    const rearTargetSlip = clamp(
      Math.max(
        rearCornerSlip,
        nextAbsSpeed > 2.2 ? brakeLockRaw * 0.80 : 0,
        handbrakeLock,
        driveRear ? movingWheelspin : 0,
      ),
      0,
      1,
    );
    this.wheelSlipFront = damp(this.wheelSlipFront, frontTargetSlip, 18.0, safeDt);
    this.wheelSlipRear = damp(this.wheelSlipRear, rearTargetSlip, 18.0, safeDt);
    this.brakeLock = damp(
      this.brakeLock,
      clamp(Math.max(brakeLockRaw, resBrakeLock * (input.brake > 0.5 ? 1 : 0)), 0, 1),
      20.0,
      safeDt,
    );

    // ---- Telemetria física dos pneus para o efeito de fumaça/poeira ----
    // Combina o spin real de tração (torque do motor vs. aderência, inclusive parado),
    // travamento real do freio (excesso sobre o limite de grip) e trava de mão nas traseiras.
    const absSpdNowTire = Math.abs(this.speed);
    const standingBurnoutTire =
      input.throttle > 0.25 && (input.brake > 0.14 || input.handbrake) && absSpdNowTire < 5.5;
    const tireDriveFront = this.drivetrain !== 'rwd';
    const tireDriveRear = this.drivetrain !== 'fwd';
    const frontSpin = tireDriveFront
      ? resDriveSpinRaw * (this.drivetrain === 'awd' ? 0.65 : 1.0)
      : 0;
    const rearSpin = tireDriveRear
      ? resDriveSpinRaw * (this.drivetrain === 'awd' ? 0.7 : 1.0)
      : 0;
    const brakeLockGate = clamp((absSpdNowTire - 1.2) / 3.5, 0, 1);
    // O solver reporta o excesso normalizado em ~0..0.25; expande para 0..1 de travamento real.
    const serviceBrakeLock = clamp(resBrakeLock * 3.2, 0, 1) * brakeLockGate;
    // Com trava de mão + acelerador em baixa velocidade as rodas giram (burnout), não travam.
    const handbrakeWheelLock =
      input.handbrake &&
      absSpdNowTire > 1.2 &&
      !(standingBurnoutTire && absSpdNowTire < 4.0)
        ? clamp((absSpdNowTire - 1.2) / 4.0, 0.35, 1.0)
        : 0;
    const frontLongTarget = clamp(Math.max(frontSpin, serviceBrakeLock * 0.95), 0, 1);
    const rearLongTarget = clamp(
      Math.max(rearSpin, serviceBrakeLock * 0.8, handbrakeWheelLock),
      0,
      1,
    );
    const frontLatTarget = Math.sin(
      Math.min(Math.PI * 0.5, Math.abs(resSlipAngleFront)),
    );
    const rearLatTarget = Math.sin(Math.min(Math.PI * 0.5, Math.abs(resSlipAngleRear)));
    this.tireFrontLongSlip = damp(this.tireFrontLongSlip, frontLongTarget, 22.0, safeDt);
    this.tireRearLongSlip = damp(this.tireRearLongSlip, rearLongTarget, 22.0, safeDt);
    this.tireFrontLatSlip = damp(this.tireFrontLatSlip, frontLatTarget, 22.0, safeDt);
    this.tireRearLatSlip = damp(this.tireRearLatSlip, rearLatTarget, 22.0, safeDt);
    this.tireFrontGripUse = damp(this.tireFrontGripUse, clamp(resGripUseFront, 0, 1), 22.0, safeDt);
    this.tireRearGripUse = damp(this.tireRearGripUse, clamp(resGripUseRear, 0, 1), 22.0, safeDt);
    this.tireWheelspinRaw = resDriveSpinRaw;
    this.tireBrakeLock = serviceBrakeLock;
    this.tireHandbrakeLock = handbrakeWheelLock;

    // ---- Crash & curb physicality (game-feel layer on the planar solver) ----
    const absSpdNow = Math.abs(this.speed);

    // 1. Curb rumble feedback (camera shake / surface intensity).
    const maxCurb = Math.max(cg.cFL, cg.cFR, cg.cRL, cg.cRR);
    if (maxCurb > 0.08 && absSpdNow > 2.2) {
      const curbSpdScale = clamp(absSpdNow / 16, 0.25, 1.15);
      this.externalCurbRumble =
        clamp((maxCurb - 0.08) / 0.65, 0, 1) * clamp(curbSpdScale, 0.25, 1);
    }

    // 2. Tire heat & burnout/donut detection (player only).
    if (!this.isNpcController) {
      const isStandingBurnout =
        input.throttle > 0.22 && (input.brake > 0.14 || input.handbrake) && absSpdNow < 5.5;
      const isDonutIntent =
        input.throttle > 0.25 && Math.abs(input.steerInput) > 0.35 && absSpdNow < 15.5;
      this.externalIsBurnoutOrDonut = isStandingBurnout || isDonutIntent;
      const slipDeg = Math.abs(
        Math.atan2(this.latVel, Math.max(2.0, absSpdNow)) * (180 / Math.PI),
      );
      const slipHeatRear = clamp((slipDeg - 5.5) / 22.0, 0, 1) * clamp(absSpdNow / 10.0, 0, 1);
      const burnoutHeat = isStandingBurnout
        ? 1.15 * input.throttle
        : isDonutIntent
          ? 0.95 * input.throttle
          : 0;
      const hbHeat =
        input.handbrake && absSpdNow > 2.5
          ? 0.78 * clamp(absSpdNow / 15.0, 0.25, 1.0)
          : 0;
      const rearHeatRate = Math.max(slipHeatRear * 0.56, burnoutHeat * 0.68, hbHeat * 0.46);
      if (rearHeatRate > 0.04) {
        this.tireTempRear = clamp(
          this.tireTempRear + rearHeatRate * safeDt * (1 - this.tireTempRear * 0.22),
          0,
          1,
        );
      } else {
        this.tireTempRear = Math.max(
          0,
          this.tireTempRear - (0.075 + clamp(absSpdNow / 55.0, 0, 0.085)) * safeDt,
        );
      }
      const frontHeatRate =
        clamp((slipDeg - 10.0) / 24.0, 0, 1) * 0.3 +
        (input.brake > 0.5 && absSpdNow > 8.0 ? 0.28 : 0);
      if (frontHeatRate > 0.04) {
        this.tireTempFront = clamp(this.tireTempFront + frontHeatRate * safeDt, 0, 1);
      } else {
        this.tireTempFront = Math.max(0, this.tireTempFront - 0.11 * safeDt);
      }
      this.externalTireHeatRear = this.tireTempRear;
      this.externalTireHeatFront = this.tireTempFront;
    } else {
      this.tireTempRear = Math.max(0, this.tireTempRear - 0.16 * safeDt);
      this.tireTempFront = Math.max(0, this.tireTempFront - 0.16 * safeDt);
    }

    // 3. Extreme sideways slide trip (derrapagem lateral muito forte).
    //    A zebra (curb) NUNCA dispara capotamento nem entra no cálculo de tombada:
    //    ela é só um degrau baixo de rumble/aderência.
    const sideTripLatLimit = 6.5 * ROLLOVER_TRIGGER_SCALE;
    if (Math.abs(this.latVel) > sideTripLatLimit && this.dynamicReentryCooldown <= 0) {
      const latFactor = clamp((Math.abs(this.latVel) - sideTripLatLimit) / 10.0, 0, 1.4);
      const stabilityResist = clamp(tune.stabilityControl, 0.15, 1.5);
      const tripDir = -Math.sign(this.latVel || 1);
      const rollRate =
        ((tripDir * (latFactor * 1.9)) / Math.max(0.55, stabilityResist)) * ROLLOVER_KICK_SCALE;
      const vyPop = clamp((absSpdNow - 14) * 0.1, 0.1, 1.2) * ROLLOVER_POP_SCALE;
      this.debugRollReason = `lateral latVel=${this.latVel.toFixed(1)}`;
      this.enterDynamicMode(
        rollRate,
        0,
        clamp(this.latVel * 0.05, -1.0, 1.0) * ROLLOVER_KICK_SCALE,
        vyPop,
      );
      return;
    }

    // 5. Command Havok rigid-body velocities (forward + lateral slip + barrier separation) & terrain-tracking suspension
    const isHavokEngine = true;
    const hSpringScale = isHavokEngine ? clamp(this.nativePhysicsParams.havokSpringVyScale, 0.5, 2.0) : 1.0;
    const hAngDampScale = isHavokEngine ? clamp(this.nativePhysicsParams.havokAngularDampingScale, 0.2, 2.5) : 1.0;
    const hRestitScale = isHavokEngine ? clamp(this.nativePhysicsParams.havokImpactRestitutionScale, 0.0, 2.5) : 1.0;
    const hFricScale = isHavokEngine ? clamp(this.nativePhysicsParams.havokBodyFrictionScale, 0.0, 3.0) : 1.0;
    this.physBody.setAngularDamping(2.0 * hAngDampScale);
    if (this.physBody.shape) {
      this.physBody.shape.material = {
        restitution: 0.12 * hRestitScale,
        friction: 0.03 * hFricScale,
      };
    }

    let vx = sinY * this.speed + cosY * this.latVel;
    let vz = cosY * this.speed - sinY * this.latVel;
    if (wallGrazeNormalX !== 0 || wallGrazeNormalZ !== 0) {
      const vDotWall = vx * wallGrazeNormalX + vz * wallGrazeNormalZ;
      if (vDotWall < 0.45) {
        const pushDelta = 0.45 - vDotWall;
        vx += wallGrazeNormalX * pushDelta;
        vz += wallGrazeNormalZ * pushDelta;
      }
    }
    const groundDeltaVel = (cg.avgGroundY - this.prevGroundY) / Math.max(safeDt, 0.008);
    this.prevGroundY = cg.avgGroundY;
    const suspStiffSqrt = Math.sqrt(clamp(tune.suspensionStiffnessScale, 0.45, 2.0));
    const springVy = clamp((cg.avgGroundY - this.physNode.position.y) * 22.3 * suspStiffSqrt * hSpringScale, -10, 10);
    const dampedTargetVy = springVy + clamp(groundDeltaVel * 0.20, -2.5, 2.5);
    this.smoothVy = damp(this.smoothVy, dampedTargetVy, 27.7 * suspStiffSqrt * Math.sqrt(hSpringScale), safeDt);
    const vy = clamp(this.smoothVy, -10, 10);

    this.lastCommandedVx = vx;
    this.lastCommandedVz = vz;
    this.lastCommandedYaw = this.yaw;
    this.hasPrevCommand = true;
    updateChassisInfo(this.physBody, vx, vy, vz);

    _tmpLinVel.set(vx, vy, vz);
    _tmpAngVel.set(0, this.yawRate, 0);
    this.physBody.setLinearVelocity(_tmpLinVel);
    this.physBody.setAngularVelocity(_tmpAngVel);
  }

  /**
   * Called AFTER Havok steps (inside scene.onAfterPhysicsObservable)
   * so car meshes, wheels, suspension, and camera render the exact resolved pose.
   */
  public postPhysicsSync(
    dt: number,
    input: CarInputState,
    flags: CarControlFlags,
    isSoftwareGl: boolean,
    skipTelemetry = false,
    reuseBuffer = false,
  ): CarTelemetry {
    const safeDt = Math.min(dt, 0.05);

    if (this.chassisDynamic) {
      // Chassis tumbling freely under Havok: render the real 3D pose.
      return this.postPhysicsSyncDynamic(dt, input, flags);
    }

    // Read Havok-resolved XZ position and yaw right after physics step
    this.pos.x = this.physNode.position.x;
    this.pos.z = this.physNode.position.z;
    if (this.physNode.rotationQuaternion) {
      this.yaw = extractYawFromQuat(this.physNode.rotationQuaternion);
    }

    const isSport = flags.driveMode === 'sport';
    const isDrift = flags.driveMode === 'drift';
    const isManual = flags.transmissionMode === 'manual';
    const tune = this.handlingTuning;
    const maxSteerDeg = clamp(
      (isDrift ? 55.4 : this.spec.maxSteerDeg) *
        tune.steerAngleScale *
        (this.isNpcController ? 1.0 : 0.72),
      16,
      72,
    );
    const maxSteerRad = maxSteerDeg * DEG2RAD;
    const wheelbase = this.spec.wheelbase;
    const trackWidth = this.spec.trackWidth;
    const frontHalfTrack = this.spec.frontHalfTrack;
    const rearHalfTrack = this.spec.rearHalfTrack;
    const effectiveTrackWidth = frontHalfTrack + rearHalfTrack;
    const frontRadius = this.spec.frontRadius;
    const rearRadius = this.spec.rearRadius;
    const centerSteerRad = this.visualSteer * maxSteerRad;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    // 4. Ackermann Front Steering Geometry
    let flAngle = centerSteerRad;
    let frAngle = centerSteerRad;
    if (Math.abs(centerSteerRad) > 0.01) {
      const r = wheelbase / Math.tan(Math.abs(centerSteerRad));
      const inner = Math.atan(wheelbase / Math.max(0.55, r - trackWidth * 0.5));
      const outer = Math.atan(wheelbase / (r + trackWidth * 0.5));
      if (centerSteerRad > 0) {
        flAngle = inner;
        frAngle = outer;
      } else {
        flAngle = -outer;
        frAngle = -inner;
      }
    }

    if (this.rig.steerFL) this.rig.steerFL.rotation.y = flAngle;
    if (this.rig.steerFR) this.rig.steerFR.rotation.y = frAngle;

    // 5. Wheel Spin (from ArcadeRaycastVehicle per-wheel angular velocities) & Gearbox Engine RPM
    const absSpeed = Math.abs(this.speed);
    const effectiveThrottle = input.throttle;
    const solvedFrontOmega = (this.wheelOmega[0] + this.wheelOmega[1]) * 0.5;
    const solvedRearOmega = (this.wheelOmega[2] + this.wheelOmega[3]) * 0.5;
    const isBurnout =
      this.externalIsBurnoutOrDonut ||
      ((input.handbrake || (this.gear >= 1 && input.brake > 0.14)) &&
        effectiveThrottle > 0.25 &&
        absSpeed < 3.4);

    // Faithful visual wheel rotation: road speed / radius, with visible lock under handbrake / hard
    // braking (ABS-stuttered at speed) and wheelspin on launch/burnout.
    const visFrontRadius = Math.max(0.15, this.spec.frontRadius);
    const visRearRadius = Math.max(0.15, this.spec.rearRadius);
    let frontOmegaVis = this.speed / visFrontRadius;
    let rearOmegaVis = this.speed / visRearRadius;
    const driveType = this.drivetrain;
    const spinDir = this.speed >= -0.2 ? 1 : -1;
    const brakeVis = input.brake > 0.5 && absSpeed > 1.0 && !isBurnout;
    if (brakeVis) {
      const lockBase = clamp((input.brake - 0.45) / 0.35, 0, 1);
      // ABS pulsation (~10 Hz) keeps wheels stuttering at speed instead of fully flat-spotting
      const absPulse = absSpeed > 4.0 ? 0.42 + 0.58 * Math.abs(Math.sin(this.elapsed * 62.0)) : 1.0;
      const lockAmt = clamp(lockBase * (absSpeed > 4.0 ? 0.86 : 0.97) * absPulse, 0, 1);
      frontOmegaVis *= 1 - lockAmt;
      rearOmegaVis *= 1 - lockAmt * 0.96;
    }
    const handbrakeLockVis = input.handbrake && !isBurnout && absSpeed > 0.5;
    if (handbrakeLockVis) {
      rearOmegaVis = 0;
    }
    const wheelSpinAmt = clamp(Math.max(this.wheelspinSlip, this.slipRatio * 0.6), 0, 1);
    if (effectiveThrottle > 0.1 && this.gear >= 1 && wheelSpinAmt > 0.02) {
      const spinGain = (absSpeed < 14 ? 1.35 : 0.55) * effectiveThrottle * wheelSpinAmt;
      const spinRadps = 36.0 * spinGain;
      if (driveType !== 'fwd') {
        rearOmegaVis = spinDir * (Math.max(0, rearOmegaVis * spinDir) + spinRadps);
      }
      if (driveType !== 'rwd') {
        frontOmegaVis = spinDir * (Math.max(0, frontOmegaVis * spinDir) + spinRadps * (driveType === 'awd' ? 0.55 : 1.0));
      }
    }
    if (isBurnout) {
      if (driveType !== 'fwd') {
        rearOmegaVis = spinDir * Math.max(24.0, 38.0 * Math.max(0.5, wheelSpinAmt));
      } else {
        frontOmegaVis = spinDir * Math.max(24.0, 38.0 * Math.max(0.5, wheelSpinAmt));
      }
    }
    if (!Number.isFinite(frontOmegaVis)) frontOmegaVis = 0;
    if (!Number.isFinite(rearOmegaVis)) rearOmegaVis = 0;
    this.wheelVisualOmega[0] = frontOmegaVis;
    this.wheelVisualOmega[1] = frontOmegaVis;
    this.wheelVisualOmega[2] = rearOmegaVis;
    this.wheelVisualOmega[3] = rearOmegaVis;

    this.wheelAngleFront += frontOmegaVis * safeDt;
    this.wheelAngleRear += rearOmegaVis * safeDt;

    if (this.rig.wheelFL) this.rig.wheelFL.rotation.x = this.wheelAngleFront;
    if (this.rig.wheelFR) this.rig.wheelFR.rotation.x = this.wheelAngleFront;
    if (this.rig.wheelRL) this.rig.wheelRL.rotation.x = this.wheelAngleRear;
    if (this.rig.wheelRR) this.rig.wheelRR.rotation.x = this.wheelAngleRear;
    void solvedFrontOmega;
    void solvedRearOmega;

    let targetRpm = 840;
    if (this.externalActiveRpm !== null && this.externalUsingEngine) {
      targetRpm = this.externalActiveRpm;
    } else if (
      input.revBlip ||
      this.gear === 0 ||
      isBurnout ||
      (absSpeed < 0.35 && effectiveThrottle > 0.05 && input.brake < 0.05)
    ) {
      const revInput = input.revBlip ? 1.0 : effectiveThrottle;
      targetRpm = 840 + revInput * 5450;
    } else {
      const gearIdx = clamp(this.gear - 1, 0, this.spec.gearRatios.length - 1);
      const ratio = this.gear === -1 ? 2.68 : this.spec.gearRatios[gearIdx];
      const drivenOmega =
        this.drivetrain === 'fwd'
          ? Math.abs(solvedFrontOmega)
          : this.drivetrain === 'awd'
            ? (Math.abs(solvedFrontOmega) + Math.abs(solvedRearOmega)) * 0.5
            : Math.abs(solvedRearOmega);
      const shaftRpm = (drivenOmega * 60) / (2 * Math.PI);
      const roadWheelRpm =
        (absSpeed / (2 * Math.PI * (this.drivetrain === 'fwd' ? frontRadius : rearRadius))) * 60;
      const wheelRpm = Math.max(shaftRpm, roadWheelRpm * (input.handbrake ? 0.35 : 0.85));
      const spinSource = Math.max(this.slipRatio, this.wheelspinSlip);
      const slipRpmFlare = effectiveThrottle * spinSource * 720;
      const revMatchFlare = (this.revMatchTimer / 0.22) * 950;
      targetRpm = Math.max(
        840,
        wheelRpm * ratio * this.spec.finalDrive * 1.07 +
          effectiveThrottle * 460 +
          slipRpmFlare +
          revMatchFlare,
      );
    }
    targetRpm = clamp(targetRpm, 800, 7200);
    this.rpm = damp(
      this.rpm,
      targetRpm,
      this.externalUsingEngine
        ? 18.0
        : effectiveThrottle > 0.1 || input.revBlip || this.revMatchTimer > 0.01
          ? 10.5
          : 4.4,
      safeDt,
    );

    // 7. 4-Corner Tire Footprint Sampling (including 3D Curbs) & ArcadeRaycastVehicle Suspension Articulation
    this.sampleCornerGrounds(this.pos.x, this.pos.z, sinY, cosY);
    const cg = this.cachedCornerGround;
    const gFL = cg.gFL;
    const gFR = cg.gFR;
    const gRL = cg.gRL;
    const gRR = cg.gRR;

    const rawCurbBlend = Math.max(cg.cFL, cg.cFR, cg.cRL, cg.cRR);
    this.curbBlend = damp(this.curbBlend, rawCurbBlend, 20.0, safeDt);

    if (absSpeed > 2.5) {
      const speedKick = clamp(absSpeed / 26.0, 0.25, 1.0);
      const dCFL = Math.max(0, cg.cFL - this.prevWheelCurb[0]);
      const dCFR = Math.max(0, cg.cFR - this.prevWheelCurb[1]);
      const dCRL = Math.max(0, cg.cRL - this.prevWheelCurb[2]);
      const dCRR = Math.max(0, cg.cRR - this.prevWheelCurb[3]);
      if (dCFL > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt + dCFL * 0.012 * speedKick, -0.045, 0.045);
        this.impactPitchJolt = clamp(this.impactPitchJolt - dCFL * 0.008 * speedKick, -0.048, 0.048);
      }
      if (dCFR > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt - dCFR * 0.012 * speedKick, -0.045, 0.045);
        this.impactPitchJolt = clamp(this.impactPitchJolt - dCFR * 0.008 * speedKick, -0.048, 0.048);
      }
      if (dCRL > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt + dCRL * 0.0096 * speedKick, -0.041, 0.041);
        this.impactPitchJolt = clamp(this.impactPitchJolt + dCRL * 0.0064 * speedKick, -0.046, 0.051);
      }
      if (dCRR > 0.14) {
        this.impactRollJolt = clamp(this.impactRollJolt - dCRR * 0.0096 * speedKick, -0.041, 0.041);
        this.impactPitchJolt = clamp(this.impactPitchJolt + dCRR * 0.0064 * speedKick, -0.046, 0.051);
      }
    }
    this.prevWheelCurb[0] = cg.cFL;
    this.prevWheelCurb[1] = cg.cFR;
    this.prevWheelCurb[2] = cg.cRL;
    this.prevWheelCurb[3] = cg.cRR;

    const suspStiff = clamp(tune.suspensionStiffnessScale, 0.45, 2.0);
    const travelScale = clamp(this.spec.suspTravelScale, 0.8, 1.85);
    const offRoadDampAbsorb = 1.0 - clamp(this.spec.offRoadRetention, 0, 0.9) * 0.55;
    const bodyLeanScale = (1.0 / suspStiff) * travelScale;
    const suspDampScale = Math.sqrt(suspStiff);
    this.heaveY = damp(this.heaveY, cg.avgGroundY, 28.0, safeDt);
    this.pos.y = this.heaveY;

    this.slopePitchRad = damp(this.slopePitchRad, cg.slopePitch, 21.0, safeDt);
    this.slopeRollRad = damp(this.slopeRollRad, cg.slopeRoll, 21.0, safeDt);

    this.impactPitchJolt = damp(this.impactPitchJolt, 0, 11.0, safeDt);
    this.impactRollJolt = damp(this.impactRollJolt, 0, 11.0, safeDt);

    const curbFlutter =
      this.curbBlend > 0.1 && absSpeed > 3.0
        ? Math.sin(this.elapsed * (32 + absSpeed * 1.4)) * 0.008 * this.curbBlend * offRoadDampAbsorb
        : 0;
    const grassFlutter =
      this.offRoadBlend > 0.1 && absSpeed > 3.0
        ? Math.sin(this.elapsed * (22 + absSpeed * 1.1)) * 0.011 * this.offRoadBlend * offRoadDampAbsorb
        : 0;
    const maxPitchSquat = -0.052 * Math.max(1.0, bodyLeanScale);
    const maxPitchDive = 0.060 * Math.max(1.0, bodyLeanScale);
    const maxRollClamp = 0.062 * Math.max(1.0, bodyLeanScale);
    const srcPitch = this.externalUsingEngine ? this.externalPitchRad : this.arcadeVehicle.pitchRad;
    const srcRoll = this.externalUsingEngine ? this.externalRollRad : this.arcadeVehicle.rollRad;
    const targetPitch = clamp(
      srcPitch + this.impactPitchJolt + grassFlutter * 0.9,
      maxPitchSquat,
      maxPitchDive,
    );
    const targetRoll = clamp(
      srcRoll + this.impactRollJolt + curbFlutter * 0.9,
      -maxRollClamp,
      maxRollClamp,
    );
    this.pitchRad = damp(this.pitchRad, targetPitch, 18.0 * suspDampScale, safeDt);
    this.rollRad = damp(this.rollRad, targetRoll, 18.0 * suspDampScale, safeDt);

    // Dynamic negative camber (-0.04 rad) on outside wheels proportional to lateral acceleration
    const latAccel = absSpeed > 0.15 ? this.speed * this.yawRate : 0;
    const camberLatNorm = clamp((this.smoothLatAccel * 0.65 + latAccel * 0.35) / 14.0, -1, 1);
    const camberFL = camberLatNorm < 0 ? -camberLatNorm * 0.04 : 0;
    const camberFR = camberLatNorm > 0 ? -camberLatNorm * 0.04 : 0;
    const camberRL = camberLatNorm < 0 ? -camberLatNorm * 0.04 : 0;
    const camberRR = camberLatNorm > 0 ? -camberLatNorm * 0.04 : 0;

      const cornerPlaneFront = -this.slopePitchRad * (wheelbase * 0.5);
      const cornerPlaneLeftF = this.slopeRollRad * frontHalfTrack;
      const cornerPlaneLeftR = this.slopeRollRad * rearHalfTrack;
      const minWheelDrop = -0.21 * travelScale;
      const maxWheelLift = 0.22 * travelScale;
      const dFL = clamp(gFL - (this.heaveY + cornerPlaneFront + cornerPlaneLeftF), minWheelDrop, maxWheelLift);
      const dFR = clamp(gFR - (this.heaveY + cornerPlaneFront - cornerPlaneLeftF), minWheelDrop, maxWheelLift);
      const dRL = clamp(gRL - (this.heaveY - cornerPlaneFront + cornerPlaneLeftR), minWheelDrop, maxWheelLift);
      const dRR = clamp(gRR - (this.heaveY - cornerPlaneFront - cornerPlaneLeftR), minWheelDrop, maxWheelLift);

      // Off-asphalt micro-roughness only: stays completely smooth on asphalt at any speed,
      // and shakes wheels/chassis when riding curbs or leaving onto the dirt/grass side of the track.
      const offAsphaltMask = Math.max(this.offRoadBlend, this.curbBlend * 0.72);
      const microGate = offAsphaltMask > 0.02 ? smoothstep(1.2, 12.0, absSpeed) * offAsphaltMask : 0;
      const microAmp = microGate * 0.014 * (0.45 + 0.55 * clamp(absSpeed / 28, 0, 1));
      const mFL =
        roadMicroBumpAt(
          this.pos.x + frontHalfTrack * cosY + this.spec.frontTireZ * sinY,
          this.pos.z - frontHalfTrack * sinY + this.spec.frontTireZ * cosY,
        ) * microAmp;
      const mFR =
        roadMicroBumpAt(
          this.pos.x - frontHalfTrack * cosY + this.spec.frontTireZ * sinY,
          this.pos.z + frontHalfTrack * sinY + this.spec.frontTireZ * cosY,
        ) * microAmp;
      const mRL =
        roadMicroBumpAt(
          this.pos.x + rearHalfTrack * cosY + this.spec.rearTireZ * sinY,
          this.pos.z - rearHalfTrack * sinY + this.spec.rearTireZ * cosY,
        ) * microAmp;
      const mRR =
        roadMicroBumpAt(
          this.pos.x - rearHalfTrack * cosY + this.spec.rearTireZ * sinY,
          this.pos.z + rearHalfTrack * sinY + this.spec.rearTireZ * cosY,
        ) * microAmp;
      const microMean = (mFL + mFR + mRL + mRR) * 0.25;
      const microFront = (mFL + mFR) * 0.5;
      const microRear = (mRL + mRR) * 0.5;
      const microLeft = (mFL + mRL) * 0.5;
      const microRight = (mFR + mRR) * 0.5;
      const bodyMicroHeave = microMean * 0.5;
      const bodyMicroPitch = (-(microFront - microRear) / Math.max(0.5, wheelbase)) * 0.65;
      const bodyMicroRoll = ((microLeft - microRight) / Math.max(0.5, trackWidth)) * 0.65;

      // Front wheels visually follow local ground undulation (pitch + cross-slope) on top of steering.
      if (this.rig.steerFL) {
        this.rig.steerFL.rotation.x = clamp(-dFL * 0.85, -0.20, 0.20);
        this.rig.steerFL.rotation.z = clamp((gFL - gFR) / Math.max(0.5, trackWidth), -0.22, 0.22);
      }
      if (this.rig.steerFR) {
        this.rig.steerFR.rotation.x = clamp(-dFR * 0.85, -0.20, 0.20);
        this.rig.steerFR.rotation.z = clamp((gFL - gFR) / Math.max(0.5, trackWidth), -0.22, 0.22);
      }

      const ribFreq = 34 + absSpeed * 1.6;
      const ribFL = cg.cFL > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq) * 0.0045 * cg.cFL * offRoadDampAbsorb : 0;
      const ribFR = cg.cFR > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq + 0.9) * 0.0045 * cg.cFR * offRoadDampAbsorb : 0;
      const ribRL = cg.cRL > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq + 1.7) * 0.0036 * cg.cRL * offRoadDampAbsorb : 0;
      const ribRR = cg.cRR > 0.12 && absSpeed > 2.5 ? Math.sin(this.elapsed * ribFreq + 2.5) * 0.0036 * cg.cRR * offRoadDampAbsorb : 0;

      const rollFlexLeft = this.rollRad < 0 ? -clamp(-this.rollRad * 0.025, 0, 0.003) : 0;
      const rollFlexRight = this.rollRad > 0 ? -clamp(this.rollRad * 0.025, 0, 0.003) : 0;
      const camberLiftFL = this.spec.frontHalfTireW * Math.sin(Math.abs(camberFL)) + rollFlexLeft;
      const camberLiftFR = this.spec.frontHalfTireW * Math.sin(Math.abs(camberFR)) + rollFlexRight;
      const camberLiftRL = this.spec.rearHalfTireW * Math.sin(Math.abs(camberRL)) + rollFlexLeft;
      const camberLiftRR = this.spec.rearHalfTireW * Math.sin(Math.abs(camberRR)) + rollFlexRight;

      const tFL = dFL + ribFL + camberLiftFL + mFL;
      const tFR = dFR + ribFR + camberLiftFR + mFR;
      const tRL = dRL + ribRL + camberLiftRL + grassFlutter * 0.28 + mRL;
      const tRR = dRR + ribRR + camberLiftRR - grassFlutter * 0.28 + mRR;

      if (this.rig.suspFL) {
        this.rig.suspFL.position.y = this.rig.baseHeights.suspFL + tFL;
        this.rig.suspFL.rotation.z = camberFL;
      }
      if (this.rig.suspFR) {
        this.rig.suspFR.position.y = this.rig.baseHeights.suspFR + tFR;
        this.rig.suspFR.rotation.z = camberFR;
      }
      if (this.rig.suspRL) {
        this.rig.suspRL.position.y = this.rig.baseHeights.suspRL + tRL;
        this.rig.suspRL.rotation.z = camberRL;
      }
      if (this.rig.suspRR) {
        this.rig.suspRR.position.y = this.rig.baseHeights.suspRR + tRR;
        this.rig.suspRR.rotation.z = camberRR;
      }

      const staticPitchRad =
        this.spec.id === 'muscle'
          ? -0.015
          : this.spec.id === 'buggy'
            ? 0.004
            : this.spec.id === 'flat6'
              ? -0.006
              : -0.008;
      const staticBodyLiftY =
        this.spec.id === 'muscle'
          ? 0.021
          : this.spec.id === 'buggy'
            ? 0.0
            : this.spec.id === 'flat6'
              ? 0.008
              : 0.011;
      const bodyHeave =
        clamp(this.heaveOffset * 0.45, -0.014, 0.016) -
        clamp(Math.abs(this.pitchRad) * 0.05 + Math.abs(this.rollRad) * 0.07, 0, 0.013);
      const useRapierFullPose = this.externalUseFullQuat;
      if (this.rig.bodyShell) {
        if (useRapierFullPose) {
          // Root carries the full unclamped 3D rollover/airborne quaternion so bodyShell stays neutral
          this.rig.bodyShell.position.y = this.rig.baseHeights.bodyY + staticBodyLiftY;
          this.rig.bodyShell.rotation.x = staticPitchRad;
          this.rig.bodyShell.rotation.z = 0;
        } else {
          this.rig.bodyShell.position.y = this.rig.baseHeights.bodyY + staticBodyLiftY + bodyHeave + bodyMicroHeave;
          this.rig.bodyShell.rotation.x = this.pitchRad + staticPitchRad + bodyMicroPitch;
          this.rig.bodyShell.rotation.z = this.rollRad + bodyMicroRoll;
        }
      }

      const bodyCornerFront = -this.pitchRad * (wheelbase * 0.5) + bodyHeave;
      const bodyCornerRear = this.pitchRad * (wheelbase * 0.5) + bodyHeave;
      this.suspOffsets[0] = (tFL - (bodyCornerFront + this.rollRad * frontHalfTrack) + this.wheelTravelM[0] * 0.25) * 1000;
      this.suspOffsets[1] = (tFR - (bodyCornerFront - this.rollRad * frontHalfTrack) + this.wheelTravelM[1] * 0.25) * 1000;
      this.suspOffsets[2] = (tRL - (bodyCornerRear + this.rollRad * rearHalfTrack) + this.wheelTravelM[2] * 0.25) * 1000;
      this.suspOffsets[3] = (tRR - (bodyCornerRear - this.rollRad * rearHalfTrack) + this.wheelTravelM[3] * 0.25) * 1000;

      // Apply visual car root transform: when Rapier rolls/flips/jumps, pivot around the REAL chassis center of mass
      // (rig.root local y=0 is at the tires, so rotating around y=0 without offsetting flips the roof underground!).
      if (useRapierFullPose) {
        const qx = this.externalFullQuat[0];
        const qy = this.externalFullQuat[1];
        const qz = this.externalFullQuat[2];
        const qw = this.externalFullQuat[3];
        // Rotate local offset (0, -bodyCenterLocalY, 0) by unit quaternion q
        const c = -this.externalBodyCenterLocalY;
        const offX = 2 * (qx * qy - qw * qz) * c;
        const offY = (1 - 2 * (qx * qx + qz * qz)) * c;
        const offZ = 2 * (qy * qz + qw * qx) * c;
        const centerWorldY = this.heaveY + this.externalBodyHeightAboveGround;
        this.rig.root.position.set(
          this.pos.x + offX,
          centerWorldY + offY,
          this.pos.z + offZ,
        );
        if (this.rig.root.rotationQuaternion) {
          this.rig.root.rotationQuaternion.set(qx, qy, qz, qw);
        }
      } else {
        this.rig.root.position.set(this.pos.x, this.heaveY, this.pos.z);
        if (this.rig.root.rotationQuaternion) {
          Quaternion.RotationYawPitchRollToRef(
            this.yaw,
            this.slopePitchRad,
            this.slopeRollRad,
            this.rig.root.rotationQuaternion,
          );
        }
      }
      void this.externalBodyOffsetY;
      void this.externalIsFlipped;

    // 8. Articulated Doors (only animate when open or closing)
    if (flags.doorsOpen || this.doorAnim > 0.001) {
      this.doorAnim = damp(this.doorAnim, flags.doorsOpen ? 1.0 : 0.0, 6.5, safeDt);
      if (this.doorAnim <= 0.001 && !flags.doorsOpen) {
        this.doorAnim = 0;
      }
      if (this.rig.doorFL) {
        this.rig.doorFL.rotation.y = -this.doorAnim * 56 * DEG2RAD;
      }
      if (this.rig.doorFR) {
        this.rig.doorFR.rotation.y = this.doorAnim * 56 * DEG2RAD;
      }
    }

    // 9. Headlights, Taillights, Brake Lights & Hazard Blinkers
    const isBraking = input.brake > 0.05 || (input.handbrake && absSpeed > 0.45);
    const hlOn = flags.headlightsOn;
    const nf = this.nightFactor;

    if (this.rig.headlightMat) {
      this.rig.headlightMat.emissiveIntensity = hlOn
        ? (this.isPlayerHeadlights
            ? 2.1 + nf * 1.7
            : 1.75 + nf * 1.45) * 0.3024
        : 0.18;
    }
    if (this.headlightFlareMesh && this.headlightFlareMat) {
      const showFlares = hlOn && !isSoftwareGl;
      this.headlightFlareMesh.isVisible = showFlares;
      if (showFlares) {
        const flareInt = (this.isPlayerHeadlights ? 1.0 : 0.85) * (0.14 + nf * 0.80) * 0.3024;
        this.headlightFlareMat.setFloat('uIntensity', flareInt);
      }
    }
    const beamNightBlend = smoothstep(0.02, 0.16, nf);
    if (this.headlightBeamMesh && this.headlightBeamMat) {
      const showBeam = hlOn && !isSoftwareGl && beamNightBlend > 0.005;
      this.headlightBeamMesh.isVisible = showBeam;
      if (showBeam) {
        const beamInt = Math.min(0.28, beamNightBlend * 0.26);
        this.headlightBeamMat.setFloat('uIntensity', beamInt);
      }
    }
    if (this.leftSpotLight && this.rightSpotLight) {
      const spotOn = hlOn && !isSoftwareGl && beamNightBlend > 0.005;
      if (spotOn) {
        const spotIntensity = (0.95 + nf * 4.45) * 0.3024 * beamNightBlend;
        this.leftSpotLight.intensity = spotIntensity;
        this.rightSpotLight.intensity = spotIntensity;
        // Adaptive range stops the headlight beam cleanly at the surface of obstacles ahead
        const targetRange = clamp(this.forwardObstacleDist + 0.4, 3.2, 132);
        this.leftSpotLight.range = targetRange;
        this.rightSpotLight.range = targetRange;
      } else {
        this.leftSpotLight.intensity = 0;
        this.rightSpotLight.intensity = 0;
      }
    }
    if (this.rig.taillightMat) {
      this.rig.taillightMat.emissiveColor.copyFrom(
        isBraking ? TAILLIGHT_BRAKE_EMISSIVE : TAILLIGHT_NORMAL_EMISSIVE,
      );
      this.rig.taillightMat.emissiveIntensity = isBraking ? 2.65 : 1.15;
    }

    const blinkOn = flags.hazardsOn && Math.floor(this.elapsed * 2.4) % 2 === 0;
    if (this.rig.markerMat) {
      this.rig.markerMat.emissiveIntensity = blinkOn ? 4.0 : flags.headlightsOn ? 1.4 : 0.3;
    }
    if (this.rig.rearMarkerMat) {
      this.rig.rearMarkerMat.emissiveIntensity = blinkOn ? 3.5 : flags.headlightsOn ? 1.2 : 0.3;
    }

    if (skipTelemetry) {
      const buf = this.telemetryBuf;
      buf.rpm = Math.round(this.rpm);
      buf.gear = this.gear;
      buf.speedKmh = Math.round(absSpeed * 3.6);
      buf.isBraking = isBraking;
      return buf;
    }

    const isParked = absSpeed < 0.15 && effectiveThrottle < 0.05 && input.brake < 0.05;
    const gearLabel = isManual
      ? this.gear === -1
        ? 'R'
        : this.gear === 0
          ? 'N'
          : String(this.gear)
      : this.gear === -1
        ? 'R'
        : isParked
          ? 'P'
          : 'D';

    if (reuseBuffer) {
      const buf = this.telemetryBuf;
      buf.speedKmh = Math.round(absSpeed * 3.6);
      buf.rpm = Math.round(this.rpm);
      buf.gear = this.gear;
      buf.gearLabel = gearLabel;
      buf.steerDeg = Math.round(centerSteerRad * RAD2DEG);
      buf.pitchDeg = Number((this.pitchRad * RAD2DEG).toFixed(1));
      buf.rollDeg = Number((this.rollRad * RAD2DEG).toFixed(1));
      buf.suspTravelMm[0] = Math.round(this.suspOffsets[0]);
      buf.suspTravelMm[1] = Math.round(this.suspOffsets[1]);
      buf.suspTravelMm[2] = Math.round(this.suspOffsets[2]);
      buf.suspTravelMm[3] = Math.round(this.suspOffsets[3]);
      buf.isBraking = isBraking;
      buf.throttle = input.throttle;
      buf.brake = input.brake;
      buf.posX = this.pos.x;
      buf.posZ = this.pos.z;
      buf.yawRad = this.yaw;
      buf.impactSpeed = this.pendingImpactSpeed;
      buf.impactLateralScrape = this.pendingImpactScrape;
      buf.lap = 1;
      buf.totalLaps = 3;
      buf.position = 1;
      buf.totalRacers = 5;
      buf.lapTimeMs = 0;
      buf.bestLapMs = null;
      buf.totalRaceMs = 0;
      buf.racePhase = 'ready';
      buf.countdownLights = 0;
      buf.raceStarted = false;
      buf.raceFinished = false;
      buf.isVictory = false;
      buf.latAccel = this.speed * this.yawRate;
      buf.isFlipped = this.isVehicleFlipped();
      buf.canRightCar = this.canRightVehicle();
      return buf;
    }

    return {
      speedKmh: Math.round(absSpeed * 3.6),
      rpm: Math.round(this.rpm),
      gear: this.gear,
      gearLabel,
      steerDeg: Math.round(centerSteerRad * RAD2DEG),
      pitchDeg: Number((this.pitchRad * RAD2DEG).toFixed(1)),
      rollDeg: Number((this.rollRad * RAD2DEG).toFixed(1)),
      suspTravelMm: [
        Math.round(this.suspOffsets[0]),
        Math.round(this.suspOffsets[1]),
        Math.round(this.suspOffsets[2]),
        Math.round(this.suspOffsets[3]),
      ],
      isBraking,
      throttle: input.throttle,
      brake: input.brake,
      posX: this.pos.x,
      posZ: this.pos.z,
      yawRad: this.yaw,
      impactSpeed: this.pendingImpactSpeed,
      impactLateralScrape: this.pendingImpactScrape,
      lap: 1,
      totalLaps: 3,
      position: 1,
      totalRacers: 5,
      lapTimeMs: 0,
      bestLapMs: null,
      totalRaceMs: 0,
      racePhase: 'ready',
      countdownLights: 0,
      raceStarted: false,
      raceFinished: false,
      isVictory: false,
      latAccel: this.speed * this.yawRate,
      npcDots: [],
      standings: [],
      isFlipped: this.isVehicleFlipped(),
      canRightCar: this.canRightVehicle(),
    };
  }
}

