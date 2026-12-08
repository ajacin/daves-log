import {
  extractTagTokens,
  extractTrailingTags,
  mergeTags,
  normalizeSeverity,
} from './taskSyntax'

describe('extractTrailingTags', () => {
  it('pulls a trailing tag out of the title', () => {
    expect(extractTrailingTags('Buy milk #work')).toEqual({
      title: 'Buy milk',
      tags: ['work'],
      severity: null,
    })
  })

  it('treats #1-#4 as severity, not tags', () => {
    expect(extractTrailingTags('Pay rent #4')).toEqual({
      title: 'Pay rent',
      tags: [],
      severity: 4,
    })
  })

  it.each([
    'Pay rent #4 #work',
    'Pay rent #4#work',
    'Pay rent #work #4',
  ])('handles combined severity and tag syntax: %s', (input) => {
    expect(extractTrailingTags(input)).toEqual({
      title: 'Pay rent',
      tags: ['work'],
      severity: 4,
    })
  })

  it('uses the last severity token when several are present', () => {
    expect(extractTrailingTags('Pay rent #2 #3 #work')).toEqual({
      title: 'Pay rent',
      tags: ['work'],
      severity: 3,
    })
  })

  it('lowercases and de-duplicates tags', () => {
    expect(extractTrailingTags('Buy milk #Work #work #URGENT')).toEqual({
      title: 'Buy milk',
      tags: ['work', 'urgent'],
      severity: null,
    })
  })

  it('leaves ordinary titles untouched', () => {
    expect(extractTrailingTags('Buy milk')).toEqual({
      title: 'Buy milk',
      tags: [],
      severity: null,
    })
  })

  it('does not treat an inline # in a word as a tag', () => {
    expect(extractTrailingTags('Learn C#code')).toEqual({
      title: 'Learn C#code',
      tags: [],
      severity: null,
    })
  })

  it('does not empty a title made only of hashtags', () => {
    expect(extractTrailingTags('#work')).toEqual({
      title: '#work',
      tags: [],
      severity: null,
    })
  })
})

describe('extractTagTokens', () => {
  it('extracts tags and severity anywhere in bulk text', () => {
    expect(extractTagTokens('Buy milk #4 #work :today')).toEqual({
      text: 'Buy milk :today',
      tags: ['work'],
      severity: 4,
    })
  })
})

describe('mergeTags', () => {
  it('normalizes and de-duplicates across lists', () => {
    expect(mergeTags(['Work'], [' work ', 'home'], ['HOME'])).toEqual(['work', 'home'])
  })
})

describe('normalizeSeverity', () => {
  it('clamps to 1-4 and falls back for invalid values', () => {
    expect(normalizeSeverity(4)).toBe(4)
    expect(normalizeSeverity('3')).toBe(3)
    expect(normalizeSeverity(0)).toBe(1)
    expect(normalizeSeverity(5)).toBe(1)
    expect(normalizeSeverity(undefined)).toBe(1)
    expect(normalizeSeverity('high', 2)).toBe(2)
  })
})
