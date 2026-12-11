import { Permission, Role } from 'appwrite'
import { WORKSPACE_VISIBILITY } from '../constants/workspaces'

const unique = (values) => Array.from(new Set(values.filter(Boolean)))

function userAccess(userId, { canDelete = true } = {}) {
  if (!userId || userId === 'system') return []
  const role = Role.user(userId)
  const permissions = [Permission.read(role), Permission.update(role)]
  if (canDelete) permissions.push(Permission.delete(role))
  return permissions
}

function teamAccess(teamId) {
  if (!teamId) return []
  const role = Role.team(teamId)
  return [
    Permission.read(role),
    Permission.update(role),
    Permission.delete(role),
  ]
}

function usersAccess() {
  const role = Role.users()
  return [
    Permission.read(role),
    Permission.update(role),
    Permission.delete(role),
  ]
}

/**
 * Permissions for a workspace document. Only the owner can modify or delete
 * it; shared workspaces add team read; household workspaces add user read.
 * Protected (Personal/Work) workspaces omit the owner's delete permission so
 * row-level security rejects deletion even outside the app.
 */
export function workspacePermissions({
  ownerId,
  visibility,
  teamId,
  isProtected = false,
} = {}) {
  const permissions = userAccess(ownerId, { canDelete: !isProtected })

  if (visibility === WORKSPACE_VISIBILITY.SHARED && teamId) {
    permissions.push(Permission.read(Role.team(teamId)))
  }

  if (visibility === WORKSPACE_VISIBILITY.HOUSEHOLD) {
    permissions.push(Permission.read(Role.users()))
  }

  return unique(permissions)
}

/**
 * Permissions for a task document, derived from its workspace.
 *
 * - private: the owner alone
 * - shared: the workspace team plus the owner
 * - household / system: every signed-in user
 */
export function taskPermissions(workspace, fallbackOwnerId) {
  if (!workspace) {
    return userAccess(fallbackOwnerId)
  }

  if (workspace.isSystem || workspace.visibility === WORKSPACE_VISIBILITY.HOUSEHOLD) {
    return usersAccess()
  }

  if (
    workspace.visibility === WORKSPACE_VISIBILITY.SHARED &&
    workspace.teamId
  ) {
    return unique([
      ...teamAccess(workspace.teamId),
      ...userAccess(workspace.ownerId || fallbackOwnerId),
    ])
  }

  return userAccess(workspace.ownerId || fallbackOwnerId)
}

/**
 * Important dates follow exactly the same row-level rules as tasks: private,
 * shared, and household visibility all derive from the owning workspace.
 */
export const importantDatePermissions = taskPermissions

export function workspaceUsesTeam(workspace) {
  return (
    workspace?.visibility === WORKSPACE_VISIBILITY.SHARED &&
    Boolean(workspace.teamId)
  )
}

export function canManageWorkspace(workspace, userId) {
  return Boolean(
    workspace &&
      userId &&
      !workspace.isSystem &&
      workspace.ownerId === userId
  )
}
