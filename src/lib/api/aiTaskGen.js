/**
 * Call the Netlify Function that proxies to DeepSeek.
 *
 * The function authenticates the caller with a short-lived Appwrite JWT. The
 * user identity is derived server-side from that JWT; this client never sends
 * a user id in the body.
 *
 * @param {string} prompt - The user's freeform text
 * @param {AbortSignal} [signal] - Optional AbortSignal to cancel the in-flight request
 * @param {'tasks'|'shopping'} [mode] - Parsing mode; 'shopping' splits items and adds store tags
 * @returns {Promise<{ tasks: Array, warnings?: string[] }>}
 */
export async function generateTasks(prompt, signal, mode) {
  const { account } = await import('../appwrite');

  let jwt;
  try {
    ({ jwt } = await account.createJWT());
  } catch {
    throw new Error('Your session has expired. Sign in again.');
  }

  if (!jwt) {
    throw new Error('Could not authenticate the request. Sign in again.');
  }

  const res = await fetch('/.netlify/functions/ai-task-gen', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Appwrite-JWT': jwt,
    },
    body: JSON.stringify({ prompt, mode }),
    signal,
  });

  const data = await res.json().catch(() => ({
    error: `Unexpected error (${res.status})`,
  }));

  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }

  return data; // { tasks: [...], warnings: [...] }
}
