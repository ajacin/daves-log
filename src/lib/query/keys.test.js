import { dateQueryKey, taskQueryKey, workspaceQueryKey } from './keys';

describe('query keys', () => {
  it('include the user id in the documented shapes', () => {
    expect(taskQueryKey('user-1')).toEqual(['tasks', 'user-1', 'visible']);
    expect(dateQueryKey('user-1')).toEqual(['dates', 'user-1']);
    expect(workspaceQueryKey('user-1')).toEqual(['workspaces', 'user-1']);
  });

  it('keep different users in separate cache entries', () => {
    expect(taskQueryKey('user-1')).not.toEqual(taskQueryKey('user-2'));
    expect(dateQueryKey('user-1')).not.toEqual(dateQueryKey('user-2'));
    expect(workspaceQueryKey('user-1')).not.toEqual(workspaceQueryKey('user-2'));
  });

  it('handle a missing user without throwing', () => {
    expect(taskQueryKey(null)).toEqual(['tasks', null, 'visible']);
    expect(dateQueryKey(undefined)).toEqual(['dates', undefined]);
  });
});
