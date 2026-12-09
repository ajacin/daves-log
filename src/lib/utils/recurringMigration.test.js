jest.mock("../../../netlify/lib/appwrite", () => {
  return {
    query: {
      equal: () => "",
      limit: () => "",
      offset: () => "",
    },
    appwrite: {
      apiKey: "test-key",
      project: "test-project",
      databaseId: "test-db",
      ideasCollectionId: "ideas",
      listDocuments: jest.fn(),
      updateDocument: jest.fn(),
    },
  };
});

const { appwrite } = require("../../../netlify/lib/appwrite");
const {
  __test: migration,
} = require("../../../netlify/functions/migrate-recurring-series-background");

const tasks = [
  {
    $id: "root1",
    title: "Weekly report",
    recurrence: "weekly",
    dueDate: "2026-11-01",
    $createdAt: "2026-10-30T10:00:00.000Z",
    userId: "u1",
    workspaceId: "ws1",
  },
  {
    $id: "occ1",
    title: "Weekly report",
    recurrence: "weekly",
    dueDate: "2026-11-08",
    $createdAt: "2026-11-02T10:00:00.000Z",
    userId: "u1",
    parentTaskId: "root1",
  },
  {
    $id: "occ2",
    title: "Weekly report",
    recurrence: "weekly",
    dueDate: "2026-11-15",
    $createdAt: "2026-11-09T10:00:00.000Z",
    userId: "u1",
    parentTaskId: "root1",
  },
  {
    $id: "plain",
    title: "One-off task",
    completed: false,
    userId: "u1",
    workspaceId: "ws1",
  },
];

describe("recurring migration", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-12-09T12:00:00.000Z"));
    jest.clearAllMocks();
    appwrite.listDocuments.mockResolvedValue({ documents: tasks });
    appwrite.updateDocument.mockResolvedValue({});
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test("marks the chain root as a series and seeds the next date", async () => {
    const summary = await migration.migrate();

    expect(summary.series).toBe(1);
    expect(summary.updatedRoots).toBe(1);
    expect(summary.updatedOccurrences).toBe(2);

    expect(appwrite.updateDocument).toHaveBeenCalledWith(
      "ideas",
      "root1",
      expect.objectContaining({
        seriesId: "root1",
        isSeriesRoot: true,
        active: true,
        seriesTimezone: "UTC",
        scheduledFor: "2026-11-01",
        nextDueFor: "2026-12-13",
      })
    );

    expect(appwrite.updateDocument).toHaveBeenCalledWith(
      "ideas",
      "occ1",
      {
        seriesId: "root1",
        isSeriesRoot: false,
        scheduledFor: "2026-11-08",
      }
    );
    expect(appwrite.updateDocument).toHaveBeenCalledWith(
      "ideas",
      "occ2",
      {
        seriesId: "root1",
        isSeriesRoot: false,
        scheduledFor: "2026-11-15",
      }
    );
    expect(appwrite.updateDocument).not.toHaveBeenCalledWith(
      "ideas",
      "plain",
      expect.anything()
    );
  });

  test("reports duplicate occurrences without deleting anything", async () => {
    appwrite.listDocuments.mockResolvedValue({
      documents: [
        ...tasks,
        {
          $id: "occ1dupe",
          title: "Weekly report",
          recurrence: "weekly",
          dueDate: "2026-11-08",
          userId: "u1",
          parentTaskId: "root1",
        },
      ],
    });

    const summary = await migration.migrate();

    expect(summary.duplicates).toEqual([
      { rootId: "root1", scheduledFor: "2026-11-08" },
    ]);
  });
});
