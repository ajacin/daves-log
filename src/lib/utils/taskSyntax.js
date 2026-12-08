/**
 * Task title syntax helpers.
 *
 * Trailing hashtags on a title are converted into task metadata:
 *   "Pay rent #finance"        -> tag finance
 *   "Pay rent #4"              -> severity 4
 *   "Pay rent #4 #finance"     -> severity 4 + tag finance
 *   "Pay rent #4#finance"      -> same
 *   "Pay rent #finance #4"     -> same
 *
 * The tokens are removed from the title before the task is saved.
 */

export const SEVERITY_MIN = 1
export const SEVERITY_MAX = 4
export const DEFAULT_SEVERITY = SEVERITY_MIN

export function normalizeSeverity(value, fallback = DEFAULT_SEVERITY) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  const integer = Math.round(number)
  if (integer < SEVERITY_MIN || integer > SEVERITY_MAX) return fallback
  return integer
}

export function normalizeTag(tag) {
  return String(tag || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
}

/** Merge tag lists, lowercasing and de-duplicating while preserving order. */
export function mergeTags(...lists) {
  const seen = new Set()
  const merged = []

  lists.flat().forEach((raw) => {
    const tag = normalizeTag(raw)
    if (!tag || seen.has(tag)) return
    seen.add(tag)
    merged.push(tag)
  })

  return merged
}

function readTagToken(token, tags) {
  if (/^[1-4]$/.test(token)) return Number(token)
  tags.push(token)
  return null
}

/**
 * Extract a run of hashtag tokens at the *end* of a title.
 * Returns the cleaned title plus any tags/severity found.
 */
export function extractTrailingTags(title) {
  const original = String(title || '').trim()
  if (!original) return { title: '', tags: [], severity: null }

  // Match a trailing cluster such as "#4 #work" or "#4#work".
  const clusterMatch = original.match(/(?:^|\s)((?:#[\w][\w-]*\s*)+)$/)
  if (!clusterMatch) {
    return { title: original, tags: [], severity: null }
  }

  const cluster = clusterMatch[1]
  const cleanTitle = original.slice(0, original.length - cluster.length).trim()

  // A title made only of hashtags would become empty; leave it untouched.
  if (!cleanTitle) {
    return { title: original, tags: [], severity: null }
  }

  const tags = []
  let severity = null
  const tokenPattern = /#([\w][\w-]*)/g
  let match

  while ((match = tokenPattern.exec(cluster)) !== null) {
    const nextSeverity = readTagToken(match[1], tags)
    if (nextSeverity != null) severity = nextSeverity
  }

  return { title: cleanTitle, tags: mergeTags(tags), severity }
}

/**
 * Extract every hashtag token in a block of text (bulk-upload syntax).
 * Numeric tokens 1–4 become severity; everything else becomes a tag.
 */
export function extractTagTokens(text) {
  const tags = []
  let severity = null

  const stripped = String(text || '').replace(/#([\w][\w-]*)/g, (_match, token) => {
    const nextSeverity = readTagToken(token, tags)
    if (nextSeverity != null) severity = nextSeverity
    return ' '
  })

  return {
    text: stripped.replace(/\s+/g, ' ').trim(),
    tags: mergeTags(tags),
    severity,
  }
}
