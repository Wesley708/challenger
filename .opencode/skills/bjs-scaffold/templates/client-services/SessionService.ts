export interface SessionInfo {
  sessionId: string;
  lastSavedAt: string;
}

export interface SaveSessionResult {
  sessionId: string;
  savedAt: string;
}

// Defines its own SessionInfo/SaveSessionResult rather than importing from
// server/types/SessionTypes.ts — client and server have separate tsconfig
// roots (see bjs-reference/reference/project-structure/server-structure.md),
// so this small duplication keeps the client compilable without the server
// tree in scope.
export interface SessionService {
  /** Persist the current state. Pass sessionId to update an existing session. */
  saveSession(state: Record<string, unknown>, sessionId?: string): Promise<SaveSessionResult>;
  /** Return all available sessions (metadata only, no full state). */
  listSessions(): Promise<SessionInfo[]>;
  /** Restore a previously saved session's state. */
  loadSession(sessionId: string): Promise<Record<string, unknown> | null>;
  /** Permanently remove a saved session. */
  deleteSession(sessionId: string): Promise<void>;
}
