import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { IdeasProvider, useIdeas } from './ideas';
import { databases } from '../appwrite';
import { createAppQueryClient } from '../query/client';
import { taskQueryKey } from '../query/keys';
import {
  MIGRATION_STRATEGIES,
  WORKSPACE_VISIBILITY,
} from '../constants/workspaces';
import {
  getPresetConfig,
  serializeBoardConfig,
} from '../workspaces/boardTemplates';

jest.mock('../appwrite', () => ({
  databases: {
    listDocuments: jest.fn(),
    createDocument: jest.fn(),
    updateDocument: jest.fn(),
    deleteDocument: jest.fn(),
  },
}));

let mockUser = { $id: 'user-1', name: 'Test User' };

jest.mock('./user', () => ({
  useUser: () => ({ current: mockUser }),
}));

let mockWorkspacesById = {};
let mockWorkspacesList = [];

jest.mock('./workspaces', () => {
  const hook = (selector) => {
    const state = { workspaces: mockWorkspacesList };
    return typeof selector === 'function'
      ? selector(state)
      : state.workspaces;
  };
  hook.getState = () => ({
    getWorkspace: (id) => mockWorkspacesById[id] || null,
    workspaces: mockWorkspacesList,
  });
  return { useWorkspaces: hook };
});

let latestContext;

function Probe() {
  latestContext = useIdeas();
  return (
    <>
      <div data-testid="state">
        {String(latestContext.hasLoaded)}|{latestContext.current.length}
      </div>
      <div data-testid="titles">
        {latestContext.current.map((task) => task.title).join(',')}
      </div>
    </>
  );
}

function makeIncompleteTask(index, overrides = {}) {
  return {
    $id: `task-${index}`,
    title: `Task ${index}`,
    completed: false,
    $createdAt: new Date(2026, 0, 1, 0, index).toISOString(),
    workspaceId: 'personal_user-1',
    ...overrides,
  };
}

function queryText(queries) {
  return (queries || []).map(String).join(' ');
}

function toPages(value) {
  if (!Array.isArray(value) || value.length === 0) return [[]];
  if (Array.isArray(value[0])) return value;
  const pages = [];
  for (let i = 0; i < value.length; i += 100) {
    pages.push(value.slice(i, i + 100));
  }
  return pages;
}

function mockTaskQueries({ open = [], legacy = [], completed = [] } = {}) {
  const queues = {
    open: toPages(open),
    legacy: toPages(legacy),
    completed: toPages(completed),
  };
  databases.listDocuments.mockImplementation((db, collection, queries = []) => {
    const text = queryText(queries);
    let queue;
    if (text.includes('equal("completed", [false])')) queue = queues.open;
    else if (text.includes('isNull("completed")')) queue = queues.legacy;
    else if (text.includes('equal("completed", [true])')) queue = queues.completed;
    else throw new Error(`Unexpected task query: ${text}`);
    const documents = queue.length ? queue.shift() : [];
    return Promise.resolve({ documents });
  });
}

function createTestClient(queries = {}) {
  return createAppQueryClient({ queries: { retry: false, ...queries } });
}

function providerElement(client) {
  return (
    <QueryClientProvider client={client}>
      <IdeasProvider>
        <Probe />
      </IdeasProvider>
    </QueryClientProvider>
  );
}

function renderProvider(client = createTestClient()) {
  const utils = render(providerElement(client));
  return {
    ...utils,
    client,
    rerenderProvider() {
      utils.rerender(providerElement(client));
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  latestContext = null;
  mockUser = { $id: 'user-1', name: 'Test User' };
  mockWorkspacesById = {};
  mockWorkspacesList = [];
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  console.error.mockRestore();
});

it('shares one in-flight init across concurrent callers', async () => {
  const pending = [];
  databases.listDocuments.mockImplementation(
    () =>
      new Promise((resolve) => {
        pending.push(resolve);
      })
  );

  renderProvider();

  expect(pending).toHaveLength(3);

  const second = latestContext.init();
  const third = latestContext.init();
  expect(pending).toHaveLength(3);

  await act(async () => {
    pending.forEach((resolve) => resolve({ documents: [] }));
    await Promise.all([second, third]);
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|0');
  });
});

it('does not re-init in a loop after an empty successful load', async () => {
  mockTaskQueries();

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|0');
  });
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
});

it('keeps existing tasks and marks loaded when a refresh fails', async () => {
  const task = makeIncompleteTask(1, { $createdAt: new Date().toISOString() });
  mockTaskQueries({ open: [task] });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  databases.listDocuments.mockRejectedValue(new Error('quota exceeded'));
  await act(async () => {
    await latestContext.init();
  });

  expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  expect(databases.listDocuments).toHaveBeenCalledTimes(6);
  expect(latestContext.error).toBe('quota exceeded');
});

it('shares one force-refresh across concurrent init callers after load', async () => {
  const task = makeIncompleteTask(1);
  mockTaskQueries({ open: [task] });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  const pending = [];
  databases.listDocuments.mockImplementation(
    () =>
      new Promise((resolve) => {
        pending.push(resolve);
      })
  );

  const first = latestContext.init();
  const second = latestContext.init();
  expect(pending).toHaveLength(3);

  await act(async () => {
    pending.forEach((resolve) => resolve({ documents: [task] }));
    await Promise.all([first, second]);
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(6);
  expect(screen.getByTestId('state')).toHaveTextContent('true|1');
});

it('reads 250 open tasks in exactly 3 pages and performs zero writes', async () => {
  const allTasks = Array.from({ length: 250 }, (_, i) => makeIncompleteTask(i));
  mockTaskQueries({ open: allTasks });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|250');
  });

  // 3 open-task pages + 1 legacy-null query + 1 recent-completed query.
  expect(databases.listDocuments).toHaveBeenCalledTimes(5);
  expect(databases.createDocument).not.toHaveBeenCalled();
  expect(databases.updateDocument).not.toHaveBeenCalled();
  expect(databases.deleteDocument).not.toHaveBeenCalled();
});

it('queries only open, legacy-null, and recent completed tasks server-side', async () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expectedCutoff = new Date(today);
  expectedCutoff.setDate(expectedCutoff.getDate() - 30);

  const openTask = makeIncompleteTask(1);
  const legacyTask = makeIncompleteTask(2, {
    completed: null,
    completedAt: null,
  });
  const todayDone = makeIncompleteTask(3, {
    completed: true,
    completedAt: new Date().toISOString(),
  });
  const oldDone = makeIncompleteTask(4, {
    completed: true,
    completedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
  });

  mockTaskQueries({
    open: [openTask],
    legacy: [legacyTask],
    completed: [todayDone, oldDone],
  });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|3');
  });

  const queryTexts = databases.listDocuments.mock.calls.map((call) =>
    queryText(call[2])
  );
  const openQuery = queryTexts.find((text) =>
    text.includes('equal("completed", [false])')
  );
  const legacyQuery = queryTexts.find((text) =>
    text.includes('isNull("completed")')
  );
  const completedQuery = queryTexts.find((text) =>
    text.includes('equal("completed", [true])')
  );

  expect(openQuery).toContain('orderDesc("$createdAt")');
  expect(openQuery).toContain('limit(100)');
  expect(legacyQuery).toBeTruthy();
  expect(completedQuery).toContain('greaterThanEqual("completedAt"');
  expect(completedQuery).toContain(expectedCutoff.toISOString());
  expect(queryTexts).toHaveLength(3);

  // Open + legacy null + today's completion are kept; the old completion is
  // filtered client-side because its workspace is not a status board.
  expect(screen.getByTestId('state')).toHaveTextContent('true|3');
});

it('does not retry a failed initial load on re-render', async () => {
  databases.listDocuments.mockRejectedValue(new Error('offline'));

  const { rerenderProvider } = renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|0');
  });

  rerenderProvider();
  await new Promise((resolve) => setTimeout(resolve, 30));

  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
  expect(databases.createDocument).not.toHaveBeenCalled();
});

it('derives permission denial without an error message and disables mutations', async () => {
  databases.listDocuments.mockRejectedValue({
    code: 403,
    message: 'Permission denied',
  });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|0');
  });

  expect(latestContext.hasPermission).toBe(false);
  expect(latestContext.error).toBeNull();

  await act(async () => {
    expect(await latestContext.add({ title: 'Blocked', userId: 'user-1' })).toBe(false);
    expect(await latestContext.update('task-1', { title: 'Nope' })).toBe(false);
    expect(await latestContext.remove('task-1')).toBe(false);
  });

  expect(databases.createDocument).not.toHaveBeenCalled();
  expect(databases.updateDocument).not.toHaveBeenCalled();
  expect(databases.deleteDocument).not.toHaveBeenCalled();
});

it('keeps init stable and does not refetch when state updates re-render the provider', async () => {
  const task = makeIncompleteTask(1);
  mockTaskQueries({ open: [task] });
  databases.createDocument.mockImplementation(async (db, collection, id, data) => ({
    $id: id,
    ...data,
  }));

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  const initialInit = latestContext.init;
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);

  await act(async () => {
    await latestContext.add({
      title: 'Second task',
      userId: 'user-1',
      workspaceId: 'personal_user-1',
    });
  });

  expect(latestContext.init).toBe(initialInit);
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
  expect(databases.createDocument).toHaveBeenCalledTimes(1);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|2');
  });
});

it('performs exactly one write per task mutation without re-reading tasks', async () => {
  const task = makeIncompleteTask(1);
  mockTaskQueries({ open: [task] });
  databases.createDocument.mockImplementation(async (db, collection, id, data) => ({
    $id: id,
    ...data,
  }));
  databases.updateDocument.mockImplementation(async (db, collection, id, data) => ({
    ...task,
    $id: id,
    ...data,
  }));
  databases.deleteDocument.mockResolvedValue({});

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  await act(async () => {
    await latestContext.add({
      title: 'Added',
      userId: 'user-1',
      workspaceId: 'personal_user-1',
    });
  });
  await act(async () => {
    await latestContext.update('task-1', { title: 'Renamed' });
  });
  await act(async () => {
    await latestContext.remove('task-1');
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
  expect(databases.createDocument).toHaveBeenCalledTimes(1);
  expect(databases.updateDocument).toHaveBeenCalledTimes(1);
  expect(databases.deleteDocument).toHaveBeenCalledTimes(1);
});

it('adds auto event tasks to the cache and treats 409 as success', async () => {
  mockTaskQueries({ open: [makeIncompleteTask(1)] });
  databases.createDocument
    .mockImplementationOnce(async (db, collection, id, data) => ({
      $id: id,
      ...data,
    }))
    .mockRejectedValueOnce({ code: 409, message: 'Document already exists' });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  let firstResult;
  await act(async () => {
    firstResult = await latestContext.addAutoEventTask(
      { title: 'Birthday', autoGenerated: true, userId: 'user-1' },
      'auto-1'
    );
  });
  expect(firstResult).toBe(true);
  await waitFor(() => {
    expect(screen.getByTestId('titles')).toHaveTextContent('Birthday,Task 1');
    expect(latestContext.current[0].autoGenerated).toBe(true);
  });

  let conflictResult;
  await act(async () => {
    conflictResult = await latestContext.addAutoEventTask(
      { title: 'Birthday duplicate', userId: 'user-1' },
      'auto-1'
    );
  });
  expect(conflictResult).toBe(true);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|2');
  });
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
});

it('serves a fresh cache hit on remount without re-reading Appwrite', async () => {
  mockTaskQueries({ open: [makeIncompleteTask(1)] });
  const client = createTestClient();

  const first = renderProvider(client);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);

  first.unmount();

  renderProvider(client);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
});

it('refreshes stale cached data on remount while keeping tasks visible', async () => {
  mockTaskQueries({ open: [makeIncompleteTask(1)] });
  const client = createTestClient({ staleTime: 0 });

  const first = renderProvider(client);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });
  first.unmount();

  const pending = [];
  databases.listDocuments.mockImplementation(
    () =>
      new Promise((resolve) => {
        pending.push(resolve);
      })
  );

  renderProvider(client);
  // Cached data renders immediately while the stale refresh is in flight.
  expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  expect(pending).toHaveLength(3);

  await act(async () => {
    pending.forEach((resolve) => resolve({ documents: [] }));
  });

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|0');
  });
});

it('scopes cache entries by signed-in user and does not leak data across users', async () => {
  let openTasks = [makeIncompleteTask(1, { title: 'User One Task' })];
  databases.listDocuments.mockImplementation((db, collection, queries = []) => {
    const text = queryText(queries);
    if (text.includes('equal("completed", [false])')) {
      return Promise.resolve({ documents: openTasks });
    }
    return Promise.resolve({ documents: [] });
  });

  const { client, rerenderProvider } = renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });
  expect(screen.getByTestId('titles')).toHaveTextContent('User One Task');
  expect(client.getQueryData(taskQueryKey('user-1'))).toHaveLength(1);

  mockUser = { $id: 'user-2', name: 'Other User' };
  openTasks = [
    makeIncompleteTask(2, {
      title: 'User Two Task',
      workspaceId: 'personal_user-2',
    }),
  ];
  rerenderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('titles')).toHaveTextContent('User Two Task');
  });
  expect(screen.getByTestId('titles')).not.toHaveTextContent('User One Task');
  expect(client.getQueryData(taskQueryKey('user-2'))).toHaveLength(1);
  expect(client.getQueryData(taskQueryKey('user-1'))[0].title).toBe(
    'User One Task'
  );
  expect(databases.listDocuments).toHaveBeenCalledTimes(6);
});

it('re-filters cached tasks when a workspace board config changes without refetching', async () => {
  const openTask = makeIncompleteTask(1, { title: 'Open Task' });
  const oldDone = makeIncompleteTask(2, {
    title: 'Old Done Task',
    completed: true,
    completedAt: new Date(
      Date.now() - 10 * 24 * 60 * 60 * 1000
    ).toISOString(),
  });
  mockTaskQueries({ open: [openTask], completed: [oldDone] });

  const { rerenderProvider } = renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });
  expect(screen.getByTestId('titles')).toHaveTextContent('Open Task');
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);

  const statusWorkspace = {
    $id: 'personal_user-1',
    name: 'Personal',
    boardTemplate: 'kanban',
    boardConfig: serializeBoardConfig(getPresetConfig('kanban')),
  };
  mockWorkspacesById = { 'personal_user-1': statusWorkspace };
  mockWorkspacesList = [statusWorkspace];
  rerenderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|2');
  });
  expect(screen.getByTestId('titles')).toHaveTextContent('Old Done Task');
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
});

it('applies workspace deletion to the task cache without reading or writing', async () => {
  const personalTask = makeIncompleteTask(1, { title: 'Personal Task' });
  const workTask = makeIncompleteTask(2, {
    title: 'Work Task',
    workspaceId: 'work_user-1',
  });
  mockTaskQueries({ open: [personalTask, workTask] });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|2');
  });

  await act(async () => {
    latestContext.applyWorkspaceDeletion('work_user-1', 'personal_user-1');
  });

  await waitFor(() => {
    expect(
      latestContext.current.find((task) => task.$id === 'task-2').workspaceId
    ).toBe('personal_user-1');
  });
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
  expect(databases.createDocument).not.toHaveBeenCalled();
  expect(databases.updateDocument).not.toHaveBeenCalled();
  expect(databases.deleteDocument).not.toHaveBeenCalled();

  await act(async () => {
    latestContext.applyWorkspaceDeletion('personal_user-1', null);
  });

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|0');
  });
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
});

it('applies legacy workspace migration to the cache without re-reading tasks', async () => {
  const tasks = [
    makeIncompleteTask(1, {
      title: 'Shopping Legacy',
      workspaceId: null,
      tags: ['shopping'],
    }),
    makeIncompleteTask(2, {
      title: 'Work Legacy',
      workspaceId: null,
      tags: ['fs'],
    }),
    makeIncompleteTask(3, {
      title: 'Plain Legacy',
      workspaceId: null,
      tags: [],
    }),
    makeIncompleteTask(4, {
      title: 'Already Assigned',
      workspaceId: 'work_user-1',
      tags: ['fs'],
    }),
  ];
  mockTaskQueries({ open: tasks });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|4');
  });

  let applied;
  await act(async () => {
    applied = latestContext.applyWorkspaceMigration(
      MIGRATION_STRATEGIES.BY_CREATOR
    );
  });
  expect(applied).toBe(true);

  await waitFor(() => {
    const byId = Object.fromEntries(
      latestContext.current.map((task) => [task.$id, task.workspaceId])
    );
    expect(byId).toEqual({
      'task-1': 'shopping',
      'task-2': 'work_user-1',
      'task-3': 'personal_user-1',
      'task-4': 'work_user-1',
    });
  });
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
  expect(databases.updateDocument).not.toHaveBeenCalled();
});

it('applies household migration only when a household workspace is known', async () => {
  mockTaskQueries({
    open: [
      makeIncompleteTask(1, {
        title: 'Legacy',
        workspaceId: null,
        tags: [],
      }),
    ],
  });

  const { unmount } = renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  let appliedWithoutHousehold;
  await act(async () => {
    appliedWithoutHousehold = latestContext.applyWorkspaceMigration(
      MIGRATION_STRATEGIES.HOUSEHOLD
    );
  });
  expect(appliedWithoutHousehold).toBe(false);
  expect(latestContext.current[0].workspaceId).toBeNull();

  const household = {
    $id: 'household',
    name: 'Household',
    ownerId: 'user-1',
    visibility: WORKSPACE_VISIBILITY.HOUSEHOLD,
  };
  mockWorkspacesList = [household];
  mockWorkspacesById = { household };

  let applied;
  await act(async () => {
    applied = latestContext.applyWorkspaceMigration(
      MIGRATION_STRATEGIES.HOUSEHOLD
    );
  });
  expect(applied).toBe(true);

  await waitFor(() => {
    expect(latestContext.current[0].workspaceId).toBe('household');
  });
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
  unmount();
});

it('toggleComplete updates the cache and creates the next recurring task', async () => {
  const task = makeIncompleteTask(1, {
    title: 'Daily Task',
    recurrence: 'daily',
    dueDate: '2026-01-01',
  });
  mockTaskQueries({ open: [task] });
  databases.updateDocument.mockImplementation(async (db, collection, id, data) => ({
    ...task,
    $id: id,
    ...data,
  }));
  databases.createDocument.mockImplementation(async (db, collection, id, data) => ({
    $id: id,
    ...data,
  }));

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  let result;
  await act(async () => {
    result = await latestContext.toggleComplete('task-1');
  });

  expect(result).toBe(true);
  expect(databases.updateDocument).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    'task-1',
    expect.objectContaining({
      completed: true,
      completedAt: expect.any(String),
    }),
    undefined
  );
  expect(databases.createDocument).toHaveBeenCalledTimes(1);
  const createdPayload = databases.createDocument.mock.calls[0][3];
  expect(createdPayload).toEqual(
    expect.objectContaining({
      title: 'Daily Task',
      parentTaskId: 'task-1',
      recurrence: 'daily',
      completed: false,
    })
  );
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|2');
  });
  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
});
