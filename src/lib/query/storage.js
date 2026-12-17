/**
 * Persisted TanStack Query cache storage.
 *
 * Each signed-in user gets their own IndexedDB database
 * (`falcons-query-<userId>`), mirroring the offline shopping cache in
 * `src/lib/offline/db.js`. The cache never stores auth tokens; only query
 * results and their metadata are persisted. On logout (or user switch) the
 * whole database is deleted so a shared device cannot expose the previous
 * account's tasks or dates.
 */

const DB_PREFIX = 'falcons-query'
const STORE_NAME = 'kv'
const DB_VERSION = 1

// Incremented whenever a user's cache is deleted. Storage instances created
// before the deletion hold an older generation, so a throttled write that was
// already queued cannot recreate the database after logout.
const revokedGenerations = new Map()

export function queryDbName(userId) {
  const safe = String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '')
  return safe ? `${DB_PREFIX}-${safe}` : null
}

export function currentGeneration(userId) {
  const name = queryDbName(userId)
  if (!name) return 0
  return revokedGenerations.get(name) || 0
}

export function isQueryCacheAvailable(userId) {
  return (
    typeof indexedDB !== 'undefined' &&
    indexedDB !== null &&
    Boolean(queryDbName(userId))
  )
}

function openDb(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION)
    request.onupgradeneeded = (event) => {
      const db = event.target.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

/**
 * Returns an AsyncStorage-compatible adapter ({getItem, setItem, removeItem})
 * backed by the user's IndexedDB database, or null when IndexedDB is not
 * available (e.g. private browsing or Jest's default jsdom environment).
 * Storage failures are swallowed so persistence is best-effort and never
 * breaks the app.
 */
export function createUserQueryStorage(userId) {
  const name = queryDbName(userId)
  if (!name || typeof indexedDB === 'undefined' || indexedDB === null) {
    return null
  }

  const generation = currentGeneration(userId)
  const isRevoked = () =>
    (revokedGenerations.get(name) || 0) !== generation

  return {
    async getItem(key) {
      if (isRevoked()) return null
      try {
        const db = await openDb(name)
        try {
          const tx = db.transaction(STORE_NAME, 'readonly')
          const result = await requestResult(tx.objectStore(STORE_NAME).get(key))
          return result === undefined ? null : result
        } finally {
          db.close()
        }
      } catch {
        return null
      }
    },

    async setItem(key, value) {
      if (isRevoked()) return
      try {
        const db = await openDb(name)
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite')
          tx.objectStore(STORE_NAME).put(value, key)
          await txDone(tx)
        } finally {
          db.close()
        }
      } catch {
        /* persistence is best-effort */
      }
    },

    async removeItem(key) {
      if (isRevoked()) return
      try {
        const db = await openDb(name)
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite')
          tx.objectStore(STORE_NAME).delete(key)
          await txDone(tx)
        } finally {
          db.close()
        }
      } catch {
        /* persistence is best-effort */
      }
    },
  }
}

/**
 * Delete a user's persisted Query cache. Safe to call when IndexedDB is
 * unavailable, when the database does not exist, or multiple times.
 */
export function deleteUserQueryCache(userId) {
  const name = queryDbName(userId)
  if (!name) return Promise.resolve()

  revokedGenerations.set(name, (revokedGenerations.get(name) || 0) + 1)

  if (typeof indexedDB === 'undefined' || indexedDB === null) {
    return Promise.resolve()
  }

  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => resolve()
    request.onblocked = () => resolve()
  })
}
