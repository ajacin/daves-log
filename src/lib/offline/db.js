const DB_PREFIX = 'falcons-offline'
const DB_VERSION = 1

/**
 * Offline data is scoped to a user. On a shared device, the next account must
 * not see the previous account's cached shopping list.
 */
function dbName(userId) {
  const safe = String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '')
  return safe ? `${DB_PREFIX}-${safe}` : null
}

function openDb(userId) {
  const name = dbName(userId)
  if (!name) {
    return Promise.reject(
      new Error('A signed-in user is required for offline storage')
    )
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION)
    request.onupgradeneeded = (event) => {
      const db = event.target.result
      if (!db.objectStoreNames.contains('shopping')) {
        db.createObjectStore('shopping', { keyPath: '$id' })
      }
      if (!db.objectStoreNames.contains('syncQueue')) {
        db.createObjectStore('syncQueue', { keyPath: 'id', autoIncrement: true })
      }
    }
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

function readAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly')
    const req = tx.objectStore(storeName).getAll()
    req.onsuccess = () => resolve(req.result || [])
    req.onerror = () => reject(req.error)
  })
}

async function write(db, storeName, mutate) {
  const tx = db.transaction(storeName, 'readwrite')
  mutate(tx.objectStore(storeName))
  return txDone(tx)
}

export async function getAllShoppingItems(userId) {
  const db = await openDb(userId)
  try {
    return await readAll(db, 'shopping')
  } finally {
    db.close()
  }
}

export async function putShoppingItem(userId, item) {
  const db = await openDb(userId)
  try {
    await write(db, 'shopping', (store) => store.put(item))
  } finally {
    db.close()
  }
}

export async function putShoppingItems(userId, items) {
  const db = await openDb(userId)
  try {
    await write(db, 'shopping', (store) => {
      items.forEach((item) => store.put(item))
    })
  } finally {
    db.close()
  }
}

/**
 * Replace the cached list in one transaction. Pending local items must be
 * included by the caller; this removes stale server items that were deleted.
 */
export async function replaceShoppingItems(userId, items) {
  const db = await openDb(userId)
  try {
    await write(db, 'shopping', (store) => {
      store.clear()
      items.forEach((item) => store.put(item))
    })
  } finally {
    db.close()
  }
}

export async function deleteShoppingItem(userId, id) {
  const db = await openDb(userId)
  try {
    await write(db, 'shopping', (store) => store.delete(id))
  } finally {
    db.close()
  }
}

export async function clearShoppingStore(userId) {
  const db = await openDb(userId)
  try {
    await write(db, 'shopping', (store) => store.clear())
  } finally {
    db.close()
  }
}

export async function getSyncQueue(userId) {
  const db = await openDb(userId)
  try {
    return await readAll(db, 'syncQueue')
  } finally {
    db.close()
  }
}

export async function addSyncOp(userId, op) {
  const db = await openDb(userId)
  try {
    await write(db, 'syncQueue', (store) =>
      store.add({ ...op, createdAt: Date.now() })
    )
  } finally {
    db.close()
  }
}

export async function removeSyncOp(userId, id) {
  const db = await openDb(userId)
  try {
    await write(db, 'syncQueue', (store) => store.delete(id))
  } finally {
    db.close()
  }
}

export async function getPendingSyncCount(userId) {
  const queue = await getSyncQueue(userId)
  return queue.length
}

/**
 * Delete a user's offline database. Call this on logout so a shared device
 * does not retain the previous account's shopping data.
 */
export function deleteOfflineDatabase(userId) {
  const name = dbName(userId)
  if (!name || typeof indexedDB === 'undefined') return Promise.resolve()

  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(name)
    request.onsuccess = () => resolve()
    request.onerror = () => resolve()
    request.onblocked = () => resolve()
  })
}

/**
 * Remove the pre-scoping cache. Older builds used one shared database name,
 * so its contents may belong to a different account on the same device.
 */
export function deleteLegacyOfflineDatabase() {
  if (typeof indexedDB === 'undefined') return Promise.resolve()

  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(DB_PREFIX)
    request.onsuccess = () => resolve()
    request.onerror = () => resolve()
    request.onblocked = () => resolve()
  })
}

export function isLocalId(id) {
  return typeof id === 'string' && id.startsWith('local_')
}

export function createLocalId() {
  return `local_${crypto.randomUUID()}`
}
