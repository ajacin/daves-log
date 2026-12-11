/**
 * Pure helpers for Important Dates (birthdays, anniversaries, memorials, and
 * other recurring calendar dates).
 *
 * Every date here is a calendar date (`YYYY-MM-DD`). Nothing is ever parsed
 * with `new Date('YYYY-MM-DD')`, which is UTC and shifts a day in negative
 * offsets. All day math is done on UTC midnights built from the parsed parts,
 * so DST never affects the result.
 */

export const EVENT_TYPES = [
  'birthday',
  'anniversary',
  'memorial',
  'holiday',
  'custom',
]

export const EVENT_TYPE_LABELS = {
  birthday: 'Birthday',
  anniversary: 'Anniversary',
  memorial: 'Memorial',
  holiday: 'Holiday',
  custom: 'Other',
}

export const EVENT_TYPE_PLURALS = {
  birthday: 'Birthdays',
  anniversary: 'Anniversaries',
  memorial: 'Memorials',
  holiday: 'Holidays',
  custom: 'Other dates',
}

export const EVENT_TYPE_COLORS = {
  birthday: '#f59e0b',
  anniversary: '#8b5cf6',
  memorial: '#64748b',
  holiday: '#10b981',
  custom: '#3b82f6',
}

export const LEAD_DAY_OPTIONS = [0, 1, 3, 7]
export const GRACE_DAYS = 3
export const MAX_LEAD_DAYS = 30

const pad = (value) => String(value).padStart(2, '0')

function isInteger(value) {
  return Number.isInteger(value)
}

export function daysInMonth(year, month) {
  const numericYear = Number(year)
  const numericMonth = Number(month)
  if (!isInteger(numericYear) || !isInteger(numericMonth)) return 0
  if (numericMonth < 1 || numericMonth > 12) return 0
  return new Date(Date.UTC(numericYear, numericMonth, 0)).getUTCDate()
}

/** A local `Date` (or `YYYY-MM-DD` string) as a calendar date string. */
export function formatDateOnly(date) {
  if (typeof date === 'string') {
    const parsed = parseDateOnly(date)
    return parsed ? formatParts(parsed) : null
  }
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function formatParts({ y, m, d }) {
  return `${y}-${pad(m)}-${pad(d)}`
}

/** Parse `YYYY-MM-DD` (or a date-time starting with it) to `{ y, m, d }`. */
export function parseDateOnly(value) {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(String(value).trim())
  if (!match) return null

  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  if (m < 1 || m > 12 || d < 1) return null
  if (d > daysInMonth(y, m)) return null

  return { y, m, d }
}

export function normalizeDateOnly(value) {
  const parsed = parseDateOnly(value)
  return parsed ? formatParts(parsed) : null
}

/** Parse the `MM-DD` anchor stored on an event. */
export function parseMonthDay(value) {
  const match = /^(\d{1,2})-(\d{1,2})$/.exec(String(value || '').trim())
  if (!match) return null

  const month = Number(match[1])
  const day = Number(match[2])
  if (month < 1 || month > 12 || day < 1) return null
  if (day > daysInMonth(2000, month)) return null // 2000 is a leap year

  return { month, day }
}

/** Add (or subtract) whole days to a calendar date string. */
export function addDays(dateOnly, amount) {
  const parsed = parseDateOnly(dateOnly)
  if (!parsed) return null
  const days = Number(amount) || 0
  const next = new Date(
    Date.UTC(parsed.y, parsed.m - 1, parsed.d) + days * 24 * 60 * 60 * 1000
  )
  return `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(
    next.getUTCDate()
  )}`
}

function diffInDays(fromDate, toDate) {
  const from = parseDateOnly(fromDate)
  const to = parseDateOnly(toDate)
  if (!from || !to) return null
  const fromMs = Date.UTC(from.y, from.m - 1, from.d)
  const toMs = Date.UTC(to.y, to.m - 1, to.d)
  return Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000))
}

function isLeapYear(year) {
  return daysInMonth(year, 2) === 29
}

function eventRecurrence(event) {
  return event?.recurrence === 'none' ? 'none' : 'yearly'
}

function eventStartYear(event) {
  const value = Number(event?.startYear)
  return Number.isInteger(value) && value > 0 ? value : null
}

/**
 * The occurrence of `event` in `year`, as `YYYY-MM-DD`.
 *
 * - Yearly events anchor on their `MM-DD`; Feb 29 clamps to Feb 28 in a
 *   non-leap year.
 * - One-off events only occur in their `startYear`. A one-off without a known
 *   year is treated as yearly until a year is supplied (the form requires one
 *   when repeats are turned off).
 */
export function occurrenceDateForYear(event, year) {
  const numericYear = Number(year)
  if (!isInteger(numericYear)) return null

  const anchor = parseMonthDay(event?.monthDay)
  if (!anchor) return null

  const startYear = eventStartYear(event)
  if (eventRecurrence(event) === 'none' && startYear && startYear !== numericYear) {
    return null
  }

  const day = Math.min(anchor.day, daysInMonth(numericYear, anchor.month))
  return `${numericYear}-${pad(anchor.month)}-${pad(day)}`
}

/** The first occurrence on or after `fromDate` (a Date or date string). */
export function nextOccurrence(event, fromDate) {
  const from = formatDateOnly(fromDate)
  if (!from) return null
  const fromYear = parseDateOnly(from).y

  for (let year = fromYear; year <= fromYear + 2; year += 1) {
    const date = occurrenceDateForYear(event, year)
    if (date && date >= from) return { date, year }
  }

  return null
}

/** Every occurrence in the inclusive range `[start, end]`. */
export function occurrencesBetween(event, start, end) {
  const startDate = normalizeDateOnly(start)
  const endDate = normalizeDateOnly(end)
  if (!startDate || !endDate || startDate > endDate) return []

  const startYear = parseDateOnly(startDate).y
  const endYear = parseDateOnly(endDate).y
  const results = []

  for (let year = startYear; year <= endYear; year += 1) {
    const date = occurrenceDateForYear(event, year)
    if (date && date >= startDate && date <= endDate) {
      results.push({ date, year })
    }
  }

  return results
}

/** "turning 67", "10 years", "3 years since", or null when unknown. */
export function yearsLabel(event, occurrence) {
  const occurrenceYear =
    typeof occurrence === 'object' && occurrence
      ? Number(occurrence.year) || parseDateOnly(occurrence.date)?.y
      : parseDateOnly(occurrence)?.y
  const startYear = eventStartYear(event)

  if (!Number.isInteger(occurrenceYear) || !startYear) return null
  if (startYear > occurrenceYear) return null

  const years = occurrenceYear - startYear

  switch (event?.eventType) {
    case 'birthday':
      return `turning ${years}`
    case 'anniversary':
      return `${years} ${years === 1 ? 'year' : 'years'}`
    case 'memorial':
      return `${years} ${years === 1 ? 'year' : 'years'} since`
    default:
      return null
  }
}

/** "today", "tomorrow", "in 12 days", "3 days ago". */
export function relativeDayLabel(date, today) {
  const diff = diffInDays(today, date)
  if (diff === null) return ''

  if (diff === 0) return 'today'
  if (diff === 1) return 'tomorrow'
  if (diff > 1) return `in ${diff} days`
  const days = Math.abs(diff)
  return `${days} ${days === 1 ? 'day' : 'days'} ago`
}

/**
 * Six weeks of cells (42) covering `month`, week starting Sunday. Each cell is
 * `{ date, year, month, day, isCurrentMonth }`; adjacent-month cells are
 * included so the grid is always a stable 6x7.
 */
export function buildMonthGrid(year, month) {
  const numericYear = Number(year)
  const numericMonth = Number(month)
  if (
    !isInteger(numericYear) ||
    !isInteger(numericMonth) ||
    numericMonth < 1 ||
    numericMonth > 12
  ) {
    return []
  }

  const firstWeekday = new Date(
    Date.UTC(numericYear, numericMonth - 1, 1)
  ).getUTCDay()
  const startMs =
    Date.UTC(numericYear, numericMonth - 1, 1) -
    firstWeekday * 24 * 60 * 60 * 1000

  const cells = []
  for (let index = 0; index < 42; index += 1) {
    const cursor = new Date(startMs + index * 24 * 60 * 60 * 1000)
    const cellYear = cursor.getUTCFullYear()
    const cellMonth = cursor.getUTCMonth() + 1
    const cellDay = cursor.getUTCDate()
    cells.push({
      date: `${cellYear}-${pad(cellMonth)}-${pad(cellDay)}`,
      year: cellYear,
      month: cellMonth,
      day: cellDay,
      isCurrentMonth: cellYear === numericYear && cellMonth === numericMonth,
    })
  }

  return cells
}

export function clampLeadDays(value) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return 0
  return Math.min(MAX_LEAD_DAYS, Math.max(0, Math.floor(parsed)))
}

/** Whether the generated task for an occurrence should exist today. */
export function isEventTaskDue(event, occurrence, today) {
  const occurrenceDate = normalizeDateOnly(occurrence)
  const todayDate = normalizeDateOnly(today)
  if (!occurrenceDate || !todayDate) return false

  const leadDays = clampLeadDays(event?.reminderLeadDays)
  const windowStart = addDays(occurrenceDate, -leadDays)
  const windowEnd = addDays(occurrenceDate, GRACE_DAYS)

  return todayDate >= windowStart && todayDate <= windowEnd
}

function occurrenceDate(occurrence) {
  return typeof occurrence === 'object' && occurrence
    ? normalizeDateOnly(occurrence.date)
    : normalizeDateOnly(occurrence)
}

function personLabel(event) {
  return String(event?.personName || event?.title || '').trim()
}

export function buildEventTask(event, occurrence, user) {
  const date = occurrenceDate(occurrence)
  if (!event || !date) return null

  const person = personLabel(event)
  const eventType = EVENT_TYPES.includes(event.eventType)
    ? event.eventType
    : 'custom'

  let title = String(event.taskTitle || '').trim()
  if (!title) {
    switch (eventType) {
      case 'birthday':
        title = `Wish ${person} a happy birthday`
        break
      case 'anniversary':
        title = `Happy anniversary, ${person}`
        break
      case 'memorial':
        title = `Remember ${person}`
        break
      default:
        title = String(event.title || '').trim()
    }
  }
  if (!title) return null

  const tags = []
  if (eventType && !tags.includes(eventType)) tags.push(eventType)
  if (!tags.includes('important-date')) tags.push('important-date')

  return {
    title,
    description: event.notes || '',
    dueDate: date,
    completed: false,
    completedAt: null,
    tags,
    severity: 1,
    recurrence: null,
    workspaceId: event.workspaceId,
    userId: user?.$id || event.ownerId || null,
    userName: user?.name || event.ownerName || '',
    entryDate: new Date().toISOString(),
    eventId: event.$id,
    eventOccurrence: date,
    autoGenerated: true,
  }
}

function toUtf8Bytes(input) {
  const bytes = []
  const text = String(input)

  for (let index = 0; index < text.length; index += 1) {
    let code = text.charCodeAt(index)
    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code < 0xd800 || code >= 0xe000) {
      bytes.push(
        0xe0 | (code >> 12),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      )
    } else {
      index += 1
      code = 0x10000 + (((code & 0x3ff) << 10) | (text.charCodeAt(index) & 0x3ff))
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f)
      )
    }
  }

  return bytes
}

function rotateLeft(value, bits) {
  return (value << bits) | (value >>> (32 - bits))
}

/** Minimal synchronous SHA-1, used only for deterministic document IDs. */
export function sha1Hex(input) {
  const bytes = toUtf8Bytes(input)
  const bitLength = bytes.length * 8

  bytes.push(0x80)
  while (bytes.length % 64 !== 56) bytes.push(0)
  bytes.push(
    0,
    0,
    0,
    0,
    (bitLength >>> 24) & 0xff,
    (bitLength >>> 16) & 0xff,
    (bitLength >>> 8) & 0xff,
    bitLength & 0xff
  )

  let h0 = 0x67452301
  let h1 = 0xefcdab89
  let h2 = 0x98badcfe
  let h3 = 0x10325476
  let h4 = 0xc3d2e1f0
  const words = new Array(80)

  for (let offset = 0; offset < bytes.length; offset += 64) {
    for (let index = 0; index < 16; index += 1) {
      const base = offset + index * 4
      words[index] =
        (bytes[base] << 24) |
        (bytes[base + 1] << 16) |
        (bytes[base + 2] << 8) |
        bytes[base + 3]
    }
    for (let index = 16; index < 80; index += 1) {
      words[index] = rotateLeft(
        words[index - 3] ^
          words[index - 8] ^
          words[index - 14] ^
          words[index - 16],
        1
      )
    }

    let a = h0
    let b = h1
    let c = h2
    let d = h3
    let e = h4

    for (let index = 0; index < 80; index += 1) {
      let f
      let k
      if (index < 20) {
        f = (b & c) | (~b & d)
        k = 0x5a827999
      } else if (index < 40) {
        f = b ^ c ^ d
        k = 0x6ed9eba1
      } else if (index < 60) {
        f = (b & c) | (b & d) | (c & d)
        k = 0x8f1bbcdc
      } else {
        f = b ^ c ^ d
        k = 0xca62c1d6
      }

      const temp = (rotateLeft(a, 5) + f + e + k + words[index]) | 0
      e = d
      d = c
      c = rotateLeft(b, 30)
      b = a
      a = temp
    }

    h0 = (h0 + a) | 0
    h1 = (h1 + b) | 0
    h2 = (h2 + c) | 0
    h3 = (h3 + d) | 0
    h4 = (h4 + e) | 0
  }

  return [h0, h1, h2, h3, h4]
    .map((value) => (value >>> 0).toString(16).padStart(8, '0'))
    .join('')
}

const APPWRITE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/

/**
 * Deterministic, valid Appwrite document ID for one generated task:
 * `d{eventId}_{YYYYMMDD}` when short enough, otherwise a SHA-1 fallback.
 */
export function eventTaskDocumentId(eventId, occurrence) {
  const date = occurrenceDate(occurrence)
  if (!date) return null

  const compactDate = date.replace(/-/g, '')
  const source = String(eventId || 'event')
  const readable = `d${source}_${compactDate}`

  if (readable.length <= 36 && APPWRITE_ID.test(readable)) {
    return readable
  }

  const digest = sha1Hex(source).slice(0, 16)
  return `d${digest}_${compactDate}`
}

export function defaultCreateTaskForType(eventType) {
  return ['birthday', 'anniversary', 'memorial'].includes(eventType)
}

/** Suggested title while typing a person's name, before any manual override. */
export function autoTitleFor(eventType, personName) {
  const name = String(personName || '').trim()
  if (!name) return ''

  switch (eventType) {
    case 'birthday':
      return `${name}'s birthday`
    case 'anniversary':
      return `${name}'s anniversary`
    case 'memorial':
      return `Remember ${name}`
    default:
      return ''
  }
}

export { isLeapYear }
