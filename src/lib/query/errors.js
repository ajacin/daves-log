/**
 * Appwrite reports permission failures either as a 403 code or as a message.
 * Keep this check in one place so the QueryClient retry policy and both
 * providers agree on when a failure is permanent (do not retry / disable
 * mutations).
 */
export function isPermissionError(error) {
  if (!error) return false
  const message = String(error.message || '').toLowerCase()
  return (
    error.code === 403 ||
    message.includes('permission denied') ||
    message.includes('not authorized')
  )
}
