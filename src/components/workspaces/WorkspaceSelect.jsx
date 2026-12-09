import { useEffect, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck,
  faChevronDown,
  faUsers,
} from '@fortawesome/free-solid-svg-icons'
import { useWorkspaces } from '../../lib/context/workspaces'
import { getSelectableWorkspaces } from '../../lib/workspaces/scope'

const DEFAULT_DOT_COLOR = '#6b7280'

/**
 * Custom workspace listbox. Replaces the native `<select>` so the trigger and
 * options can show workspace colors, shared ownership, and a selected check
 * while matching the surrounding dialog controls.
 *
 * Keyboard: ArrowUp/Down/Home/End move through options, Enter/Space selects,
 * Escape closes and returns focus to the trigger, Tab closes and moves on.
 * Focus stays inside the parent dialog so its focus trap keeps working.
 */
export function WorkspaceSelect({
  id,
  value,
  onChange,
  onOpenChange,
  label = 'Workspace',
}) {
  const workspaces = useWorkspaces((state) => state.workspaces)
  const currentUserId = useWorkspaces((state) => state.currentUserId)

  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)

  const wrapperRef = useRef(null)
  const triggerRef = useRef(null)
  const optionRefs = useRef([])

  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange

  const selectable = getSelectableWorkspaces(workspaces)
  const owned = selectable.filter((workspace) => workspace.ownerId === currentUserId)
  const shared = selectable.filter((workspace) => workspace.ownerId !== currentUserId)
  const options = [...owned, ...shared]

  const selected =
    options.find((workspace) => workspace.$id === value) ||
    workspaces.find((workspace) => workspace.$id === value) ||
    null

  const listboxId = `${id}-listbox`

  useEffect(() => {
    onOpenChangeRef.current?.(isOpen)
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return undefined

    const handlePointerDown = (event) => {
      if (!wrapperRef.current?.contains(event.target)) {
        setIsOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('touchstart', handlePointerDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('touchstart', handlePointerDown)
    }
  }, [isOpen])

  useEffect(() => {
    if (!isOpen) return
    optionRefs.current[activeIndex]?.focus()
  }, [isOpen, activeIndex])

  const closeMenu = ({ focusTrigger = false } = {}) => {
    setIsOpen(false)
    if (focusTrigger) triggerRef.current?.focus()
  }

  const openMenu = () => {
    const selectedIndex = options.findIndex((workspace) => workspace.$id === value)
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0)
    setIsOpen(true)
  }

  const moveActive = (nextIndex) => {
    if (options.length === 0) return
    setActiveIndex((nextIndex + options.length) % options.length)
  }

  const selectWorkspace = (workspaceId) => {
    onChange?.(workspaceId)
    closeMenu({ focusTrigger: true })
  }

  const handleTriggerKeyDown = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      openMenu()
      return
    }
    if (event.key === 'Escape' && isOpen) {
      event.preventDefault()
      event.stopPropagation()
      closeMenu()
    }
  }

  const handleOptionKeyDown = (event, index) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        moveActive(index + 1)
        break
      case 'ArrowUp':
        event.preventDefault()
        moveActive(index - 1)
        break
      case 'Home':
        event.preventDefault()
        moveActive(0)
        break
      case 'End':
        event.preventDefault()
        moveActive(options.length - 1)
        break
      case 'Enter':
      case ' ':
        event.preventDefault()
        selectWorkspace(options[index].$id)
        break
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        closeMenu({ focusTrigger: true })
        break
      case 'Tab':
        closeMenu()
        break
      default:
        break
    }
  }

  const renderOption = (workspace, index, isShared) => {
    const isSelected = workspace.$id === value

    return (
      <button
        key={workspace.$id}
        ref={(node) => {
          optionRefs.current[index] = node
        }}
        type="button"
        role="option"
        aria-selected={isSelected}
        tabIndex={index === activeIndex ? 0 : -1}
        onClick={() => selectWorkspace(workspace.$id)}
        onKeyDown={(event) => handleOptionKeyDown(event, index)}
        className={`flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text transition-colors hover:bg-td-hover ${
          isSelected ? 'font-medium' : ''
        }`}
      >
        <span
          className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
          style={{ backgroundColor: workspace.color || DEFAULT_DOT_COLOR }}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate">
          {workspace.name}
          {isShared && workspace.ownerName ? (
            <span className="ml-1 text-td-xs font-normal text-td-faint">
              · {workspace.ownerName}
            </span>
          ) : null}
        </span>
        {isSelected ? (
          <FontAwesomeIcon icon={faCheck} className="h-3 w-3 flex-shrink-0" />
        ) : isShared ? (
          <FontAwesomeIcon
            icon={faUsers}
            className="h-3 w-3 flex-shrink-0 text-td-faint"
          />
        ) : null}
      </button>
    )
  }

  return (
    <div ref={wrapperRef} className="relative">
      <button
        ref={triggerRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        aria-label={`${label}: ${selected?.name || 'none selected'}`}
        onClick={() => (isOpen ? closeMenu() : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        className="flex min-h-[44px] w-full items-center gap-2 rounded-lg border border-td-border bg-td-bg px-3 text-left text-td-sm text-td-text transition-colors hover:border-td-border-strong sm:min-h-[40px]"
      >
        <span
          className="h-2.5 w-2.5 flex-shrink-0 rounded-full"
          style={{
            backgroundColor: selected?.color || DEFAULT_DOT_COLOR,
          }}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate">
          {selected?.name || 'Select workspace'}
        </span>
        <FontAwesomeIcon
          icon={faChevronDown}
          className={`h-2.5 w-2.5 flex-shrink-0 text-td-faint transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Workspace"
          className="task-popover absolute left-0 right-0 top-full z-20 mt-1 max-h-[260px] overflow-y-auto rounded-lg border border-td-border bg-td-bg py-1"
        >
          {options.length === 0 && (
            <p className="px-3 py-3 text-td-sm text-td-muted">
              No workspaces available
            </p>
          )}

          {owned.map((workspace, index) => renderOption(workspace, index, false))}

          {shared.length > 0 && (
            <>
              {owned.length > 0 && (
                <div className="my-1 border-t border-td-border" />
              )}
              <div className="px-3 pb-1 pt-2 text-td-xs font-medium text-td-faint">
                Shared with you
              </div>
              {shared.map((workspace, index) =>
                renderOption(workspace, owned.length + index, true)
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
