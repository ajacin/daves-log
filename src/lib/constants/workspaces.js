import { TAG_COLOR_PALETTE } from './tagPalette'

export const ALL_WORKSPACES_ID = 'all'
export const PERSONAL_WORKSPACE_PREFIX = 'personal_'
export const WORK_WORKSPACE_PREFIX = 'work_'
export const SHOPPING_WORKSPACE_ID = 'shopping'
export const HOUSEHOLD_WORKSPACE_ID = 'household'

export const WORKSPACE_VISIBILITY = Object.freeze({
  PRIVATE: 'private',
  SHARED: 'shared',
  HOUSEHOLD: 'household',
})

export const MIGRATION_STRATEGIES = Object.freeze({
  BY_CREATOR: 'by-creator',
  HOUSEHOLD: 'household',
})

const ACTIVE_WORKSPACE_PREFIX = 'activeWorkspaceIdV1'
const MIGRATION_DONE_KEY = 'workspaceMigrationV1'

function paletteColor(name, fallback) {
  return TAG_COLOR_PALETTE.find((color) => color.name === name)?.value || fallback
}

export function personalWorkspaceId(userId) {
  return `${PERSONAL_WORKSPACE_PREFIX}${userId || ''}`
}

export function workWorkspaceId(userId) {
  return `${WORK_WORKSPACE_PREFIX}${userId || ''}`
}

export function isPersonalWorkspaceId(id, userId) {
  return Boolean(id && userId) && id === personalWorkspaceId(userId)
}

/**
 * Personal and Work are permanent fixtures of every account. They must never
 * be deletable. ID matching is the reliable check; the name check catches a
 * legacy/self-healed row that was created before the fixed ID existed.
 */
export function isProtectedWorkspace(workspace, userId) {
  if (!workspace) return false

  const id = typeof workspace === 'string' ? workspace : workspace.$id
  const nameLower =
    typeof workspace === 'string'
      ? ''
      : String(workspace.nameLower || workspace.name || '')
          .trim()
          .toLowerCase()

  if (userId && (id === personalWorkspaceId(userId) || id === workWorkspaceId(userId))) {
    return true
  }

  return nameLower === 'personal' || nameLower === 'work'
}

export function buildPersonalWorkspace(user) {
  const userId = user?.$id || ''

  return {
    $id: personalWorkspaceId(userId),
    name: 'Personal',
    nameLower: 'personal',
    ownerId: userId,
    ownerName: user?.name || '',
    ownerEmail: user?.email || '',
    visibility: WORKSPACE_VISIBILITY.PRIVATE,
    teamId: null,
    sharedWith: '[]',
    teamPermissionsApplied: false,
    color: paletteColor('Blue', '#2563eb'),
    sortOrder: 0,
    isSystem: false,
    archivedAt: null,
  }
}

export function buildWorkWorkspace(user, sortOrder = 1) {
  const userId = user?.$id || ''

  return {
    $id: workWorkspaceId(userId),
    name: 'Work',
    nameLower: 'work',
    ownerId: userId,
    ownerName: user?.name || '',
    ownerEmail: user?.email || '',
    visibility: WORKSPACE_VISIBILITY.PRIVATE,
    teamId: null,
    sharedWith: '[]',
    teamPermissionsApplied: false,
    color: paletteColor('Slate', '#475569'),
    sortOrder,
    isSystem: false,
    archivedAt: null,
  }
}

/**
 * The Shopping workspace is a system scope. It is kept in a constant so task
 * permission resolution works even when the document cannot be listed (for
 * example, before the one-time migration creates it).
 */
export const SYSTEM_WORKSPACES = Object.freeze({
  [SHOPPING_WORKSPACE_ID]: {
    $id: SHOPPING_WORKSPACE_ID,
    name: 'Shopping',
    nameLower: 'shopping',
    ownerId: 'system',
    ownerName: '',
    ownerEmail: '',
    visibility: WORKSPACE_VISIBILITY.HOUSEHOLD,
    teamId: null,
    sharedWith: '[]',
    teamPermissionsApplied: true,
    color: paletteColor('Green', '#16a34a'),
    sortOrder: 999,
    isSystem: true,
    archivedAt: null,
  },
})

/** Strip Appwrite metadata and null/undefined values before a create/update. */
export function toWorkspaceWriteData(workspace) {
  return Object.fromEntries(
    Object.entries(workspace || {}).filter(
      ([key, value]) =>
        !key.startsWith('$') && value !== null && value !== undefined
    )
  )
}

export function activeWorkspaceStorageKey(userId) {
  return `${ACTIVE_WORKSPACE_PREFIX}:${userId || ''}`
}

export function readStoredActiveWorkspace(userId) {
  if (typeof window === 'undefined' || !userId) return null
  try {
    return window.localStorage.getItem(activeWorkspaceStorageKey(userId))
  } catch {
    return null
  }
}

export function writeStoredActiveWorkspace(userId, workspaceId) {
  if (typeof window === 'undefined' || !userId) return
  try {
    window.localStorage.setItem(activeWorkspaceStorageKey(userId), workspaceId)
  } catch {
    /* storage can be unavailable in private mode */
  }
}

export function isWorkspaceMigrationDone() {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(MIGRATION_DONE_KEY) === '1'
  } catch {
    return false
  }
}

export function markWorkspaceMigrationDone() {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(MIGRATION_DONE_KEY, '1')
  } catch {
    /* ignore */
  }
}
