import { TAG_COLOR_PALETTE, TAG_COLOR_VALUES } from '../constants/tagPalette'
import { normalizeSeverity, normalizeTag } from './taskSyntax'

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

function parseHexColor(value) {
  if (typeof value !== 'string') return null

  let hex = value.trim()
  if (!hex) return null
  if (!hex.startsWith('#')) hex = `#${hex}`

  if (/^#[0-9a-fA-F]{3}$/.test(hex)) {
    hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
  }

  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return null

  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  }
}

function rgbToHex({ r, g, b }) {
  const toHex = (channel) => channel.toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toLowerCase()
}

export function normalizeHexColor(value, fallback = DEFAULT_TAG_COLOR) {
  const rgb = parseHexColor(value)
  return rgb ? rgbToHex(rgb) : fallback
}

/** Return the canonical palette value, or null when the color is not allowed. */
export function normalizePaletteColor(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return TAG_COLOR_VALUES.includes(normalized) ? normalized : null
}

export function getPaletteColorName(value) {
  const normalized = normalizePaletteColor(value)
  if (!normalized) return null
  return TAG_COLOR_PALETTE.find((color) => color.value === normalized)?.name || null
}

export function hexToRgba(hex, alpha = 1) {
  const color = parseHexColor(hex) || parseHexColor(DEFAULT_TAG_COLOR)
  const clampedAlpha = Math.max(0, Math.min(1, Number(alpha) || 0))

  return `rgba(${color.r}, ${color.g}, ${color.b}, ${clampedAlpha})`
}

/**
 * Find the closest unused palette color to an existing hex value.
 * Returns null when the palette is exhausted.
 */
export function findNearestPaletteColor(value, used = new Set()) {
  const target = typeof value === 'object' && value ? value : parseHexColor(value)
  if (!target) return null

  let best = null
  let bestDistance = Infinity

  TAG_COLOR_PALETTE.forEach(({ value: paletteValue }) => {
    if (used.has(paletteValue)) return

    const candidate = parseHexColor(paletteValue)
    const distance =
      (target.r - candidate.r) ** 2 +
      (target.g - candidate.g) ** 2 +
      (target.b - candidate.b) ** 2

    if (distance < bestDistance) {
      best = paletteValue
      bestDistance = distance
    }
  })

  return best
}

/** First palette color not currently assigned to a tag. */
export function firstFreePaletteColor(tagColors = {}) {
  const used = new Set(
    Object.values(tagColors || {})
      .map((value) => normalizePaletteColor(value))
      .filter(Boolean)
  )

  return TAG_COLOR_PALETTE.find((color) => !used.has(color.value))?.value || null
}

/**
 * Validate and migrate stored tag colors:
 * - colors outside the fixed palette (including light shades) are remapped
 *   to the nearest palette color
 * - two tags can never share the same color
 * - if there are more tags than palette colors, extras lose their color and
 *   fall back to the neutral gray
 */
export function migrateTagColors(rawTagColors) {
  const raw =
    rawTagColors && typeof rawTagColors === 'object' && !Array.isArray(rawTagColors)
      ? rawTagColors
      : {}

  const entries = []

  Object.entries(raw).forEach(([rawTag, rawColor]) => {
    const tag = normalizeTag(rawTag)
    if (!tag) return
    entries.push({
      tag,
      color: normalizeHexColor(rawColor, ''),
    })
  })

  // Stable order makes duplicate resolution deterministic across loads.
  entries.sort((a, b) => a.tag.localeCompare(b.tag))

  const used = new Set()
  const tagColors = {}
  let changed = Object.keys(raw).length !== entries.length

  entries.forEach(({ tag, color }) => {
    let next = normalizePaletteColor(color)

    if (!next || used.has(next)) {
      next = findNearestPaletteColor(color, used) || firstFreePaletteColor(tagColors)
    }

    if (!next) {
      changed = true
      return
    }

    tagColors[tag] = next
    used.add(next)

    if (next !== color) changed = true
  })

  if (Object.keys(tagColors).length !== entries.length) changed = true

  return { tagColors, changed }
}

/**
 * Resolve the color for a task. The first tag with a configured palette color
 * wins; untagged or unconfigured tasks use the fallback color.
 */
export function getTaskTagColor(task, tagColors = {}, fallbackColor = DEFAULT_TAG_COLOR) {
  const tags = Array.isArray(task?.tags) ? task.tags : []

  for (const tag of tags) {
    const paletteColor = normalizePaletteColor(tagColors?.[tag])
    if (paletteColor) return paletteColor
  }

  return normalizeHexColor(fallbackColor, DEFAULT_TAG_COLOR)
}

/** Background tint for a task row: tag color at a severity-based opacity. */
export function getTaskBackgroundColor(task, tagColors, fallbackColor, { hovered = false } = {}) {
  if (hovered) return '#e4e9f2'

  const color = getTaskTagColor(task, tagColors, fallbackColor)
  const severity = normalizeSeverity(task?.severity)
  const alpha = SEVERITY_ALPHA[severity] ?? SEVERITY_ALPHA[1]

  return hexToRgba(color, alpha)
}
