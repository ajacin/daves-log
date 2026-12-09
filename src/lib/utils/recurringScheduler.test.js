const {
  __test: schedulerTest,
} = require("../../../netlify/functions/recurring-scheduler");
const {
  __test: migrationTest,
} = require("../../../netlify/functions/migrate-recurring-series-background");

describe("occurrenceDocumentId", () => {
  test("is deterministic from series and date", () => {
    const id = schedulerTest.occurrenceDocumentId("series123", "2026-12-09");
    expect(id).toBe("rseries123_20261209");
    expect(schedulerTest.occurrenceDocumentId("series123", "2026-12-09")).toBe(
      id
    );
    expect(schedulerTest.occurrenceDocumentId("series123", "2026-12-10")).not.toBe(
      id
    );
  });

  test("stays within Appwrite's 36-character limit for long series ids", () => {
    const longSeriesId = "x".repeat(36);
    const id = schedulerTest.occurrenceDocumentId(longSeriesId, "2026-12-09");

    expect(id.length).toBeLessThanOrEqual(36);
    expect(id).toMatch(/^r[0-9a-f]{16}_20261209$/);
    expect(schedulerTest.occurrenceDocumentId(longSeriesId, "2026-12-09")).toBe(
      id
    );
  });

  test("hashes ids containing characters Appwrite rejects", () => {
    const id = schedulerTest.occurrenceDocumentId("series/with:bad", "2026-12-09");

    expect(id).toMatch(/^r[0-9a-f]{16}_20261209$/);
  });
});

describe("buildOccurrenceData", () => {
  const root = {
    $id: "series123",
    userId: "user1",
    userName: "Test User",
    title: "Pay rent",
    description: "Monthly bill",
    tags: ["bills"],
    recurrence: "monthly",
    severity: 2,
    workspaceId: "personal_user1",
  };

  test("creates an incomplete occurrence tied to its series", () => {
    const data = schedulerTest.buildOccurrenceData(root, "2026-12-09");

    expect(data).toMatchObject({
      userId: "user1",
      title: "Pay rent",
      description: "Monthly bill",
      dueDate: "2026-12-09",
      completed: false,
      completedAt: null,
      recurrence: "monthly",
      severity: 2,
      workspaceId: "personal_user1",
      parentTaskId: "series123",
      seriesId: "series123",
      scheduledFor: "2026-12-09",
      isSeriesRoot: false,
      subtasks: null,
    });
    expect(data.tags).toEqual(expect.arrayContaining(["bills", "recurring"]));
  });

  test("defaults invalid severity and tolerates JSON tags", () => {
    const data = schedulerTest.buildOccurrenceData(
      { ...root, severity: "urgent", tags: '["home","recurring"]' },
      "2026-12-09"
    );

    expect(data.severity).toBe(1);
    expect(data.tags.filter((tag) => tag === "recurring")).toHaveLength(1);
    expect(data.tags).toContain("home");
  });
});

describe("migration root resolution", () => {
  const tasksById = new Map([
    ["a", { $id: "a", parentTaskId: null }],
    ["b", { $id: "b", parentTaskId: "a" }],
    ["c", { $id: "c", parentTaskId: "b" }],
  ]);

  test("walks parentTaskId chains to the root", () => {
    expect(migrationTest.rootIdFor(tasksById.get("c"), tasksById)).toBe("a");
    expect(migrationTest.rootIdFor(tasksById.get("a"), tasksById)).toBe("a");
  });

  test("returns the task itself when the parent is missing", () => {
    expect(
      migrationTest.rootIdFor({ $id: "d", parentTaskId: "missing" }, tasksById)
    ).toBe("d");
  });

  test("does not loop on cyclic parent references", () => {
    const cyclic = new Map([
      ["x", { $id: "x", parentTaskId: "y" }],
      ["y", { $id: "y", parentTaskId: "x" }],
    ]);

    expect(["x", "y"]).toContain(
      migrationTest.rootIdFor(cyclic.get("x"), cyclic)
    );
  });

  test("latestDate returns the greatest ISO date", () => {
    expect(
      migrationTest.latestDate([
        "2026-01-01",
        null,
        "2026-12-09",
        "2026-06-15",
      ])
    ).toBe("2026-12-09");
    expect(migrationTest.latestDate([null, undefined])).toBeNull();
  });
});
