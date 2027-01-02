// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { tmpdir } from 'os';
import { mkdir, rm } from 'fs/promises';
import { join } from 'path';
import { FileSessionStorage } from './FileSessionStorage';
import type { SessionData } from '../types/SessionTypes';

function makeSession(overrides: Partial<SessionData> = {}): SessionData {
  return {
    sessionId: '550e8400-e29b-41d4-a716-446655440000',
    lastSavedAt: '2026-06-13T10:00:00.000Z',
    state: { version: 1 },
    ...overrides,
  };
}

describe('FileSessionStorage', () => {
  let dir: string;
  let storage: FileSessionStorage;

  beforeEach(async () => {
    dir = join(tmpdir(), `fss-test-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    await mkdir(dir, { recursive: true });
    storage = new FileSessionStorage(dir);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('saves and loads a session roundtrip', async () => {
    const session = makeSession();
    await storage.save(session.sessionId, session);
    const loaded = await storage.load(session.sessionId);
    expect(loaded).toEqual(session);
  });

  it('load returns null for missing session', async () => {
    const result = await storage.load('00000000-0000-0000-0000-000000000000');
    expect(result).toBeNull();
  });

  it('overwrites an existing session on save', async () => {
    const session = makeSession();
    await storage.save(session.sessionId, session);
    const updated = { ...session, state: { version: 2 } };
    await storage.save(session.sessionId, updated);
    const loaded = await storage.load(session.sessionId);
    expect(loaded?.state).toEqual({ version: 2 });
  });

  it('list returns empty array when directory is empty', async () => {
    expect(await storage.list()).toEqual([]);
  });

  it('list returns empty array when storage dir does not exist', async () => {
    const nonExistent = new FileSessionStorage(join(tmpdir(), 'no-such-dir-xyz'));
    expect(await nonExistent.list()).toEqual([]);
  });

  it('list returns SessionInfo (no state field) sorted newest-first', async () => {
    const a = makeSession({
      sessionId: 'aaaaaaaa-0000-0000-0000-000000000001',
      lastSavedAt: '2026-06-13T08:00:00.000Z',
    });
    const b = makeSession({
      sessionId: 'bbbbbbbb-0000-0000-0000-000000000002',
      lastSavedAt: '2026-06-13T10:00:00.000Z',
    });
    await storage.save(a.sessionId, a);
    await storage.save(b.sessionId, b);

    const list = await storage.list();
    expect(list).toHaveLength(2);
    expect(list[0].sessionId).toBe(b.sessionId); // newest first
    expect(list[1].sessionId).toBe(a.sessionId);
    expect('state' in list[0]).toBe(false);
  });

  it('delete removes the session', async () => {
    const session = makeSession();
    await storage.save(session.sessionId, session);
    await storage.delete(session.sessionId);
    expect(await storage.load(session.sessionId)).toBeNull();
  });

  it('delete is idempotent for non-existent session', async () => {
    await expect(
      storage.delete('00000000-0000-0000-0000-000000000000'),
    ).resolves.not.toThrow();
  });

  it('rejects session IDs that are not valid UUIDs', async () => {
    await expect(storage.load('../secrets')).rejects.toThrow(/Invalid session ID/);
    await expect(storage.save('../evil', makeSession())).rejects.toThrow(/Invalid session ID/);
    await expect(storage.delete('../../etc/passwd')).rejects.toThrow(/Invalid session ID/);
  });
});
