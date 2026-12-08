import { TAG_COLOR_VALUES } from '../constants/tagPalette'
import {
  DEFAULT_TAG_COLOR,
  firstFreePaletteColor,
  getPaletteColorName,
  getTaskBackgroundColor,
  getTaskTagColor,
  hexToRgba,
  migrateTagColors,
  normalizeHexColor,
  normalizePaletteColor,
} from './tagColors'

describe('normalizeHexColor', () => {
  it('expands shorthand and lowercases hex values', () => {
    expect(normalizeHexColor('#ABC')).toBe('#aabbcc')
    expect(normalizeHexColor('FF0000')).toBe('#ff0000')
  })

  it('falls back for invalid values', () => {
    expect(normalizeHexColor('not-a-color')).toBe(DEFAULT_TAG_COLOR)
  })
})

describe('normalizePaletteColor', () => {
  it('accepts only fixed palette colors', () => {
    expect(normalizePaletteColor('#2563eb')).toBe('#2563eb')
    expect(normalizePaletteColor('#2563EB')).toBe('#2563eb')
  })

  it('rejects light or custom colors', () => {
    expect(normalizePaletteColor('#ffffff')).toBeNull()
    expect(normalizePaletteColor('#fde68a')).toBeNull()
    expect(normalizePaletteColor('blue')).toBeNull()
  })
})

describe('getPaletteColorName', () => {
  it('returns the palette name', () => {
    expect(getPaletteColorName('#2563eb')).toBe('Blue')
    expect(getPaletteColorName('#ffffff')).toBeNull()
  })
})

describe('hexToRgba', () => {
  it('converts hex to an rgba string with the requested alpha', () => {
    expect(hexToRgba('#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)')
  })
})

describe('getTaskTagColor', () => {
  it('uses the first tagged palette color that is configured', () => {
    expect(
      getTaskTagColor(
        { tags: ['unconfigured', 'work'] },
        { work: '#2563eb' },
        '#999999'
      )
    ).toBe('#2563eb')
  })

  it('ignores non-palette colors', () => {
    expect(
      getTaskTagColor(
        { tags: ['work'] },
        { work: '#123456' },
        '#999999'
      )
    ).toBe('#999999')
  })

  it('uses the fallback color when no tag is configured', () => {
    expect(getTaskTagColor({ tags: [] }, {}, '#999999')).toBe('#999999')
  })
})

describe('getTaskBackgroundColor', () => {
  const tagColors = { work: '#2563eb' }

  it('renders severity 1 lighter than severity 4', () => {
    const light = getTaskBackgroundColor({ tags: ['work'], severity: 1 }, tagColors, '#999999')
    const dark = getTaskBackgroundColor({ tags: ['work'], severity: 4 }, tagColors, '#999999')

    const alpha = (rgba) => Number(rgba.match(/[\d.]+\)$/)[0].slice(0, -1))

    expect(alpha(light)).toBeLessThan(alpha(dark))
  })

  it('returns the hover color when hovered', () => {
    expect(
      getTaskBackgroundColor({ tags: ['work'], severity: 4 }, tagColors, '#999999', { hovered: true })
    ).toBe('#e4e9f2')
  })
})

describe('firstFreePaletteColor', () => {
  it('skips colors already assigned to tags', () => {
    const first = TAG_COLOR_VALUES[0]
    const second = TAG_COLOR_VALUES[1]

    expect(firstFreePaletteColor({ a: first })).toBe(second)
  })
})

describe('migrateTagColors', () => {
  it('keeps unique palette colors without flagging a change', () => {
    expect(migrateTagColors({ work: '#dc2626', home: '#2563eb' })).toEqual({
      tagColors: { home: '#2563eb', work: '#dc2626' },
      changed: false,
    })
  })

  it('remaps a light color to the palette', () => {
    const result = migrateTagColors({ work: '#ffffff' })

    expect(result.changed).toBe(true)
    expect(TAG_COLOR_VALUES).toContain(result.tagColors.work)
  })

  it('never assigns the same color to two tags', () => {
    const result = migrateTagColors({ work: '#dc2626', home: '#dc2626' })
    const values = Object.values(result.tagColors)

    expect(result.changed).toBe(true)
    expect(values).toContain('#dc2626')
    expect(new Set(values).size).toBe(values.length)
  })

  it('drops colors when the palette is exhausted', () => {
    const raw = {}
    for (let index = 0; index < TAG_COLOR_VALUES.length + 2; index += 1) {
      raw[`tag-${index}`] = '#dc2626'
    }

    const result = migrateTagColors(raw)

    expect(Object.keys(result.tagColors)).toHaveLength(TAG_COLOR_VALUES.length)
    expect(result.changed).toBe(true)
  })
})
