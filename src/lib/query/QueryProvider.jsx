import { useEffect, useRef, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { useUser } from '../context/user'
import { createAppQueryClient } from './client'
import {
  deleteUserQueryCache,
  isQueryCacheAvailable,
  restoreAndPersistUserCache,
} from './persistence'

/**
 * Inner provider keyed by user id. Each user gets a fresh QueryClient and a
 * per-user persisted cache. Children wait for cache hydration so the first
 * render can use persisted data without firing an unnecessary network read.
 */
export function UserQueryProvider({
  userId,
  children,
  createClient = createAppQueryClient,
  persistOptions,
}) {
  const [client] = useState(() => createClient())
  const [restored, setRestored] = useState(
    () => !userId || !isQueryCacheAvailable(userId)
  )

  useEffect(() => {
    if (!userId) {
      setRestored(true)
      return undefined
    }

    let active = true
    const { unsubscribe, restored: restoring } = restoreAndPersistUserCache(
      client,
      userId,
      persistOptions
    )

    restoring
      .then(() => {
        if (active) setRestored(true)
      })
      .catch(() => {
        if (active) setRestored(true)
      })

    return () => {
      active = false
      unsubscribe()
    }
  }, [client, userId, persistOptions])

  if (!restored) return null

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>
}

/**
 * Root Query provider. Must sit inside UserProvider so it can scope the
 * QueryClient and persisted cache to the signed-in account. Changing or
 * clearing the user unmounts the previous client (via key) and deletes the
 * previous account's persisted database.
 */
export function AppQueryProvider({ children, ...props }) {
  const { current: user } = useUser()
  const userId = user?.$id || null
  const previousUserIdRef = useRef(null)

  useEffect(() => {
    const previous = previousUserIdRef.current
    previousUserIdRef.current = userId
    if (previous && previous !== userId) {
      deleteUserQueryCache(previous).catch(() => {
        /* cache cleanup is best-effort */
      })
    }
  }, [userId])

  return (
    <UserQueryProvider key={userId || 'anonymous'} userId={userId} {...props}>
      {children}
    </UserQueryProvider>
  )
}
