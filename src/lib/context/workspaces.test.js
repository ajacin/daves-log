import { useWorkspaces } from './workspaces'
import {
  ALL_WORKSPACES_ID,
  SYSTEM_WORKSPACES,
  buildPersonalWorkspace,
  buildWorkWorkspace,
} from '../constants/workspaces'
import { runWorkspaceAdminBatches, callWorkspaceAdmin } from '../api/workspaceAdmin'

jest.mock('../appwrite', () => ({
  databases: {
    listDocuments: jest.fn(),
    createDocument: jest.fn(),
    getDocument: jest.fn(),
    updateDocument: jest.fn(),
  },
  ID: {
    unique: jest.fn(() => 'generated-id'),
  },
  Query: {
    orderAsc: jest.fn(() => 'orderAsc'),
    limit: jest.fn(() => 'limit'),
    orderDesc: jest.fn(() => 'orderDesc'),
    cursorAfter: jest.fn(() => 'cursorAfter'),
  },
}))

jest.mock('../api/workspaceAdmin', () => ({
  callWorkspaceAdmin: jest.fn(),
  runWorkspaceAdminBatches: jest.fn(),
}))

const user = { $id: 'user-1', name: 'Test User', email: 'test@example.com' }
const personal = buildPersonalWorkspace(user)
const work = buildWorkWorkspace(user)
const custom = {
  ...buildWorkWorkspace(user),
  $id: 'workspace-custom',
  name: 'Interview prep',
  nameLower: 'interview prep',
}

function seedStore (overrides = {}) {
  useWorkspaces.setState({
    workspaces: [personal, work],
    currentUser: user,
    currentUserId: user.$id,
    activeWorkspaceId: personal.$id,
    lastConcreteWorkspaceId: personal.$id,
    isLoaded: true,
    isLoading: false,
    error: null,
    ...overrides,
  })
}

beforeEach(() => {
  jest.clearAllMocks()
  window.localStorage.clear()
  useWorkspaces.getState().reset()

  const { databases, ID } = require('../appwrite')
  ID.unique.mockReturnValue('generated-id')
  databases.listDocuments.mockResolvedValue({ documents: [personal, work] })
  databases.createDocument.mockImplementation(async (db, collection, id, data) => ({
    $id: id,
    ...data,
  }))
})

describe('workspace store', () => {
  it('loads readable workspaces and self-heals Personal', async () => {
    const { databases } = require('../appwrite')
    databases.listDocuments.mockResolvedValue({ documents: [work] })
    databases.createDocument.mockImplementation(
      async (db, collection, id, data) => ({ $id: id, ...data })
    )

    await useWorkspaces.getState().init(user)

    expect(databases.createDocument).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      personal.$id,
      expect.objectContaining({ name: 'Personal', visibility: 'private' }),
      expect.arrayContaining(['read("user:user-1")'])
    )

    // Personal is protected: the owner gets read + update, never delete.
    const selfHealPermissions = databases.createDocument.mock.calls[0][4]
    expect(selfHealPermissions).toContain('update("user:user-1")')
    expect(selfHealPermissions).not.toContain('delete("user:user-1")')

    const state = useWorkspaces.getState()
    expect(state.currentUserId).toBe('user-1')
    expect(state.workspaces.some((workspace) => workspace.$id === personal.$id)).toBe(true)
    expect(state.activeWorkspaceId).toBe(personal.$id)
  })

  it('falls back to Personal when the stored active workspace is gone', async () => {
    useWorkspaces.setState({ activeWorkspaceId: 'personal_user-1' })
    const { databases } = require('../appwrite')
    databases.listDocuments.mockResolvedValue({ documents: [work] })
    databases.createDocument.mockResolvedValue(personal)

    await useWorkspaces.getState().init(user)

    expect(useWorkspaces.getState().activeWorkspaceId).toBe(personal.$id)
  })

  it('validates active workspace selection and remembers the last concrete one', () => {
    seedStore()

    expect(useWorkspaces.getState().setActiveWorkspace(work.$id)).toBe(true)
    expect(useWorkspaces.getState().activeWorkspaceId).toBe(work.$id)

    expect(useWorkspaces.getState().setActiveWorkspace(ALL_WORKSPACES_ID)).toBe(true)
    expect(useWorkspaces.getState().activeWorkspaceId).toBe(ALL_WORKSPACES_ID)
    expect(useWorkspaces.getState().getCreationWorkspaceId()).toBe(work.$id)

    expect(useWorkspaces.getState().setActiveWorkspace('missing')).toBe(false)
  })

  it('resolves the system Shopping workspace and rejects managing it', () => {
    seedStore()
    expect(useWorkspaces.getState().getWorkspace('shopping')).toBe(
      SYSTEM_WORKSPACES.shopping
    )
    expect(useWorkspaces.getState().setActiveWorkspace('shopping')).toBe(false)
  })

  it('creates a private workspace with owner permissions', async () => {
    seedStore()
    const { databases } = require('../appwrite')
    databases.createDocument.mockImplementation(
      async (db, collection, id, data, permissions) => ({
        $id: id,
        ...data,
        permissions,
      })
    )

    const result = await useWorkspaces.getState().createWorkspace({
      name: 'Interview prep',
      color: '#2563eb',
    })

    expect(result.ok).toBe(true)
    expect(databases.createDocument).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      expect.any(String),
      expect.objectContaining({
        name: 'Interview prep',
        ownerId: 'user-1',
        visibility: 'private',
      }),
      expect.arrayContaining(['read("user:user-1")'])
    )
    expect(databases.createDocument.mock.calls[0][3]).toEqual(
      expect.objectContaining({
        boardTemplate: 'schedule',
      })
    )
  })

  it('creates a workspace with the selected status template', async () => {
    seedStore()
    const { databases } = require('../appwrite')
    databases.createDocument.mockImplementation(
      async (db, collection, id, data) => ({ $id: id, ...data })
    )

    const result = await useWorkspaces.getState().createWorkspace({
      name: 'Side project',
      color: '#2563eb',
      templateId: 'kanban',
    })

    expect(result.ok).toBe(true)
    const data = databases.createDocument.mock.calls[0][3]
    expect(data.boardTemplate).toBe('kanban')
    const config = JSON.parse(data.boardConfig)
    expect(config.mode).toBe('status')
    expect(config.columns.map((column) => column.label)).toEqual([
      'To do',
      'Doing',
      'Done',
    ])
  })

  it('updates a board template for the owner only', async () => {
    seedStore()
    const { databases } = require('../appwrite')
    databases.updateDocument.mockImplementation(
      async (db, collection, id, data) => ({ $id: id, ...data })
    )

    const result = await useWorkspaces.getState().updateWorkspaceBoard(
      personal.$id,
      {
        boardTemplate: 'simple',
        boardConfig: {
          mode: 'date',
          columns: [
            { id: 'today', label: 'Today', bucket: 'today' },
            { id: 'unscheduled', label: 'Unscheduled', bucket: 'unscheduled' },
          ],
        },
      }
    )

    expect(result.ok).toBe(true)
    expect(databases.updateDocument).toHaveBeenCalledWith(
      expect.any(String),
      expect.any(String),
      personal.$id,
      expect.objectContaining({
        boardTemplate: 'simple',
        boardConfig: expect.any(String),
      })
    )
    expect(
      useWorkspaces.getState().workspaces.find((item) => item.$id === personal.$id)
        .boardConfig
    ).toContain('"today"')
  })

  it('rejects board updates from non-owners and invalid configs', async () => {
    const shared = {
      ...custom,
      ownerId: 'someone-else',
    }
    seedStore({ workspaces: [personal, work, shared] })

    const notOwner = await useWorkspaces.getState().updateWorkspaceBoard(
      shared.$id,
      {
        boardTemplate: 'schedule',
        boardConfig: { mode: 'date', columns: [{ bucket: 'today' }] },
      }
    )
    expect(notOwner.ok).toBe(false)

    const invalid = await useWorkspaces.getState().updateWorkspaceBoard(
      personal.$id,
      {
        boardTemplate: 'schedule',
        boardConfig: {
          mode: 'date',
          columns: [{ id: 'today', label: 'Today', bucket: 'today' }],
        },
      }
    )
    expect(invalid.ok).toBe(false)
  })

  it('rejects duplicate names for the same owner', async () => {
    seedStore()
    const result = await useWorkspaces.getState().createWorkspace({
      name: ' Personal ',
      color: '#2563eb',
    })
    expect(result.ok).toBe(false)
  })

  it('does not archive Personal or delete Personal/Work', async () => {
    seedStore()
    expect(
      (await useWorkspaces.getState().archiveWorkspace(personal.$id)).ok
    ).toBe(false)
    expect(
      (await useWorkspaces.getState().deleteWorkspace(personal.$id, {
        confirmName: 'Personal',
      })).ok
    ).toBe(false)
    expect(
      (await useWorkspaces.getState().deleteWorkspace(work.$id, {
        confirmName: 'Work',
      })).ok
    ).toBe(false)
    expect(runWorkspaceAdminBatches).not.toHaveBeenCalled()
  })

  it('requires the exact workspace name before deleting', async () => {
    seedStore({ workspaces: [personal, work, custom] })
    runWorkspaceAdminBatches.mockResolvedValue({ done: true })

    const wrong = await useWorkspaces.getState().deleteWorkspace(custom.$id, {
      confirmName: 'interview prep',
    })
    expect(wrong.ok).toBe(false)
    expect(runWorkspaceAdminBatches).not.toHaveBeenCalled()

    const missing = await useWorkspaces.getState().deleteWorkspace(custom.$id)
    expect(missing.ok).toBe(false)
    expect(runWorkspaceAdminBatches).not.toHaveBeenCalled()
  })

  it('delegates sharing and deletion to the workspace-admin function', async () => {
    seedStore({ workspaces: [personal, work, custom] })
    const { databases } = require('../appwrite')
    databases.listDocuments.mockResolvedValue({
      documents: [personal, work, custom],
    })
    runWorkspaceAdminBatches.mockResolvedValue({ done: true })
    callWorkspaceAdmin.mockResolvedValue({ done: true })

    const share = await useWorkspaces.getState().shareWorkspace(
      work.$id,
      'partner@example.com'
    )
    expect(share.ok).toBe(true)
    expect(runWorkspaceAdminBatches).toHaveBeenCalledWith(
      'share',
      { workspaceId: work.$id, email: 'partner@example.com' },
      undefined
    )

    const remove = await useWorkspaces.getState().unshareWorkspace(work.$id, 'u2')
    expect(remove.ok).toBe(true)
    expect(callWorkspaceAdmin).toHaveBeenCalledWith('unshare', {
      workspaceId: work.$id,
      userId: 'u2',
    })

    runWorkspaceAdminBatches.mockResolvedValue({ done: true })
    const deleted = await useWorkspaces.getState().deleteWorkspace(custom.$id, {
      strategy: 'move',
      destinationId: personal.$id,
      confirmName: 'Interview prep',
    })
    expect(deleted.ok).toBe(true)
    expect(runWorkspaceAdminBatches).toHaveBeenCalledWith(
      'delete',
      {
        workspaceId: custom.$id,
        strategy: 'move',
        destinationId: personal.$id,
        confirmName: 'Interview prep',
      },
      undefined
    )
  })
})
