import express from 'express';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { ServerLogger } from './Logger.js';

const PORT      = Number(process.env['PORT'] ?? 3099);
const __dirname = dirname(fileURLToPath(import.meta.url));

const app = express();
app.use(express.json({ limit: '10mb' }));

// CORS for local dev — Vite's dev-time proxy (vite.config.ts) means production never needs this.
app.use((_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  next();
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));

// Additional routes registered here — see bjs-feature --kind backend to add one.

if (process.env['NODE_ENV'] === 'production') {
  const DIST_DIR = join(__dirname, '..');
  app.use(express.static(DIST_DIR));
  app.get('*', (_req, res) => res.sendFile(join(DIST_DIR, 'index.html')));
}

app.listen(PORT, () => {
  ServerLogger.info('Server', `Listening on http://localhost:${PORT}`);
});
