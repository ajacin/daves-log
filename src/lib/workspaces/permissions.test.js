import {
  canManageWorkspace,
  taskPermissions,
  workspacePermissions,
} from './permissions'

describe('workspacePermissions', () => {
  it('gives a private workspace to its owner only', () => {
    expect(
      workspacePermissions({ ownerId: 'u1', visibility: 'private' })
    ).toEqual([
      'read("user:u1")',
      'update("user:u1")',
      'delete("user:u1")',
    ])
  })

  it('omits delete for protected Personal/Work workspaces', () => {
    expect(
      workspacePermissions({
        ownerId: 'u1',
        visibility: 'private',
        isProtected: true,
      })
    ).toEqual(['read("user:u1")', 'update("user:u1")'])
  })

  it('adds team read for shared workspaces', () => {
    const permissions = workspacePermissions({
      ownerId: 'u1',
      visibility: 'shared',
      teamId: 'w1',
    })
    expect(permissions).toContain('read("team:w1")')
    expect(permissions).toContain('update("user:u1")')
    expect(permissions).not.toContain('update("team:w1")')
    expect(permissions).not.toContain('read("users")')
  })

  it('adds users read for household workspaces', () => {
    expect(
      workspacePermissions({ ownerId: 'u1', visibility: 'household' })
    ).toContain('read("users")')
  })
})

describe('taskPermissions', () => {
  it('private tasks belong to the owner', () => {
    expect(
      taskPermissions({ ownerId: 'u1', visibility: 'private' }, 'u2')
    ).toEqual([
      'read("user:u1")',
      'update("user:u1")',
      'delete("user:u1")',
    ])
  })

  it('shared tasks use the team plus the owner', () => {
    const permissions = taskPermissions(
      { ownerId: 'u1', visibility: 'shared', teamId: 'w1' },
      'u2'
    )
    expect(permissions).toContain('read("team:w1")')
    expect(permissions).toContain('update("team:w1")')
    expect(permissions).toContain('read("user:u1")')
  })

  it('household and system tasks are available to all signed-in users', () => {
    expect(
      taskPermissions({ ownerId: 'u1', visibility: 'household' }, 'u1')
    ).toEqual(['read("users")', 'update("users")', 'delete("users")'])
    expect(
      taskPermissions({ ownerId: 'system', visibility: 'household', isSystem: true })
    ).toEqual(['read("users")', 'update("users")', 'delete("users")'])
  })

  it('falls back to the task owner when the workspace is unknown', () => {
    expect(taskPermissions(null, 'u3')).toContain('read("user:u3")')
  })
})

describe('canManageWorkspace', () => {
  it('allows only the owner and never a system workspace', () => {
    expect(canManageWorkspace({ ownerId: 'u1' }, 'u1')).toBe(true)
    expect(canManageWorkspace({ ownerId: 'u1' }, 'u2')).toBe(false)
    expect(
      canManageWorkspace({ ownerId: 'u1', isSystem: true }, 'u1')
    ).toBe(false)
  })
})
