import {
  DEFAULT_TAG_COLOR,
  getTaskBackgroundColor,
  getTaskTagColor,
  hexToRgba,
  normalizeHexColor,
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

describe('hexToRgba', () => {
  it('converts hex to an rgba string with the requested alpha', () => {
    expect(hexToRgba('#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)')
  })
})

describe('getTaskTagColor', () => {
  it('uses the first tagged color that is configured', () => {
    expect(
      getTaskTagColor(
        { tags: ['unconfigured', 'work'] },
        { work: '#123456' },
        '#999999'
      )
    ).toBe('#123456')
  })

  it('uses the fallback color when no tag is configured', () => {
    expect(getTaskTagColor({ tags: [] }, {}, '#999999')).toBe('#999999')
  })
})

describe('getTaskBackgroundColor', () => {
  const tagColors = { work: '#000000' }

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
