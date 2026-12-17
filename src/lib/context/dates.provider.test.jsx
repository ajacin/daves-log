import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';

process.env.REACT_APP_COLLECTION_ID_IMPORTANT_DATES = 'test-important-dates';

jest.mock('../appwrite', () => ({
  databases: {
    listDocuments: jest.fn(),
    createDocument: jest.fn(),
    updateDocument: jest.fn(),
    deleteDocument: jest.fn(),
  },
}));

jest.mock('./user', () => {
  const user = { $id: 'user-1', name: 'Test User' };
  return { useUser: () => ({ current: user }) };
});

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

let latestContext;

function Probe() {
  latestContext = useDates();
  return (
    <div data-testid="state">
      {String(latestContext.isLoading)}|{latestContext.current.length}
    </div>
  );
}

function makeDate(index) {
  return {
    $id: `date-${index}`,
    title: `Date ${index}`,
    monthDay: '01-01',
    eventType: 'birthday',
    recurrence: 'yearly',
    active: true,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  latestContext = null;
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

  render(
    <DatesProvider>
      <Probe />
    </DatesProvider>
  );

  expect(databases.listDocuments).toHaveBeenCalledTimes(1);

  const second = latestContext.init();
  const third = latestContext.init();
  expect(databases.listDocuments).toHaveBeenCalledTimes(1);

  await act(async () => {
    resolvePage({ documents: [] });
    await Promise.all([second, third]);
  });

  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId('state')).toHaveTextContent('false|0');
  expect(databases.createDocument).not.toHaveBeenCalled();
  expect(databases.updateDocument).not.toHaveBeenCalled();
  expect(databases.deleteDocument).not.toHaveBeenCalled();
});

it('reads 150 dates in exactly 2 pages and performs zero writes', async () => {
  const allDates = Array.from({ length: 150 }, (_, i) => makeDate(i));
  databases.listDocuments
    .mockResolvedValueOnce({ documents: allDates.slice(0, 100) })
    .mockResolvedValueOnce({ documents: allDates.slice(100) });

  render(
    <DatesProvider>
      <Probe />
    </DatesProvider>
  );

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

  const { rerender } = render(
    <DatesProvider>
      <Probe />
    </DatesProvider>
  );

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('false|1');
  });

  rerender(
    <DatesProvider>
      <Probe />
    </DatesProvider>
  );
  rerender(
    <DatesProvider>
      <Probe />
    </DatesProvider>
  );

  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
});
