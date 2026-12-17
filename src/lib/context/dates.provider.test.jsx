import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';

process.env.REACT_APP_COLLECTION_ID_IMPORTANT_DATES = 'test-important-dates';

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

jest.mock('./workspaces', () => ({
  useWorkspaces: {
    getState: () => ({
      getWorkspace: () => null,
      getCreationWorkspaceId: () => 'personal_user-1',
    }),
  },
}));

const { databases } = require('../appwrite');
const { DatesProvider, useDates } = require('./dates');
const { createAppQueryClient } = require('../query/client');
const { dateQueryKey } = require('../query/keys');

let latestContext;

function Probe() {
  latestContext = useDates();
  return (
    <>
      <div data-testid="state">
        {String(latestContext.isLoading)}|{latestContext.current.length}
      </div>
      <div data-testid="titles">
        {latestContext.current.map((entry) => entry.title).join(',')}
      </div>
    </>
  );
}

function makeDate(index, overrides = {}) {
  return {
    $id: `date-${index}`,
    title: `Date ${index}`,
    monthDay: '01-01',
    eventType: 'birthday',
    recurrence: 'yearly',
    active: true,
    ownerId: 'user-1',
    workspaceId: 'personal_user-1',
    ...overrides,
  };
}

function makeDraft(overrides = {}) {
  return {
    title: 'New Birthday',
    personName: 'Alex',
    eventType: 'birthday',
    monthDay: '12-25',
    startYear: 1990,
    recurrence: 'yearly',
    reminderLeadDays: 7,
    workspaceId: 'personal_user-1',
    ...overrides,
  };
}

function createTestClient(queries = {}) {
  return createAppQueryClient({ queries: { retry: false, ...queries } });
}

function providerElement(client) {
  return (
    <QueryClientProvider client={client}>
      <DatesProvider>
        <Probe />
      </DatesProvider>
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
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  console.error.mockRestore();
});

it('shares one in-flight init and reads with zero writes', async () => {
  let resolvePage;
  databases.listDocuments.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolvePage = resolve;
      })
  );

  renderProvider();

  expect(databases.listDocuments).toHaveBeenCalledTimes(1);

  const second = latestContext.init();
  const third = latestContext.init();
  expect(databases.listDocuments).toHaveBeenCalledTimes(1);

  await act(async () => {
    resolvePage({ documents: [] });
    await Promise.all([second, third]);
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|0');
  });
  expect(databases.createDocument).not.toHaveBeenCalled();
  expect(databases.updateDocument).not.toHaveBeenCalled();
  expect(databases.deleteDocument).not.toHaveBeenCalled();
});

it('reads 150 dates in exactly 2 pages and performs zero writes', async () => {
  const allDates = Array.from({ length: 150 }, (_, i) => makeDate(i));
  databases.listDocuments
    .mockResolvedValueOnce({ documents: allDates.slice(0, 100) })
    .mockResolvedValueOnce({ documents: allDates.slice(100) });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|150');
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(2);
  expect(databases.createDocument).not.toHaveBeenCalled();
  expect(databases.updateDocument).not.toHaveBeenCalled();
  expect(databases.deleteDocument).not.toHaveBeenCalled();
});

it('does not re-read when re-rendered after load', async () => {
  databases.listDocuments.mockResolvedValue({ documents: [makeDate(1)] });

  const { rerenderProvider } = renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });

  rerenderProvider();
  rerenderProvider();

  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
});

it('shares one force-refresh across concurrent init callers after load', async () => {
  databases.listDocuments.mockResolvedValue({ documents: [makeDate(1)] });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });

  let resolveRefresh;
  databases.listDocuments.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveRefresh = resolve;
      })
  );

  const first = latestContext.init();
  const second = latestContext.init();
  expect(databases.listDocuments).toHaveBeenCalledTimes(2);

  await act(async () => {
    resolveRefresh({ documents: [makeDate(1)] });
    await Promise.all([first, second]);
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('state')).toHaveTextContent('false|1');
});

it('serves a fresh cache hit on remount without re-reading Appwrite', async () => {
  databases.listDocuments.mockResolvedValue({ documents: [makeDate(1)] });
  const client = createTestClient();

  const first = renderProvider(client);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });
  expect(databases.listDocuments).toHaveBeenCalledTimes(1);

  first.unmount();

  renderProvider(client);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
});

it('keeps existing dates and marks loading done when a refresh fails', async () => {
  databases.listDocuments.mockResolvedValue({ documents: [makeDate(1)] });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });

  databases.listDocuments.mockRejectedValue(new Error('quota exceeded'));
  await act(async () => {
    await latestContext.init();
  });

  expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  expect(latestContext.error).toBe('quota exceeded');
  expect(latestContext.hasPermission).toBe(true);
  expect(databases.listDocuments).toHaveBeenCalledTimes(2);
});

it('scopes date cache entries by signed-in user', async () => {
  let serverDates = [makeDate(1, { title: 'User One Date' })];
  databases.listDocuments.mockImplementation(() =>
    Promise.resolve({ documents: serverDates })
  );

  const { client, rerenderProvider } = renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('titles')).toHaveTextContent('User One Date');
  });
  expect(client.getQueryData(dateQueryKey('user-1'))).toHaveLength(1);

  mockUser = { $id: 'user-2', name: 'Other User' };
  serverDates = [makeDate(2, { title: 'User Two Date', ownerId: 'user-2' })];
  rerenderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('titles')).toHaveTextContent('User Two Date');
  });
  expect(screen.getByTestId('titles')).not.toHaveTextContent('User One Date');
  expect(client.getQueryData(dateQueryKey('user-2'))).toHaveLength(1);
  expect(client.getQueryData(dateQueryKey('user-1'))[0].title).toBe(
    'User One Date'
  );
  expect(databases.listDocuments).toHaveBeenCalledTimes(2);
});

it('adds a date to the cache without re-reading the collection', async () => {
  databases.listDocuments.mockResolvedValue({ documents: [makeDate(1)] });
  databases.createDocument.mockImplementation(
    async (db, collection, id, data) => ({
      $id: 'date-new',
      ...data,
    })
  );

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });

  let result;
  await act(async () => {
    result = await latestContext.add(makeDraft(), { source: 'manual' });
  });

  expect(result.ok).toBe(true);
  expect(result.date.$id).toBe('date-new');
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|2');
    expect(screen.getByTestId('titles')).toHaveTextContent('New Birthday');
  });
  expect(databases.createDocument).toHaveBeenCalledTimes(1);
  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
});

it('validates a date before writing', async () => {
  databases.listDocuments.mockResolvedValue({ documents: [] });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|0');
  });

  let result;
  await act(async () => {
    result = await latestContext.add(makeDraft({ title: '   ' }));
  });

  expect(result).toEqual({ ok: false, error: 'Give this date a title' });
  expect(databases.createDocument).not.toHaveBeenCalled();
});

it('updates and archives a date in the cache without re-reading', async () => {
  const date = makeDate(1, { title: 'Original' });
  databases.listDocuments.mockResolvedValue({ documents: [date] });
  databases.updateDocument.mockImplementation(
    async (db, collection, id, payload) => ({
      ...date,
      $id: id,
      active: payload.active !== undefined ? payload.active : date.active,
      ...payload,
    })
  );

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('titles')).toHaveTextContent('Original');
  });

  let updateResult;
  await act(async () => {
    updateResult = await latestContext.update('date-1', { title: 'Renamed' });
  });
  expect(updateResult.ok).toBe(true);
  await waitFor(() => {
    expect(screen.getByTestId('titles')).toHaveTextContent('Renamed');
  });

  let archiveResult;
  await act(async () => {
    archiveResult = await latestContext.archive('date-1');
  });
  expect(archiveResult.ok).toBe(true);
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|0');
  });
  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
  expect(databases.updateDocument).toHaveBeenCalledTimes(2);
});

it('removes a date from the cache without re-reading', async () => {
  const date = makeDate(1);
  databases.listDocuments.mockResolvedValue({ documents: [date] });
  databases.deleteDocument.mockResolvedValue({});

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });

  let result;
  await act(async () => {
    result = await latestContext.remove('date-1');
  });

  expect(result).toEqual({ ok: true });
  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|0');
  });
  expect(databases.deleteDocument).toHaveBeenCalledTimes(1);
  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
});

it('disables mutations after a permission error from a write', async () => {
  databases.listDocuments.mockResolvedValue({ documents: [makeDate(1)] });
  databases.createDocument.mockRejectedValue({
    code: 403,
    message: 'Permission denied',
  });

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });

  let first;
  await act(async () => {
    first = await latestContext.add(makeDraft());
  });
  expect(first.ok).toBe(false);
  expect(latestContext.hasPermission).toBe(false);
  expect(latestContext.error).toBeNull();

  let second;
  await act(async () => {
    second = await latestContext.add(makeDraft());
  });
  expect(second).toEqual({
    ok: false,
    error: 'You do not have permission to add dates',
  });
  expect(databases.createDocument).toHaveBeenCalledTimes(1);
  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
});

it('exposes non-permission write errors on the context', async () => {
  databases.listDocuments.mockResolvedValue({ documents: [makeDate(1)] });
  databases.updateDocument.mockRejectedValue(new Error('network down'));

  renderProvider();

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });

  let result;
  await act(async () => {
    result = await latestContext.update('date-1', { title: 'Broken' });
  });

  expect(result).toEqual({ ok: false, error: 'network down' });
  expect(latestContext.error).toBe('network down');
  expect(latestContext.hasPermission).toBe(true);
});
