import { renderHook } from '@testing-library/react';

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn(), dismiss: jest.fn() },
  toast: { success: jest.fn(), error: jest.fn(), dismiss: jest.fn() },
}));

jest.mock('../lib/context/ideas', () => ({
  useIdeas: () => mockIdeas,
}));

jest.mock('../lib/context/user', () => ({
  useUser: () => ({ current: { $id: 'user-1', name: 'Test User' } }),
}));

jest.mock('./useOnlineStatus', () => ({
  useOnlineStatus: () => true,
}));

jest.mock('../lib/offline/shoppingSync', () => ({
  cacheShoppingFromServer: jest.fn(),
  flushShoppingSync: jest.fn(),
  getPendingSyncCount: jest.fn(),
  loadCachedShopping: jest.fn(),
  offlineAddShoppingItem: jest.fn(),
  offlineDeleteShoppingItem: jest.fn(),
  offlineToggleShoppingItem: jest.fn(),
}));

jest.mock('../lib/offline/db', () => ({
  deleteLegacyOfflineDatabase: jest.fn(),
}));

const shoppingSync = require('../lib/offline/shoppingSync');
const db = require('../lib/offline/db');
const { useShoppingOffline } = require('./useShoppingOffline');

let mockIdeas;

function makeIdeas(overrides = {}) {
  return {
    current: [],
    hasLoaded: false,
    isLoading: false,
    init: jest.fn().mockResolvedValue(undefined),
    add: jest.fn().mockResolvedValue(true),
    remove: jest.fn().mockResolvedValue(true),
    toggleComplete: jest.fn().mockResolvedValue(true),
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  db.deleteLegacyOfflineDatabase.mockResolvedValue(undefined);
  shoppingSync.cacheShoppingFromServer.mockResolvedValue(undefined);
  shoppingSync.flushShoppingSync.mockResolvedValue({ synced: 0, failed: 0 });
  shoppingSync.getPendingSyncCount.mockResolvedValue(0);
  shoppingSync.loadCachedShopping.mockResolvedValue([]);
  shoppingSync.offlineAddShoppingItem.mockResolvedValue(undefined);
  shoppingSync.offlineDeleteShoppingItem.mockResolvedValue(undefined);
  shoppingSync.offlineToggleShoppingItem.mockResolvedValue(undefined);
});

it('calls init once while unloaded and ignores recreated context values', () => {
  const init = jest.fn().mockResolvedValue(undefined);
  mockIdeas = makeIdeas({ hasLoaded: false, init });

  const { rerender } = renderHook(() => useShoppingOffline());
  expect(init).toHaveBeenCalledTimes(1);

  // Provider re-renders create a new context object; the hook must only depend
  // on the primitives hasLoaded / stable init, not the object itself.
  mockIdeas = makeIdeas({ hasLoaded: false, init });
  rerender();
  rerender();
  expect(init).toHaveBeenCalledTimes(1);
});

it('does not fetch when tasks are already loaded', () => {
  const init = jest.fn().mockResolvedValue(undefined);
  mockIdeas = makeIdeas({ hasLoaded: true, init });

  const { rerender } = renderHook(() => useShoppingOffline());
  mockIdeas = makeIdeas({ hasLoaded: true, init });
  rerender();

  expect(init).not.toHaveBeenCalled();
});
