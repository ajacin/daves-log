/**
 * Configurable workspace board templates.
 *
 * A template is either:
 * - date mode: ordered due-date buckets (the original day board)
 * - status mode: ordered task statuses with a terminal Done column driven by
 *   the existing `completed` flag
 *
 * Everything here is pure so the board, the workspace editor, and the store
 * share one definition of grouping and drag/drop semantics.
 */

export const BOARD_TEMPLATE_IDS = Object.freeze({
  SCHEDULE: 'schedule',
  KANBAN: 'kanban',
  SIMPLE: 'simple',
  CUSTOM: 'custom',
})

export const BOARD_MODES = Object.freeze({
  DATE: 'date',
  STATUS: 'status',
})

export const BOARD_CONFIG_VERSION = 1
const MAX_COLUMNS = 12
const MAX_LABEL_LENGTH = 40
const KEY_PATTERN = /[^a-z0-9]+/g

export const DATE_BUCKET_CATALOG = Object.freeze([
  {
    bucket: 'overdue',
    label: 'Overdue',
    description: 'Past due tasks',
  },
  {
    bucket: 'today',
    label: 'Today',
    description: 'Due today; can fold overdue tasks in',
  },
  {
    bucket: 'tomorrow',
    label: 'Tomorrow',
    description: 'Due tomorrow',
  },
  {
    bucket: 'dayAfterTomorrow',
    label: 'Day after tomorrow',
    description: 'Due the day after tomorrow',
  },
  {
    bucket: 'remainingWeek',
    label: 'This week',
    description: 'Later this week',
  },
  {
    bucket: 'nextWeek',
    label: 'Next week',
    description: '7 to 13 days from today',
  },
  {
    bucket: 'future',
    label: 'Future',
    description: 'Everything scheduled later',
  },
  {
    bucket: 'unscheduled',
    label: 'Unscheduled',
    description: 'No due date',
  },
])

const DATE_BUCKET_BY_ID = Object.fromEntries(
  DATE_BUCKET_CATALOG.map((entry) => [entry.bucket, entry])
)

const SCHEDULE_CONFIG = {
  version: BOARD_CONFIG_VERSION,
  mode: BOARD_MODES.DATE,
  columns: [
    {
      id: 'today',
      label: 'Today',
      bucket: 'today',
      includeOverdue: true,
    },
    {
      id: 'tomorrow',
      label: 'Tomorrow',
      bucket: 'tomorrow',
    },
    {
      id: 'dayAfterTomorrow',
      label: 'Day after tomorrow',
      bucket: 'dayAfterTomorrow',
      useWeekdayTitle: true,
    },
    {
      id: 'remainingWeek',
      label: 'This week',
      bucket: 'remainingWeek',
    },
    {
      id: 'future',
      label: 'Future',
      bucket: 'future',
      hideWhenEmpty: true,
    },
    {
      id: 'unscheduled',
      label: 'Unscheduled',
      bucket: 'unscheduled',
    },
  ],
}

const KANBAN_CONFIG = {
  version: BOARD_CONFIG_VERSION,
  mode: BOARD_MODES.STATUS,
  columns: [
    { id: 'todo', label: 'To do', status: 'todo' },
    { id: 'doing', label: 'Doing', status: 'doing' },
    { id: 'done', label: 'Done', done: true },
  ],
}

const SIMPLE_CONFIG = {
  version: BOARD_CONFIG_VERSION,
  mode: BOARD_MODES.STATUS,
  columns: [
    { id: 'todo', label: 'To do', status: 'todo' },
    { id: 'done', label: 'Done', done: true },
  ],
}

const PRESET_CONFIGS = {
  [BOARD_TEMPLATE_IDS.SCHEDULE]: SCHEDULE_CONFIG,
  [BOARD_TEMPLATE_IDS.KANBAN]: KANBAN_CONFIG,
  [BOARD_TEMPLATE_IDS.SIMPLE]: SIMPLE_CONFIG,
}

export const BOARD_TEMPLATES = Object.freeze([
  {
    id: BOARD_TEMPLATE_IDS.SCHEDULE,
    name: 'Scheduled',
    description: 'Today, tomorrow, this week, future, and unscheduled.',
  },
  {
    id: BOARD_TEMPLATE_IDS.KANBAN,
    name: 'Kanban',
    description: 'To do, Doing, and Done columns.',
  },
  {
    id: BOARD_TEMPLATE_IDS.SIMPLE,
    name: 'Simple',
    description: 'Just To do and Done.',
  },
])

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function slugify(value, maxLength = 32) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(KEY_PATTERN, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '')
}

export function slugifyBoardKey(value) {
  return slugify(value, 32)
}

function cleanLabel(value, fallback) {
  const label = String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, MAX_LABEL_LENGTH)
  return label || fallback
}

function cleanColumnId(value, fallback, maxLength = 32) {
  const id = String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '')
  return id || fallback
}

function uniqueFrom(base, seen) {
  let candidate = base
  let suffix = 2
  while (!candidate || seen.has(candidate)) {
    candidate = `${base || 'column'}-${suffix}`
    suffix += 1
  }
  seen.add(candidate)
  return candidate
}

function normalizeDateColumns(rawColumns) {
  const columns = []
  const seenIds = new Set()
  const seenBuckets = new Set()

  for (const raw of rawColumns) {
    if (!raw || typeof raw !== 'object') continue
    const bucket = String(raw.bucket || '')
    const meta = DATE_BUCKET_BY_ID[bucket]
    if (!meta || seenBuckets.has(bucket)) continue
    if (columns.length >= MAX_COLUMNS) break

    seenBuckets.add(bucket)
    const id = uniqueFrom(
      cleanColumnId(raw.id, bucket),
      seenIds
    )
    const column = {
      id,
      label: cleanLabel(raw.label, meta.label),
      bucket,
    }

    if (bucket === 'today') {
      column.includeOverdue = raw.includeOverdue !== false
    }
    if (bucket === 'dayAfterTomorrow') {
      column.useWeekdayTitle = raw.useWeekdayTitle === true
    }
    if (raw.hideWhenEmpty === true) {
      column.hideWhenEmpty = true
    }

    columns.push(column)
  }

  return columns.length > 0 ? columns : null
}

function normalizeStatusColumns(rawColumns) {
  const nonDone = []
  const seenIds = new Set()
  const seenStatuses = new Set()
  let doneColumn = null

  for (const raw of rawColumns) {
    if (!raw || typeof raw !== 'object') continue
    if (doneColumn && raw.done === true) continue

    const isDone = raw.done === true
    const fallbackLabel = isDone ? 'Done' : 'Column'
    const label = cleanLabel(raw.label, fallbackLabel)

    if (isDone) {
      const id = uniqueFrom(slugifyBoardKey(raw.id) || 'done', seenIds)
      doneColumn = { id, label, done: true }
      continue
    }

    if (nonDone.length >= MAX_COLUMNS) continue

    let status = slugify(raw.status || raw.id || label, 32)
    if (!status || status === 'done') {
      status = slugify(`${status || 'status'}-column`, 32)
    }
    const baseStatus = status
    let suffix = 2
    while (!status || status === 'done' || seenStatuses.has(status)) {
      status = `${baseStatus}-${suffix}`.slice(0, 32)
      suffix += 1
    }
    seenStatuses.add(status)

    const id = uniqueFrom(
      slugifyBoardKey(raw.id) || status,
      seenIds
    )

    nonDone.push({ id, label, status })
  }

  if (!doneColumn) {
    const id = uniqueFrom('done', seenIds)
    doneColumn = { id, label: 'Done', done: true }
  }

  if (nonDone.length === 0) {
    const status = 'todo'
    seenStatuses.add(status)
    const id = uniqueFrom('todo', seenIds)
    nonDone.push({ id, label: 'To do', status })
  }

  return [...nonDone, doneColumn]
}

/**
 * Accepts a stored JSON string or a config object and returns a clean,
 * defensively validated config. Returns null when nothing usable remains.
 */
export function normalizeBoardConfig(raw) {
  let input = raw
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input)
    } catch {
      return null
    }
  }
  if (!input || typeof input !== 'object' || !Array.isArray(input.columns)) {
    return null
  }

  if (input.mode === BOARD_MODES.STATUS) {
    return {
      version: BOARD_CONFIG_VERSION,
      mode: BOARD_MODES.STATUS,
      columns: normalizeStatusColumns(input.columns),
    }
  }

  if (input.mode === BOARD_MODES.DATE) {
    const columns = normalizeDateColumns(input.columns)
    if (!columns) return null
    return {
      version: BOARD_CONFIG_VERSION,
      mode: BOARD_MODES.DATE,
      columns,
    }
  }

  return null
}

/**
 * Editor-facing validation. Unlike normalizeBoardConfig, this rejects
 * incomplete templates instead of repairing them.
 */
export function validateBoardConfig(raw) {
  let input = raw
  if (typeof input === 'string') {
    try {
      input = JSON.parse(input)
    } catch {
      return { ok: false, error: 'Board settings are not valid JSON' }
    }
  }
  if (!input || typeof input !== 'object' || !Array.isArray(input.columns)) {
    return { ok: false, error: 'Add at least one column' }
  }

  if (input.mode === BOARD_MODES.DATE) {
    if (input.columns.length === 0) {
      return { ok: false, error: 'Add at least one column' }
    }
    if (!input.columns.some((column) => column?.bucket === 'unscheduled')) {
      return {
        ok: false,
        error: 'Keep an Unscheduled column so tasks without a due date stay visible',
      }
    }
  }

  if (input.mode === BOARD_MODES.STATUS) {
    const nonDone = input.columns.filter((column) => column && !column.done)
    const done = input.columns.filter((column) => column && column.done)
    if (nonDone.length === 0) {
      return { ok: false, error: 'Add at least one status before Done' }
    }
    if (done.length !== 1) {
      return { ok: false, error: 'A status board needs exactly one Done column' }
    }
  }

  if (input.mode !== BOARD_MODES.DATE && input.mode !== BOARD_MODES.STATUS) {
    return { ok: false, error: 'Choose a board template' }
  }

  const normalized = normalizeBoardConfig(input)
  if (!normalized) {
    return { ok: false, error: 'Add at least one column' }
  }
  return { ok: true, config: normalized }
}

export function getPresetConfig(templateId) {
  const preset = PRESET_CONFIGS[templateId] || PRESET_CONFIGS[BOARD_TEMPLATE_IDS.SCHEDULE]
  return clone(preset)
}

export function resolveBoardConfig(workspace) {
  const parsed = normalizeBoardConfig(workspace?.boardConfig)
  if (parsed) return parsed
  const templateId = workspace?.boardTemplate
  return getPresetConfig(templateId)
}

export function serializeBoardConfig(raw) {
  const normalized = normalizeBoardConfig(raw)
  return normalized ? JSON.stringify(normalized) : null
}

export function isKnownBoardTemplate(templateId) {
  return Boolean(PRESET_CONFIGS[templateId])
}

// ─── Date helpers ────────────────────────────────────────────

function addDays(date, days) {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

function toLocalDateString(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function parseDueDateToLocal(dueDateStr) {
  if (!dueDateStr) return null
  try {
    const datePart = String(dueDateStr).split('T')[0]
    const [year, month, day] = datePart.split('-').map(Number)
    if (!year || !month || !day) return null
    const date = new Date(year, month - 1, day)
    if (Number.isNaN(date.getTime())) return null
    return date
  } catch {
    return null
  }
}

function dateInfoDefaults(dateInfo = {}) {
  const today = dateInfo.today || (() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate())
  })()

  return {
    today,
    yesterday: dateInfo.yesterday || addDays(today, -1),
    tomorrow: dateInfo.tomorrow || addDays(today, 1),
    dayAfterTomorrow: dateInfo.dayAfterTomorrow || addDays(today, 2),
    remainingWeekDays: dateInfo.remainingWeekDays || [],
  }
}

export function columnTargetDate(column, dateInfo) {
  const info = dateInfoDefaults(dateInfo)
  switch (column?.bucket) {
    case 'overdue':
      return info.yesterday
    case 'today':
      return info.today
    case 'tomorrow':
      return info.tomorrow
    case 'dayAfterTomorrow':
      return info.dayAfterTomorrow
    case 'nextWeek':
      return addDays(info.today, 7)
    default:
      return null
  }
}

function matchesDateBucket(column, dueDate, info) {
  const time = dueDate.getTime()
  switch (column.bucket) {
    case 'overdue':
      return time < info.today.getTime()
    case 'today':
      return (
        time === info.today.getTime() ||
        (column.includeOverdue && time < info.today.getTime())
      )
    case 'tomorrow':
      return time === info.tomorrow.getTime()
    case 'dayAfterTomorrow':
      return time === info.dayAfterTomorrow.getTime()
    case 'remainingWeek':
      return info.remainingWeekDays.some((day) => day.getTime() === time)
    case 'nextWeek': {
      const start = addDays(info.today, 7).getTime()
      const end = addDays(info.today, 14).getTime()
      return time >= start && time < end
    }
    case 'future':
      return time > info.today.getTime()
    default:
      return false
  }
}

function compareOverdue(a, b) {
  if (a.completed !== b.completed) return a.completed ? 1 : -1
  const aDate = parseDueDateToLocal(a.dueDate)
  const bDate = parseDueDateToLocal(b.dueDate)
  if (!aDate && !bDate) return 0
  if (!aDate) return 1
  if (!bDate) return -1
  return aDate - bDate
}

function dateColumnTitle(column, info) {
  if (column.bucket === 'dayAfterTomorrow' && column.useWeekdayTitle) {
    return info.dayAfterTomorrow
      .toLocaleDateString('en-US', { weekday: 'long' })
      .toUpperCase()
  }
  return column.label.toUpperCase()
}

function dateColumnSubtitle(column, info, tasks) {
  const fullDate = (date) => {
    const dayName = date.toLocaleDateString('en-US', { weekday: 'long' })
    const monthDay = date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    })
    return { dayName, monthDay, full: `${dayName}, ${monthDay}` }
  }

  switch (column.bucket) {
    case 'today': {
      const formatted = fullDate(info.today)
      if (!column.includeOverdue) return formatted.full
      const overdueCount = tasks.filter((task) => {
        const due = parseDueDateToLocal(task.dueDate)
        return due && due.getTime() < info.today.getTime()
      }).length
      return overdueCount
        ? `${formatted.full} · ${overdueCount} overdue`
        : formatted.full
    }
    case 'tomorrow':
      return fullDate(info.tomorrow).full
    case 'dayAfterTomorrow': {
      const formatted = fullDate(info.dayAfterTomorrow)
      return column.useWeekdayTitle ? formatted.monthDay : formatted.full
    }
    case 'remainingWeek':
      return `${info.remainingWeekDays.length} days remaining`
    case 'nextWeek':
      return 'Next week'
    case 'future':
      return 'Scheduled later'
    case 'overdue':
      return 'Past due'
    case 'unscheduled':
      return 'No due date'
    default:
      return ''
  }
}

function buildDateColumns(tasks, config, dateInfo) {
  const info = dateInfoDefaults(dateInfo)
  const columns = config.columns.map((column) => ({
    ...column,
    mode: BOARD_MODES.DATE,
  }))
  const slots = columns.map((column) => ({ column, tasks: [] }))

  const unscheduledIndex = slots.findIndex(
    (slot) => slot.column.bucket === 'unscheduled'
  )
  // Dated tasks that match no configured bucket stay visible in the
  // Unscheduled column (or the last column if the template omits it).
  const fallbackIndex =
    unscheduledIndex >= 0 ? unscheduledIndex : Math.max(0, slots.length - 1)

  tasks.forEach((task) => {
    const dueDate = parseDueDateToLocal(task.dueDate)
    if (!dueDate) {
      const index = unscheduledIndex >= 0 ? unscheduledIndex : 0
      slots[index]?.tasks.push(task)
      return
    }

    let matchedIndex = -1
    for (let i = 0; i < slots.length; i += 1) {
      const { column } = slots[i]
      if (column.bucket === 'unscheduled') continue
      if (matchesDateBucket(column, dueDate, info)) {
        matchedIndex = i
        break
      }
    }

    if (matchedIndex === -1) matchedIndex = fallbackIndex
    slots[matchedIndex]?.tasks.push(task)
  })

  return slots
    .filter(({ column, tasks: columnTasks }) => {
      if (column.bucket === 'remainingWeek' && info.remainingWeekDays.length === 0) {
        return false
      }
      if (column.hideWhenEmpty && columnTasks.length === 0) return false
      return true
    })
    .map(({ column, tasks: columnTasks }) => {
      let ordered = columnTasks
      if (column.bucket === 'overdue') {
        ordered = [...columnTasks].sort(compareOverdue)
      } else if (column.bucket === 'today' && column.includeOverdue) {
        const overdue = columnTasks
          .filter((task) => {
            const due = parseDueDateToLocal(task.dueDate)
            return due && due.getTime() < info.today.getTime()
          })
          .sort(compareOverdue)
        const todayTasks = columnTasks.filter((task) => {
          const due = parseDueDateToLocal(task.dueDate)
          return due && due.getTime() >= info.today.getTime()
        })
        ordered = [...overdue, ...todayTasks]
      }

      const targetDate = columnTargetDate(column, info)
      return {
        key: column.id,
        title: dateColumnTitle(column, info),
        subtitle: dateColumnSubtitle(column, info, ordered),
        tasks: ordered,
        targetDate: targetDate || undefined,
        isToday: column.bucket === 'today',
        isOverdue: column.bucket === 'overdue',
        column,
        mode: BOARD_MODES.DATE,
        bucket: column.bucket,
      }
    })
}

function buildStatusColumns(tasks, config) {
  const columns = config.columns.map((column) => ({
    ...column,
    mode: BOARD_MODES.STATUS,
  }))
  const slots = columns.map((column) => ({ column, tasks: [] }))

  const doneIndex = slots.findIndex((slot) => slot.column.done)
  const firstOpenIndex = slots.findIndex((slot) => !slot.column.done)

  tasks.forEach((task) => {
    if (task.completed) {
      if (doneIndex >= 0) slots[doneIndex].tasks.push(task)
      return
    }
    const status = String(task.status || '').trim().toLowerCase()
    let index = slots.findIndex(
      (slot) => !slot.column.done && slot.column.status === status
    )
    if (index < 0) index = firstOpenIndex
    if (index >= 0) slots[index].tasks.push(task)
  })

  return slots.map(({ column, tasks: columnTasks }) => ({
    key: column.id,
    title: column.label.toUpperCase(),
    subtitle: '',
    tasks: columnTasks,
    targetDate: undefined,
    isToday: false,
    isOverdue: false,
    column,
    mode: BOARD_MODES.STATUS,
    status: column.status,
    done: Boolean(column.done),
  }))
}

/**
 * Group tasks into board columns for a workspace template.
 */
export function buildBoardColumns(tasks = [], rawConfig, { dateInfo } = {}) {
  const config =
    normalizeBoardConfig(rawConfig) ||
    getPresetConfig(BOARD_TEMPLATE_IDS.SCHEDULE)
  if (config.mode === BOARD_MODES.STATUS) {
    return buildStatusColumns(tasks, config)
  }
  return buildDateColumns(tasks, config, dateInfo)
}

/**
 * Task patch for moving a card to a column (drag/drop or "Move to").
 */
export function movePatchForColumn(column, { dateInfo, now = new Date() } = {}) {
  if (!column) return null

  if (column.mode === BOARD_MODES.STATUS || column.done || column.status) {
    if (column.done) {
      return { completed: true, completedAt: now.toISOString() }
    }
    return { completed: false, completedAt: null, status: column.status }
  }

  if (column.bucket === 'unscheduled') {
    return { dueDate: null }
  }

  const target = columnTargetDate(column, dateInfo)
  if (target instanceof Date) {
    return { dueDate: toLocalDateString(target) }
  }

  // Legacy bucket columns without a concrete target date (This week/Future)
  // keep the old behaviour of moving the task to today.
  const info = dateInfoDefaults(dateInfo)
  return { dueDate: toLocalDateString(info.today) }
}

/**
 * Defaults applied when a task is quick-added directly into a column.
 */
export function addDefaultsForColumn(column, now = new Date()) {
  if (!column || column.mode !== BOARD_MODES.STATUS) return {}
  if (column.done) {
    return { completed: true, completedAt: now.toISOString() }
  }
  return {
    status: column.status,
    completed: false,
    completedAt: null,
  }
}
