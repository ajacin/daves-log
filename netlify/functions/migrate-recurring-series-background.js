/**
 * Netlify background function: migrate existing recurring tasks to series.
 *
 * Invoke once after deploying and after adding the recurring-task attributes:
 *   curl -X POST https://<site>/.netlify/functions/migrate-recurring-series-background \
 *     -H "x-migration-token: $MIGRATION_TOKEN"
 *
 * The function walks legacy `parentTaskId` chains, marks each chain's root as a
 * series, tags every member with its `seriesId`/`scheduledFor`, and seeds
 * `nextDueFor` with the first scheduled date on/after today (so enabling the
 * scheduler does not backfill months of missed occurrences). It is idempotent:
 * re-running it only fills in what is missing and never moves a valid cursor.
 */

const crypto = require("crypto");
const { appwrite, query } = require("../lib/appwrite");
const {
  anchorOf,
  firstOnOrAfter,
  isRecurrenceRule,
  isValidTimezone,
  nextOccurrence,
  normalizeDateOnly,
  todayInTimezone,
} = require("../lib/recurrence");

const TOKEN = process.env.MIGRATION_TOKEN;
const DEFAULT_TIMEZONE = process.env.RECURRING_DEFAULT_TIMEZONE || "UTC";
const FALLBACK_TIMEZONE = isValidTimezone(DEFAULT_TIMEZONE)
  ? DEFAULT_TIMEZONE
  : "UTC";
const PAGE_SIZE = 100;
const MAX_TASKS = 5000;
const DUPLICATE_LOG_LIMIT = 20;
// Scheduler-created occurrences have deterministic IDs shaped like
// r{seriesId}_{YYYYMMDD} (or r{hash}_{YYYYMMDD}); legacy client tasks use
// random Appwrite IDs without an underscore date suffix.
const SCHEDULER_OCCURRENCE_ID = /^r[a-zA-Z0-9][a-zA-Z0-9._-]*_\d{8}$/;

function isSchedulerOccurrence(task) {
  return SCHEDULER_OCCURRENCE_ID.test(task?.$id || "");
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function authorize(event) {
  if (!TOKEN) return false;
  const supplied =
    event.headers["x-migration-token"] ||
    event.headers["X-Migration-Token"] ||
    "";
  return safeEqual(supplied, TOKEN);
}

async function listAllTasks() {
  const tasks = [];
  let offset = 0;

  while (offset < MAX_TASKS) {
    const page = await appwrite.listDocuments(
      appwrite.ideasCollectionId,
      [query.limit(PAGE_SIZE), query.offset(offset)]
    );
    const documents = page.documents || [];
    tasks.push(...documents);

    if (documents.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return tasks;
}

function rootIdFor(task, tasksById) {
  let current = task;
  const seen = new Set();

  while (
    current &&
    current.parentTaskId &&
    tasksById.has(current.parentTaskId) &&
    !seen.has(current.$id)
  ) {
    seen.add(current.$id);
    current = tasksById.get(current.parentTaskId);
  }

  return current?.$id || task.$id;
}

function latestDate(values) {
  return values.filter(Boolean).sort().pop() || null;
}

async function migrate() {
  if (!process.env.RECURRING_DEFAULT_TIMEZONE) {
    console.warn(
      "[recurring-migration] RECURRING_DEFAULT_TIMEZONE is not set; migrated series will use UTC"
    );
  }

  const summary = {
    scanned: 0,
    series: 0,
    updatedRoots: 0,
    updatedOccurrences: 0,
    skipped: 0,
    failures: 0,
    dormant: 0,
    duplicates: [],
  };

  const tasks = await listAllTasks();
  summary.scanned = tasks.length;
  if (tasks.length >= MAX_TASKS) summary.truncated = true;
  const tasksById = new Map(tasks.map((task) => [task.$id, task]));
  const groups = new Map();

  for (const task of tasks) {
    if (!task.recurrence && !task.parentTaskId && !task.isSeriesRoot) {
      continue;
    }
    const rootId = rootIdFor(task, tasksById);
    if (!groups.has(rootId)) groups.set(rootId, []);
    groups.get(rootId).push(task);
  }

  for (const [rootId, members] of groups.entries()) {
    const root = tasksById.get(rootId);
    if (!root) continue;

    const recurrence =
      root.recurrence || members.find((member) => member.recurrence)?.recurrence;
    if (!isRecurrenceRule(recurrence)) {
      summary.skipped += 1;
      continue;
    }

    // Under the legacy client, completing an occurrence immediately created
    // the next one, so a live series always ended in an incomplete task. A
    // chain whose latest members are all completed has ended; activating it
    // would make the scheduler resurrect completed tasks as new open
    // occurrences. Leave unmigrated dormant series alone.
    const legacyMembers = members.filter((member) => !isSchedulerOccurrence(member));
    const alreadyMigrated =
      root.seriesId === rootId ||
      root.scheduledFor ||
      normalizeDateOnly(root.nextDueFor) ||
      root.isSeriesRoot === true;
    if (!alreadyMigrated && !legacyMembers.some((member) => !member.completed)) {
      summary.dormant += 1;
      continue;
    }

    summary.series += 1;

    try {
      const anchorDate =
        normalizeDateOnly(root.dueDate) ||
        normalizeDateOnly(root.scheduledFor) ||
        normalizeDateOnly(root.$createdAt);
      const anchor = anchorOf(anchorDate);
      const timeZone = isValidTimezone(root.seriesTimezone)
        ? root.seriesTimezone
        : FALLBACK_TIMEZONE;
      const today = todayInTimezone(timeZone, new Date());

      const latest = latestDate(
        members.map(
          (member) =>
            normalizeDateOnly(member.dueDate) ||
            normalizeDateOnly(member.scheduledFor) ||
            normalizeDateOnly(member.$createdAt)
        )
      );

      let nextDueFor = normalizeDateOnly(root.nextDueFor);
      if (!nextDueFor) {
        const next = nextOccurrence(latest || anchorDate, recurrence, anchor);
        nextDueFor = firstOnOrAfter(next, recurrence, anchor, today);
      }

      const rootPatch = {};
      if (root.seriesId !== rootId) rootPatch.seriesId = rootId;
      if (root.isSeriesRoot !== true) rootPatch.isSeriesRoot = true;
      if (typeof root.active !== "boolean") rootPatch.active = true;
      if (!root.seriesTimezone) rootPatch.seriesTimezone = timeZone;
      if (normalizeDateOnly(root.nextDueFor) !== nextDueFor) {
        rootPatch.nextDueFor = nextDueFor;
      }
      const rootScheduledFor =
        normalizeDateOnly(root.dueDate) ||
        normalizeDateOnly(root.scheduledFor) ||
        null;
      if (normalizeDateOnly(root.scheduledFor) !== rootScheduledFor) {
        rootPatch.scheduledFor = rootScheduledFor;
      }

      if (Object.keys(rootPatch).length > 0) {
        await appwrite.updateDocument(
          appwrite.ideasCollectionId,
          rootId,
          rootPatch
        );
        summary.updatedRoots += 1;
      }

      const seenDates = new Map();
      for (const member of members) {
        const scheduledFor =
          normalizeDateOnly(member.dueDate) ||
          normalizeDateOnly(member.scheduledFor) ||
          null;

        if (scheduledFor) {
          const key = `${rootId}|${scheduledFor}`;
          seenDates.set(key, (seenDates.get(key) || 0) + 1);
          if (
            seenDates.get(key) === 2 &&
            summary.duplicates.length < DUPLICATE_LOG_LIMIT
          ) {
            summary.duplicates.push({ rootId, scheduledFor });
          }
        }

        if (member.$id === rootId) continue;

        const patch = {};
        if (member.seriesId !== rootId) patch.seriesId = rootId;
        if (member.isSeriesRoot !== false) patch.isSeriesRoot = false;
        if (
          normalizeDateOnly(member.scheduledFor) !== scheduledFor
        ) {
          patch.scheduledFor = scheduledFor;
        }

        if (Object.keys(patch).length > 0) {
          await appwrite.updateDocument(
            appwrite.ideasCollectionId,
            member.$id,
            patch
          );
          summary.updatedOccurrences += 1;
        }
      }
    } catch (error) {
      summary.failures += 1;
      console.error(
        `[recurring-migration] series ${rootId} failed:`,
        error.message
      );
    }
  }

  return summary;
}

exports.handler = async (event) => {
  if (!authorize(event)) {
    return { statusCode: 401, body: "Unauthorized" };
  }

  if (
    !appwrite.apiKey ||
    !appwrite.project ||
    !appwrite.databaseId ||
    !appwrite.ideasCollectionId
  ) {
    console.error("[recurring-migration] missing Appwrite environment variables");
    return { statusCode: 500, body: "Missing Appwrite configuration" };
  }

  try {
    const summary = await migrate();
    console.log("[recurring-migration]", JSON.stringify(summary));
    return {
      statusCode: 202,
      body: JSON.stringify(summary),
    };
  } catch (error) {
    console.error("[recurring-migration] failed:", error);
    return { statusCode: 500, body: "Migration failed" };
  }
};

exports.__test = {
  rootIdFor,
  latestDate,
  safeEqual,
  isSchedulerOccurrence,
  migrate,
};
