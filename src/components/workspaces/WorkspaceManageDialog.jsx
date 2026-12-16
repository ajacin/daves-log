import { useWorkspaces } from '../../lib/context/workspaces'
import { useUser } from '../../lib/context/user'
import {
  isProtectedWorkspace,
  isWorkspaceMigrationDone,
} from '../../lib/constants/workspaces'
import {
  isArchivedWorkspace,
  parseSharedWith,
} from '../../lib/workspaces/scope'
import { WorkspaceModal } from './WorkspaceModal'

function WorkspaceRow({ workspace, sharedOwner = false, children }) {
  const sharedWith = parseSharedWith(workspace.sharedWith)
  return (
    <div className="flex items-start gap-3 border-b border-td-border py-3 last:border-b-0">
      <span
        className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: workspace.color || '#6b7280' }}
        aria-hidden
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-td-sm font-medium text-td-text">
          {workspace.name}
        </p>
        <p className="mt-0.5 text-td-xs text-td-faint">
          {sharedOwner
            ? `Shared by ${workspace.ownerName || 'another user'}`
            : workspace.archivedAt
              ? 'Archived'
              : sharedWith.length > 0
                ? `Shared with ${sharedWith.length} ${sharedWith.length === 1 ? 'person' : 'people'}`
                : 'Private'}
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
        {children}
      </div>
    </div>
  )
}

function RowButton({ children, onClick, tone = 'default' }) {
  const toneClass =
    tone === 'danger'
      ? 'text-red-600 hover:bg-red-50'
      : 'text-td-muted hover:bg-td-hover hover:text-td-text'
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md px-2 py-1 text-td-xs ${toneClass}`}
    >
      {children}
    </button>
  )
}

export function WorkspaceManageDialog({
  isOpen,
  onClose,
  onCreate,
  onRename,
  onShare,
  onDelete,
  onBoard,
  onMigrate,
}) {
  const workspaces = useWorkspaces((state) => state.workspaces)
  const currentUserId = useWorkspaces((state) => state.currentUserId)
  const archiveWorkspace = useWorkspaces((state) => state.archiveWorkspace)
  const restoreWorkspace = useWorkspaces((state) => state.restoreWorkspace)
  const { current: user } = useUser()

  if (!isOpen) return null

  const owned = workspaces.filter(
    (workspace) => !workspace.isSystem && workspace.ownerId === currentUserId
  )
  const ownedActive = owned.filter((workspace) => !isArchivedWorkspace(workspace))
  const ownedArchived = owned.filter(isArchivedWorkspace)
  const shared = workspaces.filter(
    (workspace) =>
      !workspace.isSystem &&
      workspace.ownerId !== currentUserId &&
      !isArchivedWorkspace(workspace)
  )

  const handleArchive = async (workspace) => {
    if (
      !window.confirm(
        `Archive "${workspace.name}"? Its tasks stay intact and can be restored here.`
      )
    ) {
      return
    }
    const result = await archiveWorkspace(workspace.$id)
    if (!result.ok) window.alert(result.error)
  }

  const handleRestore = async (workspace) => {
    const result = await restoreWorkspace(workspace.$id)
    if (!result.ok) window.alert(result.error)
  }

  return (
    <WorkspaceModal
      title="Workspaces"
      description="Private by default. Share a workspace with a specific person when you want them to collaborate."
      onClose={onClose}
    >
      <div className="space-y-6">
        <section>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-td-xs font-semibold uppercase tracking-wider text-td-faint">
              Yours
            </h3>
            <button
              type="button"
              onClick={onCreate}
              className="rounded-md px-2 py-1 text-td-xs text-td-text hover:bg-td-hover"
            >
              + New workspace
            </button>
          </div>

          {ownedActive.length === 0 && (
            <p className="py-3 text-td-sm text-td-muted">No workspaces yet.</p>
          )}

          {ownedActive.map((workspace) => (
            <WorkspaceRow key={workspace.$id} workspace={workspace}>
              <RowButton onClick={() => onRename(workspace)}>Rename</RowButton>
              <RowButton onClick={() => onBoard?.(workspace)}>Board</RowButton>
              <RowButton onClick={() => onShare(workspace)}>Share</RowButton>
              <RowButton onClick={() => handleArchive(workspace)}>Archive</RowButton>
              {!isProtectedWorkspace(workspace, currentUserId) && (
                <RowButton tone="danger" onClick={() => onDelete(workspace)}>
                  Delete
                </RowButton>
              )}
            </WorkspaceRow>
          ))}
        </section>

        {shared.length > 0 && (
          <section>
            <h3 className="text-td-xs font-semibold uppercase tracking-wider text-td-faint">
              Shared with you
            </h3>
            {shared.map((workspace) => (
              <WorkspaceRow
                key={workspace.$id}
                workspace={workspace}
                sharedOwner
              />
            ))}
          </section>
        )}

        {ownedArchived.length > 0 && (
          <section>
            <h3 className="text-td-xs font-semibold uppercase tracking-wider text-td-faint">
              Archived
            </h3>
            {ownedArchived.map((workspace) => (
              <WorkspaceRow key={workspace.$id} workspace={workspace}>
                <RowButton onClick={() => handleRestore(workspace)}>
                  Restore
                </RowButton>
                {!isProtectedWorkspace(workspace, currentUserId) && (
                  <RowButton tone="danger" onClick={() => onDelete(workspace)}>
                    Delete
                  </RowButton>
                )}
              </WorkspaceRow>
            ))}
          </section>
        )}

        {user?.labels?.includes('admin') && !isWorkspaceMigrationDone() && (
          <section className="border-t border-td-border pt-4">
            <h3 className="text-td-xs font-semibold uppercase tracking-wider text-td-faint">
              Setup
            </h3>
            <p className="mt-1 text-td-xs text-td-muted">
              Existing tasks still need their one-time workspace assignment.
            </p>
            <button
              type="button"
              onClick={onMigrate}
              className="mt-2 min-h-[40px] rounded-md border border-td-border px-3 text-td-sm text-td-text hover:bg-td-hover"
            >
              Set up workspaces…
            </button>
          </section>
        )}
      </div>
    </WorkspaceModal>
  )
}
