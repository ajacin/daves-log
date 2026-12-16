# Recurring task scheduler

Recurring occurrences are generated server-side by an hourly Netlify scheduled
function. Completing a task no longer creates the next one on the client; the
schedule is calendar-based and the browser is never in the critical path.

## How it works

- The **series root** is the original recurring task. It keeps `recurrence` and
  a `nextDueFor` cursor.
- The scheduler creates one **occurrence** per scheduled date, with a
  deterministic document ID: `r{seriesId}_{YYYYMMDD}` (or a hash-prefixed ID if
  the series id is too long). A `409` means the occurrence already exists, so
  retries, overlapping runs, and duplicate invocations are safe.
- Dates are calendar dates (`YYYY-MM-DD`) with no time component. Month and
  year rules keep the original day as an anchor and clamp in short months
  (Jan 31 → Feb 28 → Mar 31). Each series has an IANA `seriesTimezone` used
  only to decide when its day starts; the cron itself runs in UTC.
- A series keeps at most one open occurrence. While the root or an earlier
  occurrence is still incomplete, the scheduler pauses the series and advances
  `nextDueFor` past today instead of stacking more uncompleted copies. Once the
  open occurrence is completed, the next due date is generated on schedule.
  Missed periods caused by scheduler downtime (no open occurrence) are caught
  up on the next run, capped by `RECURRING_MAX_CATCHUP`.
- Completed tasks are kept; nothing is deleted by the scheduler.

## 1. Add Appwrite attributes and an index

In the Appwrite console, open the ideas/tasks collection and add:

| Key | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `isSeriesRoot` | Boolean | No | | `true` only on a series' original task; NULL is treated as false |
| `active` | Boolean | No | `true` | Pause flag for the series |
| `seriesId` | String (36) | No | | Root task id; set on every member |
| `scheduledFor` | String (10) | No | | `YYYY-MM-DD` of this occurrence |
| `seriesTimezone` | String (64) | No | | IANA zone, e.g. `America/New_York` |
| `nextDueFor` | String (10) | No | | Next date the scheduler owns |

Add a **key index** named `recurring_due` over:

1. `isSeriesRoot` (ASC)
2. `active` (ASC)
3. `nextDueFor` (ASC)

Wait for the index to finish building before enabling the scheduler.

## 2. Environment variables (Netlify)

Reused from the existing workspace-admin function:

- `APPWRITE_API_KEY` (server API key, required)
- `APPWRITE_PROJECT_ID` or `REACT_APP_PROJECT_ID`
- `APPWRITE_DATABASE_ID` or `REACT_APP_DATABASE_ID`
- `APPWRITE_IDEAS_COLLECTION_ID` or `REACT_APP_COLLECTION_ID_IDEAS_TRACKER`
- `APPWRITE_WORKSPACES_COLLECTION_ID` or `REACT_APP_COLLECTION_ID_WORKSPACES`
- `APPWRITE_ENDPOINT` (optional, defaults to Appwrite Cloud)

New:

- `MIGRATION_TOKEN` — random secret for the one-off migration endpoint
- `RECURRING_DEFAULT_TIMEZONE` — zone used for migrated series (e.g.
  `America/New_York`); defaults to `UTC`
- `RECURRING_SCHEDULER_ENABLED` — set to `true` only after the migration
- `RECURRING_BATCH_SIZE` — due series per run (default 50, max 200)
- `RECURRING_MAX_CATCHUP` — dates per series per run (default 31, max 366)
- `RECURRING_MAX_CREATES` — total create attempts per run (default 100, max
  1000); keeps a run inside the 30-second function limit

## 3. Deploy and migrate

Deploy with both feature flags unset. The scheduled function runs but exits
early, and the client still uses the legacy behavior.

Run the migration once (idempotent; safe to re-run):

```bash
curl -X POST "https://<your-site>/.netlify/functions/migrate-recurring-series-background" \
  -H "x-migration-token: $MIGRATION_TOKEN"
```

It returns `202` immediately because it is a background function. Check the
function logs for the summary: `scanned`, `series`, `updatedRoots`,
`updatedOccurrences`, `skipped`, `dormant`, `failures`, and up to 20
`duplicates`.

The migration:

- walks legacy `parentTaskId` chains and marks each chain's root as a series;
- skips finished chains whose tasks are all completed — the legacy client only
  advanced a series when an occurrence was completed, so an all-completed chain
  has ended and must not be resurrected by the scheduler;
- sets `seriesId` and `scheduledFor` on every member;
- seeds `nextDueFor` with the first scheduled date on/after today, so enabling
  the scheduler does not backfill months of missed tasks;
- never overwrites user fields or moves an existing valid cursor.

## 4. Enable

1. Set `REACT_APP_RECURRING_SCHEDULER=true` and redeploy. This stops the client
   from creating successors and shows "scheduled automatically" on completion.
   Do this first so the client and the scheduler never both create occurrences.
2. Set `RECURRING_SCHEDULER_ENABLED=true` and redeploy.
3. Confirm a run in the Netlify Functions UI ("Run now") or wait for the hour;
   logs should show `[recurring-scheduler] {"initialized":…,"created":…}`.

Open tabs still running the old bundle can create a legacy successor until they
are refreshed; the deterministic IDs prevent scheduler duplicates, not legacy
ones. A refresh of the app after the deploy clears this.

## Behavior and operations

- **New recurring tasks** created by the app become series roots immediately.
  `nextDueFor` starts empty and the scheduler initializes it to the first
  scheduled date on/after today.
- **Editing** a root's recurrence or due date clears `nextDueFor` so the
  scheduler recomputes it. Editing an occurrence affects only that occurrence;
  a future "edit series" UI can propagate changes to the root.
- **Pausing** is `active=false` on the root (there is no UI yet).
- **Catch-up**: if the function was down, the next run generates missed dates
  up to today, at most `RECURRING_MAX_CATCHUP` per series per run. The cursor
  only advances after each occurrence is confirmed.
- **Monitoring**: a stale absence of run logs is the failure signal. Consider a
  free dead-man's-switch (e.g. healthchecks.io) if you want an alert.
- **Rollback**: unset `REACT_APP_RECURRING_SCHEDULER` and
  `RECURRING_SCHEDULER_ENABLED`, then redeploy. Legacy client-side creation
  resumes; the series attributes remain harmless.

## Limits

- Scheduled functions run on published deploys only, not Deploy Previews or
  branch deploys. Test with "Run now" or
  `netlify functions:invoke recurring-scheduler`.
- 30-second execution limit. The batch/catch-up/create caps keep a run small;
  logs include `attempts` and `truncated`. If `backlogged` or `truncated`
  appears consistently, raise `RECURRING_MAX_CREATES`, increase the schedule
  frequency, or move generation to a background worker.
