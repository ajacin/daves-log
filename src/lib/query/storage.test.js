import { IDBFactory } from 'fake-indexeddb';
import {
  createUserQueryStorage,
  currentGeneration,
  deleteUserQueryCache,
  isQueryCacheAvailable,
  queryDbName,
} from './storage';

describe('query cache storage', () => {
  beforeEach(() => {
    global.indexedDB = new IDBFactory();
  });

  afterEach(() => {
    delete global.indexedDB;
  });

  it('derives a sanitized per-user database name', () => {
    expect(queryDbName('user-1')).toBe('falcons-query-user-1');
    expect(queryDbName('user/with?chars')).toBe('falcons-query-userwithchars');
    expect(queryDbName('')).toBeNull();
    expect(queryDbName(null)).toBeNull();
  });

  it('reports availability only with IndexedDB and a user id', () => {
    expect(isQueryCacheAvailable('user-1')).toBe(true);
    expect(isQueryCacheAvailable(null)).toBe(false);
    expect(createUserQueryStorage(null)).toBeNull();

    delete global.indexedDB;
    expect(isQueryCacheAvailable('user-1')).toBe(false);
    expect(createUserQueryStorage('user-1')).toBeNull();
  });

  it('isolates cached values per user database', async () => {
    const storageA = createUserQueryStorage('user-a');
    const storageB = createUserQueryStorage('user-b');

    await storageA.setItem('tanstack-query-cache', '{"user":"a"}');
    await storageB.setItem('tanstack-query-cache', '{"user":"b"}');

    expect(await storageA.getItem('tanstack-query-cache')).toBe(
      '{"user":"a"}'
    );
    expect(await storageB.getItem('tanstack-query-cache')).toBe(
      '{"user":"b"}'
    );

    await storageA.removeItem('tanstack-query-cache');
    expect(await storageA.getItem('tanstack-query-cache')).toBeNull();
    expect(await storageB.getItem('tanstack-query-cache')).toBe(
      '{"user":"b"}'
    );
  });

  it('returns null for missing keys and missing databases', async () => {
    const storage = createUserQueryStorage('user-empty');
    expect(await storage.getItem('tanstack-query-cache')).toBeNull();
  });

  it('deletes only the requested user cache', async () => {
    const storageA = createUserQueryStorage('user-a');
    const storageB = createUserQueryStorage('user-b');
    await storageA.setItem('tanstack-query-cache', 'a');
    await storageB.setItem('tanstack-query-cache', 'b');

    await deleteUserQueryCache('user-a');

    const freshA = createUserQueryStorage('user-a');
    expect(await freshA.getItem('tanstack-query-cache')).toBeNull();
    expect(await storageB.getItem('tanstack-query-cache')).toBe('b');
  });

  it('revokes earlier storage instances so queued writes cannot recreate a deleted cache', async () => {
    const beforeLogout = createUserQueryStorage('user-a');
    await beforeLogout.setItem('tanstack-query-cache', 'old');
    const generationBefore = currentGeneration('user-a');

    await deleteUserQueryCache('user-a');
    expect(currentGeneration('user-a')).toBe(generationBefore + 1);

    // Simulate a throttled persist firing after logout deleted the database.
    await beforeLogout.setItem('tanstack-query-cache', 'stale-after-logout');
    expect(await beforeLogout.getItem('tanstack-query-cache')).toBeNull();

    const afterLogout = createUserQueryStorage('user-a');
    expect(await afterLogout.getItem('tanstack-query-cache')).toBeNull();

    await afterLogout.setItem('tanstack-query-cache', 'new-session');
    expect(await afterLogout.getItem('tanstack-query-cache')).toBe(
      'new-session'
    );
  });

  it('handles delete gracefully without IndexedDB or a user id', async () => {
    await expect(deleteUserQueryCache(null)).resolves.toBeUndefined();
    delete global.indexedDB;
    await expect(deleteUserQueryCache('user-a')).resolves.toBeUndefined();
  });
});
