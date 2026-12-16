import {
  BOARD_MODES,
  BOARD_TEMPLATE_IDS,
  addDefaultsForColumn,
  buildBoardColumns,
  getPresetConfig,
  movePatchForColumn,
  normalizeBoardConfig,
  resolveBoardConfig,
  serializeBoardConfig,
  validateBoardConfig,
} from './boardTemplates'

const today = new Date(2026, 11, 16)
const tomorrow = new Date(2026, 11, 17)
const dayAfterTomorrow = new Date(2026, 11, 18)
const remainingWeekDays = [new Date(2026, 11, 19), new Date(2026, 11, 20)]

const dateInfo = { today, tomorrow, dayAfterTomorrow, remainingWeekDays }

function task(overrides = {}) {
  return {
    $id: Math.random().toString(36).slice(2),
    title: 'Task',
    completed: false,
    dueDate: null,
    tags: [],
    ...overrides,
  }
}

describe('board templates normalization', () => {
  it('normalizes the default schedule preset', () => {
    const config = getPresetConfig(BOARD_TEMPLATE_IDS.SCHEDULE)
    expect(config.mode).toBe(BOARD_MODES.DATE)
    expect(config.columns.map((column) => column.bucket)).toEqual([
      'today',
      'tomorrow',
      'dayAfterTomorrow',
      'remainingWeek',
      'future',
      'unscheduled',
    ])
  })

  it('falls back to the scheduled template for corrupt workspace config', () => {
    expect(normalizeBoardConfig('{bad json')).toBeNull()
    expect(normalizeBoardConfig({ mode: 'date', columns: [] })).toBeNull()
    expect(
      resolveBoardConfig({ boardConfig: '{bad json' }).mode
    ).toBe(BOARD_MODES.DATE)
    expect(
      resolveBoardConfig({ boardTemplate: 'kanban' }).mode
    ).toBe(BOARD_MODES.STATUS)
  })

  it('uses a stored boardConfig before boardTemplate', () => {
    const simple = getPresetConfig(BOARD_TEMPLATE_IDS.SIMPLE)
    const resolved = resolveBoardConfig({
      boardTemplate: 'kanban',
      boardConfig: serializeBoardConfig(simple),
    })
    expect(resolved.columns.map((column) => column.label)).toEqual([
      'To do',
      'Done',
    ])
  })

  it('round-trips a status config and enforces a Done column last', () => {
    const raw = {
      mode: 'status',
      columns: [
        { id: 'done', label: 'Finished', done: true },
        { id: 'backlog', label: 'Backlog', status: 'backlog' },
        { id: 'review', label: 'Review', status: 'review' },
      ],
    }
    const config = normalizeBoardConfig(serializeBoardConfig(raw))
    expect(config.mode).toBe(BOARD_MODES.STATUS)
    expect(config.columns.map((column) => column.label)).toEqual([
      'Backlog',
      'Review',
      'Finished',
    ])
    expect(config.columns[2].done).toBe(true)
  })

  it('validates required columns', () => {
    expect(
      validateBoardConfig({ mode: 'date', columns: [{ id: 'today', bucket: 'today' }] }).ok
    ).toBe(false)
    expect(
      validateBoardConfig({
        mode: 'status',
        columns: [{ id: 'done', label: 'Done', done: true }],
      }).ok
    ).toBe(false)
    expect(
      validateBoardConfig(getPresetConfig(BOARD_TEMPLATE_IDS.KANBAN)).ok
    ).toBe(true)
  })
})

describe('date board grouping', () => {
  it('matches the original scheduled board behaviour', () => {
    const tasks = [
      task({ $id: 'older-overdue', dueDate: '2026-12-01' }),
      task({ $id: 'today', dueDate: '2026-12-16' }),
      task({ $id: 'newer-overdue', dueDate: '2026-12-15' }),
      task({ $id: 'tomorrow', dueDate: '2026-12-17' }),
      task({ $id: 'day-after', dueDate: '2026-12-18' }),
      task({ $id: 'this-week', dueDate: '2026-12-19' }),
      task({ $id: 'future', dueDate: '2026-12-28' }),
      task({ $id: 'undated', dueDate: null }),
    ]

    const columns = buildBoardColumns(
      tasks,
      getPresetConfig(BOARD_TEMPLATE_IDS.SCHEDULE),
      { dateInfo }
    )
    const byId = Object.fromEntries(columns.map((column) => [column.key, column]))

    expect(byId.today.title).toBe('TODAY')
    expect(byId.today.subtitle).toMatch(/2 overdue/)
    expect(byId.today.tasks.map((item) => item.$id)).toEqual([
      'older-overdue',
      'newer-overdue',
      'today',
    ])
    expect(byId.tomorrow.tasks.map((item) => item.$id)).toEqual(['tomorrow'])
    expect(byId.dayAfterTomorrow.tasks.map((item) => item.$id)).toEqual(['day-after'])
    expect(byId.remainingWeek.tasks.map((item) => item.$id)).toEqual(['this-week'])
    expect(byId.future.tasks.map((item) => item.$id)).toEqual(['future'])
    expect(byId.unscheduled.tasks.map((item) => item.$id)).toEqual(['undated'])
  })

  it('omits an empty Future column but keeps empty day buckets', () => {
    const columns = buildBoardColumns(
      [],
      getPresetConfig(BOARD_TEMPLATE_IDS.SCHEDULE),
      { dateInfo }
    )
    expect(columns.map((column) => column.key)).toEqual([
      'today',
      'tomorrow',
      'dayAfterTomorrow',
      'remainingWeek',
      'unscheduled',
    ])
  })

  it('supports custom next week and overdue buckets', () => {
    const config = {
      mode: 'date',
      columns: [
        { id: 'overdue', label: 'Late', bucket: 'overdue' },
        { id: 'nextWeek', label: 'Next week', bucket: 'nextWeek' },
        { id: 'unscheduled', label: 'Inbox', bucket: 'unscheduled' },
      ],
    }
    const tasks = [
      task({ $id: 'late', dueDate: '2026-12-10' }),
      task({ $id: 'next', dueDate: '2026-12-25' }),
      task({ $id: 'far', dueDate: '2027-01-30' }),
    ]
    const columns = buildBoardColumns(tasks, config, { dateInfo })
    const byId = Object.fromEntries(columns.map((column) => [column.key, column]))
    expect(byId.overdue.tasks.map((item) => item.$id)).toEqual(['late'])
    expect(byId.nextWeek.tasks.map((item) => item.$id)).toEqual(['next'])
    // Tasks that match no configured bucket stay visible in Unscheduled.
    expect(byId.unscheduled.tasks.map((item) => item.$id)).toEqual(['far'])
  })
})

describe('status board grouping', () => {
  it('routes tasks by status, null to the first column, and completed to Done', () => {
    const tasks = [
      task({ $id: 'open', status: null }),
      task({ $id: 'doing', status: 'doing' }),
      task({ $id: 'done', completed: true, status: 'doing' }),
      task({ $id: 'unknown', status: 'archived' }),
    ]

    const columns = buildBoardColumns(
      tasks,
      getPresetConfig(BOARD_TEMPLATE_IDS.KANBAN)
    )

    expect(columns.map((column) => column.title)).toEqual([
      'TO DO',
      'DOING',
      'DONE',
    ])
    expect(columns[0].tasks.map((item) => item.$id)).toEqual(['open', 'unknown'])
    expect(columns[1].tasks.map((item) => item.$id)).toEqual(['doing'])
    expect(columns[2].tasks.map((item) => item.$id)).toEqual(['done'])
  })
})

describe('column move patches', () => {
  const findColumn = (templateId, key) => {
    const config = getPresetConfig(templateId)
    const built = buildBoardColumns([], config, { dateInfo }).find(
      (column) => column.key === key
    )?.column
    return built || {
      ...config.columns.find((column) => column.id === key),
      mode: config.mode,
    }
  }

  it('maps date columns to due dates', () => {
    expect(
      movePatchForColumn(findColumn('schedule', 'tomorrow'), { dateInfo })
    ).toEqual({ dueDate: '2026-12-17' })
    expect(
      movePatchForColumn(findColumn('schedule', 'unscheduled'), { dateInfo })
    ).toEqual({ dueDate: null })
    expect(
      movePatchForColumn(findColumn('schedule', 'future'), { dateInfo })
    ).toEqual({ dueDate: '2026-12-16' })
  })

  it('maps status columns to status or completion', () => {
    const doing = findColumn('kanban', 'doing')
    expect(movePatchForColumn(doing, { dateInfo, now: today })).toEqual({
      completed: false,
      completedAt: null,
      status: 'doing',
    })

    const done = findColumn('kanban', 'done')
    expect(movePatchForColumn(done, { dateInfo, now: today })).toEqual({
      completed: true,
      completedAt: today.toISOString(),
    })
  })

  it('provides add defaults for status columns only', () => {
    const todo = findColumn('kanban', 'todo')
    expect(addDefaultsForColumn(todo, today)).toEqual({
      status: 'todo',
      completed: false,
      completedAt: null,
    })
    expect(addDefaultsForColumn(findColumn('kanban', 'done'), today)).toEqual({
      completed: true,
      completedAt: today.toISOString(),
    })
    expect(addDefaultsForColumn(findColumn('schedule', 'today'), today)).toEqual({})
  })
})
