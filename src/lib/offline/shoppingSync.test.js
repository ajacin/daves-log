jest.mock('./db', () => ({
  addSyncOp: jest.fn(),
  createLocalId: jest.fn(),
  deleteShoppingItem: jest.fn(),
  getAllShoppingItems: jest.fn(),
  getPendingSyncCount: jest.fn(),
  getSyncQueue: jest.fn(),
  isLocalId: jest.fn(),
  putShoppingItem: jest.fn(),
  replaceShoppingItems: jest.fn(),
  removeSyncOp: jest.fn(),
}));

const db = require('./db');
const { flushShoppingSync } = require('./shoppingSync');

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: true,
  });
  db.deleteShoppingItem.mockResolvedValue(undefined);
  db.removeSyncOp.mockResolvedValue(undefined);
  db.getSyncQueue.mockResolvedValue([]);
});

it('flushes offline mutations without re-reading the task collection', async () => {
  db.getSyncQueue.mockResolvedValue([
    {
      id: 'op-1',
      op: 'create',
      localId: 'local_1',
      payload: { title: 'Milk', workspaceId: 'shopping' },
    },
  ]);
  const ideas = {
    add: jest.fn().mockResolvedValue(true),
    update: jest.fn().mockResolvedValue(true),
    remove: jest.fn().mockResolvedValue(true),
    init: jest.fn(),
  };

  const result = await flushShoppingSync('user-1', ideas);

  expect(result).toEqual({ synced: 1, failed: 0 });
  expect(ideas.add).toHaveBeenCalledTimes(1);
  expect(ideas.init).not.toHaveBeenCalled();
  expect(db.deleteShoppingItem).toHaveBeenCalledWith('user-1', 'local_1');
  expect(db.removeSyncOp).toHaveBeenCalledWith('user-1', 'op-1');
});

it('does nothing and does not fetch when the queue is empty', async () => {
  const ideas = {
    add: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    init: jest.fn(),
  };

  const result = await flushShoppingSync('user-1', ideas);

  expect(result).toEqual({ synced: 0, failed: 0 });
  expect(ideas.init).not.toHaveBeenCalled();
});
