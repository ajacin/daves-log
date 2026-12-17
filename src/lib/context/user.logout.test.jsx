import React from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { UserProvider, useUser } from './user';

const mockNavigate = jest.fn();

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

jest.mock('../appwrite', () => ({
  account: {
    get: jest.fn(),
    deleteSession: jest.fn(),
    createEmailSession: jest.fn(),
  },
}));

jest.mock('../offline/db', () => ({
  deleteOfflineDatabase: jest.fn(),
}));

jest.mock('../query/storage', () => ({
  deleteUserQueryCache: jest.fn(),
}));

const { account } = require('../appwrite');
const { deleteOfflineDatabase } = require('../offline/db');
const { deleteUserQueryCache } = require('../query/storage');

let latestUser;

function Probe() {
  latestUser = useUser();
  return (
    <div data-testid="user">
      {latestUser.current ? latestUser.current.$id : 'signed-out'}
    </div>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  latestUser = null;
  account.get.mockResolvedValue({ $id: 'user-1', name: 'Test User' });
  account.deleteSession.mockResolvedValue({});
  deleteOfflineDatabase.mockResolvedValue(undefined);
  deleteUserQueryCache.mockResolvedValue(undefined);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  console.error.mockRestore();
});

async function renderSignedIn() {
  render(
    <UserProvider>
      <Probe />
    </UserProvider>
  );
  await waitFor(() => {
    expect(screen.getByTestId('user')).toHaveTextContent('user-1');
  });
}

it('clears the offline database and persisted query cache on logout', async () => {
  await renderSignedIn();

  await act(async () => {
    await latestUser.logout();
  });

  expect(account.deleteSession).toHaveBeenCalledWith('current');
  expect(deleteOfflineDatabase).toHaveBeenCalledWith('user-1');
  expect(deleteUserQueryCache).toHaveBeenCalledWith('user-1');
  expect(screen.getByTestId('user')).toHaveTextContent('signed-out');
  expect(mockNavigate).toHaveBeenCalledWith('/');
});

it('still logs out if clearing one local cache fails', async () => {
  await renderSignedIn();
  deleteOfflineDatabase.mockRejectedValueOnce(new Error('idb blocked'));

  await act(async () => {
    await expect(latestUser.logout()).resolves.toBeUndefined();
  });

  expect(deleteOfflineDatabase).toHaveBeenCalledWith('user-1');
  expect(deleteUserQueryCache).toHaveBeenCalledWith('user-1');
  expect(screen.getByTestId('user')).toHaveTextContent('signed-out');
});
