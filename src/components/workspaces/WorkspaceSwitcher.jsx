import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCheck,
  faChevronDown,
  faCog,
  faLayerGroup,
  faPlus,
  faUsers,
} from '@fortawesome/free-solid-svg-icons'
import { useWorkspaces } from '../../lib/context/workspaces'
import {
  ALL_WORKSPACES_ID,
} from '../../lib/constants/workspaces'
import { getSelectableWorkspaces } from '../../lib/workspaces/scope'

const MENU_WIDTH = 240

export function WorkspaceSwitcher({ onNew, onManage, onSelect, className = '' }) {
  const workspaces = useWorkspaces((state) => state.workspaces)
  const activeWorkspaceId = useWorkspaces((state) => state.activeWorkspaceId)
  const currentUserId = useWorkspaces((state) => state.currentUserId)
  const setActiveWorkspace = useWorkspaces((state) => state.setActiveWorkspace)

  const [isOpen, setIsOpen] = useState(false)
  const [position, setPosition] = useState({ top: 0, left: 0 })
  const triggerRef = useRef(null)
  const menuRef = useRef(null)

  const selectable = getSelectableWorkspaces(workspaces)
  const owned = selectable.filter((workspace) => workspace.ownerId === currentUserId)
  const shared = selectable.filter((workspace) => workspace.ownerId !== currentUserId)
  const activeWorkspace = selectable.find(
    (workspace) => workspace.$id === activeWorkspaceId
  )
  const isAll = activeWorkspaceId === ALL_WORKSPACES_ID

  useEffect(() => {
    if (!isOpen) return

    const handleClickOutside = (event) => {
      if (
        menuRef.current?.contains(event.target) ||
        triggerRef.current?.contains(event.target)
      ) {
        return
      }
      setIsOpen(false)
    }
    const handleEscape = (event) => {
      if (event.key === 'Escape') setIsOpen(false)
    }
    const handleViewportChange = () => setIsOpen(false)

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('touchstart', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('scroll', handleViewportChange, true)

    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('touchstart', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('scroll', handleViewportChange, true)
    }
  }, [isOpen])

  useLayoutEffect(() => {
    if (!isOpen || !menuRef.current) return

    const rect = menuRef.current.getBoundingClientRect()
    setPosition((prev) => ({
      top: Math.min(
        Math.max(8, prev.top),
        Math.max(8, window.innerHeight - rect.height - 8)
      ),
      left: Math.min(
        Math.max(8, prev.left),
        Math.max(8, window.innerWidth - rect.width - 8)
      ),
    }))
  }, [isOpen])

  const openMenu = () => {
    const rect = triggerRef.current.getBoundingClientRect()
    setPosition({
      top: rect.bottom + 4,
      left: Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - MENU_WIDTH - 8)
      ),
    })
    setIsOpen((prev) => !prev)
  }

  const choose = (workspaceId) => {
    if (setActiveWorkspace(workspaceId)) {
      onSelect?.(workspaceId)
    }
    setIsOpen(false)
  }

  const runAndClose = (callback) => {
    setIsOpen(false)
    callback?.()
  }

  const triggerLabel = isAll
    ? 'All workspaces'
    : activeWorkspace?.name || 'Personal'
  const triggerColor = isAll
    ? '#475569'
    : activeWorkspace?.color || '#2563eb'

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={openMenu}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        aria-label={`Switch workspace, currently ${triggerLabel}`}
        title={`Switch workspace, currently ${triggerLabel}`}
        className={`flex min-h-[44px] min-w-0 max-w-[220px] items-center gap-2 rounded-lg bg-td-hover px-2.5 py-1.5 text-td-sm text-td-text transition-colors hover:bg-td-border/60 md:min-h-[32px] md:py-1 ${className}`}
      >
        {isAll ? (
          <FontAwesomeIcon
            icon={faLayerGroup}
            className="h-3 w-3 shrink-0 text-td-muted"
          />
        ) : (
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: triggerColor }}
            aria-hidden
          />
        )}
        <span className="truncate font-medium tracking-[-0.01em]">{triggerLabel}</span>
        <FontAwesomeIcon
          icon={faChevronDown}
          className={`h-3 w-3 shrink-0 text-td-faint transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label="Workspaces"
            className="task-popover fixed z-[1250] overflow-y-auto rounded-lg border border-td-border bg-white py-1"
            style={{
              top: position.top,
              left: position.left,
              width: MENU_WIDTH,
              maxHeight: 'calc(100vh - 16px)',
            }}
          >
            <button
              type="button"
              role="menuitemradio"
              aria-checked={isAll}
              onClick={() => choose(ALL_WORKSPACES_ID)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
            >
              <FontAwesomeIcon icon={faLayerGroup} className="h-3 w-3 text-td-muted" />
              <span className="flex-1">All workspaces</span>
              {isAll && <FontAwesomeIcon icon={faCheck} className="h-3 w-3" />}
            </button>

            <div className="my-1 border-t border-td-border" />

            {owned.map((workspace) => (
              <button
                key={workspace.$id}
                type="button"
                role="menuitemradio"
                aria-checked={activeWorkspaceId === workspace.$id}
                onClick={() => choose(workspace.$id)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: workspace.color || '#6b7280' }}
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
                {activeWorkspaceId === workspace.$id && (
                  <FontAwesomeIcon icon={faCheck} className="h-3 w-3" />
                )}
              </button>
            ))}

            {shared.length > 0 && (
              <>
                <div className="my-1 border-t border-td-border" />
                <div className="px-3 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-td-faint">
                  Shared with you
                </div>
                {shared.map((workspace) => (
                  <button
                    key={workspace.$id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={activeWorkspaceId === workspace.$id}
                    onClick={() => choose(workspace.$id)}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: workspace.color || '#6b7280' }}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {workspace.name}
                      <span className="ml-1 text-td-xs text-td-faint">
                        {workspace.ownerName ? `· ${workspace.ownerName}` : ''}
                      </span>
                    </span>
                    {activeWorkspaceId === workspace.$id ? (
                      <FontAwesomeIcon icon={faCheck} className="h-3 w-3" />
                    ) : (
                      <FontAwesomeIcon
                        icon={faUsers}
                        className="h-3 w-3 text-td-faint"
                      />
                    )}
                  </button>
                ))}
              </>
            )}

            <div className="my-1 border-t border-td-border" />

            <button
              type="button"
              role="menuitem"
              onClick={() => runAndClose(onNew)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
            >
              <FontAwesomeIcon icon={faPlus} className="h-3 w-3 text-td-muted" />
              New workspace…
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => runAndClose(onManage)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
            >
              <FontAwesomeIcon icon={faCog} className="h-3 w-3 text-td-muted" />
              Manage workspaces…
            </button>
          </div>,
          document.body
        )}
    </>
  )
}
