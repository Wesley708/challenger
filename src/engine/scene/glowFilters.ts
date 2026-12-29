import { AbstractMesh, GlowLayer, Material, Mesh, PBRMaterial, Scene } from '@babylonjs/core';

export function shouldGlowMesh(mesh: AbstractMesh): boolean {
  if (!(mesh instanceof Mesh)) return false;
  if (mesh.infiniteDistance) return false;

  const lower = (mesh.name || '').toLowerCase();
  const matLower = (mesh.material?.name || '').toLowerCase();
  if (
    lower.includes('creaselines') ||
    lower.includes('outline') ||
    lower.includes('blobshadow') ||
    lower.includes('headlightbeam') ||
    lower.includes('headlightcone') ||
    lower.includes('headlightflare') ||
    lower.includes('glass') ||
    lower.includes('window') ||
    lower.includes('windshield') ||
    lower.includes('vidro') ||
    matLower.includes('glass') ||
    matLower.includes('window') ||
    matLower.includes('vidro') ||
    lower.includes('skydome') ||
    lower.includes('skynightstars') ||
    lower.includes('celestialcorona') ||
    lower.includes('suncorona') ||
    lower.includes('mooncorona') ||
    lower.includes('haze') ||
    lower.includes('cloud') ||
    lower.includes('smoke') ||
    lower.includes('speedline') ||
    lower.includes('airparticle') ||
    lower.includes('motionblur') ||
    lower.includes('flame') ||
    lower.includes('collisionspark') ||
    lower.includes('skid') ||
    lower.includes('gantry_led') ||
    lower.includes('gantry_panel') ||
    lower.includes('_banners') ||
    lower.includes('_bannerf') ||
    lower.includes('_bannerb') ||
    lower.includes('_chronof') ||
    lower.includes('_chronob') ||
    lower.includes('_signf') ||
    lower.includes('_signb') ||
    lower.includes('_checkers') ||
    lower.includes('_checker_') ||
    lower.includes('_ledf') ||
    lower.includes('_ledb') ||
    lower.includes('towersign') ||
    lower.includes('flood') ||
    lower.includes('ledstrip') ||
    matLower.includes('flood') ||
    matLower.includes('ledstrip') ||
    matLower.includes('flag')
  ) {
    return false;
  }

  if (
    lower.includes('headlightlamps') ||
    lower.includes('taillightlamps') ||
    lower.includes('thirdbrake') ||
    lower.includes('markerlamps') ||
    lower.includes('rearsidemarkers') ||
    lower.includes('sigred') ||
    lower.includes('siggreen') ||
    lower.includes('podlens') ||
    lower.includes('lampbulb') ||
    lower.includes('bulb') ||
    lower.includes('delinreflectors') ||
    lower.includes('bridgebeacons') ||
    lower.includes('towerbeacon') ||
    lower.includes('lhlantern') ||
    lower.includes('dinerwin') ||
    lower.includes('dinersign') ||
    lower.includes('dinerglobe') ||
    lower.includes('dinerdial') ||
    lower.includes('destructsparks') ||
    lower.includes('chevpanel') ||
    lower.includes('celestialsun') ||
    lower.includes('celestialmoon')
  ) {
    return true;
  }

  if (
    lower.includes('road') ||
    lower.includes('terrain') ||
    lower.includes('ground') ||
    lower.includes('asphalt') ||
    lower.includes('gravel') ||
    lower.includes('verge') ||
    lower.includes('mountain') ||
    lower.includes('tree') ||
    lower.includes('palm') ||
    lower.includes('guardrail') ||
    lower.includes('barrier') ||
    lower.includes('bridge') ||
    lower.includes('building') ||
    lower.includes('carbody') ||
    lower.includes('wheel') ||
    lower.includes('tire') ||
    lower.includes('chassis') ||
    lower.includes('interior') ||
    lower.includes('door')
  ) {
    return false;
  }

  const mat = mesh.material;
  if (mat instanceof PBRMaterial) {
    if (mat.emissiveTexture) return true;
    const ec = mat.emissiveColor;
    if (ec && (ec.r > 0.05 || ec.g > 0.05 || ec.b > 0.05)) {
      return true;
    }
  }

  return false;
}

export function shouldExcludeFromGlowLayer(mesh: AbstractMesh): mesh is Mesh {
  if (!(mesh instanceof Mesh)) return false;
  if (mesh.infiniteDistance) return true;

  const lower = (mesh.name || '').toLowerCase();
  const matLower = (mesh.material?.name || '').toLowerCase();
  if (
    lower.includes('creaselines') ||
    lower.includes('outline') ||
    lower.includes('blobshadow') ||
    lower.includes('headlightbeam') ||
    lower.includes('headlightcone') ||
    lower.includes('headlightflare') ||
    lower.includes('glass') ||
    lower.includes('window') ||
    lower.includes('windshield') ||
    lower.includes('vidro') ||
    matLower.includes('glass') ||
    matLower.includes('window') ||
    matLower.includes('vidro') ||
    lower.includes('skydome') ||
    lower.includes('skynightstars') ||
    lower.includes('celestialcorona') ||
    lower.includes('suncorona') ||
    lower.includes('mooncorona') ||
    lower.includes('haze') ||
    lower.includes('cloud') ||
    lower.includes('smoke') ||
    lower.includes('speedline') ||
    lower.includes('airparticle') ||
    lower.includes('motionblur') ||
    lower.includes('flame') ||
    lower.includes('collisionspark') ||
    lower.includes('skid') ||
    lower.includes('gantry_led') ||
    lower.includes('gantry_panel') ||
    lower.includes('_banners') ||
    lower.includes('_bannerf') ||
    lower.includes('_bannerb') ||
    lower.includes('_chronof') ||
    lower.includes('_chronob') ||
    lower.includes('_signf') ||
    lower.includes('_signb') ||
    lower.includes('_checkers') ||
    lower.includes('_checker_') ||
    lower.includes('_ledf') ||
    lower.includes('_ledb') ||
    lower.includes('towersign') ||
    lower.includes('flood') ||
    lower.includes('ledstrip') ||
    matLower.includes('flood') ||
    matLower.includes('ledstrip') ||
    matLower.includes('flag') ||
    lower.includes('horizongroundmesh') ||
    lower.includes('pebble') ||
    lower.includes('roadedgeblend') ||
    lower.includes('shoulderseam') ||
    lower.includes('palmcrown') ||
    lower.includes('snowfall') ||
    lower.includes('dustdevil')
  ) {
    return true;
  }

  if (
    !shouldGlowMesh(mesh) &&
    mesh.material &&
    typeof (mesh.material as Material).needAlphaBlendingForMesh === 'function' &&
    (mesh.material as Material).needAlphaBlendingForMesh(mesh)
  ) {
    return true;
  }

  return false;
}

export function syncGlowLayerMeshes(glowLayer: GlowLayer | null, scene: Scene): void {
  if (!glowLayer) return;
  for (const mesh of scene.meshes) {
    if (shouldExcludeFromGlowLayer(mesh)) {
      glowLayer.addExcludedMesh(mesh);
    }
  }
}
