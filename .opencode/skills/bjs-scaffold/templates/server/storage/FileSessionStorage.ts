import { readFile, writeFile, readdir, unlink, mkdir } from 'fs/promises';
import { join } from 'path';
import type { SessionStorage } from './SessionStorage.js';
import type { SessionData, SessionInfo } from '../types/SessionTypes.js';

/** UUID v4 format — the only session-id shape accepted as a file name. */
const SESSION_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class FileSessionStorage implements SessionStorage {
  constructor(private readonly storageDir: string) {}

  async save(sessionId: string, data: SessionData): Promise<void> {
    await mkdir(this.storageDir, { recursive: true });
    await writeFile(this.filePath(sessionId), JSON.stringify(data, null, 2), 'utf-8');
  }

  async load(sessionId: string): Promise<SessionData | null> {
    try {
      const raw = await readFile(this.filePath(sessionId), 'utf-8');
      return JSON.parse(raw) as SessionData;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  async list(): Promise<SessionInfo[]> {
    let files: string[];
    try {
      files = await readdir(this.storageDir);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }

    const results = await Promise.all(
      files
        .filter(f => f.endsWith('.json'))
        .map(async (f): Promise<SessionInfo | null> => {
          try {
            const data = await this.load(f.slice(0, -5));
            if (!data) return null;
            return { sessionId: data.sessionId, lastSavedAt: data.lastSavedAt };
          } catch {
            return null; // skip corrupt/invalid entries rather than failing the whole list
          }
        }),
    );

    return results
      .filter((s): s is SessionInfo => s !== null)
      .sort((a, b) => new Date(b.lastSavedAt).getTime() - new Date(a.lastSavedAt).getTime());
  }

  async delete(sessionId: string): Promise<void> {
    try {
      await unlink(this.filePath(sessionId));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }

  private filePath(sessionId: string): string {
    if (!SESSION_ID_RE.test(sessionId)) {
      throw new Error(`Invalid session ID: "${sessionId}"`);
    }
    return join(this.storageDir, `${sessionId}.json`);
  }
}
