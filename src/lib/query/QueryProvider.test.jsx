import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { IDBFactory } from 'fake-indexeddb';
import { persistQueryClientSave } from '@tanstack/query-persist-client-core';
import { AppQueryProvider, UserQueryProvider } from './QueryProvider';
import { createAppQueryClient } from './client';
import { taskQueryKey } from './keys';
import {
  createUserPersister,
  QUERY_CACHE_BUSTER,
  QUERY_CACHE_KEY,
} from './persistence';
import { createUserQueryStorage } from './storage';

let mockUser = { $id: 'user-1', name: 'Test User' };

jest.mock('../context/user', () => ({
  useUser: () => ({ current: mockUser }),
}));

const { useUser } = require('../context/user');

async function seedCache(userId, key, data) {
  const client = createAppQueryClient({
    queries: { retry: false, staleTime: 60 * 1000 },
  });
  await client.query({ queryKey: key, queryFn: async () => data });
  const persister = createUserPersister(userId, { throttleTime: 0 });
  await persistQueryClientSave({
    queryClient: client,
    persister,
    buster: QUERY_CACHE_BUSTER,
  });
}

async function waitForStored(userId, predicate) {
  const storage = createUserQueryStorage(userId);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const value = await storage.getItem(QUERY_CACHE_KEY);
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('Timed out waiting for provider to persist query cache');
}

function TasksProbe({ queryKey, queryFn, staleTime = 60 * 1000 }) {
  const { data, status } = useQuery({ queryKey, queryFn, staleTime });
  return (
    <div data-testid="tasks">
      {status}:{(data || []).map((task) => task.title).join(',')}
    </div>
  );
}

function ClientProbe() {
  const client = useQueryClient();
  return <div data-testid="client-ready">{client ? 'ready' : 'missing'}</div>;
}

function CurrentUserProbe() {
  const { current: user } = useUser();
  const { data, status } = useQuery({
    queryKey: taskQueryKey(user?.$id || 'signed-out'),
    queryFn: async () => [{ title: `Task for ${user?.$id || 'nobody'}` }],
    enabled: Boolean(user),
  });

  if (!user) {
    return <div data-testid="current-user">signed-out</div>;
  }
  return (
    <div data-testid="current-user">
      {user.$id}:{status}:{(data || []).map((task) => task.title).join(',')}
    </div>
  );
}

describe('UserQueryProvider', () => {
  beforeEach(() => {
    global.indexedDB = new IDBFactory();
    mockUser = { $id: 'user-1', name: 'Test User' };
  });

  afterEach(() => {
    delete global.indexedDB;
  });

  it('provides a QueryClient immediately when no user is signed in', async () => {
    render(
      <UserQueryProvider userId={null}>
        <ClientProbe />
      </UserQueryProvider>
    );

    expect(screen.getByTestId('client-ready')).toHaveTextContent('ready');
  });

  it('restores fresh persisted data without calling the query function', async () => {
    const key = taskQueryKey('user-1');
    await seedCache('user-1', key, [{ title: 'Seeded Task' }]);

    const queryFn = jest.fn().mockResolvedValue([{ title: 'Network Task' }]);
    const persistOptions = { throttleTime: 0 };

    render(
      <UserQueryProvider userId="user-1" persistOptions={persistOptions}>
        <TasksProbe queryKey={key} queryFn={queryFn} />
      </UserQueryProvider>
    );

    const node = await screen.findByTestId('tasks');
    expect(node).toHaveTextContent('success:Seeded Task');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(queryFn).not.toHaveBeenCalled();
  });

  it('shows stale persisted data immediately while refreshing it', async () => {
    const key = taskQueryKey('user-1');
    await seedCache('user-1', key, [{ title: 'Seeded Task' }]);

    let resolveFetch;
    const queryFn = jest.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    );
    const persistOptions = { throttleTime: 0 };

    render(
      <UserQueryProvider userId="user-1" persistOptions={persistOptions}>
        <TasksProbe queryKey={key} queryFn={queryFn} staleTime={0} />
      </UserQueryProvider>
    );

    const node = await screen.findByTestId('tasks');
    expect(node).toHaveTextContent('Seeded Task');
    expect(queryFn).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFetch([{ title: 'Refreshed Task' }]);
    });

    await waitFor(() => {
      expect(node).toHaveTextContent('Refreshed Task');
    });
  });

  it('does not hydrate one user cache when a different user is active', async () => {
    await seedCache('user-1', taskQueryKey('user-1'), [
      { title: 'User One Task' },
    ]);

    const queryFn = jest.fn().mockResolvedValue([{ title: 'User Two Task' }]);
    const persistOptions = { throttleTime: 0 };

    render(
      <UserQueryProvider userId="user-2" persistOptions={persistOptions}>
        <TasksProbe queryKey={taskQueryKey('user-2')} queryFn={queryFn} />
      </UserQueryProvider>
    );

    const node = await screen.findByTestId('tasks');
    await waitFor(() => {
      expect(node).toHaveTextContent('success:User Two Task');
    });
    expect(node).not.toHaveTextContent('User One Task');
    expect(queryFn).toHaveBeenCalledTimes(1);
  });

  it('persists query results to the signed-in user database', async () => {
    const key = taskQueryKey('user-1');
    const queryFn = jest.fn().mockResolvedValue([{ title: 'Live Task' }]);
    const persistOptions = { throttleTime: 0 };

    const { unmount } = render(
      <UserQueryProvider userId="user-1" persistOptions={persistOptions}>
        <TasksProbe queryKey={key} queryFn={queryFn} />
      </UserQueryProvider>
    );

    const node = await screen.findByTestId('tasks');
    await waitFor(() => {
      expect(node).toHaveTextContent('success:Live Task');
    });

    const stored = await waitForStored('user-1', (value) =>
      Boolean(value && value.includes('Live Task'))
    );
    expect(JSON.parse(stored).clientState.queries[0].queryKey).toEqual(key);
    unmount();
  });

  it('renders children and fetches normally when persisted data is corrupt', async () => {
    const storage = createUserQueryStorage('user-1');
    await storage.setItem(QUERY_CACHE_KEY, '{not valid json');

    const queryFn = jest.fn().mockResolvedValue([{ title: 'Fresh Task' }]);
    const persistOptions = { throttleTime: 0 };

    render(
      <UserQueryProvider userId="user-1" persistOptions={persistOptions}>
        <TasksProbe queryKey={taskQueryKey('user-1')} queryFn={queryFn} />
      </UserQueryProvider>
    );

    const node = await screen.findByTestId('tasks');
    await waitFor(() => {
      expect(node).toHaveTextContent('success:Fresh Task');
    });
    expect(queryFn).toHaveBeenCalledTimes(1);
  });
});

describe('AppQueryProvider', () => {
  beforeEach(() => {
    global.indexedDB = new IDBFactory();
    mockUser = { $id: 'user-1', name: 'Test User' };
  });

  afterEach(() => {
    delete global.indexedDB;
  });

  it('deletes the previous user persisted cache when the signed-in user switches', async () => {
    await seedCache('user-1', taskQueryKey('user-1'), [
      { title: 'User One Task' },
    ]);

    const { rerender } = render(
      <AppQueryProvider>
        <CurrentUserProbe />
      </AppQueryProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('current-user')).toHaveTextContent(
        'user-1:success:User One Task'
      );
    });

    mockUser = { $id: 'user-2', name: 'Other User' };
    rerender(
      <AppQueryProvider>
        <CurrentUserProbe />
      </AppQueryProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('current-user')).toHaveTextContent(
        'user-2:success:Task for user-2'
      );
    });

    await waitFor(async () => {
      const storage = createUserQueryStorage('user-1');
      expect(await storage.getItem(QUERY_CACHE_KEY)).toBeNull();
    });
  });

  it('deletes the user persisted cache when the session is cleared', async () => {
    await seedCache('user-1', taskQueryKey('user-1'), [
      { title: 'User One Task' },
    ]);

    const { rerender } = render(
      <AppQueryProvider>
        <CurrentUserProbe />
      </AppQueryProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('current-user')).toHaveTextContent('user-1');
    });

    mockUser = null;
    rerender(
      <AppQueryProvider>
        <CurrentUserProbe />
      </AppQueryProvider>
    );

    expect(await screen.findByTestId('current-user')).toHaveTextContent(
      'signed-out'
    );

    await waitFor(async () => {
      const storage = createUserQueryStorage('user-1');
      expect(await storage.getItem(QUERY_CACHE_KEY)).toBeNull();
    });
  });
});
