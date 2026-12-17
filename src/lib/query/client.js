import { QueryClient } from '@tanstack/react-query'
import { isPermissionError } from './errors'

// Cache defaults are tuned for the Appwrite Free plan: reuse fresh data for a
// few minutes, keep inactive data for a day (matching persisted maxAge), retry
// transient failures twice, refetch when connectivity returns, and never
// refetch just because the window regained focus (each refetch is a billed
// read).
export const QUERY_STALE_TIME = 2 * 60 * 1000
export const QUERY_GC_TIME = 24 * 60 * 60 * 1000
export const QUERY_RETRY = 2

/**
 * Retry transient failures up to QUERY_RETRY times. Permission failures (and
 * other permanent client errors such as explicit 400/401/404) are retried at
 * most 0 times so a denied request does not burn the read budget.
 */
export function shouldRetryQuery(failureCount, error) {
  if (isPermissionError(error)) return false
  const code = Number(error?.code)
  if (code === 400 || code === 401 || code === 404) return false
  return failureCount < QUERY_RETRY
}

export function createAppQueryClient({ queries = {}, mutations = {}, ...rest } = {}) {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: QUERY_STALE_TIME,
        gcTime: QUERY_GC_TIME,
        retry: shouldRetryQuery,
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
        ...queries,
      },
      mutations: {
        retry: false,
        ...mutations,
      },
    },
    ...rest,
  })
}
