import { useEffect, useMemo, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faTimes, faTrash } from '@fortawesome/free-solid-svg-icons'
import { WorkspaceSelect } from '../workspaces/WorkspaceSelect'
import { useWorkspaces } from '../../lib/context/workspaces'
import {
  EVENT_TYPE_LABELS,
  EVENT_TYPES,
  LEAD_DAY_OPTIONS,
  autoTitleFor,
  daysInMonth,
  defaultCreateTaskForType,
  parseMonthDay,
} from '../../lib/utils/importantDates'

const pad = (value) => String(value).padStart(2, '0')

const REMINDER_LABELS = {
  0: 'On the day',
  1: '1 day before',
  3: '3 days before',
  7: '1 week before',
}

function monthOptions() {
  return Array.from({ length: 12 }, (_, index) => {
    const month = index + 1
    return {
      value: month,
      label: new Date(2000, index, 1).toLocaleDateString(undefined, {
        month: 'long',
      }),
    }
  })
}

function initialFormState({ initial, defaults, creationWorkspaceId }) {
  const anchor = parseMonthDay(initial?.monthDay || defaults?.monthDay)
  const now = new Date()
  const eventType = initial?.eventType || defaults?.eventType || 'birthday'

  return {
    title: initial?.title || '',
    personName: initial?.personName || '',
    eventType,
    month: anchor?.month || now.getMonth() + 1,
    day: anchor?.day || now.getDate(),
    year: initial?.startYear ? String(initial.startYear) : '',
    repeats: initial ? initial.recurrence !== 'none' : true,
    reminderLeadDays:
      initial?.reminderLeadDays !== undefined
        ? String(initial.reminderLeadDays)
        : '0',
    createTask:
      typeof initial?.createTask === 'boolean'
        ? initial.createTask
        : defaultCreateTaskForType(eventType),
    taskTitle: initial?.taskTitle || '',
    notes: initial?.notes || '',
    workspaceId:
      initial?.workspaceId || defaults?.workspaceId || creationWorkspaceId || '',
    titleTouched: Boolean(initial?.title),
    createTaskTouched: typeof initial?.createTask === 'boolean',
    createTaskTitleTouched: Boolean(initial?.taskTitle),
  }
}

export function DateFormModal({
  isOpen,
  initial = null,
  defaults = null,
  onClose,
  onSave,
  onDelete,
  onArchive,
}) {
  const getCreationWorkspaceId = useWorkspaces(
    (state) => state.getCreationWorkspaceId
  )

  const modalRef = useRef(null)
  const titleRef = useRef(null)
  const [form, setForm] = useState(() =>
    initialFormState({
      initial,
      defaults,
      creationWorkspaceId: getCreationWorkspaceId(),
    })
  )
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [confirmAction, setConfirmAction] = useState(null)
  const [deleteGeneratedTasks, setDeleteGeneratedTasks] = useState(true)

  const isEditing = Boolean(initial?.$id)

  useEffect(() => {
    if (!isOpen) return
    setForm(
      initialFormState({
        initial,
        defaults,
        creationWorkspaceId: getCreationWorkspaceId(),
      })
    )
    setError('')
    setIsSaving(false)
    setConfirmAction(null)
    setDeleteGeneratedTasks(true)
    window.setTimeout(() => titleRef.current?.focus(), 0)
  }, [isOpen, initial, defaults, getCreationWorkspaceId])

  useEffect(() => {
    if (!isOpen) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!isSaving) onClose()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, isSaving, onClose])

  const months = useMemo(monthOptions, [])
  const maxDay = form.month === 2 ? 29 : daysInMonth(2000, form.month)
  const days = useMemo(
    () => Array.from({ length: maxDay }, (_, index) => index + 1),
    [maxDay]
  )

  const update = (patch) => setForm((previous) => ({ ...previous, ...patch }))

  const handlePersonName = (value) => {
    setForm((previous) => ({
      ...previous,
      personName: value,
      title: previous.titleTouched
        ? previous.title
        : autoTitleFor(previous.eventType, value),
    }))
  }

  const handleEventType = (value) => {
    setForm((previous) => ({
      ...previous,
      eventType: value,
      title: previous.titleTouched
        ? previous.title
        : autoTitleFor(value, previous.personName),
      createTask: previous.createTaskTouched
        ? previous.createTask
        : defaultCreateTaskForType(value),
    }))
  }

  const handleMonth = (value) => {
    const month = Number(value)
    const nextMaxDay = month === 2 ? 29 : daysInMonth(2000, month)
    setForm((previous) => ({
      ...previous,
      month,
      day: Math.min(previous.day, nextMaxDay),
    }))
  }

  if (!isOpen) return null

  const validate = () => {
    if (!form.title.trim()) return 'Give this date a title'
    if (!form.workspaceId) return 'Choose a workspace'
    if (!form.repeats && !form.year.trim()) {
      return 'A one-off date needs a year'
    }
    if (form.year.trim()) {
      const year = Number(form.year)
      const maxYear = new Date().getFullYear() + 10
      if (!Number.isInteger(year) || year < 1900 || year > maxYear) {
        return `Year must be between 1900 and ${maxYear}, or left blank`
      }
    }
    return ''
  }

  const handleSubmit = async (event) => {
    event?.preventDefault()
    if (isSaving) return

    const validationError = validate()
    if (validationError) {
      setError(validationError)
      return
    }

    setIsSaving(true)
    setError('')

    const result = await onSave({
      title: form.title.trim(),
      personName: form.personName.trim(),
      eventType: form.eventType,
      monthDay: `${pad(form.month)}-${pad(form.day)}`,
      startYear: form.year.trim() ? Number(form.year) : null,
      recurrence: form.repeats ? 'yearly' : 'none',
      reminderLeadDays: Number(form.reminderLeadDays) || 0,
      createTask: form.createTask,
      taskTitle: form.taskTitle.trim(),
      notes: form.notes.trim(),
      workspaceId: form.workspaceId,
    })

    setIsSaving(false)
    if (!result?.ok) {
      setError(result?.error || 'Could not save this date')
    }
  }

  const handleDelete = async () => {
    if (isSaving) return
    setIsSaving(true)
    const result = await onDelete({ deleteTasks: deleteGeneratedTasks })
    setIsSaving(false)
    if (!result?.ok) {
      setError(result?.error || 'Could not delete this date')
    }
  }

  const handleArchive = async () => {
    if (isSaving) return
    setIsSaving(true)
    const result = await onArchive()
    setIsSaving(false)
    if (!result?.ok) {
      setError(result?.error || 'Could not archive this date')
    }
  }

  const fieldClass =
    'min-h-[40px] w-full rounded-md border border-td-border bg-white px-3 text-td-sm text-td-text focus:outline-none focus:ring-2 focus:ring-td-border-strong'

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/30 p-0 backdrop-blur-[2px] sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="date-form-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose()
      }}
    >
      <div
        ref={modalRef}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-td-border bg-td-bg p-4 shadow-xl sm:max-w-lg sm:rounded-2xl sm:p-5"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="date-form-title"
            className="text-lg font-semibold tracking-tight text-td-text"
          >
            {isEditing ? 'Edit date' : 'Add a date'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-full text-td-muted hover:bg-td-hover hover:text-td-text disabled:opacity-40"
          >
            <FontAwesomeIcon icon={faTimes} className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-td-xs text-td-muted">Type</span>
              <select
                value={form.eventType}
                onChange={(event) => handleEventType(event.target.value)}
                className={fieldClass}
              >
                {EVENT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {EVENT_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="mb-1 block text-td-xs text-td-muted">
                Person or occasion
              </span>
              <input
                type="text"
                value={form.personName}
                maxLength={128}
                onChange={(event) => handlePersonName(event.target.value)}
                placeholder={
                  form.eventType === 'holiday' ? 'Optional' : 'e.g. Mom'
                }
                className={fieldClass}
              />
            </label>
          </div>

          <label className="block">
            <span className="mb-1 block text-td-xs text-td-muted">Title</span>
            <input
              ref={titleRef}
              type="text"
              value={form.title}
              maxLength={128}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  title: event.target.value,
                  titleTouched: true,
                }))
              }
              placeholder="e.g. Mom's birthday"
              className={fieldClass}
            />
          </label>

          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="mb-1 block text-td-xs text-td-muted">Month</span>
              <select
                value={form.month}
                onChange={(event) => handleMonth(event.target.value)}
                className={fieldClass}
              >
                {months.map((month) => (
                  <option key={month.value} value={month.value}>
                    {month.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-td-xs text-td-muted">Day</span>
              <select
                value={form.day}
                onChange={(event) =>
                  update({ day: Number(event.target.value) })
                }
                className={fieldClass}
              >
                {days.map((day) => (
                  <option key={day} value={day}>
                    {day}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-td-xs text-td-muted">
                Year <span className="text-td-faint">(optional)</span>
              </span>
              <input
                type="number"
                inputMode="numeric"
                min="1900"
                max={new Date().getFullYear() + 10}
                value={form.year}
                onChange={(event) => update({ year: event.target.value })}
                placeholder="Unknown"
                className={fieldClass}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <label className="flex items-center gap-2 text-td-sm text-td-text">
              <input
                type="checkbox"
                checked={form.repeats}
                onChange={(event) => update({ repeats: event.target.checked })}
                className="h-4 w-4 accent-black"
              />
              Repeats every year
            </label>

            <label className="flex items-center gap-2 text-td-sm text-td-text">
              <input
                type="checkbox"
                checked={form.createTask}
                onChange={(event) =>
                  setForm((previous) => ({
                    ...previous,
                    createTask: event.target.checked,
                    createTaskTouched: true,
                  }))
                }
                className="h-4 w-4 accent-black"
              />
              Create a wish task
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-td-xs text-td-muted">
                Remind me
              </span>
              <select
                value={form.reminderLeadDays}
                onChange={(event) =>
                  update({ reminderLeadDays: event.target.value })
                }
                className={fieldClass}
              >
                {LEAD_DAY_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {REMINDER_LABELS[option]}
                  </option>
                ))}
              </select>
            </label>

            <div>
              <span className="mb-1 block text-td-xs text-td-muted">
                Workspace
              </span>
              <WorkspaceSelect
                id="date-workspace"
                value={form.workspaceId}
                onChange={(workspaceId) => update({ workspaceId })}
              />
            </div>
          </div>

          {form.createTask && (
            <label className="block">
              <span className="mb-1 block text-td-xs text-td-muted">
                Wish task title{' '}
                <span className="text-td-faint">
                  (optional — leave blank to generate one)
                </span>
              </span>
              <input
                type="text"
                value={form.taskTitle}
                maxLength={160}
                onChange={(event) => update({ taskTitle: event.target.value })}
                placeholder={
                  form.personName
                    ? autoTitleFor(form.eventType, form.personName)
                    : 'Generated automatically'
                }
                className={fieldClass}
              />
            </label>
          )}

          <label className="block">
            <span className="mb-1 block text-td-xs text-td-muted">Notes</span>
            <textarea
              value={form.notes}
              maxLength={2000}
              rows={2}
              onChange={(event) => update({ notes: event.target.value })}
              placeholder="Gift ideas, context, anything worth remembering"
              className="w-full rounded-md border border-td-border bg-white px-3 py-2 text-td-sm text-td-text focus:outline-none focus:ring-2 focus:ring-td-border-strong"
            />
          </label>

          {error && (
            <p role="alert" className="text-td-xs text-red-600">
              {error}
            </p>
          )}

          {confirmAction ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3">
              <p className="text-td-sm text-red-900">
                {confirmAction === 'delete'
                  ? 'Delete this date? Tasks already generated stay in Tasks.'
                  : 'Archive this date? It is hidden from Dates and stops generating wish tasks.'}
              </p>
              {confirmAction === 'delete' && (
                <label className="mt-2 flex items-center gap-2 text-td-xs text-red-900">
                  <input
                    type="checkbox"
                    checked={deleteGeneratedTasks}
                    onChange={(event) =>
                      setDeleteGeneratedTasks(event.target.checked)
                    }
                    className="h-4 w-4 accent-red-600"
                  />
                  Also delete pending generated tasks for this date
                </label>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmAction(null)}
                  disabled={isSaving}
                  className="min-h-[36px] rounded-md px-3 text-td-sm text-red-900 hover:bg-red-100 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={
                    confirmAction === 'delete' ? handleDelete : handleArchive
                  }
                  disabled={isSaving}
                  className="min-h-[36px] rounded-md bg-red-600 px-3 text-td-sm font-medium text-white hover:bg-red-700 disabled:opacity-50"
                >
                  {isSaving
                    ? confirmAction === 'delete'
                      ? 'Deleting…'
                      : 'Archiving…'
                    : confirmAction === 'delete'
                      ? 'Delete'
                      : 'Archive'}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 pt-1">
              {isEditing ? (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setConfirmAction('archive')}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-md px-2 text-td-sm text-td-muted hover:bg-td-hover hover:text-td-text"
                  >
                    Archive
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction('delete')}
                    className="flex min-h-[40px] items-center gap-1.5 rounded-md px-2 text-td-sm text-red-600 hover:bg-red-50"
                  >
                    <FontAwesomeIcon icon={faTrash} className="h-3 w-3" />
                    Delete date
                  </button>
                </div>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSaving}
                  className="min-h-[40px] rounded-md px-3 text-td-sm text-td-muted hover:bg-td-hover hover:text-td-text disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="min-h-[40px] rounded-md bg-td-text px-4 text-td-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                >
                  {isSaving ? 'Saving…' : isEditing ? 'Save changes' : 'Add date'}
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  )
}
