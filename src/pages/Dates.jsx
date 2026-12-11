import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCakeCandles,
  faCalendarDays,
  faPlus,
  faSearch,
  faTableColumns,
  faTimes,
} from '@fortawesome/free-solid-svg-icons'
import toast from 'react-hot-toast'
import { useUser } from '../lib/context/user'
import { useDates } from '../lib/context/dates'
import { useIdeas } from '../lib/context/ideas'
import { useWorkspaces } from '../lib/context/workspaces'
import { WorkspaceSwitcher } from '../components/workspaces/WorkspaceSwitcher'
import { WorkspaceDialog } from '../components/workspaces/WorkspaceDialog'
import { WorkspaceManageDialog } from '../components/workspaces/WorkspaceManageDialog'
import { WorkspaceShareDialog } from '../components/workspaces/WorkspaceShareDialog'
import { WorkspaceDeleteDialog } from '../components/workspaces/WorkspaceDeleteDialog'
import { WorkspaceMigrationDialog } from '../components/workspaces/WorkspaceMigrationDialog'
import { WorkspacePicker } from '../components/workspaces/WorkspacePicker'
import { DateCalendar } from '../components/dates/DateCalendar'
import { DateBoard } from '../components/dates/DateBoard'
import { DateFormModal } from '../components/dates/DateFormModal'
import {
  ALL_WORKSPACES_ID,
  personalWorkspaceId,
} from '../lib/constants/workspaces'
import {
  filterByWorkspace,
  isSelectableWorkspaceId,
} from '../lib/workspaces/scope'
import {
  EVENT_TYPE_COLORS,
  buildEventTask,
  formatDateOnly,
  nextOccurrence,
  parseDateOnly,
} from '../lib/utils/importantDates'

const TYPE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'birthday', label: 'Birthdays' },
  { id: 'anniversary', label: 'Anniversaries' },
  { id: 'memorial', label: 'Memorials' },
  { id: 'other', label: 'Other' },
]

function parseMonthParam(value, fallback) {
  const match = /^(\d{4})-(\d{2})$/.exec(value || '')
  if (!match) return fallback
  const year = Number(match[1])
  const month = Number(match[2])
  if (month < 1 || month > 12) return fallback
  return { year, month }
}

function monthParam({ year, month }) {
  return `${year}-${String(month).padStart(2, '0')}`
}

function shiftMonth({ year, month }, amount) {
  const next = new Date(year, month - 1 + amount, 1)
  return { year: next.getFullYear(), month: next.getMonth() + 1 }
}

function monthDayFromDate(dateKey) {
  const parsed = parseDateOnly(dateKey)
  if (!parsed) return null
  return `${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
}

function typeMatchesFilter(eventType, filter) {
  if (filter === 'all') return true
  if (filter === 'other') {
    return eventType === 'holiday' || eventType === 'custom'
  }
  return eventType === filter
}

export function Dates() {
  const { current: user } = useUser()
  const dates = useDates()
  const ideas = useIdeas()
  const [searchParams, setSearchParams] = useSearchParams()

  const workspaces = useWorkspaces((state) => state.workspaces)
  const activeWorkspaceId = useWorkspaces((state) => state.activeWorkspaceId)
  const setActiveWorkspace = useWorkspaces((state) => state.setActiveWorkspace)
  const getCreationWorkspaceId = useWorkspaces(
    (state) => state.getCreationWorkspaceId
  )

  const [todayKey, setTodayKey] = useState(() => formatDateOnly(new Date()))
  const [selectedDate, setSelectedDate] = useState(() => formatDateOnly(new Date()))
  const [month, setMonth] = useState(() => {
    const now = new Date()
    return { year: now.getFullYear(), month: now.getMonth() + 1 }
  })
  const [typeFilter, setTypeFilter] = useState('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [formState, setFormState] = useState({ isOpen: false, initial: null, defaults: null })

  const [workspaceDialog, setWorkspaceDialog] = useState(null)
  const [isManageOpen, setIsManageOpen] = useState(false)
  const [shareTarget, setShareTarget] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [isMigrationOpen, setIsMigrationOpen] = useState(false)
  const [isWorkspacePickerOpen, setIsWorkspacePickerOpen] = useState(false)
  const workspacePickResolver = useRef(null)

  const view = searchParams.get('view') === 'board' ? 'board' : 'calendar'

  const effectiveActiveWorkspaceId =
    activeWorkspaceId ||
    (user?.$id ? personalWorkspaceId(user.$id) : getCreationWorkspaceId())

  // Refresh the "today" outline/countdowns across midnight.
  useEffect(() => {
    const interval = window.setInterval(
      () => setTodayKey(formatDateOnly(new Date())),
      60 * 1000
    )
    return () => window.clearInterval(interval)
  }, [])

  // Hydrate the active workspace from ?workspace= (shared with the Tasks page).
  useEffect(() => {
    const param = searchParams.get('workspace')
    if (!param || param === activeWorkspaceId) return
    if (isSelectableWorkspaceId(param, workspaces)) {
      setActiveWorkspace(param)
    }
  }, [searchParams, workspaces, activeWorkspaceId, setActiveWorkspace])

  // Hydrate the visible month from ?month= so a month is shareable.
  useEffect(() => {
    const parsed = parseMonthParam(searchParams.get('month'))
    if (!parsed) return
    setMonth((previous) =>
      previous.year === parsed.year && previous.month === parsed.month
        ? previous
        : parsed
    )
  }, [searchParams])

  const updateParams = useCallback(
    (patch) => {
      const next = new URLSearchParams(searchParams)
      for (const [key, value] of Object.entries(patch)) {
        if (value) next.set(key, value)
        else next.delete(key)
      }
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams]
  )

  const changeMonth = useCallback(
    (nextMonth) => {
      setMonth(nextMonth)
      updateParams({ month: monthParam(nextMonth) })
    },
    [updateParams]
  )

  const scopedDates = useMemo(
    () =>
      filterByWorkspace(
        dates.current,
        effectiveActiveWorkspaceId,
        workspaces
      ),
    [dates, effectiveActiveWorkspaceId, workspaces]
  )

  const visibleDates = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()

    return scopedDates.filter((event) => {
      if (!typeMatchesFilter(event.eventType, typeFilter)) return false
      if (!query) return true
      return `${event.personName || ''} ${event.title || ''}`
        .toLowerCase()
        .includes(query)
    })
  }, [scopedDates, searchQuery, typeFilter])

  const requestWorkspacePick = useCallback(() => {
    if (effectiveActiveWorkspaceId !== ALL_WORKSPACES_ID) {
      return Promise.resolve(effectiveActiveWorkspaceId)
    }
    return new Promise((resolve) => {
      workspacePickResolver.current = resolve
      setIsWorkspacePickerOpen(true)
    })
  }, [effectiveActiveWorkspaceId])

  const finishWorkspacePick = useCallback((workspaceId) => {
    setIsWorkspacePickerOpen(false)
    const resolve = workspacePickResolver.current
    workspacePickResolver.current = null
    resolve?.(workspaceId || null)
  }, [])

  const openAdd = useCallback(
    async ({ dateKey = null, eventType = null } = {}) => {
      const workspaceId = await requestWorkspacePick()
      if (!workspaceId) return

      setFormState({
        isOpen: true,
        initial: null,
        defaults: {
          monthDay: dateKey ? monthDayFromDate(dateKey) : null,
          eventType: eventType || (typeFilter === 'other' ? 'custom' : typeFilter),
          workspaceId,
        },
      })
    },
    [requestWorkspacePick, typeFilter]
  )

  const openEdit = useCallback((event) => {
    setFormState({ isOpen: true, initial: event, defaults: null })
  }, [])

  const closeForm = useCallback(() => {
    setFormState({ isOpen: false, initial: null, defaults: null })
  }, [])

  const syncPendingTasks = useCallback(
    async (before, after) => {
      if (!after?.$id) return

      const upcoming = nextOccurrence(after, todayKey)
      if (!upcoming) return

      const oldDraft = buildEventTask(before, upcoming, user)
      const newDraft = buildEventTask(after, upcoming, user)
      if (!newDraft) return

      const pending = ideas.current.filter(
        (task) =>
          task.eventId === after.$id &&
          task.eventOccurrence === upcoming.date &&
          !task.completed
      )

      const editable = pending.filter(
        (task) => !oldDraft || task.title === oldDraft.title
      )
      if (editable.length === 0) return

      let updated = 0
      for (const task of editable) {
        const result = await ideas.update(
          task.$id,
          {
            title: newDraft.title,
            description: newDraft.description,
            dueDate: newDraft.dueDate,
            workspaceId: newDraft.workspaceId,
            tags: newDraft.tags,
          },
          { source: 'important-date-edit' }
        )
        if (result) updated += 1
      }

      if (updated > 0) {
        toast.success(
          `Updated ${updated} pending wish task${updated === 1 ? '' : 's'}`
        )
      }
    },
    [ideas, todayKey, user]
  )

  const handleSave = useCallback(
    async (payload) => {
      if (formState.initial) {
        const before = formState.initial
        const result = await dates.update(before.$id, payload, {
          source: 'dates-page',
        })
        if (!result.ok) return result

        await syncPendingTasks(before, result.date)
        toast.success('Date updated')
        closeForm()
        return result
      }

      const result = await dates.add(payload, { source: 'dates-page' })
      if (!result.ok) return result

      toast.success('Date added')
      closeForm()
      return result
    },
    [dates, formState.initial, syncPendingTasks, closeForm]
  )

  const handleDelete = useCallback(
    async ({ deleteTasks = false } = {}) => {
      const target = formState.initial
      if (!target) return { ok: false, error: 'No date selected' }

      const result = await dates.remove(target.$id, { source: 'dates-page' })
      if (!result.ok) return result

      if (deleteTasks) {
        const pending = ideas.current.filter(
          (task) => task.eventId === target.$id && !task.completed
        )
        for (const task of pending) {
          await ideas.remove(task.$id, { source: 'important-date-delete' })
        }
      }

      toast.success('Date deleted')
      closeForm()
      return result
    },
    [dates, formState.initial, ideas, closeForm]
  )

  const handleArchive = useCallback(async () => {
    const target = formState.initial
    if (!target) return { ok: false, error: 'No date selected' }

    const result = await dates.archive(target.$id, { source: 'dates-page' })
    if (!result.ok) return result

    toast.success('Date archived')
    closeForm()
    return result
  }, [dates, formState.initial, closeForm])

  const handleTypeFilter = (filter) => setTypeFilter(filter)

  const selectDay = (dateKey) => {
    setSelectedDate(dateKey)
    if (!dateKey) return

    const parsed = parseDateOnly(dateKey)
    if (parsed && (parsed.y !== month.year || parsed.m !== month.month)) {
      changeMonth({ year: parsed.y, month: parsed.m })
    }
  }

  if (!dates.isConfigured) {
    return (
      <div className="mx-auto min-h-screen max-w-xl bg-td-bg px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight text-td-text">
          Dates
        </h1>
        <div className="mt-4 rounded-xl border border-td-border p-4">
          <p className="text-td-sm text-td-text">
            Important Dates is not configured yet.
          </p>
          <p className="mt-2 text-td-xs text-td-muted">
            Create the <code>important-dates</code> table in Appwrite, then set
            <code className="mx-1">REACT_APP_COLLECTION_ID_IMPORTANT_DATES</code>
            in the environment. Until then this page and task generation stay
            inert.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="mx-auto min-h-screen max-w-5xl bg-td-bg pb-8">
      <header className="border-b border-td-border px-4 py-4 pt-[max(1rem,env(safe-area-inset-top))] md:py-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-td-text md:text-xl">
              <FontAwesomeIcon
                icon={faCakeCandles}
                className="h-5 w-5 text-td-muted"
              />
              Dates
            </h1>
            <p className="mt-0.5 text-td-sm text-td-muted">
              Birthdays, anniversaries, and the days you do not want to miss.
            </p>
          </div>

          <WorkspaceSwitcher
            onNew={() => setWorkspaceDialog({ mode: 'create', workspace: null })}
            onManage={() => setIsManageOpen(true)}
            onSelect={(workspaceId) => {
              updateParams({ workspace: workspaceId })
              dates.init()
            }}
          />

          <button
            type="button"
            onClick={() => openAdd()}
            className="flex min-h-[44px] items-center gap-2 rounded-lg bg-td-text px-3.5 text-td-sm font-medium text-white hover:opacity-90 md:min-h-[36px]"
          >
            <FontAwesomeIcon icon={faPlus} className="h-3 w-3" />
            Add date
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="View"
            className="flex rounded-lg border border-td-border p-0.5"
          >
            <button
              type="button"
              onClick={() => updateParams({ view: null })}
              aria-pressed={view === 'calendar'}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 text-td-xs ${
                view === 'calendar'
                  ? 'bg-td-text text-white'
                  : 'text-td-muted hover:text-td-text'
              }`}
            >
              <FontAwesomeIcon icon={faCalendarDays} className="h-3 w-3" />
              Calendar
            </button>
            <button
              type="button"
              onClick={() => updateParams({ view: 'board' })}
              aria-pressed={view === 'board'}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 text-td-xs ${
                view === 'board'
                  ? 'bg-td-text text-white'
                  : 'text-td-muted hover:text-td-text'
              }`}
            >
              <FontAwesomeIcon icon={faTableColumns} className="h-3 w-3" />
              Board
            </button>
          </div>

          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
            {TYPE_FILTERS.map((filter) => (
              <button
                key={filter.id}
                type="button"
                onClick={() => handleTypeFilter(filter.id)}
                aria-pressed={typeFilter === filter.id}
                className={`flex min-h-[36px] items-center gap-1.5 rounded-full border px-2.5 text-td-xs transition-colors ${
                  typeFilter === filter.id
                    ? 'border-td-text text-td-text'
                    : 'border-td-border text-td-muted hover:border-td-border-strong hover:text-td-text'
                }`}
              >
                {filter.id !== 'all' && filter.id !== 'other' && (
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: EVENT_TYPE_COLORS[filter.id] }}
                    aria-hidden
                  />
                )}
                {filter.label}
              </button>
            ))}
          </div>

          <div className="relative w-full min-w-[180px] sm:w-auto">
            <FontAwesomeIcon
              icon={faSearch}
              className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-td-faint"
              aria-hidden
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search dates"
              aria-label="Search dates"
              className="min-h-[38px] w-full rounded-lg border border-td-border bg-td-bg pl-8 pr-8 text-td-sm text-td-text focus:outline-none focus:ring-2 focus:ring-td-border-strong sm:w-48"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-td-faint hover:bg-td-hover hover:text-td-text"
              >
                <FontAwesomeIcon icon={faTimes} className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="px-3 py-4 sm:px-4">
        {dates.isLoading ? (
          <p className="py-10 text-center text-td-sm text-td-faint">Loading…</p>
        ) : dates.error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4">
            <p className="text-td-sm text-red-900">{dates.error}</p>
            <button
              type="button"
              onClick={() => dates.retry()}
              className="mt-2 rounded-md border border-red-300 px-2.5 py-1.5 text-td-xs text-red-900 hover:bg-red-100"
            >
              Try again
            </button>
          </div>
        ) : scopedDates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-td-border px-5 py-10 text-center">
            <FontAwesomeIcon
              icon={faCakeCandles}
              className="h-8 w-8 text-td-faint"
            />
            <h2 className="mt-3 text-td-base font-medium text-td-text">
              Add the first birthday or anniversary
            </h2>
            <p className="mx-auto mt-1 max-w-sm text-td-sm text-td-muted">
              Keep the dates that matter in one place, then let the Tasks page
              turn each one into a wish task when the day arrives.
            </p>
            <button
              type="button"
              onClick={() => openAdd()}
              className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-td-text px-4 text-td-sm font-medium text-white hover:opacity-90"
            >
              <FontAwesomeIcon icon={faPlus} className="h-3 w-3" />
              Add a date
            </button>
          </div>
        ) : view === 'board' ? (
          <DateBoard
            dates={visibleDates}
            todayKey={todayKey}
            onEdit={openEdit}
            onAddForType={(eventType) => openAdd({ eventType })}
          />
        ) : (
          <div className="space-y-3">
            <DateCalendar
              year={month.year}
              month={month.month}
              dates={visibleDates}
              todayKey={todayKey}
              selectedDate={selectedDate}
              onSelectDate={selectDay}
              onPrevMonth={() => changeMonth(shiftMonth(month, -1))}
              onNextMonth={() => changeMonth(shiftMonth(month, 1))}
              onToday={() => {
                const now = new Date()
                changeMonth({ year: now.getFullYear(), month: now.getMonth() + 1 })
                setSelectedDate(formatDateOnly(now))
              }}
              onEdit={openEdit}
              onAdd={(dateKey) => openAdd({ dateKey })}
            />

            {visibleDates.length === 0 && (
              <p className="text-center text-td-xs text-td-faint">
                No dates match this filter.
              </p>
            )}
          </div>
        )}
      </div>

      <DateFormModal
        isOpen={formState.isOpen}
        initial={formState.initial}
        defaults={formState.defaults}
        onClose={closeForm}
        onSave={handleSave}
        onDelete={handleDelete}
        onArchive={handleArchive}
      />

      <WorkspacePicker
        isOpen={isWorkspacePickerOpen}
        onClose={() => finishWorkspacePick(null)}
        onChoose={(workspaceId) => finishWorkspacePick(workspaceId)}
        title="Add this date to which workspace?"
      />

      <WorkspaceDialog
        isOpen={Boolean(workspaceDialog)}
        mode={workspaceDialog?.mode || 'create'}
        workspace={workspaceDialog?.workspace || null}
        onClose={() => setWorkspaceDialog(null)}
        onSaved={(workspace) => {
          if (workspace?.$id && workspaceDialog?.mode === 'create') {
            updateParams({ workspace: workspace.$id })
          }
          dates.init()
        }}
      />

      <WorkspaceManageDialog
        isOpen={isManageOpen}
        onClose={() => setIsManageOpen(false)}
        onCreate={() => {
          setIsManageOpen(false)
          setWorkspaceDialog({ mode: 'create', workspace: null })
        }}
        onRename={(workspace) => {
          setIsManageOpen(false)
          setWorkspaceDialog({ mode: 'rename', workspace })
        }}
        onShare={(workspace) => {
          setIsManageOpen(false)
          setShareTarget(workspace)
        }}
        onDelete={(workspace) => {
          setIsManageOpen(false)
          setDeleteTarget(workspace)
        }}
        onMigrate={() => {
          setIsManageOpen(false)
          setIsMigrationOpen(true)
        }}
      />

      <WorkspaceShareDialog
        isOpen={Boolean(shareTarget)}
        workspace={shareTarget}
        onClose={() => setShareTarget(null)}
      />

      <WorkspaceDeleteDialog
        isOpen={Boolean(deleteTarget)}
        workspace={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => {
          setDeleteTarget(null)
          dates.init()
        }}
      />

      <WorkspaceMigrationDialog
        isOpen={isMigrationOpen}
        onClose={() => setIsMigrationOpen(false)}
        onDone={() => dates.init()}
      />
    </div>
  )
}
