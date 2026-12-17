import {
  addSyncOp,
  createLocalId,
  deleteShoppingItem,
  getAllShoppingItems,
  getPendingSyncCount,
  getSyncQueue,
  isLocalId,
  putShoppingItem,
  replaceShoppingItems,
  removeSyncOp
} from './db'
import { SHOPPING_WORKSPACE_ID } from '../constants/workspaces'
import { effectiveWorkspaceId } from '../workspaces/scope'

/**
 * Refresh the cached shopping list from the server.
 *
 * Pending local items are preserved; everything else in the cache is replaced
 * so items deleted on the server (or on another device) do not linger.
 */
export async function cacheShoppingFromServer (userId, tasks) {
  if (!userId) return

  const shopping = (tasks || []).filter(
    (task) => effectiveWorkspaceId(task) === SHOPPING_WORKSPACE_ID
  )
  const cached = await getAllShoppingItems(userId)
  const pending = cached.filter(
    (item) => item._pending && isLocalId(item.$id)
  )

  const merged = new Map()
  shopping.forEach((item) => merged.set(item.$id, item))
  pending.forEach((item) => {
    if (!merged.has(item.$id)) merged.set(item.$id, item)
  })

  await replaceShoppingItems(userId, [...merged.values()])
}

export async function loadCachedShopping (userId) {
  if (!userId) return []
  const items = await getAllShoppingItems(userId)
  return items.sort(
    (a, b) => new Date(b.$createdAt || b.entryDate || 0) - new Date(a.$createdAt || a.entryDate || 0)
  )
}

export async function offlineAddShoppingItem (userId, payload) {
  if (!userId) return null

  const localId = createLocalId()
  const now = new Date().toISOString()
  const item = {
    $id: localId,
    ...payload,
    workspaceId: SHOPPING_WORKSPACE_ID,
    completed: false,
    entryDate: now,
    $createdAt: now,
    $updatedAt: now,
    _pending: true
  }
  await putShoppingItem(userId, item)
  await addSyncOp(userId, {
    op: 'create',
    localId,
    payload: { ...payload, workspaceId: SHOPPING_WORKSPACE_ID }
  })
  return item
}

export async function offlineToggleShoppingItem (userId, id, completed) {
  if (!userId) return null

  const items = await getAllShoppingItems(userId)
  const item = items.find((i) => i.$id === id)
  if (!item) return null

  const now = new Date().toISOString()
  const updated = {
    ...item,
    completed,
    completedAt: completed ? now : null,
    $updatedAt: now,
    _pending: true
  }
  await putShoppingItem(userId, updated)

  if (isLocalId(id)) {
    const queue = await getSyncQueue(userId)
    for (const entry of queue) {
      if (entry.localId === id) await removeSyncOp(userId, entry.id)
    }
    await addSyncOp(userId, {
      op: 'create',
      localId: id,
      payload: {
        title: updated.title,
        description: updated.description || '',
        tags: updated.tags,
        completed: updated.completed,
        completedAt: updated.completedAt,
        dueDate: updated.dueDate || null,
        entryDate: updated.entryDate,
        userId: updated.userId,
        userName: updated.userName,
        workspaceId: updated.workspaceId || SHOPPING_WORKSPACE_ID
      }
    })
  } else {
    await addSyncOp(userId, {
      op: 'update',
      taskId: id,
      updates: { completed, completedAt: completed ? now : null }
    })
  }

  return updated
}

export async function offlineDeleteShoppingItem (userId, id) {
  if (!userId) return

  await deleteShoppingItem(userId, id)
  if (isLocalId(id)) {
    const queue = await getSyncQueue(userId)
    for (const entry of queue) {
      if (entry.localId === id) {
        await removeSyncOp(userId, entry.id)
      }
    }
  } else {
    await addSyncOp(userId, { op: 'delete', taskId: id })
  }
}

export async function flushShoppingSync (userId, ideas) {
  if (!userId || !navigator.onLine || !ideas) {
    return { synced: 0, failed: 0 }
  }

  const queue = await getSyncQueue(userId)
  if (queue.length === 0) return { synced: 0, failed: 0 }

  let synced = 0
  let failed = 0

  for (const entry of queue) {
    try {
      if (entry.op === 'create') {
        const success = await ideas.add(
          {
            ...entry.payload,
            workspaceId: entry.payload?.workspaceId || SHOPPING_WORKSPACE_ID
          },
          { source: 'offline-sync' }
        )
        if (success) {
          if (entry.localId) await deleteShoppingItem(userId, entry.localId)
          await removeSyncOp(userId, entry.id)
          synced++
        } else {
          failed++
        }
      } else if (entry.op === 'update') {
        const success = await ideas.update(entry.taskId, entry.updates, { source: 'offline-sync' })
        if (success) {
          await removeSyncOp(userId, entry.id)
          synced++
        } else {
          failed++
        }
      } else if (entry.op === 'delete') {
        const success = await ideas.remove(entry.taskId, { source: 'offline-sync' })
        if (success) {
          await removeSyncOp(userId, entry.id)
          synced++
        } else {
          failed++
        }
      }
    } catch (err) {
      console.error('[offline sync]', entry.op, err)
      failed++
    }
  }

  // Each add/update/remove already updates IdeasProvider state from its write
  // response, and the hook re-caches when that state changes. Do not re-read
  // the whole task collection just to flush offline shopping changes.

  return { synced, failed }
}

export { getPendingSyncCount }
