import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useIdeas } from '../../lib/context/ideas'
import { useWorkspaces } from '../../lib/context/workspaces'
import {
  isProtectedWorkspace,
  personalWorkspaceId,
} from '../../lib/constants/workspaces'
import {
  effectiveWorkspaceId,
  getSelectableWorkspaces,
} from '../../lib/workspaces/scope'
import { WorkspaceModal } from './WorkspaceModal'

export function WorkspaceDeleteDialog({ isOpen, workspace, onClose, onDeleted }) {
  const ideas = useIdeas()
  const workspaces = useWorkspaces((state) => state.workspaces)
  const currentUserId = useWorkspaces((state) => state.currentUserId)
  const deleteWorkspace = useWorkspaces((state) => state.deleteWorkspace)

  const [strategy, setStrategy] = useState('move')
  const [destinationId, setDestinationId] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmName, setConfirmName] = useState('')
  const [error, setError] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)
  const [processed, setProcessed] = useState(0)

  const taskCount = useMemo(() => {
    if (!workspace) return 0
    return ideas.current.filter(
      (task) => effectiveWorkspaceId(task) === workspace.$id
    ).length
  }, [ideas, workspace])

  const destinations = useMemo(
    () =>
      getSelectableWorkspaces(workspaces).filter(
        (item) => item.$id !== workspace?.$id
      ),
    [workspaces, workspace]
  )

  useEffect(() => {
    if (!isOpen) return
    const personalId = personalWorkspaceId(currentUserId)
    const defaultDestination =
      destinations.find((item) => item.$id === personalId) || destinations[0]
    setStrategy(taskCount > 0 ? 'move' : 'delete-tasks')
    setDestinationId(defaultDestination?.$id || '')
    setConfirmDelete(false)
    setConfirmName('')
    setError('')
    setIsDeleting(false)
    setProcessed(0)
  }, [isOpen, taskCount, currentUserId, destinations])

  if (!isOpen || !workspace) return null
  if (isProtectedWorkspace(workspace, currentUserId)) return null

  const needsDestination = taskCount > 0 && strategy === 'move'
  const nameMatches = confirmName === workspace.name
  const canSubmit =
    !isDeleting &&
    nameMatches &&
    (taskCount === 0 ||
      (strategy === 'move' && Boolean(destinationId)) ||
      (strategy === 'delete-tasks' && confirmDelete))

  const handleDelete = async () => {
    if (!canSubmit) return

    setIsDeleting(true)
    setError('')
    setProcessed(0)

    const result = await deleteWorkspace(
      workspace.$id,
      {
        strategy: taskCount > 0 ? strategy : 'delete-tasks',
        destinationId: needsDestination ? destinationId : undefined,
        confirmName,
      },
      (batch) => {
        if (batch?.processed) {
          setProcessed((prev) => prev + batch.processed)
        }
      }
    )

    setIsDeleting(false)

    if (!result.ok) {
      setError(result.error || 'Could not delete workspace')
      return
    }

    // Update the cached tasks locally instead of re-reading the collection.
    const effectiveStrategy = taskCount > 0 ? strategy : 'delete-tasks'
    ideas.applyWorkspaceDeletion?.(
      workspace.$id,
      effectiveStrategy === 'move' && needsDestination ? destinationId : null
    )

    toast.success(`Deleted "${workspace.name}"`)
    onDeleted?.()
    onClose()
  }

  return (
    <WorkspaceModal
      title={`Delete "${workspace.name}"`}
      description={
        taskCount > 0
          ? `This workspace contains ${taskCount} task${taskCount === 1 ? '' : 's'}. Choose what happens to them.`
          : 'This workspace is empty. Deleting it cannot be undone.'
      }
      onClose={onClose}
      canClose={!isDeleting}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            className="min-h-[40px] rounded-md px-3 text-td-sm text-td-muted hover:bg-td-hover hover:text-td-text disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={!canSubmit}
            className="min-h-[40px] rounded-md bg-red-600 px-3 text-td-sm font-medium text-white hover:bg-red-700 disabled:opacity-40"
          >
            {isDeleting ? 'Deleting…' : 'Delete workspace'}
          </button>
        </div>
      }
    >
      {taskCount > 0 && (
        <div className="space-y-4">
          <label className="flex cursor-pointer items-start gap-2">
            <input
              type="radio"
              name="delete-strategy"
              checked={strategy === 'move'}
              onChange={() => setStrategy('move')}
              className="mt-1"
              disabled={isDeleting}
            />
            <span>
              <span className="block text-td-sm text-td-text">
                Move the tasks to another workspace
              </span>
              <span className="block text-td-xs text-td-faint">
                Nothing is deleted except the workspace itself.
              </span>
            </span>
          </label>

          {strategy === 'move' && (
            <select
              value={destinationId}
              onChange={(event) => setDestinationId(event.target.value)}
              disabled={isDeleting || destinations.length === 0}
              className="min-h-[44px] w-full rounded-md border border-td-border bg-white px-2 text-td-sm text-td-text focus:outline-none"
              aria-label="Destination workspace"
            >
              {destinations.length === 0 && (
                <option value="">No other workspace available</option>
              )}
              {destinations.map((destination) => (
                <option key={destination.$id} value={destination.$id}>
                  {destination.name}
                </option>
              ))}
            </select>
          )}

          <label className="flex cursor-pointer items-start gap-2">
            <input
              type="radio"
              name="delete-strategy"
              checked={strategy === 'delete-tasks'}
              onChange={() => setStrategy('delete-tasks')}
              className="mt-1"
              disabled={isDeleting}
            />
            <span>
              <span className="block text-td-sm text-red-600">
                Delete the tasks too
              </span>
              <span className="block text-td-xs text-td-faint">
                Permanent. This cannot be undone.
              </span>
            </span>
          </label>

          {strategy === 'delete-tasks' && (
            <label className="flex cursor-pointer items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2">
              <input
                type="checkbox"
                checked={confirmDelete}
                onChange={(event) => setConfirmDelete(event.target.checked)}
                className="mt-1"
                disabled={isDeleting}
              />
              <span className="text-td-xs text-red-800">
                I understand that {taskCount} task
                {taskCount === 1 ? '' : 's'} will be permanently deleted.
              </span>
            </label>
          )}
        </div>
      )}

      <div className="mt-4">
        <label
          htmlFor="delete-confirm-name"
          className="block text-td-sm text-td-text"
        >
          Type{' '}
          <span className="whitespace-pre-wrap break-words font-mono font-semibold text-td-text">
            {workspace.name}
          </span>{' '}
          to confirm
        </label>
        <input
          id="delete-confirm-name"
          type="text"
          value={confirmName}
          onChange={(event) => setConfirmName(event.target.value)}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          disabled={isDeleting}
          placeholder={workspace.name}
          aria-describedby="delete-confirm-hint"
          className="mt-2 min-h-[44px] w-full rounded-md border border-td-border bg-white px-2 text-td-sm text-td-text focus:outline-none"
        />
        <p id="delete-confirm-hint" className="mt-1 text-td-xs text-td-faint">
          Case and spaces must match exactly.
        </p>
      </div>

      {isDeleting && processed > 0 && (
        <p className="mt-3 text-td-xs text-td-muted">
          {strategy === 'move' ? 'Moved' : 'Deleted'} {processed} task
          {processed === 1 ? '' : 's'}…
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 text-td-xs text-red-600">
          {error}
        </p>
      )}
    </WorkspaceModal>
  )
}
