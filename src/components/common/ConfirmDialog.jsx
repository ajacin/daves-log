import { useEffect, useRef } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faTriangleExclamation } from '@fortawesome/free-solid-svg-icons'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Small confirmation dialog for destructive actions. Replaces the native
 * `window.confirm` prompt with a surface that matches the app's dialogs.
 *
 * Safe options are focused by default (Cancel), Escape and backdrop clicks
 * dismiss, and Tab is trapped inside the dialog while it is open.
 */
export function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel = 'Delete',
  cancelLabel = 'Cancel',
  isBusy = false,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)

  // Keep callbacks in refs so the effect only depends on `isOpen` and never
  // re-runs (and steals focus) when the parent re-renders.
  const onCancelRef = useRef(onCancel)
  const isBusyRef = useRef(isBusy)
  onCancelRef.current = onCancel
  isBusyRef.current = isBusy

  useEffect(() => {
    if (!isOpen) return undefined

    const dialog = dialogRef.current
    const previousActive = document.activeElement
    cancelRef.current?.focus()

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (!isBusyRef.current) onCancelRef.current?.()
        return
      }
      if (event.key !== 'Tab' || !dialog) return

      const nodes = Array.from(dialog.querySelectorAll(FOCUSABLE_SELECTOR))
      if (nodes.length === 0) return

      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true)
      if (previousActive instanceof HTMLElement) previousActive.focus()
    }
  }, [isOpen])

  if (!isOpen) return null

  return (
    <div
      className="fixed inset-0 z-[1300] flex items-center justify-center p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-description"
    >
      <div
        className="absolute inset-0 bg-black/30 backdrop-blur-[2px]"
        aria-hidden="true"
        onClick={() => {
          if (!isBusy) onCancel?.()
        }}
      />

      <div
        ref={dialogRef}
        className="confirm-dialog relative w-full max-w-[420px] overflow-hidden rounded-2xl border border-td-border bg-td-bg"
      >
        <div className="flex items-start gap-3.5 px-6 py-5">
          <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
            <FontAwesomeIcon icon={faTriangleExclamation} className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h3
              id="confirm-dialog-title"
              className="text-[15px] font-semibold tracking-[-0.01em] text-td-text"
            >
              {title}
            </h3>
            <p
              id="confirm-dialog-description"
              className="mt-1 break-words text-td-sm leading-relaxed text-td-muted"
            >
              {description}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-td-border px-6 py-4">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="h-10 rounded-lg px-4 text-td-sm font-medium text-td-muted transition-colors hover:bg-td-hover hover:text-td-text disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className="h-10 rounded-lg bg-red-600 px-4 text-td-sm font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isBusy ? 'Deleting…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
