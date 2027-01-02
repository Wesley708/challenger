export interface SessionInfo {
  sessionId: string;
  lastSavedAt: string;
}

export interface SessionData extends SessionInfo {
  /** Full serialized game/app state — omitted from list responses. */
  state: Record<string, unknown>;
}

export interface SaveSessionRequest {
  /** Omit to create a new session; provide to update an existing one. */
  sessionId?: string;
  state: Record<string, unknown>;
}

export interface SaveSessionResult {
  sessionId: string;
  savedAt: string;
}
