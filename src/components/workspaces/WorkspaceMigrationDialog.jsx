import { useEffect, useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useIdeas } from '../../lib/context/ideas'
import { useWorkspaces } from '../../lib/context/workspaces'
import { MIGRATION_STRATEGIES } from '../../lib/constants/workspaces'
import { WorkspaceModal } from './WorkspaceModal'

export function WorkspaceMigrationDialog({ isOpen, onClose, onDone }) {
  const ideas = useIdeas()
  const migrateWorkspaces = useWorkspaces((state) => state.migrateWorkspaces)

  const [strategy, setStrategy] = useState(MIGRATION_STRATEGIES.BY_CREATOR)
  const [isRunning, setIsRunning] = useState(false)
  const [processed, setProcessed] = useState(0)
  const [error, setError] = useState('')

  const legacyCount = useMemo(
    () => ideas.current.filter((task) => !task.workspaceId).length,
    [ideas]
  )

  useEffect(() => {
    if (!isOpen) return
    setStrategy(MIGRATION_STRATEGIES.BY_CREATOR)
    setIsRunning(false)
    setProcessed(0)
    setError('')
  }, [isOpen])

  if (!isOpen) return null

  const handleRun = async () => {
    if (isRunning) return
    setIsRunning(true)
    setProcessed(0)
    setError('')

    const result = await migrateWorkspaces(strategy, (batch) => {
      if (batch?.processed) setProcessed((prev) => prev + batch.processed)
    })

    setIsRunning(false)

    if (!result.ok) {
      setError(result.error || 'Migration failed')
      return
    }

    // Mirror the migration in the query cache; only refetch if the household
    // destination could not be resolved locally.
    const applied = ideas.applyWorkspaceMigration?.(strategy)
    if (applied === false) {
      ideas.init?.()
    }

    toast.success('Existing tasks are now organized into workspaces')
    onDone?.()
    onClose()
  }

  return (
    <WorkspaceModal
      title="Set up workspaces"
      description="Existing tasks were created on a shared board. Choose how they should be assigned; this runs once and skips tasks that already have a workspace."
      onClose={onClose}
      canClose={!isRunning}
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={isRunning}
            className="min-h-[40px] rounded-md px-3 text-td-sm text-td-muted hover:bg-td-hover hover:text-td-text disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleRun}
            disabled={isRunning}
            className="min-h-[40px] rounded-md bg-td-text px-3 text-td-sm font-medium text-white hover:opacity-90 disabled:opacity-40"
          >
            {isRunning ? 'Organizing…' : 'Organize existing tasks'}
          </button>
        </div>
      }
    >
      <p className="mb-3 text-td-xs text-td-muted">
        {legacyCount > 0
          ? `About ${legacyCount} loaded task${legacyCount === 1 ? '' : 's'} still need a workspace.`
          : 'No loaded tasks are missing a workspace. The migration will still lock down task privacy.'}
      </p>

      <div className="space-y-2">
        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-td-border p-3">
          <input
            type="radio"
            name="migration-strategy"
            checked={strategy === MIGRATION_STRATEGIES.BY_CREATOR}
            onChange={() => setStrategy(MIGRATION_STRATEGIES.BY_CREATOR)}
            className="mt-1"
            disabled={isRunning}
          />
          <span>
            <span className="block text-td-sm font-medium text-td-text">
              By creator (private)
            </span>
            <span className="block text-td-xs text-td-muted">
              Shopping items go to the shared Shopping workspace; <code>fs</code>{' '}
              tasks go to their creator's Work; everything else becomes private
              to its creator. Household members will no longer see each other's
              old tasks unless you share a workspace.
            </span>
          </span>
        </label>

        <label className="flex cursor-pointer items-start gap-2 rounded-md border border-td-border p-3">
          <input
            type="radio"
            name="migration-strategy"
            checked={strategy === MIGRATION_STRATEGIES.HOUSEHOLD}
            onChange={() => setStrategy(MIGRATION_STRATEGIES.HOUSEHOLD)}
            className="mt-1"
            disabled={isRunning}
          />
          <span>
            <span className="block text-td-sm font-medium text-td-text">
              Shared Household
            </span>
            <span className="block text-td-xs text-td-muted">
              All existing non-shopping tasks stay visible to everyone in a
              shared Household workspace. You can move tasks into private or
              shared workspaces afterward.
            </span>
          </span>
        </label>
      </div>

      {isRunning && (
        <p className="mt-3 text-td-xs text-td-muted">
          Organized {processed} task{processed === 1 ? '' : 's'} so far…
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
