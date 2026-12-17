import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { persistQueryClient } from '@tanstack/query-persist-client-core'
import {
  createUserQueryStorage,
  deleteUserQueryCache,
  isQueryCacheAvailable,
} from './storage'

export const QUERY_CACHE_KEY = 'tanstack-query-cache'
// Matches the QueryClient's gcTime: persisted data older than a day is dropped.
export const QUERY_CACHE_MAX_AGE = 24 * 60 * 60 * 1000
// Bump when the shape of cached queries changes so old persisted data is
// discarded instead of hydrated into a newer app version.
export const QUERY_CACHE_BUSTER = 'daves-log-query-v1'

export function createUserPersister(userId, { throttleTime = 1000 } = {}) {
  const storage = createUserQueryStorage(userId)
  if (!storage) return null
  return createAsyncStoragePersister({
    storage,
    key: QUERY_CACHE_KEY,
    throttleTime,
  })
}

/**
 * Restore the user's persisted cache and subscribe to future QueryCache
 * changes. Returns { unsubscribe, restored } where `restored` resolves once
 * hydration (or expiry cleanup) has finished. When IndexedDB is unavailable
 * this is a no-op so the app still works without persistence.
 */
export function restoreAndPersistUserCache(
  queryClient,
  userId,
  { throttleTime = 1000, maxAge = QUERY_CACHE_MAX_AGE, buster = QUERY_CACHE_BUSTER } = {}
) {
  const persister = createUserPersister(userId, { throttleTime })
  if (!persister) {
    return { unsubscribe: () => {}, restored: Promise.resolve() }
  }

  const [unsubscribe, restored] = persistQueryClient({
    queryClient,
    persister,
    maxAge,
    buster,
  })

  return { unsubscribe, restored }
}

export { deleteUserQueryCache, isQueryCacheAvailable }
