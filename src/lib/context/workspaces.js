import { create } from 'zustand'
import {
  ALL_WORKSPACES_ID,
  SYSTEM_WORKSPACES,
  WORKSPACE_VISIBILITY,
  buildPersonalWorkspace,
  isPersonalWorkspaceId,
  isProtectedWorkspace,
  markWorkspaceMigrationDone,
  personalWorkspaceId,
  readStoredActiveWorkspace,
  toWorkspaceWriteData,
  writeStoredActiveWorkspace,
} from '../constants/workspaces'
import {
  canManageWorkspace,
  workspacePermissions,
} from '../workspaces/permissions'
import {
  getSelectableWorkspaces,
  normalizeWorkspaceName,
  parseSharedWith,
  sortWorkspaces,
} from '../workspaces/scope'
import {
  callWorkspaceAdmin,
  runWorkspaceAdminBatches,
} from '../api/workspaceAdmin'
import { TAG_COLOR_PALETTE } from '../constants/tagPalette'
import {
  BOARD_TEMPLATE_IDS,
  getPresetConfig,
  isKnownBoardTemplate,
  serializeBoardConfig,
  validateBoardConfig,
} from '../workspaces/boardTemplates'
import { normalizePaletteColor } from '../utils/tagColors'

const DATABASE_ID = process.env.REACT_APP_DATABASE_ID
const COLLECTION_ID = process.env.REACT_APP_COLLECTION_ID_WORKSPACES

const initialState = {
  workspaces: [],
  currentUser: null,
  currentUserId: null,
  activeWorkspaceId: null,
  lastConcreteWorkspaceId: null,
  isLoaded: false,
  isLoading: false,
  error: null,
}

function resolveActiveWorkspace(userId, workspaces, preferred) {
  const personalId = personalWorkspaceId(userId)
  const selectable = getSelectableWorkspaces(workspaces)

  if (preferred === ALL_WORKSPACES_ID) return ALL_WORKSPACES_ID

  if (preferred && selectable.some((workspace) => workspace.$id === preferred)) {
    return preferred
  }

  if (selectable.some((workspace) => workspace.$id === personalId)) {
    return personalId
  }

  return selectable[0]?.$id || personalId
}

export const useWorkspaces = create((set, get) => ({
  ...initialState,

  init: async (user) => {
    if (!user?.$id) {
      set({ ...initialState })
      return
    }

    const personal = buildPersonalWorkspace(user)
    const state = get()
    const sameUser = state.currentUserId === user.$id
    const optimistic = sameUser && state.workspaces.length
      ? state.workspaces
      : [personal]

    const storedActive = sameUser && state.activeWorkspaceId
      ? state.activeWorkspaceId
      : readStoredActiveWorkspace(user.$id)
    const active = resolveActiveWorkspace(user.$id, optimistic, storedActive)

    set({
      currentUser: user,
      currentUserId: user.$id,
      workspaces: optimistic,
      activeWorkspaceId: active,
      lastConcreteWorkspaceId:
        active !== ALL_WORKSPACES_ID
          ? active
          : state.lastConcreteWorkspaceId || personal.$id,
      isLoading: true,
      error: null,
    })

    if (!DATABASE_ID || !COLLECTION_ID) {
      set({
        isLoaded: true,
        isLoading: false,
        error: 'Workspace collection is not configured',
      })
      return
    }

    try {
      const { databases, Query } = await import('../appwrite')
      const response = await databases.listDocuments(DATABASE_ID, COLLECTION_ID, [
        Query.orderAsc('sortOrder'),
        Query.limit(100),
      ])

      let documents = response?.documents || []

      // Self-heal the user's Personal workspace. Fixed document IDs make this
      // safe when several household members load the app at the same time.
      if (!documents.some((workspace) => workspace.$id === personal.$id)) {
        try {
          const created = await databases.createDocument(
            DATABASE_ID,
            COLLECTION_ID,
            personal.$id,
            toWorkspaceWriteData(personal),
            workspacePermissions({ ...personal, isProtected: true })
          )
          documents = [...documents, created]
        } catch (error) {
          if (error.code !== 409) throw error
          try {
            const existing = await databases.getDocument(
              DATABASE_ID,
              COLLECTION_ID,
              personal.$id
            )
            documents = [...documents, existing]
          } catch {
            /* 409 but not readable yet; keep the optimistic default */
          }
        }
      }

      const sorted = sortWorkspaces(documents)
      const nextActive = resolveActiveWorkspace(
        user.$id,
        sorted,
        get().activeWorkspaceId
      )
      const nextLastConcrete =
        nextActive !== ALL_WORKSPACES_ID
          ? nextActive
          : get().lastConcreteWorkspaceId || personal.$id

      set({
        workspaces: sorted,
        activeWorkspaceId: nextActive,
        lastConcreteWorkspaceId: nextLastConcrete,
        isLoaded: true,
        isLoading: false,
        error: null,
      })
      writeStoredActiveWorkspace(user.$id, nextActive)
    } catch (error) {
      console.error('Failed to load workspaces:', error)
      set({
        isLoaded: true,
        isLoading: false,
        error: error.message || 'Could not load workspaces',
      })
    }
  },

  refresh: async () => {
    const { currentUser } = get()
    if (currentUser) await get().init(currentUser)
  },

  setActiveWorkspace: (workspaceId) => {
    const { currentUserId, workspaces, lastConcreteWorkspaceId } = get()
    if (!currentUserId) return false

    if (workspaceId === ALL_WORKSPACES_ID) {
      set({ activeWorkspaceId: ALL_WORKSPACES_ID })
      writeStoredActiveWorkspace(currentUserId, ALL_WORKSPACES_ID)
      return true
    }

    const workspace = getSelectableWorkspaces(workspaces).find(
      (candidate) => candidate.$id === workspaceId
    )
    if (!workspace) return false

    set({
      activeWorkspaceId: workspaceId,
      lastConcreteWorkspaceId:
        workspaceId || lastConcreteWorkspaceId,
    })
    writeStoredActiveWorkspace(currentUserId, workspaceId)
    return true
  },

  getWorkspace: (workspaceId) => {
    const found = get().workspaces.find(
      (workspace) => workspace.$id === workspaceId
    )
    return found || SYSTEM_WORKSPACES[workspaceId] || null
  },

  getSelectable: () => getSelectableWorkspaces(get().workspaces),

  getCreationWorkspaceId: () => {
    const {
      activeWorkspaceId,
      currentUserId,
      lastConcreteWorkspaceId,
      workspaces,
    } = get()
    const selectable = getSelectableWorkspaces(workspaces)

    if (
      activeWorkspaceId &&
      activeWorkspaceId !== ALL_WORKSPACES_ID &&
      selectable.some((workspace) => workspace.$id === activeWorkspaceId)
    ) {
      return activeWorkspaceId
    }

    if (
      lastConcreteWorkspaceId &&
      selectable.some((workspace) => workspace.$id === lastConcreteWorkspaceId)
    ) {
      return lastConcreteWorkspaceId
    }

    const personal = selectable.find((workspace) =>
      isPersonalWorkspaceId(workspace.$id, currentUserId)
    )
    return personal?.$id || personalWorkspaceId(currentUserId)
  },

  createWorkspace: async ({ name, color, templateId = BOARD_TEMPLATE_IDS.SCHEDULE }) => {
    const { currentUser, currentUserId, workspaces } = get()
    if (!currentUser || !currentUserId) {
      return { ok: false, error: 'Not signed in' }
    }

    const normalized = normalizeWorkspaceName(name)
    if (!normalized.ok) return normalized

    const duplicate = workspaces.some(
      (workspace) =>
        workspace.ownerId === currentUserId &&
        workspace.nameLower === normalized.nameLower
    )
    if (duplicate) {
      return { ok: false, error: 'You already have a workspace with that name' }
    }

    const paletteColor =
      normalizePaletteColor(color) ||
      TAG_COLOR_PALETTE[0]?.value ||
      '#2563eb'

    const resolvedTemplate = isKnownBoardTemplate(templateId)
      ? templateId
      : BOARD_TEMPLATE_IDS.SCHEDULE
    const boardConfig = getPresetConfig(resolvedTemplate)

    try {
      const { databases, ID } = await import('../appwrite')
      const data = {
        name: normalized.name,
        nameLower: normalized.nameLower,
        ownerId: currentUserId,
        ownerName: currentUser.name || '',
        ownerEmail: currentUser.email || '',
        visibility: WORKSPACE_VISIBILITY.PRIVATE,
        sharedWith: '[]',
        teamPermissionsApplied: false,
        color: paletteColor,
        sortOrder: workspaces.length,
        isSystem: false,
        boardTemplate: resolvedTemplate,
        boardConfig: serializeBoardConfig(boardConfig),
      }

      const created = await databases.createDocument(
        DATABASE_ID,
        COLLECTION_ID,
        ID.unique(),
        data,
        workspacePermissions({
          ownerId: currentUserId,
          visibility: WORKSPACE_VISIBILITY.PRIVATE,
        })
      )

      set({ workspaces: sortWorkspaces([...get().workspaces, created]) })
      return { ok: true, workspace: created }
    } catch (error) {
      return { ok: false, error: error.message || 'Could not create workspace' }
    }
  },

  renameWorkspace: async (workspaceId, name) => {
    const { currentUserId, workspaces } = get()
    const workspace = workspaces.find((item) => item.$id === workspaceId)
    if (!canManageWorkspace(workspace, currentUserId)) {
      return { ok: false, error: 'Only the owner can rename this workspace' }
    }

    const normalized = normalizeWorkspaceName(name)
    if (!normalized.ok) return normalized

    const duplicate = workspaces.some(
      (item) =>
        item.$id !== workspaceId &&
        item.ownerId === currentUserId &&
        item.nameLower === normalized.nameLower
    )
    if (duplicate) {
      return { ok: false, error: 'You already have a workspace with that name' }
    }

    try {
      const { databases } = await import('../appwrite')
      const updated = await databases.updateDocument(
        DATABASE_ID,
        COLLECTION_ID,
        workspaceId,
        { name: normalized.name, nameLower: normalized.nameLower }
      )
      set({
        workspaces: sortWorkspaces(
          get().workspaces.map((item) =>
            item.$id === workspaceId ? updated : item
          )
        ),
      })
      return { ok: true, workspace: updated }
    } catch (error) {
      return { ok: false, error: error.message || 'Could not rename workspace' }
    }
  },

  updateWorkspaceBoard: async (workspaceId, { boardTemplate, boardConfig }) => {
    const { currentUserId, workspaces } = get()
    const workspace = workspaces.find((item) => item.$id === workspaceId)
    if (!canManageWorkspace(workspace, currentUserId)) {
      return { ok: false, error: 'Only the owner can change this board' }
    }

    const validation = validateBoardConfig(boardConfig)
    if (!validation.ok) {
      return { ok: false, error: validation.error || 'Invalid board setup' }
    }

    const resolvedTemplate =
      boardTemplate === BOARD_TEMPLATE_IDS.CUSTOM ||
      isKnownBoardTemplate(boardTemplate)
        ? boardTemplate
        : BOARD_TEMPLATE_IDS.CUSTOM

    try {
      const { databases } = await import('../appwrite')
      const updated = await databases.updateDocument(
        DATABASE_ID,
        COLLECTION_ID,
        workspaceId,
        {
          boardTemplate: resolvedTemplate,
          boardConfig: serializeBoardConfig(validation.config),
        }
      )
      set({
        workspaces: sortWorkspaces(
          workspaces.map((item) =>
            item.$id === workspaceId ? { ...item, ...updated } : item
          )
        ),
      })
      return { ok: true, workspace: { ...workspace, ...updated } }
    } catch (error) {
      return { ok: false, error: error.message || 'Could not save board setup' }
    }
  },

  archiveWorkspace: async (workspaceId) => {
    const { currentUserId, workspaces } = get()
    const workspace = workspaces.find((item) => item.$id === workspaceId)
    if (!canManageWorkspace(workspace, currentUserId)) {
      return { ok: false, error: 'Only the owner can archive this workspace' }
    }
    if (isPersonalWorkspaceId(workspaceId, currentUserId)) {
      return { ok: false, error: 'Personal cannot be archived' }
    }

    try {
      const { databases } = await import('../appwrite')
      const updated = await databases.updateDocument(
        DATABASE_ID,
        COLLECTION_ID,
        workspaceId,
        { archivedAt: new Date().toISOString() }
      )
      set({
        workspaces: get().workspaces.map((item) =>
          item.$id === workspaceId ? updated : item
        ),
      })
      if (get().activeWorkspaceId === workspaceId) {
        get().setActiveWorkspace(personalWorkspaceId(currentUserId))
      }
      return { ok: true, workspace: updated }
    } catch (error) {
      return { ok: false, error: error.message || 'Could not archive workspace' }
    }
  },

  restoreWorkspace: async (workspaceId) => {
    const { currentUserId, workspaces } = get()
    const workspace = workspaces.find((item) => item.$id === workspaceId)
    if (!canManageWorkspace(workspace, currentUserId)) {
      return { ok: false, error: 'Only the owner can restore this workspace' }
    }

    try {
      const { databases } = await import('../appwrite')
      const updated = await databases.updateDocument(
        DATABASE_ID,
        COLLECTION_ID,
        workspaceId,
        { archivedAt: null }
      )
      set({
        workspaces: sortWorkspaces(
          get().workspaces.map((item) =>
            item.$id === workspaceId ? updated : item
          )
        ),
      })
      return { ok: true, workspace: updated }
    } catch (error) {
      return { ok: false, error: error.message || 'Could not restore workspace' }
    }
  },

  shareWorkspace: async (workspaceId, email, onProgress) => {
    const { currentUserId, workspaces } = get()
    const workspace = workspaces.find((item) => item.$id === workspaceId)
    if (!canManageWorkspace(workspace, currentUserId)) {
      return { ok: false, error: 'Only the owner can share this workspace' }
    }

    try {
      const result = await runWorkspaceAdminBatches(
        'share',
        { workspaceId, email },
        onProgress
      )
      await get().refresh()
      return { ok: true, ...result }
    } catch (error) {
      return { ok: false, error: error.message || 'Could not share workspace' }
    }
  },

  unshareWorkspace: async (workspaceId, userId) => {
    const { currentUserId, workspaces } = get()
    const workspace = workspaces.find((item) => item.$id === workspaceId)
    if (!canManageWorkspace(workspace, currentUserId)) {
      return { ok: false, error: 'Only the owner can change sharing' }
    }

    try {
      const result = await callWorkspaceAdmin('unshare', {
        workspaceId,
        userId,
      })
      await get().refresh()
      return { ok: true, ...result }
    } catch (error) {
      return { ok: false, error: error.message || 'Could not unshare workspace' }
    }
  },

  deleteWorkspace: async (
    workspaceId,
    { strategy = 'move', destinationId, confirmName } = {},
    onProgress
  ) => {
    const { currentUserId, workspaces } = get()
    const workspace = workspaces.find((item) => item.$id === workspaceId)
    if (!canManageWorkspace(workspace, currentUserId)) {
      return { ok: false, error: 'Only the owner can delete this workspace' }
    }
    if (isProtectedWorkspace(workspace, currentUserId)) {
      return { ok: false, error: `${workspace.name} cannot be deleted` }
    }
    if (confirmName !== workspace.name) {
      return {
        ok: false,
        error: 'Type the workspace name exactly to confirm deletion',
      }
    }

    try {
      await runWorkspaceAdminBatches(
        'delete',
        { workspaceId, strategy, destinationId, confirmName },
        onProgress
      )
      if (get().activeWorkspaceId === workspaceId) {
        await get().setActiveWorkspace(personalWorkspaceId(currentUserId))
      }
      await get().refresh()
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error.message || 'Could not delete workspace' }
    }
  },

  migrateWorkspaces: async (strategy, onProgress) => {
    try {
      const result = await runWorkspaceAdminBatches(
        'migrate',
        { strategy },
        onProgress
      )
      markWorkspaceMigrationDone()
      await get().refresh()
      return { ok: true, ...result }
    } catch (error) {
      return { ok: false, error: error.message || 'Could not migrate tasks' }
    }
  },

  sharedWith: (workspaceId) => {
    const workspace = get().workspaces.find((item) => item.$id === workspaceId)
    return parseSharedWith(workspace?.sharedWith)
  },

  reset: () => set({ ...initialState }),
}))
