import {
  DISMISSED_STORAGE_KEY,
  dismissEventTask,
  eventTaskKey,
  materializeEventTasks,
  readDismissedEventTasks,
} from './materialize'

const event = (overrides = {}) => ({
  $id: 'evt_mom',
  title: "Mom's birthday",
  personName: 'Mom',
  eventType: 'birthday',
  monthDay: '03-15',
  recurrence: 'yearly',
  createTask: true,
  active: true,
  workspaceId: 'personal_abc',
  ownerId: 'abc',
  ownerName: 'Arun',
  ...overrides,
})

const user = { $id: 'user1', name: 'Arun' }
const TODAY = '2026-03-15'

describe('materializeEventTasks', () => {
  test('creates exactly one task, due on the occurrence', async () => {
    const calls = []
    // Generated a week early: the task is still due on the occurrence, not on
    // the day it was generated.
    const result = await materializeEventTasks({
      dates: [event({ reminderLeadDays: 7 })],
      tasks: [],
      user,
      today: '2026-03-10',
      createTask: async (draft, documentId, meta) => {
        calls.push({ draft, documentId, meta })
        return true
      },
    })

    expect(result.created).toBe(1)
    expect(calls).toHaveLength(1)
    expect(calls[0].documentId).toBe('devt_mom_20260315')
    expect(calls[0].draft.dueDate).toBe('2026-03-15')
    expect(calls[0].draft.dueDate).not.toBe('2026-03-10')
    expect(calls[0].draft.workspaceId).toBe('personal_abc')
    expect(calls[0].draft.eventId).toBe('evt_mom')
    expect(calls[0].draft.eventOccurrence).toBe('2026-03-15')
    expect(calls[0].meta).toEqual({
      source: 'important-date',
      eventId: 'evt_mom',
    })
  })

  test('a 409 on a repeat run leaves no duplicate', async () => {
    const store = new Map()
    const createTask = async (draft, documentId) => {
      if (store.has(documentId)) {
        const error = new Error('Document already exists')
        error.code = 409
        throw error
      }
      store.set(documentId, draft)
      return true
    }

    const dates = [event()]
    await materializeEventTasks({
      dates,
      tasks: [],
      user,
      today: TODAY,
      createTask,
    })
    // The task list is intentionally stale (as in a fresh tab whose list has
    // not loaded the generated task yet).
    await expect(
      materializeEventTasks({
        dates,
        tasks: [],
        user,
        today: TODAY,
        createTask,
      })
    ).resolves.toEqual({ created: 0 })

    expect(store.size).toBe(1)
  })

  test('does not write when the generated task is already in the list', async () => {
    let calls = 0
    const result = await materializeEventTasks({
      dates: [event()],
      tasks: [
        { eventId: 'evt_mom', eventOccurrence: '2026-03-15' },
      ],
      user,
      today: TODAY,
      createTask: async () => {
        calls += 1
        return true
      },
    })

    expect(calls).toBe(0)
    expect(result.created).toBe(0)
  })

  test('honors the reminder lead window', async () => {
    const early = event({ monthDay: '03-20', reminderLeadDays: 7 })

    const created = await materializeEventTasks({
      dates: [early],
      tasks: [],
      user,
      today: '2026-03-13',
      createTask: async () => true,
    })
    expect(created.created).toBe(1)

    const tooEarly = await materializeEventTasks({
      dates: [early],
      tasks: [],
      user,
      today: '2026-03-12',
      createTask: async () => true,
    })
    expect(tooEarly.created).toBe(0)
  })

  test('creates a belated task inside the grace window only', async () => {
    const twoDaysAgo = event({ monthDay: '03-13' })
    const tenDaysAgo = event({ monthDay: '03-05' })

    expect(
      (
        await materializeEventTasks({
          dates: [twoDaysAgo],
          tasks: [],
          user,
          today: TODAY,
          createTask: async () => true,
        })
      ).created
    ).toBe(1)

    expect(
      (
        await materializeEventTasks({
          dates: [tenDaysAgo],
          tasks: [],
          user,
          today: TODAY,
          createTask: async () => true,
        })
      ).created
    ).toBe(0)
  })

  test('skips events with createTask turned off', async () => {
    const result = await materializeEventTasks({
      dates: [event({ createTask: false })],
      tasks: [],
      user,
      today: TODAY,
      createTask: async () => true,
    })
    expect(result.created).toBe(0)
  })

  test('skips dismissed occurrences', async () => {
    const dismissed = new Set([eventTaskKey('evt_mom', '2026-03-15')])
    const result = await materializeEventTasks({
      dates: [event()],
      tasks: [],
      user,
      today: TODAY,
      dismissed,
      createTask: async () => true,
    })
    expect(result.created).toBe(0)
  })

  test('skips missing or archived workspaces without throwing', async () => {
    const result = await materializeEventTasks({
      dates: [event()],
      tasks: [],
      user,
      today: TODAY,
      workspaceExists: () => false,
      createTask: async () => true,
    })
    expect(result.created).toBe(0)
  })

  test('a failing create does not block other dates', async () => {
    const attempts = []
    const result = await materializeEventTasks({
      dates: [
        event({ $id: 'evt_bad', monthDay: '03-15' }),
        event({ $id: 'evt_good', monthDay: '03-15' }),
      ],
      tasks: [],
      user,
      today: TODAY,
      createTask: async (draft) => {
        attempts.push(draft.eventId)
        if (draft.eventId === 'evt_bad') throw new Error('network down')
        return true
      },
    })

    expect(attempts).toEqual(['evt_bad', 'evt_good'])
    expect(result.created).toBe(1)
  })
})

describe('dismissed task storage', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  test('records a per-device dismissal', () => {
    expect(dismissEventTask('evt_mom', '2026-03-15')).toBe(
      'evt_mom_2026-03-15'
    )
    expect([...readDismissedEventTasks()]).toEqual(['evt_mom_2026-03-15'])
    expect(
      JSON.parse(window.localStorage.getItem(DISMISSED_STORAGE_KEY))
    ).toEqual(['evt_mom_2026-03-15'])
  })

  test('returns an empty set for missing or corrupt storage', () => {
    window.localStorage.setItem(DISMISSED_STORAGE_KEY, 'not json')
    expect(readDismissedEventTasks().size).toBe(0)
  })
})
