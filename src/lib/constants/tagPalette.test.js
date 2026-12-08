import { TAG_COLOR_PALETTE, TAG_COLOR_VALUES } from './tagPalette'
import { DEFAULT_TAG_COLOR } from '../utils/tagColors'

function relativeLuminance(hex) {
  const channels = hex
    .replace('#', '')
    .match(/.{2}/g)
    .map((channel) => parseInt(channel, 16) / 255)
    .map((channel) =>
      channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    )

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

describe('TAG_COLOR_PALETTE', () => {
  it('has 24 unique colors', () => {
    expect(TAG_COLOR_PALETTE).toHaveLength(24)
    expect(new Set(TAG_COLOR_VALUES).size).toBe(24)
  })

  it('excludes Rose and the fallback gray', () => {
    expect(TAG_COLOR_VALUES).not.toContain('#e11d48')
    expect(TAG_COLOR_VALUES).not.toContain(DEFAULT_TAG_COLOR)
  })

  it('includes the expanded dark shades', () => {
    ['#92400e', '#4d7c0f', '#1e3a8a', '#9f1239', '#6b21a8', '#57534e', '#1f2937'].forEach(
      (value) => {
        expect(TAG_COLOR_VALUES).toContain(value)
      }
    )
  })

  it('uses non-light shades', () => {
    TAG_COLOR_PALETTE.forEach(({ value }) => {
      expect(relativeLuminance(value)).toBeLessThan(0.4)
    })
  })
})
