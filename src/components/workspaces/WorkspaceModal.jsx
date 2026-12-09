import { useEffect } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faTimes } from '@fortawesome/free-solid-svg-icons'

/**
 * Shared modal shell for the workspace dialogs. Rendered above the task
 * popovers (z-[1200]) and supports Escape / backdrop close.
 */
export function WorkspaceModal({
  title,
  description,
  onClose,
  children,
  footer,
  canClose = true,
}) {
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && canClose) onClose()
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [canClose, onClose])

  const handleBackdrop = () => {
    if (canClose) onClose()
  }

  return (
    <div className="fixed inset-0 z-[1300] flex items-end justify-center bg-black/25 sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close dialog"
        onClick={handleBackdrop}
        className="absolute inset-0 cursor-default"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative flex max-h-[90vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-td-border bg-white shadow-xl sm:rounded-lg"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-td-border px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-td-base font-medium text-td-text">{title}</h2>
            {description && (
              <p className="mt-0.5 text-td-xs text-td-muted">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={handleBackdrop}
            disabled={!canClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-td-muted hover:bg-td-hover hover:text-td-text disabled:opacity-40"
          >
            <FontAwesomeIcon icon={faTimes} className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>

        {footer && (
          <div className="shrink-0 border-t border-td-border px-4 py-3">{footer}</div>
        )}
      </div>
    </div>
  )
}
