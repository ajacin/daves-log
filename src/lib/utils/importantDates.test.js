import {
  EVENT_TYPES,
  GRACE_DAYS,
  autoTitleFor,
  buildEventTask,
  buildMonthGrid,
  clampLeadDays,
  daysInMonth,
  defaultCreateTaskForType,
  eventTaskDocumentId,
  formatDateOnly,
  isEventTaskDue,
  nextOccurrence,
  occurrenceDateForYear,
  occurrencesBetween,
  parseDateOnly,
  parseMonthDay,
  relativeDayLabel,
  sha1Hex,
  yearsLabel,
} from './importantDates'

const birthday = (overrides = {}) => ({
  $id: 'evt_mom',
  title: "Mom's birthday",
  personName: 'Mom',
  eventType: 'birthday',
  monthDay: '03-15',
  recurrence: 'yearly',
  createTask: true,
  workspaceId: 'personal_abc',
  ownerId: 'abc',
  ownerName: 'Arun',
  ...overrides,
})

describe('importantDates utilities', () => {
  describe('date-only parsing', () => {
    test('formats a local date without a UTC shift', () => {
      expect(formatDateOnly(new Date(2026, 0, 5))).toBe('2026-01-05')
    })

    test('parses a date-only string', () => {
      expect(parseDateOnly('2026-02-29')).toBeNull() // 2026 is not a leap year
      expect(parseDateOnly('2028-02-29')).toEqual({ y: 2028, m: 2, d: 29 })
      expect(parseDateOnly('2026-12-31T10:00:00.000Z')).toEqual({
        y: 2026,
        m: 12,
        d: 31,
      })
    })

    test('rejects invalid month and day', () => {
      expect(parseDateOnly('2026-13-01')).toBeNull()
      expect(parseDateOnly('2026-04-31')).toBeNull()
      expect(parseDateOnly('nope')).toBeNull()
    })

    test('parses month-day anchors, including Feb 29', () => {
      expect(parseMonthDay('03-15')).toEqual({ month: 3, day: 15 })
      expect(parseMonthDay('3-5')).toEqual({ month: 3, day: 5 })
      expect(parseMonthDay('02-29')).toEqual({ month: 2, day: 29 })
      expect(parseMonthDay('02-30')).toBeNull()
      expect(parseMonthDay('13-01')).toBeNull()
    })

    test('daysInMonth knows leap years', () => {
      expect(daysInMonth(2026, 2)).toBe(28)
      expect(daysInMonth(2028, 2)).toBe(29)
      expect(daysInMonth(2026, 4)).toBe(30)
    })
  })

  describe('occurrenceDateForYear', () => {
    test('returns the anchored date', () => {
      expect(occurrenceDateForYear(birthday(), 2026)).toBe('2026-03-15')
    })

    test('clamps Feb 29 to Feb 28 in a non-leap year', () => {
      const leap = birthday({ monthDay: '02-29' })
      expect(occurrenceDateForYear(leap, 2026)).toBe('2026-02-28')
      expect(occurrenceDateForYear(leap, 2028)).toBe('2028-02-29')
    })

    test('one-off events only occur in their year', () => {
      const oneOff = birthday({
        monthDay: '06-01',
        recurrence: 'none',
        startYear: 2026,
      })
      expect(occurrenceDateForYear(oneOff, 2026)).toBe('2026-06-01')
      expect(occurrenceDateForYear(oneOff, 2027)).toBeNull()
    })

    test('one-off without a year falls back to yearly', () => {
      const oneOff = birthday({ monthDay: '06-01', recurrence: 'none' })
      expect(occurrenceDateForYear(oneOff, 2027)).toBe('2027-06-01')
    })
  })

  describe('nextOccurrence', () => {
    test('returns this year when the date is still ahead', () => {
      expect(nextOccurrence(birthday(), '2026-01-01')).toEqual({
        date: '2026-03-15',
        year: 2026,
      })
    })

    test('rolls over to next year after the date has passed', () => {
      expect(nextOccurrence(birthday(), '2026-12-31')).toEqual({
        date: '2027-03-15',
        year: 2027,
      })
    })

    test('returns today as its own upcoming occurrence', () => {
      expect(nextOccurrence(birthday(), '2026-03-15')).toEqual({
        date: '2026-03-15',
        year: 2026,
      })
    })

    test('accepts a Date object', () => {
      expect(nextOccurrence(birthday(), new Date(2026, 0, 1))).toEqual({
        date: '2026-03-15',
        year: 2026,
      })
    })

    test('returns null for past one-off events', () => {
      const oneOff = birthday({
        monthDay: '06-01',
        recurrence: 'none',
        startYear: 2025,
      })
      expect(nextOccurrence(oneOff, '2026-01-01')).toBeNull()
    })
  })

  describe('occurrencesBetween', () => {
    test('includes one yearly occurrence inside the window', () => {
      expect(occurrencesBetween(birthday(), '2026-03-01', '2026-03-31')).toEqual([
        { date: '2026-03-15', year: 2026 },
      ])
    })

    test('crosses a year boundary', () => {
      const dec = birthday({ monthDay: '12-31' })
      expect(occurrencesBetween(dec, '2026-12-01', '2027-12-31')).toEqual([
        { date: '2026-12-31', year: 2026 },
        { date: '2027-12-31', year: 2027 },
      ])
      expect(occurrencesBetween(dec, '2026-12-01', '2027-01-31')).toEqual([
        { date: '2026-12-31', year: 2026 },
      ])
    })

    test('returns an empty list for a reversed range', () => {
      expect(occurrencesBetween(birthday(), '2026-04-01', '2026-03-01')).toEqual([])
    })
  })

  describe('yearsLabel', () => {
    const occurrence = { date: '2026-03-15', year: 2026 }

    test('birthday says turning N', () => {
      expect(yearsLabel(birthday({ startYear: 1959 }), occurrence)).toBe(
        'turning 67'
      )
    })

    test('anniversary says N years with singular handling', () => {
      expect(
        yearsLabel(
          birthday({ eventType: 'anniversary', startYear: 2016 }),
          occurrence
        )
      ).toBe('10 years')
      expect(
        yearsLabel(
          birthday({ eventType: 'anniversary', startYear: 2025 }),
          occurrence
        )
      ).toBe('1 year')
    })

    test('memorial says N years since', () => {
      expect(
        yearsLabel(
          birthday({ eventType: 'memorial', startYear: 2023 }),
          occurrence
        )
      ).toBe('3 years since')
    })

    test('returns null without a known year or before it', () => {
      expect(yearsLabel(birthday(), occurrence)).toBeNull()
      expect(yearsLabel(birthday({ startYear: 2030 }), occurrence)).toBeNull()
      expect(
        yearsLabel(birthday({ eventType: 'holiday', startYear: 2000 }), occurrence)
      ).toBeNull()
    })
  })

  describe('relativeDayLabel', () => {
    test('labels today and tomorrow', () => {
      expect(relativeDayLabel('2026-03-15', '2026-03-15')).toBe('today')
      expect(relativeDayLabel('2026-03-16', '2026-03-15')).toBe('tomorrow')
    })

    test('labels future and past days', () => {
      expect(relativeDayLabel('2026-03-27', '2026-03-15')).toBe('in 12 days')
      expect(relativeDayLabel('2026-03-12', '2026-03-15')).toBe('3 days ago')
      expect(relativeDayLabel('2026-03-14', '2026-03-15')).toBe('1 day ago')
    })
  })

  describe('buildMonthGrid', () => {
    test('always returns six weeks starting on Sunday', () => {
      const cells = buildMonthGrid(2026, 3)
      expect(cells).toHaveLength(42)
      expect(cells[0].date).toBe('2026-03-01') // March 1, 2026 is a Sunday
      expect(cells[0].isCurrentMonth).toBe(true)
    })

    test('pads with adjacent-month days', () => {
      const cells = buildMonthGrid(2026, 4)
      expect(cells[0].date).toBe('2026-03-29') // Sunday before April 1
      expect(cells[0].isCurrentMonth).toBe(false)
      expect(cells[cells.length - 1].isCurrentMonth).toBe(false)
    })

    test('handles a leap February', () => {
      const dates = buildMonthGrid(2028, 2).map((cell) => cell.date)
      expect(dates).toContain('2028-02-29')
    })
  })

  describe('task draft generation', () => {
    const user = { $id: 'user1', name: 'Arun' }

    test('birthday title uses the person name', () => {
      const draft = buildEventTask(
        birthday({ startYear: 1959 }),
        '2026-03-15',
        user
      )
      expect(draft.title).toBe('Wish Mom a happy birthday')
      expect(draft.dueDate).toBe('2026-03-15')
      expect(draft.tags).toEqual(['birthday', 'important-date'])
      expect(draft.eventId).toBe('evt_mom')
      expect(draft.eventOccurrence).toBe('2026-03-15')
      expect(draft.workspaceId).toBe('personal_abc')
      expect(draft.userId).toBe('user1')
      expect(draft.autoGenerated).toBe(true)
      expect(draft.recurrence).toBeNull()
    })

    test('anniversary and memorial titles', () => {
      expect(
        buildEventTask(
          birthday({ eventType: 'anniversary', personName: 'Dave & Sue' }),
          '2026-03-15',
          user
        ).title
      ).toBe('Happy anniversary, Dave & Sue')

      expect(
        buildEventTask(
          birthday({ eventType: 'memorial', personName: 'Grandpa' }),
          '2026-03-15',
          user
        ).title
      ).toBe('Remember Grandpa')
    })

    test('holiday and custom use the title', () => {
      expect(
        buildEventTask(
          birthday({
            eventType: 'holiday',
            title: 'Diwali',
            personName: '',
          }),
          '2026-03-15',
          user
        ).title
      ).toBe('Diwali')
    })

    test('taskTitle overrides every generated title', () => {
      const draft = buildEventTask(
        birthday({ taskTitle: 'Call Mom!' }),
        '2026-03-15',
        user
      )
      expect(draft.title).toBe('Call Mom!')
    })

    test('falls back to the title when no person is set', () => {
      const draft = buildEventTask(
        birthday({ personName: '', title: 'Dave & Sue' }),
        '2026-03-15',
        user
      )
      expect(draft.title).toBe('Wish Dave & Sue a happy birthday')
    })

    test('returns null for a missing occurrence', () => {
      expect(buildEventTask(birthday(), null, user)).toBeNull()
    })
  })

  describe('eventTaskDocumentId', () => {
    test('is readable, stable, and distinct per date', () => {
      const id = eventTaskDocumentId('evt_mom', '2026-03-15')
      expect(id).toBe('devt_mom_20260315')
      expect(id).toBe(eventTaskDocumentId('evt_mom', '2026-03-15'))
      expect(id).not.toBe(eventTaskDocumentId('evt_mom', '2027-03-15'))
    })

    test('is always a valid Appwrite ID of at most 36 characters', () => {
      const id = eventTaskDocumentId('x'.repeat(100), '2026-03-15')
      expect(id.length).toBeLessThanOrEqual(36)
      expect(id).toMatch(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/)
      expect(id.endsWith('_20260315')).toBe(true)
    })

    test('hash fallback is deterministic', () => {
      const longId = 'x'.repeat(100)
      expect(eventTaskDocumentId(longId, '2026-03-15')).toBe(
        eventTaskDocumentId(longId, '2026-03-15')
      )
    })
  })

  describe('isEventTaskDue', () => {
    test('on the day with no lead', () => {
      expect(isEventTaskDue(birthday(), '2026-03-15', '2026-03-15')).toBe(true)
    })

    test('respects the reminder lead window', () => {
      const early = birthday({ reminderLeadDays: 7 })
      expect(isEventTaskDue(early, '2026-03-15', '2026-03-08')).toBe(true)
      expect(isEventTaskDue(early, '2026-03-15', '2026-03-07')).toBe(false)
    })

    test('keeps a grace window after the date', () => {
      expect(isEventTaskDue(birthday(), '2026-03-15', '2026-03-18')).toBe(true)
      expect(isEventTaskDue(birthday(), '2026-03-15', '2026-03-19')).toBe(false)
      expect(GRACE_DAYS).toBe(3)
    })
  })

  describe('helpers', () => {
    test('clampLeadDays', () => {
      expect(clampLeadDays('7')).toBe(7)
      expect(clampLeadDays(-4)).toBe(0)
      expect(clampLeadDays(90)).toBe(30)
      expect(clampLeadDays(undefined)).toBe(0)
    })

    test('defaultCreateTaskForType follows the type', () => {
      expect(defaultCreateTaskForType('birthday')).toBe(true)
      expect(defaultCreateTaskForType('anniversary')).toBe(true)
      expect(defaultCreateTaskForType('memorial')).toBe(true)
      expect(defaultCreateTaskForType('holiday')).toBe(false)
      expect(defaultCreateTaskForType('custom')).toBe(false)
    })

    test('autoTitleFor builds a suggested title', () => {
      expect(autoTitleFor('birthday', 'Mom')).toBe("Mom's birthday")
      expect(autoTitleFor('anniversary', 'Dave & Sue')).toBe(
        "Dave & Sue's anniversary"
      )
      expect(autoTitleFor('memorial', 'Grandpa')).toBe('Remember Grandpa')
      expect(autoTitleFor('holiday', 'Diwali')).toBe('')
    })

    test('EVENT_TYPES covers the planned types', () => {
      expect(EVENT_TYPES).toEqual([
        'birthday',
        'anniversary',
        'memorial',
        'holiday',
        'custom',
      ])
    })

    test('sha1Hex matches the reference digest', () => {
      expect(sha1Hex('abc')).toBe('a9993e364706816aba3e25717850c26c9cd0d89d')
    })
  })
})
