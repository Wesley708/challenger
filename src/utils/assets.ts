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
