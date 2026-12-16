import { useEffect, useMemo, useState } from 'react'
import { useWorkspaces } from '../../lib/context/workspaces'
import {
  BOARD_MODES,
  BOARD_TEMPLATE_IDS,
  BOARD_TEMPLATES,
  DATE_BUCKET_CATALOG,
  getPresetConfig,
  isKnownBoardTemplate,
  resolveBoardConfig,
  slugifyBoardKey,
  validateBoardConfig,
} from '../../lib/workspaces/boardTemplates'
import { WorkspaceModal } from './WorkspaceModal'

const BUCKET_LABELS = Object.fromEntries(
  DATE_BUCKET_CATALOG.map((entry) => [entry.bucket, entry.label])
)

function moveItem(list, index, direction) {
  const target = index + direction
  if (target < 0 || target >= list.length) return list
  const next = [...list]
  const [item] = next.splice(index, 1)
  next.splice(target, 0, item)
  return next
}

function uniqueStatusSlug(label, columns) {
  const usedStatuses = new Set(
    columns.filter((column) => !column.done).map((column) => column.status)
  )
  const usedIds = new Set(columns.map((column) => column.id))
  const base = slugifyBoardKey(label) || 'status'
  let slug = base === 'done' ? 'done-status' : base
  let suffix = 2
  while (usedStatuses.has(slug) || usedIds.has(slug) || slug === 'done') {
    slug = `${base}-${suffix}`.slice(0, 32)
    suffix += 1
  }
  return slug
}

export function WorkspaceBoardDialog({
  isOpen,
  workspace,
  onClose,
  onSaved,
}) {
  const updateWorkspaceBoard = useWorkspaces((state) => state.updateWorkspaceBoard)

  const [templateId, setTemplateId] = useState(BOARD_TEMPLATE_IDS.SCHEDULE)
  const [config, setConfig] = useState(() =>
    getPresetConfig(BOARD_TEMPLATE_IDS.SCHEDULE)
  )
  const [addBucket, setAddBucket] = useState('')
  const [newStatusLabel, setNewStatusLabel] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!isOpen || !workspace) return
    const resolved = resolveBoardConfig(workspace)
    const storedTemplate =
      workspace.boardTemplate === BOARD_TEMPLATE_IDS.CUSTOM ||
      isKnownBoardTemplate(workspace.boardTemplate)
        ? workspace.boardTemplate
        : BOARD_TEMPLATE_IDS.SCHEDULE
    setTemplateId(storedTemplate)
    setConfig(resolved)
    setAddBucket('')
    setNewStatusLabel('')
    setError('')
    setIsSaving(false)
  }, [isOpen, workspace])

  const usedBuckets = useMemo(
    () =>
      new Set(
        (config?.columns || [])
          .filter((column) => !column.done)
          .map((column) => column.bucket)
          .filter(Boolean)
      ),
    [config]
  )
  const availableBuckets = useMemo(
    () =>
      DATE_BUCKET_CATALOG.filter((entry) => !usedBuckets.has(entry.bucket)),
    [usedBuckets]
  )

  if (!isOpen || !workspace) return null

  const isStatus = config.mode === BOARD_MODES.STATUS
  const openStatusColumns = isStatus
    ? config.columns.filter((column) => !column.done)
    : []
  const doneColumn = isStatus
    ? config.columns.find((column) => column.done)
    : null

  const applyConfig = (nextConfig) => {
    setConfig(nextConfig)
    setTemplateId(BOARD_TEMPLATE_IDS.CUSTOM)
    setError('')
  }

  const handleTemplateChange = (event) => {
    const nextId = event.target.value
    if (!isKnownBoardTemplate(nextId)) return
    setTemplateId(nextId)
    setConfig(getPresetConfig(nextId))
    setAddBucket('')
    setNewStatusLabel('')
    setError('')
  }

  const updateDateColumn = (index, patch) => {
    const nextColumns = config.columns.map((column, i) =>
      i === index ? { ...column, ...patch } : column
    )
    applyConfig({ ...config, columns: nextColumns })
  }

  const moveDateColumn = (index, direction) => {
    applyConfig({
      ...config,
      columns: moveItem(config.columns, index, direction),
    })
  }

  const removeDateColumn = (index) => {
    applyConfig({
      ...config,
      columns: config.columns.filter((_, i) => i !== index),
    })
  }

  const addDateColumn = () => {
    const bucket = addBucket || availableBuckets[0]?.bucket
    if (!bucket) return
    const meta = DATE_BUCKET_CATALOG.find((entry) => entry.bucket === bucket)
    if (!meta) return
    const column = {
      id: bucket,
      label: meta.label,
      bucket,
    }
    if (bucket === 'today') column.includeOverdue = true
    if (bucket === 'future') column.hideWhenEmpty = true
    applyConfig({ ...config, columns: [...config.columns, column] })
    setAddBucket('')
  }

  const updateStatusColumn = (index, patch) => {
    const nextColumns = config.columns.map((column, i) =>
      i === index ? { ...column, ...patch } : column
    )
    applyConfig({ ...config, columns: nextColumns })
  }

  const moveStatusColumn = (index, direction) => {
    const open = config.columns.filter((column) => !column.done)
    const done = config.columns.filter((column) => column.done)
    applyConfig({
      ...config,
      columns: [...moveItem(open, index, direction), ...done],
    })
  }

  const removeStatusColumn = (index) => {
    const open = config.columns.filter((column) => !column.done)
    if (open.length <= 1) return
    const done = config.columns.filter((column) => column.done)
    applyConfig({
      ...config,
      columns: [...open.filter((_, i) => i !== index), ...done],
    })
  }

  const addStatusColumn = () => {
    const label = newStatusLabel.trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!label) return
    const status = uniqueStatusSlug(label, config.columns)
    const isDuplicate = config.columns.some(
      (column) =>
        column.label.toLowerCase() === label.toLowerCase() ||
        (!column.done && column.status === status)
    )
    if (isDuplicate) {
      setError('A column with that name already exists')
      return
    }
    const open = config.columns.filter((column) => !column.done)
    const done = config.columns.filter((column) => column.done)
    applyConfig({
      ...config,
      columns: [...open, { id: status, label, status }, ...done],
    })
    setNewStatusLabel('')
    setError('')
  }

  const updateDoneLabel = (label) => {
    applyConfig({
      ...config,
      columns: config.columns.map((column) =>
        column.done ? { ...column, label } : column
      ),
    })
  }

  const handleSave = async () => {
    if (isSaving) return
    const validation = validateBoardConfig(config)
    if (!validation.ok) {
      setError(validation.error || 'Board setup is invalid')
      return
    }

    setIsSaving(true)
    setError('')
    const result = await updateWorkspaceBoard(workspace.$id, {
      boardTemplate: templateId,
      boardConfig: validation.config,
    })
    setIsSaving(false)

    if (!result.ok) {
      setError(result.error || 'Could not save board setup')
      return
    }

    onSaved?.(result.workspace)
    onClose()
  }

  return (
    <WorkspaceModal
      title={`Board setup — ${workspace.name}`}
      description="Choose the columns shown for this workspace. Changes apply to everyone who can see it."
      onClose={onClose}
      canClose={!isSaving}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="min-h-[40px] rounded-md px-3 text-td-sm text-td-muted hover:bg-td-hover hover:text-td-text disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="min-h-[40px] rounded-md bg-td-text px-3 text-td-sm font-medium text-white hover:opacity-90 disabled:opacity-40"
          >
            {isSaving ? 'Saving…' : 'Save board'}
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <label className="block">
          <span className="mb-1 block text-td-xs text-td-muted">Template</span>
          <select
            value={isKnownBoardTemplate(templateId) ? templateId : BOARD_TEMPLATE_IDS.CUSTOM}
            onChange={handleTemplateChange}
            className="min-h-[44px] w-full rounded-md border border-td-border bg-white px-3 text-td-sm text-td-text focus:outline-none focus:ring-2 focus:ring-td-border-strong"
          >
            {BOARD_TEMPLATES.map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
            {!isKnownBoardTemplate(templateId) && (
              <option value={BOARD_TEMPLATE_IDS.CUSTOM}>Custom</option>
            )}
          </select>
        </label>

        {!isStatus && (
          <section className="space-y-3">
            <div>
              <h3 className="text-td-xs font-semibold uppercase tracking-wider text-td-faint">
                Date columns
              </h3>
              <p className="mt-0.5 text-td-xs text-td-muted">
                Tasks move into these columns based on their due date. Drag a card onto a column to reschedule it.
              </p>
            </div>

            <ul className="space-y-2">
              {config.columns.map((column, index) => (
                <li
                  key={column.id}
                  className="rounded-md border border-td-border p-2.5"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={column.label}
                      maxLength={40}
                      aria-label={`Label for ${BUCKET_LABELS[column.bucket] || column.bucket} column`}
                      onChange={(event) =>
                        updateDateColumn(index, {
                          label: event.target.value,
                          ...(column.bucket === 'dayAfterTomorrow'
                            ? { useWeekdayTitle: false }
                            : {}),
                        })
                      }
                      className="min-h-[36px] min-w-0 flex-1 rounded-md border border-td-border bg-white px-2 text-td-sm text-td-text"
                    />
                    <button
                      type="button"
                      onClick={() => moveDateColumn(index, -1)}
                      disabled={index === 0}
                      aria-label="Move column up"
                      className="min-h-[36px] rounded-md px-2 text-td-xs text-td-muted hover:bg-td-hover disabled:opacity-30"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => moveDateColumn(index, 1)}
                      disabled={index === config.columns.length - 1}
                      aria-label="Move column down"
                      className="min-h-[36px] rounded-md px-2 text-td-xs text-td-muted hover:bg-td-hover disabled:opacity-30"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => removeDateColumn(index)}
                      disabled={column.bucket === 'unscheduled'}
                      aria-label={`Remove ${column.label} column`}
                      className="min-h-[36px] rounded-md px-2 text-td-xs text-red-600 hover:bg-red-50 disabled:opacity-30"
                    >
                      Remove
                    </button>
                  </div>

                  <p className="mt-1 text-td-xs text-td-faint">
                    {BUCKET_LABELS[column.bucket] || column.bucket}
                  </p>

                  <div className="mt-2 flex flex-wrap gap-3">
                    {column.bucket === 'today' && (
                      <label className="flex items-center gap-1.5 text-td-xs text-td-muted">
                        <input
                          type="checkbox"
                          checked={Boolean(column.includeOverdue)}
                          onChange={(event) =>
                            updateDateColumn(index, {
                              includeOverdue: event.target.checked,
                            })
                          }
                        />
                        Include overdue tasks
                      </label>
                    )}
                    {column.bucket !== 'unscheduled' && (
                      <label className="flex items-center gap-1.5 text-td-xs text-td-muted">
                        <input
                          type="checkbox"
                          checked={Boolean(column.hideWhenEmpty)}
                          onChange={(event) =>
                            updateDateColumn(index, {
                              hideWhenEmpty: event.target.checked,
                            })
                          }
                        />
                        Hide when empty
                      </label>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {availableBuckets.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={addBucket || availableBuckets[0].bucket}
                  onChange={(event) => setAddBucket(event.target.value)}
                  aria-label="Date column to add"
                  className="min-h-[40px] min-w-0 flex-1 rounded-md border border-td-border bg-white px-2 text-td-sm text-td-text"
                >
                  {availableBuckets.map((entry) => (
                    <option key={entry.bucket} value={entry.bucket}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={addDateColumn}
                  className="min-h-[40px] rounded-md border border-td-border px-3 text-td-sm text-td-text hover:bg-td-hover"
                >
                  Add column
                </button>
              </div>
            )}
          </section>
        )}

        {isStatus && (
          <section className="space-y-3">
            <div>
              <h3 className="text-td-xs font-semibold uppercase tracking-wider text-td-faint">
                Status columns
              </h3>
              <p className="mt-0.5 text-td-xs text-td-muted">
                Drag a card between columns to change its status. Done is tied to completing a task.
              </p>
            </div>

            <ul className="space-y-2">
              {openStatusColumns.map((column, index) => (
                <li
                  key={column.id}
                  className="flex items-center gap-2 rounded-md border border-td-border p-2.5"
                >
                  <input
                    type="text"
                    value={column.label}
                    maxLength={40}
                    aria-label={`Label for ${column.label} status column`}
                    onChange={(event) => {
                      const rawIndex = config.columns.findIndex(
                        (item) => item.id === column.id
                      )
                      updateStatusColumn(rawIndex, { label: event.target.value })
                    }}
                    className="min-h-[36px] min-w-0 flex-1 rounded-md border border-td-border bg-white px-2 text-td-sm text-td-text"
                  />
                  <button
                    type="button"
                    onClick={() => moveStatusColumn(index, -1)}
                    disabled={index === 0}
                    aria-label="Move column up"
                    className="min-h-[36px] rounded-md px-2 text-td-xs text-td-muted hover:bg-td-hover disabled:opacity-30"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => moveStatusColumn(index, 1)}
                    disabled={index === openStatusColumns.length - 1}
                    aria-label="Move column down"
                    className="min-h-[36px] rounded-md px-2 text-td-xs text-td-muted hover:bg-td-hover disabled:opacity-30"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => removeStatusColumn(index)}
                    disabled={openStatusColumns.length <= 1}
                    aria-label={`Remove ${column.label} column`}
                    className="min-h-[36px] rounded-md px-2 text-td-xs text-red-600 hover:bg-red-50 disabled:opacity-30"
                  >
                    Remove
                  </button>
                </li>
              ))}

              {doneColumn && (
                <li className="rounded-md border border-dashed border-td-border p-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={doneColumn.label}
                      maxLength={40}
                      aria-label="Done column label"
                      onChange={(event) => updateDoneLabel(event.target.value)}
                      className="min-h-[36px] min-w-0 flex-1 rounded-md border border-td-border bg-white px-2 text-td-sm text-td-text"
                    />
                    <span className="shrink-0 text-td-xs text-td-faint">Done</span>
                  </div>
                  <p className="mt-1 text-td-xs text-td-faint">
                    Fixed last column; tasks appear here when completed.
                  </p>
                </li>
              )}
            </ul>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newStatusLabel}
                maxLength={40}
                onChange={(event) => setNewStatusLabel(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addStatusColumn()
                  }
                }}
                placeholder="New status, e.g. Blocked"
                aria-label="New status column name"
                className="min-h-[40px] min-w-0 flex-1 rounded-md border border-td-border bg-white px-2 text-td-sm text-td-text placeholder:text-td-faint"
              />
              <button
                type="button"
                onClick={addStatusColumn}
                disabled={!newStatusLabel.trim()}
                className="min-h-[40px] rounded-md border border-td-border px-3 text-td-sm text-td-text hover:bg-td-hover disabled:opacity-40"
              >
                Add status
              </button>
            </div>
          </section>
        )}

        {error && (
          <p role="alert" className="text-td-xs text-red-600">
            {error}
          </p>
        )}
      </div>
    </WorkspaceModal>
  )
}
