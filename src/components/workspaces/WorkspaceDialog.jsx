import { useEffect, useState } from 'react'
import { useWorkspaces } from '../../lib/context/workspaces'
import { TAG_COLOR_PALETTE } from '../../lib/constants/tagPalette'
import {
  BOARD_TEMPLATE_IDS,
  BOARD_TEMPLATES,
} from '../../lib/workspaces/boardTemplates'
import { WorkspaceModal } from './WorkspaceModal'

export function WorkspaceDialog({
  isOpen,
  mode = 'create',
  workspace = null,
  onClose,
  onSaved,
}) {
  const createWorkspace = useWorkspaces((state) => state.createWorkspace)
  const renameWorkspace = useWorkspaces((state) => state.renameWorkspace)
  const setActiveWorkspace = useWorkspaces((state) => state.setActiveWorkspace)

  const [name, setName] = useState('')
  const [color, setColor] = useState(TAG_COLOR_PALETTE[0].value)
  const [templateId, setTemplateId] = useState(BOARD_TEMPLATE_IDS.SCHEDULE)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!isOpen) return
    setName(mode === 'rename' ? workspace?.name || '' : '')
    setColor(workspace?.color || TAG_COLOR_PALETTE[0].value)
    setTemplateId(BOARD_TEMPLATE_IDS.SCHEDULE)
    setError('')
    setIsSaving(false)
  }, [isOpen, mode, workspace])

  if (!isOpen) return null

  const isRename = mode === 'rename'

  const handleSubmit = async (event) => {
    event?.preventDefault()
    if (isSaving) return

    setIsSaving(true)
    setError('')

    const result = isRename
      ? await renameWorkspace(workspace.$id, name)
      : await createWorkspace({ name, color, templateId })

    setIsSaving(false)

    if (!result.ok) {
      setError(result.error || 'Could not save workspace')
      return
    }

    if (!isRename) {
      setActiveWorkspace(result.workspace.$id)
    }
    onSaved?.(result.workspace)
    onClose()
  }

  return (
    <WorkspaceModal
      title={isRename ? 'Rename workspace' : 'New workspace'}
      description={
        isRename
          ? 'Only you can see this unless you share it.'
          : 'New workspaces are private to you until you share them.'
      }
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
            onClick={handleSubmit}
            disabled={isSaving || !name.trim()}
            className="min-h-[40px] rounded-md bg-td-text px-3 text-td-sm font-medium text-white hover:opacity-90 disabled:opacity-40"
          >
            {isSaving ? 'Saving…' : isRename ? 'Rename' : 'Create'}
          </button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="mb-1 block text-td-xs text-td-muted">Name</span>
          <input
            autoFocus
            type="text"
            value={name}
            maxLength={64}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Interview prep"
            className="min-h-[44px] w-full rounded-md border border-td-border bg-white px-3 text-td-sm text-td-text focus:outline-none focus:ring-2 focus:ring-td-border-strong"
          />
        </label>

        {!isRename && (
          <div>
            <span className="mb-2 block text-td-xs text-td-muted">Board template</span>
            <div className="space-y-2">
              {BOARD_TEMPLATES.map((template) => {
                const selected = templateId === template.id
                return (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => setTemplateId(template.id)}
                    aria-pressed={selected}
                    className={`block w-full rounded-md border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-td-text bg-td-hover'
                        : 'border-td-border hover:bg-td-hover'
                    }`}
                  >
                    <span className="block text-td-sm font-medium text-td-text">
                      {template.name}
                    </span>
                    <span className="mt-0.5 block text-td-xs text-td-muted">
                      {template.description}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div>
          <span className="mb-2 block text-td-xs text-td-muted">Color</span>
          <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label="Workspace color">
            {TAG_COLOR_PALETTE.map((swatch) => {
              const selected = swatch.value === color
              return (
                <button
                  key={swatch.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={swatch.name}
                  onClick={() => setColor(swatch.value)}
                  className={`flex h-8 w-8 items-center justify-center rounded-full border-2 transition-transform ${
                    selected
                      ? 'scale-110 border-td-text'
                      : 'border-transparent hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch.value }}
                />
              )
            })}
          </div>
        </div>

        {error && (
          <p role="alert" className="text-td-xs text-red-600">
            {error}
          </p>
        )}
      </form>
    </WorkspaceModal>
  )
}
