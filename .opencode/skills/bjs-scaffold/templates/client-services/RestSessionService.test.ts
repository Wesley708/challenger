import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { RestSessionService } from './RestSessionService';
import type { SaveSessionResult, SessionInfo } from './SessionService';

function mockFetch(body: unknown, status = 200): void {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : 'Error',
    json: () => Promise.resolve(body),
  }));
}

describe('RestSessionService', () => {
  let service: RestSessionService;

  beforeEach(() => {
    service = new RestSessionService();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('POSTs to /api/sessions and returns SaveSessionResult', async () => {
    const result: SaveSessionResult = { sessionId: 'abc-123', savedAt: '2026-06-13T10:00:00Z' };
    mockFetch(result, 201);

    const res = await service.saveSession({ foo: 'bar' });

    expect(res).toEqual(result);
    expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/sessions', expect.objectContaining({
      method: 'POST',
    }));
  });

  it('passes existing sessionId in body to enable update', async () => {
    mockFetch({ sessionId: 'existing-id', savedAt: '' }, 201);
    await service.saveSession({ foo: 'bar' }, 'existing-id');

    const fetchMock = vi.mocked(fetch);
    const body = JSON.parse((fetchMock.mock.calls[0]![1] as RequestInit).body as string) as Record<string, unknown>;
    expect(body['sessionId']).toBe('existing-id');
  });

  it('throws on non-OK save response', async () => {
    mockFetch({ error: 'Internal error' }, 500);
    await expect(service.saveSession({ foo: 'bar' })).rejects.toThrow(/Session save failed/);
  });

  it('GETs /api/sessions and returns SessionInfo[]', async () => {
    const sessions: SessionInfo[] = [{ sessionId: 's1', lastSavedAt: '2026-06-13T10:00:00Z' }];
    mockFetch(sessions);

    const result = await service.listSessions();
    expect(result).toEqual(sessions);
    expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/sessions');
  });

  it('throws on non-OK list response', async () => {
    mockFetch({}, 503);
    await expect(service.listSessions()).rejects.toThrow(/Session list failed/);
  });

  it('GETs /api/sessions/:id and returns state', async () => {
    mockFetch({ sessionId: 'abc', state: { foo: 'bar' } });

    const result = await service.loadSession('abc');
    expect(result).toEqual({ foo: 'bar' });
  });

  it('returns null on 404', async () => {
    mockFetch({ error: 'not found' }, 404);
    const result = await service.loadSession('nonexistent');
    expect(result).toBeNull();
  });

  it('throws on non-OK, non-404 load response', async () => {
    mockFetch({}, 500);
    await expect(service.loadSession('abc')).rejects.toThrow(/Session load failed/);
  });

  it('DELETEs /api/sessions/:id', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 204 }));
    await expect(service.deleteSession('abc')).resolves.not.toThrow();
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(
      '/api/sessions/abc', expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('treats 404 delete as success (idempotent)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }));
    await expect(service.deleteSession('gone')).resolves.not.toThrow();
  });
});
