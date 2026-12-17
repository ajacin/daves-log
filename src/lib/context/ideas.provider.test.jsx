import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { IdeasProvider, useIdeas } from './ideas';
import { databases } from '../appwrite';

jest.mock('../appwrite', () => ({
  databases: {
    listDocuments: jest.fn(),
    createDocument: jest.fn(),
    updateDocument: jest.fn(),
    deleteDocument: jest.fn(),
  },
}));

const mockUser = { $id: 'user-1', name: 'Test User' };

jest.mock('./user', () => ({
  useUser: () => ({ current: mockUser }),
}));

let mockWorkspacesById = {};

jest.mock('./workspaces', () => ({
  useWorkspaces: {
    getState: () => ({
      getWorkspace: (id) => mockWorkspacesById[id] || null,
    }),
  },
}));

let latestContext;

function Probe() {
  latestContext = useIdeas();
  return (
    <div data-testid="state">
      {String(latestContext.hasLoaded)}|{latestContext.current.length}
    </div>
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

beforeEach(() => {
  jest.clearAllMocks();
  latestContext = null;
  mockWorkspacesById = {};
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

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

  expect(pending).toHaveLength(3);

  const second = latestContext.init();
  const third = latestContext.init();
  expect(pending).toHaveLength(3);

  await act(async () => {
    pending.forEach((resolve) => resolve({ documents: [] }));
    await Promise.all([second, third]);
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
  expect(screen.getByTestId('state')).toHaveTextContent('true|0');
});

it('does not re-init in a loop after an empty successful load', async () => {
  mockTaskQueries();

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|0');
  });
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
});

it('keeps existing tasks and marks loaded when a refresh fails', async () => {
  const task = makeIncompleteTask(1, { $createdAt: new Date().toISOString() });
  mockTaskQueries({ open: [task] });

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  databases.listDocuments.mockRejectedValue(new Error('quota exceeded'));
  await act(async () => {
    await latestContext.init();
  });

  expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  expect(databases.listDocuments).toHaveBeenCalledTimes(6);
});

it('reads 250 open tasks in exactly 3 pages and performs zero writes', async () => {
  const allTasks = Array.from({ length: 250 }, (_, i) => makeIncompleteTask(i));
  mockTaskQueries({ open: allTasks });

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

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

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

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

  const { rerender } = render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|0');
  });

  rerender(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );
  await new Promise((resolve) => setTimeout(resolve, 30));

  expect(databases.listDocuments).toHaveBeenCalledTimes(3);
  expect(databases.createDocument).not.toHaveBeenCalled();
});

it('keeps init stable and does not refetch when state updates re-render the provider', async () => {
  const task = makeIncompleteTask(1);
  mockTaskQueries({ open: [task] });
  databases.createDocument.mockImplementation(async (db, collection, id, data) => ({
    $id: id,
    ...data,
  }));

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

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

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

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
