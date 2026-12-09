import { useWorkspaces } from '../../lib/context/workspaces'
import { getSelectableWorkspaces } from '../../lib/workspaces/scope'
import { WorkspaceModal } from './WorkspaceModal'

/**
 * Used by All mode: a new task cannot be created without an explicit
 * destination, so the add affordance opens this picker first.
 */
export function WorkspacePicker({ isOpen, onClose, onChoose, title, description }) {
  const workspaces = useWorkspaces((state) => state.workspaces)
  const currentUserId = useWorkspaces((state) => state.currentUserId)
  const selectable = getSelectableWorkspaces(workspaces)

  if (!isOpen) return null

  return (
    <WorkspaceModal
      title={title || 'Add to which workspace?'}
      description={
        description ||
        'All workspaces is a combined view. Choose where the new task should live.'
      }
      onClose={onClose}
    >
      <div className="space-y-1">
        {selectable.length === 0 && (
          <p className="py-4 text-center text-td-sm text-td-muted">
            No workspaces yet. Create one first.
          </p>
        )}
        {selectable.map((workspace) => (
          <button
            key={workspace.$id}
            type="button"
            onClick={() => onChoose(workspace.$id)}
            className="flex min-h-[44px] w-full items-center gap-2 rounded-md px-2 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
          >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: workspace.color || '#6b7280' }}
              aria-hidden
            />
            <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
            {workspace.ownerId !== currentUserId && (
              <span className="shrink-0 text-td-xs text-td-faint">
                Shared{workspace.ownerName ? ` · ${workspace.ownerName}` : ''}
              </span>
            )}
          </button>
        ))}
      </div>
    </WorkspaceModal>
  )
}
