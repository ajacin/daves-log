/**
 * Query keys always include the signed-in user id. The persisted cache is
 * already scoped to a per-user IndexedDB database, but keying by user is
 * defense in depth: an in-memory QueryClient shared by accident can never
 * return one account's data for another account's query.
 */
export function taskQueryKey(userId) {
  return ['tasks', userId, 'visible']
}

export function dateQueryKey(userId) {
  return ['dates', userId]
}

export function workspaceQueryKey(userId) {
  return ['workspaces', userId]
}
