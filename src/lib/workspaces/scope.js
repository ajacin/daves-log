import {
  ALL_WORKSPACES_ID,
  SHOPPING_WORKSPACE_ID,
  personalWorkspaceId,
} from '../constants/workspaces'

/**
 * The workspace a task belongs to.
 *
 * Explicit `workspaceId` always wins. Legacy tasks created before workspaces
 * existed are treated as belonging to their creator's Personal workspace,
 * except legacy shopping-tagged items which belong to the global Shopping
 * workspace. Work is deliberately not inferred from `fs` — the one-time
 * migration is what moves those tasks.
 */
export function effectiveWorkspaceId(task) {
  if (task?.workspaceId) return task.workspaceId
  if (Array.isArray(task?.tags) && task.tags.includes('shopping')) {
    return SHOPPING_WORKSPACE_ID
  }
  return personalWorkspaceId(task?.userId)
}

export function isArchivedWorkspace(workspace) {
  return Boolean(workspace?.archivedAt)
}

export function isSystemWorkspace(workspace) {
  return Boolean(workspace?.isSystem)
}

export function isUserFacingWorkspace(workspace) {
  return Boolean(workspace) && !isSystemWorkspace(workspace) && !isArchivedWorkspace(workspace)
}

export function sortWorkspaces(workspaces = []) {
  return [...workspaces].sort((a, b) => {
    const orderDiff = Number(a.sortOrder || 0) - Number(b.sortOrder || 0)
    if (orderDiff !== 0) return orderDiff
    return String(a.name || '').localeCompare(String(b.name || ''))
  })
}

export function getSelectableWorkspaces(workspaces = []) {
  return sortWorkspaces(workspaces.filter(isUserFacingWorkspace))
}

export function isSelectableWorkspaceId(id, workspaces = []) {
  if (id === ALL_WORKSPACES_ID) return true
  return getSelectableWorkspaces(workspaces).some((workspace) => workspace.$id === id)
}

/**
 * Scope tasks to the active workspace. In All, include only workspaces the
 * user can actually see; system and archived workspaces are excluded.
 */
export function filterTasksByWorkspace(tasks = [], activeId, workspaces = []) {
  if (activeId === ALL_WORKSPACES_ID) {
    const visibleIds = new Set(
      getSelectableWorkspaces(workspaces).map((workspace) => workspace.$id)
    )
    return tasks.filter((task) => visibleIds.has(effectiveWorkspaceId(task)))
  }

  return tasks.filter((task) => effectiveWorkspaceId(task) === activeId)
}

/** Workspace-name-neutral alias; dates and tasks share the same scoping rules. */
export const filterByWorkspace = filterTasksByWorkspace

export function getWorkspaceTagPool(tasks = []) {
  const tags = new Set()
  tasks.forEach((task) => {
    (task.tags || []).forEach((tag) => {
      if (tag) tags.add(tag)
    })
  })
  return Array.from(tags).sort()
}

export function normalizeWorkspaceName(value) {
  const name = String(value || '')
    .trim()
    .replace(/\s+/g, ' ')

  if (!name) {
    return { ok: false, error: 'Enter a workspace name' }
  }
  if (name.length > 64) {
    return { ok: false, error: 'Workspace names must be 64 characters or fewer' }
  }

  const nameLower = name.toLowerCase()
  if (nameLower === ALL_WORKSPACES_ID) {
    return { ok: false, error: '"All" is reserved' }
  }

  return { ok: true, name, nameLower }
}

function normalizeSharedEntry(entry) {
  if (!entry || typeof entry !== 'object') return null
  const userId = String(entry.userId || '').trim()
  const email = String(entry.email || '').trim().toLowerCase()
  if (!userId) return null
  return {
    userId,
    email,
    name: String(entry.name || '').trim(),
  }
}

export function parseSharedWith(value) {
  if (!value) return []
  if (Array.isArray(value)) {
    return value.map(normalizeSharedEntry).filter(Boolean)
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed)
        ? parsed.map(normalizeSharedEntry).filter(Boolean)
        : []
    } catch {
      return []
    }
  }
  return []
}

export function serializeSharedWith(entries = []) {
  return JSON.stringify(entries.map(normalizeSharedEntry).filter(Boolean))
}

export function getSharedWithUserIds(workspace) {
  return parseSharedWith(workspace?.sharedWith).map((entry) => entry.userId)
}
