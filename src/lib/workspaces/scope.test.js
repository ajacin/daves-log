import {
  effectiveWorkspaceId,
  filterTasksByWorkspace,
  getSelectableWorkspaces,
  normalizeWorkspaceName,
  parseSharedWith,
  serializeSharedWith,
} from './scope'
import {
  ALL_WORKSPACES_ID,
  SHOPPING_WORKSPACE_ID,
  buildPersonalWorkspace,
  buildWorkWorkspace,
  isProtectedWorkspace,
} from '../constants/workspaces'

const user = { $id: 'user-1', name: 'Test User', email: 'test@example.com' }

describe('isProtectedWorkspace', () => {
  it('protects the user-scoped Personal and Work workspaces', () => {
    expect(isProtectedWorkspace(`personal_${user.$id}`, user.$id)).toBe(true)
    expect(isProtectedWorkspace(`work_${user.$id}`, user.$id)).toBe(true)
    expect(isProtectedWorkspace(`personal_other`, user.$id)).toBe(false)
    expect(isProtectedWorkspace('workspace-custom', user.$id)).toBe(false)
  })

  it('protects legacy rows by reserved name', () => {
    expect(isProtectedWorkspace({ $id: 'legacy', name: 'Personal' }, user.$id)).toBe(
      true
    )
    expect(isProtectedWorkspace({ $id: 'legacy', name: 'Work' }, user.$id)).toBe(
      true
    )
    expect(
      isProtectedWorkspace({ $id: 'legacy', name: 'Interview prep' }, user.$id)
    ).toBe(false)
  })
})

describe('effectiveWorkspaceId', () => {
  it('prefers an explicit workspaceId', () => {
    expect(
      effectiveWorkspaceId({ workspaceId: 'custom', tags: ['shopping'], userId: 'u' })
    ).toBe('custom')
  })

  it('maps legacy shopping-tagged tasks to Shopping', () => {
    expect(effectiveWorkspaceId({ tags: ['shopping'], userId: 'u' })).toBe(
      SHOPPING_WORKSPACE_ID
    )
  })

  it('maps other legacy tasks to the creator Personal workspace', () => {
    expect(effectiveWorkspaceId({ tags: ['fs'], userId: 'u1' })).toBe('personal_u1')
    expect(effectiveWorkspaceId({ tags: [], userId: 'u2' })).toBe('personal_u2')
  })
})

describe('filterTasksByWorkspace', () => {
  const personal = buildPersonalWorkspace(user)
  const work = buildWorkWorkspace(user)
  const archived = { ...work, $id: 'work_archived', archivedAt: '2026-01-01' }
  const tasks = [
    { $id: 'p', workspaceId: personal.$id },
    { $id: 'w', workspaceId: work.$id },
    { $id: 's', workspaceId: SHOPPING_WORKSPACE_ID },
    { $id: 'a', workspaceId: archived.$id },
    { $id: 'legacy', userId: 'user-1' },
  ]

  it('returns only the concrete workspace', () => {
    expect(
      filterTasksByWorkspace(tasks, work.$id, [personal, work, archived]).map((t) => t.$id)
    ).toEqual(['w'])
  })

  it('includes legacy tasks in the creator Personal workspace', () => {
    expect(
      filterTasksByWorkspace(tasks, personal.$id, [personal, work]).map((t) => t.$id)
    ).toEqual(['p', 'legacy'])
  })

  it('All includes user-facing workspaces but excludes Shopping and archived', () => {
    expect(
      filterTasksByWorkspace(tasks, ALL_WORKSPACES_ID, [personal, work, archived]).map(
        (t) => t.$id
      )
    ).toEqual(['p', 'w', 'legacy'])
  })
})

describe('getSelectableWorkspaces', () => {
  it('excludes system and archived workspaces', () => {
    const personal = buildPersonalWorkspace(user)
    const work = buildWorkWorkspace(user)
    const names = getSelectableWorkspaces([
      personal,
      work,
      { ...work, $id: 'archived', archivedAt: '2026-01-01' },
      { $id: 'shopping', isSystem: true, name: 'Shopping' },
    ]).map((workspace) => workspace.$id)
    expect(names).toEqual([personal.$id, work.$id])
  })
})

describe('normalizeWorkspaceName', () => {
  it('trims and lowercases', () => {
    expect(normalizeWorkspaceName('  Interview   prep ')).toEqual({
      ok: true,
      name: 'Interview prep',
      nameLower: 'interview prep',
    })
  })

  it('rejects empty, reserved, and long names', () => {
    expect(normalizeWorkspaceName('   ').ok).toBe(false)
    expect(normalizeWorkspaceName('all').ok).toBe(false)
    expect(normalizeWorkspaceName('x'.repeat(65)).ok).toBe(false)
  })
})

describe('sharedWith serialization', () => {
  it('round-trips valid entries and drops malformed ones', () => {
    const entries = [
      { userId: 'u1', email: 'A@Example.com', name: 'A' },
      { userId: '', email: 'bad@example.com' },
    ]
    const serialized = serializeSharedWith(entries)
    expect(parseSharedWith(serialized)).toEqual([
      { userId: 'u1', email: 'a@example.com', name: 'A' },
    ])
  })

  it('tolerates invalid JSON', () => {
    expect(parseSharedWith('not json')).toEqual([])
    expect(parseSharedWith(null)).toEqual([])
  })
})
