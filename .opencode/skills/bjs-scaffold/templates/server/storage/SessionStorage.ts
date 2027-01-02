import type { SessionData, SessionInfo } from '../types/SessionTypes.js';

export interface SessionStorage {
  save(sessionId: string, data: SessionData): Promise<void>;
  load(sessionId: string): Promise<SessionData | null>;
  list(): Promise<SessionInfo[]>;
  delete(sessionId: string): Promise<void>;
}
