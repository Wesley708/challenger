import {
  LoadAssetContainerAsync,
  SceneLoader,
  type AssetContainer,
  type ISceneLoaderAsyncResult,
  type Scene,
} from '@babylonjs/core';

const GLTF_BINARY_MAGIC = 0x46546c67; // 'glTF' little-endian
const RETRY_DELAYS_MS = [350, 750, 1400, 2200, 3200];

/**
 * Resolves a public asset path taking into account Vite's base URL,
 * ensuring assets load correctly on GitHub Pages (subpaths like /challenger/),
 * root domains, and local development.
 */
export function getAssetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL || './';
  const cleanPath = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  return `${cleanBase}${cleanPath}`;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function extractGlbFilename(url: string): string {
  const clean = url.split('?')[0] ?? url;
  const lastSlash = clean.lastIndexOf('/');
  const name = lastSlash >= 0 ? clean.slice(lastSlash + 1) : clean;
  return name.toLowerCase().endsWith('.glb') ? name : `${name || 'model'}.glb`;
}

/**
 * Fetches a binary asset and validates its status, content-type, and magic header,
 * retrying automatically if a dev-server warmup/proxy HTML page or transient error is returned.
 */
export async function fetchBinaryWithRetry(
  url: string,
  expectedMagic?: number,
  isCancelled?: () => boolean,
): Promise<ArrayBuffer> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    if (isCancelled?.()) {
      throw new Error(`Aborted loading ${url}`);
    }
    try {
      const resp = await fetch(url, {
        cache: attempt === 0 ? 'default' : 'no-store',
      });
      if (resp.status === 404) {
        throw new Error(`Asset not found (404): ${url}`);
      }
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status} while loading ${url}`);
      }
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html')) {
        throw new Error(`Received HTML instead of binary asset for ${url}`);
      }
      const buf = await resp.arrayBuffer();
      if (expectedMagic !== undefined) {
        if (buf.byteLength < 4) {
          throw new Error(`Truncated binary asset (${buf.byteLength} bytes) for ${url}`);
        }
        const magic = new DataView(buf).getUint32(0, true);
        if (magic !== expectedMagic) {
          throw new Error(`Unexpected magic: ${magic} while loading ${url}`);
        }
      }
      return buf;
    } catch (err) {
      lastErr = err;
      if (isCancelled?.()) {
        throw err;
      }
      if (err instanceof Error && err.message.startsWith('Asset not found (404)')) {
        throw err;
      }
      if (attempt < RETRY_DELAYS_MS.length) {
        await waitMs(RETRY_DELAYS_MS[attempt]);
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(`Failed to load ${url}`);
}

export async function loadGlbAssetContainer(
  url: string,
  scene: Scene,
): Promise<AssetContainer> {
  const buf = await fetchBinaryWithRetry(url, GLTF_BINARY_MAGIC, () => scene.isDisposed);
  if (scene.isDisposed) {
    throw new Error(`Scene disposed before loading ${url}`);
  }
  return LoadAssetContainerAsync(new Uint8Array(buf), scene, {
    pluginExtension: '.glb',
    name: extractGlbFilename(url),
  });
}

export async function importGlbMeshes(
  rootUrl: string,
  fileName: string,
  scene: Scene,
): Promise<ISceneLoaderAsyncResult> {
  const cleanRoot = rootUrl.endsWith('/') ? rootUrl : `${rootUrl}/`;
  const cleanFile = fileName.startsWith('/') ? fileName.slice(1) : fileName;
  const url = `${cleanRoot}${cleanFile}`;
  const buf = await fetchBinaryWithRetry(url, GLTF_BINARY_MAGIC, () => scene.isDisposed);
  if (scene.isDisposed) {
    throw new Error(`Scene disposed before importing ${url}`);
  }
  return SceneLoader.ImportMeshAsync('', '', new Uint8Array(buf), scene, null, '.glb', fileName);
}

