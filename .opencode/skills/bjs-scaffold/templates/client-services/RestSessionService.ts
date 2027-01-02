import { Logger } from '../core/Logger';
import type { SessionService, SessionInfo, SaveSessionResult } from './SessionService';

const BASE = '/api/sessions';

export class RestSessionService implements SessionService {
  async saveSession(state: Record<string, unknown>, sessionId?: string): Promise<SaveSessionResult> {
    const res = await fetch(BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, state }),
    });

    if (!res.ok) {
      throw new Error(`Session save failed: ${res.status} ${res.statusText}`);
    }

    const result = (await res.json()) as SaveSessionResult;
    Logger.info('SessionService', `Saved session ${result.sessionId}`);
    return result;
  }

  async listSessions(): Promise<SessionInfo[]> {
    const res = await fetch(BASE);
    if (!res.ok) {
      throw new Error(`Session list failed: ${res.status} ${res.statusText}`);
    }
    return (await res.json()) as SessionInfo[];
  }

  async loadSession(sessionId: string): Promise<Record<string, unknown> | null> {
    const res = await fetch(`${BASE}/${encodeURIComponent(sessionId)}`);
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Session load failed: ${res.status} ${res.statusText}`);
    }

    const data = (await res.json()) as { state: Record<string, unknown> };
    Logger.info('SessionService', `Loaded session ${sessionId}`);
    return data.state;
  }

  async deleteSession(sessionId: string): Promise<void> {
    const res = await fetch(`${BASE}/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`Session delete failed: ${res.status} ${res.statusText}`);
    }
    Logger.info('SessionService', `Deleted session ${sessionId}`);
  }
}
