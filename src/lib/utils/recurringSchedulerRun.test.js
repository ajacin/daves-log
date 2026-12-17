jest.mock("../../../netlify/lib/appwrite", () => {
  const actual = jest.requireActual(
    "../../../netlify/lib/appwrite"
  );

  return {
    query: actual.query,
    taskPermissions: jest.fn(() => ['read("user:u1")']),
    appwrite: {
      apiKey: "test-key",
      project: "test-project",
      databaseId: "test-db",
      ideasCollectionId: "ideas",
      workspacesCollectionId: "workspaces",
      listDocuments: jest.fn(),
      createDocument: jest.fn(),
      updateDocument: jest.fn(),
      isConflict: (error) => error.code === 409,
    },
  };
});

const {
  appwrite,
} = require("../../../netlify/lib/appwrite");
const { __test: scheduler } = require("../../../netlify/functions/recurring-scheduler");

const workspace = {
  $id: "ws1",
  ownerId: "u1",
  visibility: "private",
};

function root(overrides = {}) {
  return {
    $id: "root1",
    userId: "u1",
    userName: "Test User",
    title: "Daily task",
    recurrence: "daily",
    dueDate: "2026-12-01",
    seriesTimezone: "UTC",
    workspaceId: "ws1",
    nextDueFor: "2026-12-08",
    isSeriesRoot: true,
    active: true,
    completed: true,
    ...overrides,
  };
}

function mockList({ due, uninitialized = [], open = [] }) {
  appwrite.listDocuments.mockImplementation(
    (collectionId, queries) => {
      if (collectionId === "workspaces") {
        return Promise.resolve({ documents: [workspace] });
      }
      if (queries.some((q) => q.startsWith("isNull"))) {
        return Promise.resolve({ documents: uninitialized });
      }
      if (queries.some((q) => q.startsWith("lessThanEqual"))) {
        return Promise.resolve({ documents: due });
      }
      if (queries.some((q) => q.startsWith('equal("completed"'))) {
        return Promise.resolve({ documents: open });
      }
      return Promise.resolve({ documents: [] });
    }
  );
}

describe("recurring scheduler run", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockList({ due: [root()] });
    appwrite.createDocument.mockResolvedValue({});
    appwrite.updateDocument.mockResolvedValue({});
  });

  test("creates every due occurrence and advances the cursor", async () => {
    const summary = await scheduler.run(
      new Date("2026-12-09T12:00:00.000Z")
    );

    expect(summary.created).toBe(2);
    expect(summary.collisions).toBe(0);
    expect(appwrite.createDocument).toHaveBeenCalledTimes(2);

    const ids = appwrite.createDocument.mock.calls.map((call) => call[1]);
    expect(ids).toEqual([
      "rroot1_20261208",
      "rroot1_20261209",
    ]);

    expect(appwrite.updateDocument).toHaveBeenCalledWith(
      "ideas",
      "root1",
      { nextDueFor: "2026-12-10" }
    );
  });

  test("treats a 409 as already created and keeps advancing", async () => {
    appwrite.createDocument.mockImplementation((collection, documentId) => {
      if (documentId === "rroot1_20261208") {
        return Promise.reject({ code: 409 });
      }
      return Promise.resolve({});
    });

    const summary = await scheduler.run(
      new Date("2026-12-09T12:00:00.000Z")
    );

    expect(summary.collisions).toBe(1);
    expect(summary.created).toBe(1);
    expect(appwrite.createDocument).toHaveBeenCalledTimes(2);
    expect(appwrite.updateDocument).toHaveBeenCalledWith(
      "ideas",
      "root1",
      { nextDueFor: "2026-12-10" }
    );
  });

  test("does not advance the cursor or create when the create fails", async () => {
    appwrite.createDocument.mockRejectedValue({ code: 500 });

    const summary = await scheduler.run(
      new Date("2026-12-09T12:00:00.000Z")
    );

    expect(summary.failed).toBe(1);
    expect(appwrite.createDocument).toHaveBeenCalledTimes(1);
    expect(appwrite.updateDocument).not.toHaveBeenCalled();
  });

  test("leaves future occurrences for a later run", async () => {
    mockList({ due: [root({ nextDueFor: "2026-12-20" })] });

    const summary = await scheduler.run(
      new Date("2026-12-09T12:00:00.000Z")
    );

    // The due query still returns the row, but its local today check skips it.
    expect(summary.created).toBe(0);
    expect(appwrite.createDocument).not.toHaveBeenCalled();
    expect(appwrite.updateDocument).not.toHaveBeenCalled();
  });

  test("initializes a root without a cursor and skips the backlog", async () => {
    mockList({
      due: [],
      uninitialized: [
        root({ nextDueFor: undefined, dueDate: "2026-11-01" }),
      ],
    });

    const summary = await scheduler.run(
      new Date("2026-12-09T12:00:00.000Z")
    );

    expect(summary.initialized).toBe(1);
    expect(appwrite.createDocument).not.toHaveBeenCalled();
    expect(appwrite.updateDocument).toHaveBeenCalledWith(
      "ideas",
      "root1",
      expect.objectContaining({ nextDueFor: "2026-12-09" })
    );
  });

  test("uses the series timezone to decide when its day starts", async () => {
    // 02:00 UTC on Dec 9 is still Dec 8 in Los Angeles.
    mockList({
      due: [
        root({
          seriesTimezone: "America/Los_Angeles",
          nextDueFor: "2026-12-08",
        }),
      ],
    });

    const summary = await scheduler.run(
      new Date("2026-12-09T02:00:00.000Z")
    );

    expect(summary.created).toBe(1);
    expect(appwrite.createDocument).toHaveBeenCalledTimes(1);
    expect(appwrite.updateDocument).toHaveBeenCalledWith(
      "ideas",
      "root1",
      { nextDueFor: "2026-12-09" }
    );
  });

  test("waits while the root occurrence itself is still open", async () => {
    mockList({
      due: [root({ completed: false, nextDueFor: "2026-12-08" })],
    });

    const summary = await scheduler.run(
      new Date("2026-12-09T12:00:00.000Z")
    );

    expect(summary.created).toBe(0);
    expect(summary.blocked).toBe(1);
    expect(appwrite.createDocument).not.toHaveBeenCalled();
    expect(appwrite.updateDocument).toHaveBeenCalledWith(
      "ideas",
      "root1",
      { nextDueFor: "2026-12-10" }
    );
  });

  test("waits while an earlier occurrence is still open and skips missed dates", async () => {
    mockList({
      due: [root()],
      open: [{ $id: "69999999999999999999", completed: false }],
    });

    const summary = await scheduler.run(
      new Date("2026-12-09T12:00:00.000Z")
    );

    expect(summary.created).toBe(0);
    expect(summary.blocked).toBe(1);
    expect(appwrite.createDocument).not.toHaveBeenCalled();
    expect(appwrite.updateDocument).toHaveBeenCalledWith(
      "ideas",
      "root1",
      { nextDueFor: "2026-12-10" }
    );
  });

  test("bounds hourly reads and performs zero writes when nothing is due", async () => {
    let workspacePages = 0;
    appwrite.listDocuments.mockImplementation((collectionId, queries) => {
      if (collectionId === "workspaces") {
        workspacePages += 1;
        const size = workspacePages < 3 ? 100 : 50;
        return Promise.resolve({
          documents: Array.from({ length: size }, (_, i) => ({
            $id: `ws-${workspacePages}-${i}`,
          })),
        });
      }
      if (queries.some((q) => q.startsWith("isNull"))) {
        return Promise.resolve({ documents: [] });
      }
      if (queries.some((q) => q.startsWith("lessThanEqual"))) {
        return Promise.resolve({ documents: [] });
      }
      return Promise.resolve({ documents: [] });
    });

    const summary = await scheduler.run(
      new Date("2026-12-09T12:00:00.000Z")
    );

    // 250 workspaces = 3 pages; plus one uninitialized query and one due query.
    expect(workspacePages).toBe(3);
    expect(appwrite.listDocuments).toHaveBeenCalledTimes(5);
    expect(appwrite.createDocument).not.toHaveBeenCalled();
    expect(appwrite.updateDocument).not.toHaveBeenCalled();
    expect(summary.created).toBe(0);
    expect(summary.initialized).toBe(0);
    expect(summary.failed).toBe(0);
  });
});
