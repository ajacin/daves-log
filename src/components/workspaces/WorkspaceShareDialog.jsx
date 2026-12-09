import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import { useWorkspaces } from '../../lib/context/workspaces'
import { parseSharedWith } from '../../lib/workspaces/scope'
import { WorkspaceModal } from './WorkspaceModal'

export function WorkspaceShareDialog({ isOpen, workspace, onClose }) {
  const workspaces = useWorkspaces((state) => state.workspaces)
  const shareWorkspace = useWorkspaces((state) => state.shareWorkspace)
  const unshareWorkspace = useWorkspaces((state) => state.unshareWorkspace)

  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [isSharing, setIsSharing] = useState(false)
  const [progress, setProgress] = useState('')

  const liveWorkspace = useMemo(
    () => workspaces.find((item) => item.$id === workspace?.$id) || workspace,
    [workspaces, workspace]
  )
  const sharedWith = parseSharedWith(liveWorkspace?.sharedWith)

  if (!isOpen || !liveWorkspace) return null

  const handleShare = async (event) => {
    event?.preventDefault()
    const value = email.trim().toLowerCase()
    if (!value) return
    if (!value.includes('@')) {
      setError('Enter a valid email address')
      return
    }
    if (isSharing) return

    setError('')
    setProgress('Checking account…')
    setIsSharing(true)

    const result = await shareWorkspace(liveWorkspace.$id, value, (batch) => {
      if (batch?.processed) {
        setProgress(`Applying permissions to ${batch.processed} tasks…`)
      }
    })

    setIsSharing(false)
    setProgress('')

    if (!result.ok) {
      setError(result.error || 'Could not share workspace')
      return
    }

    setEmail('')
    toast.success(
      `${value} can now use "${liveWorkspace.name}"`
    )
  }

  const handleRemove = async (entry) => {
    if (
      !window.confirm(
        `Remove ${entry.email || entry.name} from "${liveWorkspace.name}"? They will lose access to its tasks.`
      )
    ) {
      return
    }

    const result = await unshareWorkspace(liveWorkspace.$id, entry.userId)
    if (!result.ok) {
      toast.error(result.error || 'Could not remove that person')
    } else {
      toast.success('Sharing updated')
    }
  }

  return (
    <WorkspaceModal
      title={`Share "${liveWorkspace.name}"`}
      description="Shared people can view, add, edit, complete, and move its tasks. Only you can rename, archive, delete, or change sharing."
      onClose={onClose}
      canClose={!isSharing}
    >
      <form onSubmit={handleShare} className="space-y-2">
        <label className="block">
          <span className="mb-1 block text-td-xs text-td-muted">
            Person's account email
          </span>
          <div className="flex gap-2">
            <input
              autoFocus
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="partner@example.com"
              className="min-h-[44px] min-w-0 flex-1 rounded-md border border-td-border bg-white px-3 text-td-sm text-td-text focus:outline-none focus:ring-2 focus:ring-td-border-strong"
              disabled={isSharing}
            />
            <button
              type="submit"
              disabled={isSharing || !email.trim()}
              className="min-h-[44px] shrink-0 rounded-md bg-td-text px-3 text-td-sm font-medium text-white hover:opacity-90 disabled:opacity-40"
            >
              {isSharing ? 'Sharing…' : 'Share'}
            </button>
          </div>
        </label>
        <p className="text-td-xs text-td-faint">
          They must already have an account with this email.
        </p>
        {progress && <p className="text-td-xs text-td-muted">{progress}</p>}
        {error && (
          <p role="alert" className="text-td-xs text-red-600">
            {error}
          </p>
        )}
      </form>

      <div className="mt-5">
        <h3 className="text-td-xs font-semibold uppercase tracking-wider text-td-faint">
          People with access
        </h3>
        {sharedWith.length === 0 ? (
          <p className="py-2 text-td-sm text-td-muted">Only you, so far.</p>
        ) : (
          <ul className="divide-y divide-td-border">
            {sharedWith.map((entry) => (
              <li
                key={entry.userId}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-td-sm text-td-text">
                    {entry.name || entry.email}
                  </p>
                  <p className="truncate text-td-xs text-td-faint">
                    {entry.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemove(entry)}
                  disabled={isSharing}
                  className="shrink-0 rounded-md px-2 py-1 text-td-xs text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </WorkspaceModal>
  )
}
