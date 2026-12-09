/**
 * Client helper for the workspace-admin Netlify function.
 *
 * Appwrite JWTs are sent in the `X-Appwrite-JWT` header (not as a bearer
 * token). The function verifies the JWT against Appwrite before doing any
 * server-side work.
 */

export async function callWorkspaceAdmin(action, payload = {}) {
  const { account } = await import('../appwrite')
  const { jwt } = await account.createJWT()

  const res = await fetch('/.netlify/functions/workspace-admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Appwrite-JWT': jwt,
    },
    body: JSON.stringify({ action, ...payload }),
  })

  const data = await res.json().catch(() => ({}))

  if (!res.ok) {
    const error = new Error(
      data.error || `Workspace request failed (${res.status})`
    )
    error.status = res.status
    error.data = data
    throw error
  }

  return data
}

/**
 * Run a cursor-batched action until the server stops returning a cursor.
 * `onProgress` receives each server response.
 */
export async function runWorkspaceAdminBatches(action, payload = {}, onProgress) {
  let cursor
  let result

  do {
    result = await callWorkspaceAdmin(action, { ...payload, cursor })
    if (onProgress) onProgress(result)
    cursor = result.nextCursor || undefined
  } while (result.done !== true)

  return result
}
