import { Router } from 'express';
import type { Request, Response } from 'express';
import { randomUUID } from 'crypto';
import type { SessionStorage } from '../storage/SessionStorage.js';
import type { SaveSessionRequest, SessionData } from '../types/SessionTypes.js';
import { ServerLogger } from '../Logger.js';

export function createSessionRouter(storage: SessionStorage): Router {
  const router = Router();

  // GET /api/sessions — list all sessions (metadata only, no state payload)
  router.get('/', async (_req: Request, res: Response): Promise<void> => {
    try {
      res.json(await storage.list());
    } catch (e) {
      ServerLogger.error('sessions', 'list failed', e);
      res.status(500).json({ error: 'Failed to list sessions' });
    }
  });

  // POST /api/sessions — create or update a session
  router.post('/', async (req: Request, res: Response): Promise<void> => {
    try {
      const body = req.body as SaveSessionRequest;
      if (!body?.state || typeof body.state !== 'object') {
        res.status(400).json({ error: 'Missing or invalid state payload' });
        return;
      }

      const sessionId = body.sessionId ?? randomUUID();
      const savedAt = new Date().toISOString();
      const data: SessionData = { sessionId, lastSavedAt: savedAt, state: body.state };

      await storage.save(sessionId, data);
      ServerLogger.info('sessions', `Saved session ${sessionId}`);
      res.status(201).json({ sessionId, savedAt });
    } catch (e) {
      ServerLogger.error('sessions', 'save failed', e);
      res.status(500).json({ error: 'Failed to save session' });
    }
  });

  // GET /api/sessions/:id — load full session (includes state payload)
  router.get('/:id', async (req: Request, res: Response): Promise<void> => {
    try {
      const data = await storage.load(req.params['id'] ?? '');
      if (!data) {
        res.status(404).json({ error: 'Session not found' });
        return;
      }
      res.json(data);
    } catch (e) {
      ServerLogger.error('sessions', `load failed for ${req.params['id']}`, e);
      res.status(500).json({ error: 'Failed to load session' });
    }
  });

  // DELETE /api/sessions/:id — remove a session
  router.delete('/:id', async (req: Request, res: Response): Promise<void> => {
    try {
      await storage.delete(req.params['id'] ?? '');
      ServerLogger.info('sessions', `Deleted session ${req.params['id']}`);
      res.status(204).send();
    } catch (e) {
      ServerLogger.error('sessions', `delete failed for ${req.params['id']}`, e);
      res.status(500).json({ error: 'Failed to delete session' });
    }
  });

  return router;
}
