import { normalizeSeverity } from './taskSyntax'

export const DEFAULT_TAG_COLOR = '#6b7280'

/**
 * Severity raises the tint opacity. 1 is the lightest shade, 4 the strongest.
 * Values stay low enough that task text keeps its contrast on white.
 */
export const SEVERITY_ALPHA = {
  1: 0.07,
  2: 0.14,
  3: 0.24,
  4: 0.36,
}

export function normalizeHexColor(value, fallback = DEFAULT_TAG_COLOR) {
  if (typeof value !== 'string') return fallback

  let hex = value.trim()
  if (!hex) return fallback
  if (!hex.startsWith('#')) hex = `#${hex}`

  if (/^#[0-9a-fA-F]{3}$/.test(hex)) {
    hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
  }

  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback
  return hex.toLowerCase()
}

export function hexToRgba(hex, alpha = 1) {
  const color = normalizeHexColor(hex)
  const red = parseInt(color.slice(1, 3), 16)
  const green = parseInt(color.slice(3, 5), 16)
  const blue = parseInt(color.slice(5, 7), 16)
  const clampedAlpha = Math.max(0, Math.min(1, Number(alpha) || 0))

  return `rgba(${red}, ${green}, ${blue}, ${clampedAlpha})`
}

/**
 * Resolve the color for a task. The first tag with a configured color wins;
 * untagged or unconfigured tasks use the fallback color.
 */
export function getTaskTagColor(task, tagColors = {}, fallbackColor = DEFAULT_TAG_COLOR) {
  const tags = Array.isArray(task?.tags) ? task.tags : []
  const fallback = normalizeHexColor(fallbackColor, DEFAULT_TAG_COLOR)

  for (const tag of tags) {
    const configured = tagColors?.[tag]
    if (configured) return normalizeHexColor(configured, fallback)
  }

  return fallback
}

/** Background tint for a task row: tag color at a severity-based opacity. */
export function getTaskBackgroundColor(task, tagColors, fallbackColor, { hovered = false } = {}) {
  if (hovered) return '#e4e9f2'

  const color = getTaskTagColor(task, tagColors, fallbackColor)
  const severity = normalizeSeverity(task?.severity)
  const alpha = SEVERITY_ALPHA[severity] ?? SEVERITY_ALPHA[1]

  return hexToRgba(color, alpha)
}
