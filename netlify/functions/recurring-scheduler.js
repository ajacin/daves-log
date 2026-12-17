/**
 * Netlify scheduled function: generates recurring task occurrences.
 *
 * Schedule: `@hourly` (see netlify.toml). Runs in UTC; "today" is computed in
 * each series' timezone so a single schedule works for every user.
 *
 * Design:
 * - The series root task carries the recurrence rule and a `nextDueFor` cursor.
 * - Occurrences are inserted with a deterministic document ID derived from the
 *   series and scheduled date, so retries, overlapping runs, and duplicate
 *   invocations cannot create duplicates (409 = already created).
 * - The cursor advances only after each occurrence is confirmed (created or
 *   already present). A failed run leaves the cursor in place and the next run
 *   resumes safely.
 * - Bounded work per run: process at most RECURRING_BATCH_SIZE due series and
 *   at most RECURRING_MAX_CATCHUP dates per series, then continue next hour.
 */

const crypto = require("crypto");
const {
  appwrite,
  query,
  taskPermissions,
} = require("../lib/appwrite");
const {
  addDays,
  anchorOf,
  firstOnOrAfter,
  isRecurrenceRule,
  nextOccurrence,
  normalizeDateOnly,
  todayInTimezone,
  utcDateOnly,
} = require("../lib/recurrence");

const ENABLED = process.env.RECURRING_SCHEDULER_ENABLED === "true";
const DEFAULT_TIMEZONE = process.env.RECURRING_DEFAULT_TIMEZONE || "UTC";
const BATCH_SIZE = clampInt(process.env.RECURRING_BATCH_SIZE, 50, 1, 200);
const MAX_CATCHUP = clampInt(process.env.RECURRING_MAX_CATCHUP, 31, 1, 366);
// Keep a run inside the 30s scheduled-function limit even when many series
// need catch-up. The remaining work resumes on the next hourly run.
const MAX_ATTEMPTS = clampInt(
  process.env.RECURRING_MAX_CREATES,
  100,
  1,
  1000
);
const MAX_UNINITIALIZED = 20;

function clampInt(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

function resolveTimezone(timeZone) {
  if (!timeZone) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return timeZone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function occurrenceDocumentId(seriesId, scheduledFor) {
  const date = scheduledFor.replace(/-/g, "");
  const readable = `r${seriesId}_${date}`;
  const validAppwriteId = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
  if (readable.length <= 36 && validAppwriteId.test(readable)) {
    return readable;
  }

  const digest = crypto
    .createHash("sha1")
    .update(seriesId)
    .digest("hex")
    .slice(0, 16);
  return `r${digest}_${date}`;
}

function normalizeTags(value) {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeSeverity(value) {
  const severity = Number(value);
  return Number.isInteger(severity) && severity >= 1 && severity <= 4
    ? severity
    : 1;
}

function seriesAnchorDate(root, fallbackDate) {
  return (
    normalizeDateOnly(root.dueDate) ||
    normalizeDateOnly(root.scheduledFor) ||
    normalizeDateOnly(root.$createdAt) ||
    fallbackDate
  );
}

/**
 * Fetch workspace rows only for series that actually need to create an
 * occurrence, and cache them for the rest of the run. Previously every hourly
 * run paged the entire workspaces table even when nothing was due.
 */
function createWorkspaceLoader() {
  const cache = new Map();

  return async function getWorkspace(workspaceId) {
    if (cache.has(workspaceId)) return cache.get(workspaceId);

    try {
      const workspace = await appwrite.getDocument(
        appwrite.workspacesCollectionId,
        workspaceId
      );
      cache.set(workspaceId, workspace);
      return workspace;
    } catch (error) {
      if (error.status === 404 || error.code === 404) {
        cache.set(workspaceId, null);
        return null;
      }
      throw error;
    }
  };
}

async function listRoots(queries) {
  const page = await appwrite.listDocuments(
    appwrite.ideasCollectionId,
    queries
  );
  return page.documents || [];
}

/**
 * Roots created by the app have no cursor yet. Initialize it to the first
 * scheduled date on/after today so a task created weeks ago does not backfill
 * its whole history the moment the scheduler is enabled.
 */
async function initializeRoot(root, now) {
  if (!isRecurrenceRule(root.recurrence)) {
    throw new Error(`unsupported recurrence "${root.recurrence}"`);
  }

  const timeZone = resolveTimezone(root.seriesTimezone);
  const today = todayInTimezone(timeZone, now);
  const anchorDate = seriesAnchorDate(root, utcDateOnly(now));
  const anchor = anchorOf(anchorDate);
  const expectedNext = nextOccurrence(anchorDate, root.recurrence, anchor);
  if (!expectedNext) {
    throw new Error("recurrence did not advance from series anchor");
  }

  const nextDueFor = firstOnOrAfter(
    expectedNext,
    root.recurrence,
    anchor,
    today
  );

  await appwrite.updateDocument(appwrite.ideasCollectionId, root.$id, {
    seriesId: root.$id,
    isSeriesRoot: true,
    active: true,
    seriesTimezone: timeZone,
    scheduledFor:
      normalizeDateOnly(root.dueDate) ||
      normalizeDateOnly(root.scheduledFor) ||
      null,
    nextDueFor,
  });

  return nextDueFor;
}

function buildOccurrenceData(root, scheduledFor) {
  const tags = normalizeTags(root.tags);
  if (!tags.includes("recurring")) tags.push("recurring");

  return {
    userId: root.userId,
    userName: root.userName || "",
    title: root.title,
    description: root.description || "",
    entryDate: new Date().toISOString(),
    tags,
    dueDate: scheduledFor,
    completed: false,
    completedAt: null,
    status: null,
    recurrence: root.recurrence,
    severity: normalizeSeverity(root.severity),
    workspaceId: root.workspaceId,
    parentTaskId: root.$id,
    seriesId: root.$id,
    scheduledFor,
    isSeriesRoot: false,
    subtasks: null,
  };
}

/**
 * A series should never have more than one open occurrence waiting for the
 * user. If the root or any occurrence it spawned is still incomplete, the
 * series is paused until the user completes it; generating another one just
 * stacks uncompleted copies of the same task on the board.
 */
async function hasOpenOccurrence(root) {
  if (!root.completed) return true;

  const page = await appwrite.listDocuments(appwrite.ideasCollectionId, [
    query.equal("seriesId", [root.$id]),
    query.equal("completed", [false]),
    query.limit(1),
  ]);
  return (page.documents || []).length > 0;
}

async function processRoot(root, getWorkspace, now, summary) {
  if (!isRecurrenceRule(root.recurrence)) {
    throw new Error(`unsupported recurrence "${root.recurrence}"`);
  }

  let cursor = normalizeDateOnly(root.nextDueFor);
  if (!cursor) {
    await initializeRoot(root, now);
    summary.initialized += 1;
    return;
  }

  const timeZone = resolveTimezone(root.seriesTimezone);
  const today = todayInTimezone(timeZone, now);
  const anchorDate = seriesAnchorDate(root, utcDateOnly(now));
  const anchor = anchorOf(anchorDate);
  const initialCursor = cursor;

  if (await hasOpenOccurrence(root)) {
    // Skip missed periods instead of backfilling them once the pending
    // occurrence is completed.
    while (cursor && cursor <= today) {
      const next = nextOccurrence(cursor, root.recurrence, anchor);
      if (!next || next <= cursor) {
        throw new Error("recurrence did not advance");
      }
      cursor = next;
    }
    if (cursor !== initialCursor) {
      await appwrite.updateDocument(appwrite.ideasCollectionId, root.$id, {
        nextDueFor: cursor,
      });
    }
    summary.blocked += 1;
    return;
  }

  const workspaceId =
    root.workspaceId ||
    (root.userId ? `personal_${root.userId}` : null);
  if (!workspaceId) {
    throw new Error("series has no workspaceId and no userId");
  }

  const workspace = await getWorkspace(workspaceId);
  if (!workspace) {
    throw new Error(`workspace "${workspaceId}" not found`);
  }
  if (!root.userId) {
    throw new Error("series has no userId");
  }

  const permissions = taskPermissions(workspace, root.userId);
  let processed = 0;

  while (
    cursor &&
    cursor <= today &&
    processed < MAX_CATCHUP &&
    summary.attempts < MAX_ATTEMPTS
  ) {
    const documentId = occurrenceDocumentId(root.$id, cursor);
    const data = buildOccurrenceData(root, cursor);

    try {
      await appwrite.createDocument(
        appwrite.ideasCollectionId,
        documentId,
        data,
        permissions
      );
      summary.created += 1;
    } catch (error) {
      if (!appwrite.isConflict(error)) throw error;
      summary.collisions += 1;
    }

    summary.attempts += 1;
    const next = nextOccurrence(cursor, root.recurrence, anchor);
    if (!next || next <= cursor) {
      throw new Error("recurrence did not advance");
    }
    cursor = next;
    processed += 1;
  }

  if (cursor !== initialCursor) {
    await appwrite.updateDocument(appwrite.ideasCollectionId, root.$id, {
      nextDueFor: cursor,
    });
  }

  if (cursor && cursor <= today) {
    summary.backlogged += 1;
  }
}

async function run(now = new Date()) {
  const summary = {
    initialized: 0,
    created: 0,
    collisions: 0,
    attempts: 0,
    backlogged: 0,
    blocked: 0,
    failed: 0,
  };

  const utcToday = utcDateOnly(now);
  // Cover every timezone: at UTC `T`, the furthest-ahead zone may already be
  // on `T + 1`. Each root is still checked against its own local today.
  const maxDueDate = addDays(utcToday, 1);

  const getWorkspace = createWorkspaceLoader();

  const uninitialized = await listRoots([
    query.equal("isSeriesRoot", [true]),
    query.equal("active", [true]),
    query.isNull("nextDueFor"),
    query.limit(MAX_UNINITIALIZED),
  ]);

  for (const root of uninitialized) {
    try {
      await initializeRoot(root, now);
      summary.initialized += 1;
    } catch (error) {
      summary.failed += 1;
      console.error(
        `[recurring-scheduler] init failed for ${root.$id}:`,
        error.message
      );
    }
  }

  const dueRoots = await listRoots([
    query.equal("isSeriesRoot", [true]),
    query.equal("active", [true]),
    query.lessThanEqual("nextDueFor", [maxDueDate]),
    query.orderAsc("nextDueFor"),
    query.limit(BATCH_SIZE),
  ]);

  for (const root of dueRoots) {
    if (summary.attempts >= MAX_ATTEMPTS) {
      summary.truncated = true;
      break;
    }
    try {
      await processRoot(root, getWorkspace, now, summary);
    } catch (error) {
      summary.failed += 1;
      console.error(
        `[recurring-scheduler] series ${root.$id} (${root.title}):`,
        error.message
      );
    }
  }

  return summary;
}

exports.handler = async () => {
  if (!ENABLED) {
    console.log(
      "[recurring-scheduler] disabled (set RECURRING_SCHEDULER_ENABLED=true)"
    );
    return { statusCode: 200 };
  }

  if (
    !appwrite.apiKey ||
    !appwrite.project ||
    !appwrite.databaseId ||
    !appwrite.ideasCollectionId ||
    !appwrite.workspacesCollectionId
  ) {
    console.error("[recurring-scheduler] missing Appwrite environment variables");
    return { statusCode: 500 };
  }

  try {
    const summary = await run();
    console.log("[recurring-scheduler]", JSON.stringify(summary));
    return { statusCode: 200 };
  } catch (error) {
    console.error("[recurring-scheduler] run failed:", error);
    return { statusCode: 500 };
  }
};

exports.__test = {
  run,
  occurrenceDocumentId,
  buildOccurrenceData,
  hasOpenOccurrence,
  normalizeTags,
  normalizeSeverity,
  seriesAnchorDate,
};
