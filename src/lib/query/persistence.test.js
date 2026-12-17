import { IDBFactory } from 'fake-indexeddb';
import { persistQueryClientSave } from '@tanstack/query-persist-client-core';
import { createAppQueryClient } from './client';
import { taskQueryKey } from './keys';
import {
  createUserPersister,
  QUERY_CACHE_BUSTER,
  QUERY_CACHE_KEY,
  QUERY_CACHE_MAX_AGE,
  restoreAndPersistUserCache,
} from './persistence';
import { createUserQueryStorage } from './storage';

async function waitForPersisted(userId, predicate = (value) => Boolean(value)) {
  const storage = createUserQueryStorage(userId);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = await storage.getItem(QUERY_CACHE_KEY);
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('Timed out waiting for persisted query cache');
}

async function seedCache(userId, key, data, queryClientOptions = {}) {
  const client = createAppQueryClient({
    queries: { retry: false, staleTime: 60 * 1000, ...queryClientOptions },
  });
  await client.query({ queryKey: key, queryFn: async () => data });
  const persister = createUserPersister(userId, { throttleTime: 0 });
  await persistQueryClientSave({
    queryClient: client,
    persister,
    buster: QUERY_CACHE_BUSTER,
  });
}

describe('query cache persistence', () => {
  beforeEach(() => {
    global.indexedDB = new IDBFactory();
  });

  afterEach(() => {
    delete global.indexedDB;
  });

  it('returns a null persister when IndexedDB is unavailable', async () => {
    delete global.indexedDB;
    expect(createUserPersister('user-1')).toBeNull();

    const client = createAppQueryClient();
    const { unsubscribe, restored } = restoreAndPersistUserCache(
      client,
      'user-1',
      { throttleTime: 0 }
    );
    await expect(restored).resolves.toBeUndefined();
    expect(typeof unsubscribe).toBe('function');
    expect(() => unsubscribe()).not.toThrow();
  });

  it('persists a user query and restores it into a fresh client without fetching', async () => {
    const key = taskQueryKey('user-1');
    const data = [{ $id: 'task-1', title: 'Cached task' }];
    const first = createAppQueryClient({
      queries: { retry: false, staleTime: 60 * 1000 },
    });
    const { unsubscribe, restored } = restoreAndPersistUserCache(
      first,
      'user-1',
      { throttleTime: 0 }
    );
    await restored;

    const firstFetch = jest.fn().mockResolvedValue(data);
    await first.query({ queryKey: key, queryFn: firstFetch });

    const stored = await waitForPersisted(
      'user-1',
      (value) => Boolean(value && value.includes('Cached task'))
    );
    const parsed = JSON.parse(stored);
    expect(parsed.buster).toBe(QUERY_CACHE_BUSTER);
    expect(parsed.clientState.queries[0].queryKey).toEqual(key);
    unsubscribe();

    const second = createAppQueryClient({
      queries: { retry: false, staleTime: 60 * 1000 },
    });
    const secondRestore = restoreAndPersistUserCache(second, 'user-1', {
      throttleTime: 0,
    });
    await secondRestore.restored;

    expect(second.getQueryData(key)).toEqual(data);
    const secondFetch = jest.fn();
    await expect(
      second.query({ queryKey: key, queryFn: secondFetch })
    ).resolves.toEqual(data);
    expect(secondFetch).not.toHaveBeenCalled();
    secondRestore.unsubscribe();
  });

  it('does not restore one user cache into another user storage', async () => {
    const key = taskQueryKey('user-1');
    await seedCache('user-1', key, [{ $id: 'task-1' }]);

    const otherClient = createAppQueryClient({ queries: { retry: false } });
    const other = restoreAndPersistUserCache(otherClient, 'user-2', {
      throttleTime: 0,
    });
    await other.restored;

    expect(otherClient.getQueryData(key)).toBeUndefined();
    other.unsubscribe();
  });

  it('discards persisted data older than maxAge', async () => {
    const key = taskQueryKey('user-1');
    await seedCache('user-1', key, [{ $id: 'task-1' }]);
    const storage = createUserQueryStorage('user-1');
    const stored = JSON.parse(await storage.getItem(QUERY_CACHE_KEY));
    stored.timestamp = Date.now() - QUERY_CACHE_MAX_AGE - 1000;
    await storage.setItem(QUERY_CACHE_KEY, JSON.stringify(stored));

    const client = createAppQueryClient({ queries: { retry: false } });
    const { unsubscribe, restored } = restoreAndPersistUserCache(
      client,
      'user-1',
      { throttleTime: 0 }
    );
    await restored;

    expect(client.getQueryData(key)).toBeUndefined();
    expect(await storage.getItem(QUERY_CACHE_KEY)).toBeNull();
    unsubscribe();
  });

  it('discards persisted data with an outdated buster', async () => {
    const key = taskQueryKey('user-1');
    await seedCache('user-1', key, [{ $id: 'task-1' }]);
    const storage = createUserQueryStorage('user-1');
    const stored = JSON.parse(await storage.getItem(QUERY_CACHE_KEY));
    stored.buster = 'older-app-version';
    await storage.setItem(QUERY_CACHE_KEY, JSON.stringify(stored));

    const client = createAppQueryClient({ queries: { retry: false } });
    const { unsubscribe, restored } = restoreAndPersistUserCache(
      client,
      'user-1',
      { throttleTime: 0 }
    );
    await restored;

    expect(client.getQueryData(key)).toBeUndefined();
    expect(await storage.getItem(QUERY_CACHE_KEY)).toBeNull();
    unsubscribe();
  });

  it('resolves restore with an empty cache when nothing was persisted', async () => {
    const client = createAppQueryClient({ queries: { retry: false } });
    const { unsubscribe, restored } = restoreAndPersistUserCache(
      client,
      'user-new',
      { throttleTime: 0 }
    );
    await expect(restored).resolves.toBeUndefined();
    expect(client.getQueryCache().getAll()).toHaveLength(0);
    unsubscribe();
  });
});
