import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const rawBase = process.env.VITE_BASE_PATH;
  const base = rawBase ? `${rawBase.replace(/\/+$/, '')}/` : './';

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(process.cwd(), 'dist');
          const srcAssets = path.resolve(process.cwd(), 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // Ensure 404.html and .nojekyll exist in dist for GitHub Pages
          const indexHtml = path.resolve(distDir, 'index.html');
          const notFoundHtml = path.resolve(distDir, '404.html');
          if (fs.existsSync(indexHtml) && !fs.existsSync(notFoundHtml)) {
            fs.copyFileSync(indexHtml, notFoundHtml);
          }
          const noJekyll = path.resolve(distDir, '.nojekyll');
          if (fs.existsSync(distDir) && !fs.existsSync(noJekyll)) {
            fs.writeFileSync(noJekyll, '');
          }
          // Strip dev-only Blender sources and preview/reference images from dist
          const distAistudio = path.resolve(distDir, 'assets/aistudio');
          if (fs.existsSync(distAistudio)) {
            fs.rmSync(distAistudio, {recursive: true, force: true});
          }
          const distAssetsDir = path.resolve(distDir, 'assets');
          if (fs.existsSync(distAssetsDir)) {
            for (const entry of fs.readdirSync(distAssetsDir)) {
              if (/^(blender_preview|i30_preview).*\.png$/i.test(entry)) {
                fs.rmSync(path.resolve(distAssetsDir, entry), {force: true});
              }
            }
          }
          const distModelsDir = path.resolve(distDir, 'models');
          if (fs.existsSync(distModelsDir)) {
            for (const entry of fs.readdirSync(distModelsDir)) {
              if (/\.blend\d*$/i.test(entry)) {
                fs.rmSync(path.resolve(distModelsDir, entry), {force: true});
              }
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(process.cwd(), '.'),
      },
    },
    optimizeDeps: {
      exclude: ['@babylonjs/havok'],
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      allowedHosts: true as const,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
