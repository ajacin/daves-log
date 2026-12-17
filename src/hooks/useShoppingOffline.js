import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'react-hot-toast'
import { useIdeas } from '../lib/context/ideas'
import { useUser } from '../lib/context/user'
import { useOnlineStatus } from './useOnlineStatus'
import { SHOPPING_WORKSPACE_ID } from '../lib/constants/workspaces'
import { effectiveWorkspaceId } from '../lib/workspaces/scope'
import {
  cacheShoppingFromServer,
  flushShoppingSync,
  getPendingSyncCount,
  loadCachedShopping,
  offlineAddShoppingItem,
  offlineDeleteShoppingItem,
  offlineToggleShoppingItem
} from '../lib/offline/shoppingSync'
import { deleteLegacyOfflineDatabase } from '../lib/offline/db'

export function useShoppingOffline () {
  const ideas = useIdeas()
  const { current: user } = useUser()
  const userId = user?.$id || null
  const isOnline = useOnlineStatus()

  const [cachedItems, setCachedItems] = useState([])
  const [cacheReady, setCacheReady] = useState(false)
  const [pendingCount, setPendingCount] = useState(0)
  const [isSyncing, setIsSyncing] = useState(false)
  const wasOffline = useRef(!navigator.onLine)

  const refreshCache = useCallback(async () => {
    if (!userId) {
      setCachedItems([])
      setPendingCount(0)
      setCacheReady(true)
      return
    }

    const items = await loadCachedShopping(userId)
    setCachedItems(items)
    const count = await getPendingSyncCount(userId)
    setPendingCount(count)
    setCacheReady(true)
  }, [userId])

  const syncNow = useCallback(async () => {
    if (!isOnline || !userId || isSyncing) return { synced: 0 }
    setIsSyncing(true)
    try {
      const result = await flushShoppingSync(userId, ideas)
      await refreshCache()
      return result
    } finally {
      setIsSyncing(false)
    }
  }, [ideas, isOnline, isSyncing, userId, refreshCache])

  // Remove the old unscoped cache once, then load this user's cache.
  useEffect(() => {
    deleteLegacyOfflineDatabase().finally(refreshCache)
  }, [refreshCache])

  // Fetch from server when online.
  const ideasHasLoaded = ideas.hasLoaded
  const ideasInit = ideas.init
  useEffect(() => {
    if (!isOnline || !userId) return
    if (!ideasHasLoaded) {
      ideasInit()
    }
  }, [isOnline, userId, ideasHasLoaded, ideasInit])

  // Persist server shopping items to the user's cache when ideas update.
  const currentIdeas = ideas.current
  useEffect(() => {
    if (!isOnline || !userId || ideas.isLoading) return
    cacheShoppingFromServer(userId, currentIdeas).then(refreshCache)
  }, [isOnline, userId, ideas.isLoading, currentIdeas, refreshCache])

  // Sync when coming back online.
  useEffect(() => {
    if (isOnline && wasOffline.current) {
      wasOffline.current = false
      syncNow().then((result) => {
        if (result?.synced > 0) {
          toast.success(
            `Synced ${result.synced} shopping change${result.synced === 1 ? '' : 's'}`
          )
        }
      })
    }
    if (!isOnline) wasOffline.current = true
  }, [isOnline, syncNow])

  // Sync any pending ops on initial load when online.
  useEffect(() => {
    if (!isOnline || !userId) return
    getPendingSyncCount(userId).then((count) => {
      if (count > 0) syncNow()
    })
  }, [isOnline, userId, syncNow])

  const shoppingItems = isOnline
    ? mergeOnlineAndLocal(ideas.current, cachedItems)
    : cachedItems.filter(isShoppingTask)

  const addItem = useCallback(async (payload) => {
    if (!userId) return false

    const payloadWithWorkspace = {
      ...payload,
      workspaceId: SHOPPING_WORKSPACE_ID
    }

    if (isOnline) {
      const success = await ideas.add(payloadWithWorkspace, { source: 'shopping-list' })
      if (success) await refreshCache()
      return success
    }

    await offlineAddShoppingItem(userId, payloadWithWorkspace)
    await refreshCache()
    return true
  }, [ideas, isOnline, userId, refreshCache])

  const toggleItem = useCallback(async (id) => {
    if (!userId) return false

    const item = shoppingItems.find((i) => i.$id === id)
    if (!item) return false

    const newCompleted = !item.completed

    if (isOnline && !isLocalIdCheck(id)) {
      const success = await ideas.toggleComplete(id)
      if (success) await refreshCache()
      return success
    }

    await offlineToggleShoppingItem(userId, id, newCompleted)
    await refreshCache()
    return true
  }, [ideas, isOnline, userId, shoppingItems, refreshCache])

  const deleteItem = useCallback(async (id) => {
    if (!userId) return false

    if (isOnline && !isLocalIdCheck(id)) {
      const success = await ideas.remove(id, { source: 'shopping-list' })
      if (success) await refreshCache()
      return success
    }

    await offlineDeleteShoppingItem(userId, id)
    await refreshCache()
    return true
  }, [ideas, isOnline, userId, refreshCache])

  const isLoading = !cacheReady && ideas.isLoading

  return {
    shoppingItems: shoppingItems.filter((t) => t.tags?.includes('shopping')),
    isOnline,
    isLoading,
    pendingCount,
    isSyncing,
    syncNow,
    addItem,
    toggleItem,
    deleteItem
  }
}

function isLocalIdCheck (id) {
  return typeof id === 'string' && id.startsWith('local_')
}

function isShoppingTask (task) {
  return effectiveWorkspaceId(task) === SHOPPING_WORKSPACE_ID
}

function mergeOnlineAndLocal (serverTasks, cached) {
  const shopping = serverTasks.filter(isShoppingTask)
  const serverIds = new Set(shopping.map((t) => t.$id))
  const pendingLocal = cached.filter(
    (t) =>
      t._pending &&
      t.$id?.startsWith('local_') &&
      !serverIds.has(t.$id) &&
      isShoppingTask(t)
  )
  return [...pendingLocal, ...shopping]
}
