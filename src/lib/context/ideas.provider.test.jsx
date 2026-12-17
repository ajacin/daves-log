import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { IdeasProvider, useIdeas } from './ideas';
import { databases } from '../appwrite';

jest.mock('../appwrite', () => ({
  databases: { listDocuments: jest.fn() },
}));

const mockUser = { $id: 'user-1', name: 'Test User' };

jest.mock('./user', () => ({
  useUser: () => ({ current: mockUser }),
}));

jest.mock('./workspaces', () => ({
  useWorkspaces: {
    getState: () => ({
      getWorkspace: () => null,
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

beforeEach(() => {
  jest.clearAllMocks();
  latestContext = null;
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  console.error.mockRestore();
});

it('shares one in-flight init across concurrent callers', async () => {
  let resolvePage;
  databases.listDocuments.mockImplementation(
    () =>
      new Promise((resolve) => {
        resolvePage = resolve;
      })
  );

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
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
  expect(screen.getByTestId('state')).toHaveTextContent('true|0');
});

it('does not re-init in a loop after an empty successful load', async () => {
  databases.listDocuments.mockResolvedValue({ documents: [] });

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|0');
  });
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(databases.listDocuments).toHaveBeenCalledTimes(1);
});

it('keeps existing tasks and marks loaded when a refresh fails', async () => {
  const task = {
    $id: 'task-1',
    title: 'Existing task',
    completed: false,
    $createdAt: new Date().toISOString(),
    workspaceId: 'personal_user-1',
  };
  databases.listDocuments.mockResolvedValueOnce({ documents: [task] });

  render(
    <IdeasProvider>
      <Probe />
    </IdeasProvider>
  );

  await waitFor(() => {
    expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  });

  databases.listDocuments.mockRejectedValueOnce(new Error('quota exceeded'));
  await act(async () => {
    await latestContext.init();
  });

  expect(screen.getByTestId('state')).toHaveTextContent('true|1');
  expect(databases.listDocuments).toHaveBeenCalledTimes(2);
});
