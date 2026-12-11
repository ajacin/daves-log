# Important Dates — birthdays, anniversaries, and other recurring dates

Status: **implemented** — application code complete and tested. The Appwrite
table (`important-dates`, with columns and indexes) and the
`ideas-tracker` provenance columns were provisioned on 2026-12-11, and
`REACT_APP_COLLECTION_ID_IMPORTANT_DATES=important-dates` is set in Netlify and
`.env.local`. Remaining work is the manual QA checklist in §9.
Owner: Arun
Scope: daves-log (React 18 CRA + Appwrite + Netlify). Not homeapp.

### Implementation map

| Area | File |
| --- | --- |
| Pure date/occurrence/task logic | `src/lib/utils/importantDates.js` (+ `.test.js`) |
| Task materializer + per-device dismissals | `src/lib/dates/materialize.js` (+ `.test.js`) |
| Dates state | `src/lib/context/dates.jsx` |
| Route/page | `src/pages/Dates.jsx` |
| Calendar / board / form | `src/components/dates/DateCalendar.jsx`, `DateBoard.jsx`, `DateFormModal.jsx` |
| Generated-task write | `addAutoEventTask` in `src/lib/context/ideas.jsx` |
| Tasks-page effect + today banner + dismissal | `src/pages/Ideas.jsx` |
| Dashboard “Upcoming dates” | `src/pages/Dashboard.jsx` |
| Nav/route | `src/App.js`, `src/lib/navigation.js`, `src/components/Navbar.jsx` |

---

## 1. The idea, made concrete

Today the only way to remember a birthday is to create a yearly recurring task
by hand. That works, but the dates are scattered among tasks, there is no view
that answers "what is coming up?", and the task is created from the task side
rather than the person/date side.

**Important Dates** is a small, private date keeper for the occasions that
matter:

- one entry per person/occasion, repeating every year;
- browsable as a **calendar** (when) and a **board** (who/what);
- a wish/remembrance **task is generated automatically on the task page** when
  the date arrives, so the date turns into an action without manual setup.

It is deliberately *not* a general calendar: no meetings, durations, or time
slots. Dates are calendar dates (`YYYY-MM-DD`), never timestamps, so there is no
timezone drift.

### Event types

| Type | Use | Generated task | Default `createTask` |
| --- | --- | --- | --- |
| `birthday` | Someone's birthday | "Wish {name} a happy birthday" | on |
| `anniversary` | Wedding, work, sobriety, etc. | "Happy anniversary, {name}" | on |
| `memorial` | Remembrance of someone | "Remember {name}" (muted, no confetti) | on |
| `holiday` | Diwali, Christmas, a school holiday | title only | off |
| `custom` | Renew passport, car service, etc. | title only | off |

The generated task is an ordinary task: it appears in the existing Today /
overdue / future columns, can be completed or edited, and is tagged so it can
be filtered.

### Product decisions to confirm (recommended defaults)

1. **UI name**: "Dates". Route `/dashboard/dates`.
2. **Generation model**: client-side, lazily, when the Tasks page loads (v1).
   This matches "on the task page ... create a task when it is due" and needs
   no new scheduled function. A server-side daily scheduler is a clean phase 2
   if we later want tasks generated without opening the app.
3. **Reminder lead time**: per event, default **on the day** (`0`), options
   `0 / 1 / 3 / 7` days before. The task's `dueDate` is always the occurrence
   date; the lead time only controls when it is created.
4. **Board grouping**: columns by event type. A `groupBy: type | month` toggle
   can come later.
5. **Workspace-aware**: every date lives in a workspace (Personal by default),
   reusing the existing workspace picker, permissions, and scope rules.

---

## 2. Data model

### 2.1 New Appwrite table: `important-dates`

Create in the Appwrite console under Databases → `nurse-app-db`
(`658b323f7a7abd0f0e5b`). The `ideas-tracker` table is a TablesDB table; follow
the same pattern. **Created 2026-12-11** with custom table ID
`important-dates` (row security on, table permission `create("users")`). Store
the table ID in env.

| Column | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `title` | Varchar(128) | yes | | "Mom's birthday", "Dave & Sue's anniversary" |
| `personName` | Varchar(128) | no | | Used in the task text; can be blank for holidays |
| `eventType` | Varchar(16) | yes | `birthday` | birthday / anniversary / memorial / holiday / custom |
| `monthDay` | Varchar(5) | yes | | `MM-DD`; the yearly anchor (Feb 29 allowed) |
| `startYear` | Integer | no | | Birth/marriage/first year. Blank = unknown, hides age/years |
| `recurrence` | Varchar(10) | yes | `yearly` | `yearly` or `none` (one-off) |
| `reminderLeadDays` | Integer | no | `0` | 0–30, clamped in code |
| `createTask` | Boolean | no | `true` | Off by default for holidays/custom |
| `taskTitle` | Varchar(160) | no | | Optional override of the generated task title |
| `notes` | Text | no | | Gift ideas, context, etc. |
| `workspaceId` | Varchar(36) | yes | | Reuses task workspace scoping/permissions |
| `ownerId` | Varchar(36) | yes | | Creator |
| `ownerName` | Varchar(128) | no | | Display |
| `color` | Varchar(16) | no | | Optional per-event accent |
| `active` | Boolean | no | `true` | Archive without deleting |
| `lastGeneratedFor` | Varchar(10) | no | | Optional observability only; not required |

Indexes:

- `important_dates_workspace` — `workspaceId` ASC, `monthDay` ASC
- `important_dates_active` — `active` ASC, `monthDay` ASC
- Optional `important_dates_owner` — `ownerId` ASC

Appwrite index rule from the existing schema: indexed strings must be
`Varchar`, not `Text`, and stay under 768 characters.

Collection permissions: allow **create** for signed-in users at the
table level; read/update/delete are decided per row by the document
permissions we pass on create (same model as tasks/workspaces). Use
`taskPermissions(workspace, ownerId)`; add an `importantDatePermissions` alias
in `src/lib/workspaces/permissions.js` so the intent is explicit.

### 2.2 Two new columns on `ideas-tracker` (tasks)

Generated tasks need provenance and idempotency:

| Column | Type | Required | Notes |
| --- | --- | --- | --- |
| `eventId` | Varchar(36) | no | `$id` of the source date |
| `eventOccurrence` | Varchar(10) | no | `YYYY-MM-DD` this task was generated for |

Key index `event_ref` on `eventId` ASC + `eventOccurrence` ASC (created
2026-12-11). The deterministic document ID (below) already prevents duplicates;
the index is for debugging/future server work.

`autoGenerated` is a **client-side marker only** and is intentionally not an
Appwrite column. A task is recognized as generated whenever it carries both
`eventId` and `eventOccurrence`, so the provenance survives a reload without a
third schema change.

### 2.3 Environment

Client (`src/lib/context/dates.jsx`):

```text
REACT_APP_COLLECTION_ID_IMPORTANT_DATES=<table id>
```

Add it to `.env.example` and to Netlify's environment. Missing value should
make the feature inert (no requests, no task generation), like the
recurring-scheduler flag.

If phase 2 (server scheduler) happens later, also add:

```text
APPWRITE_IMPORTANT_DATES_COLLECTION_ID=<table id>
IMPORTANT_DATES_TASKS_ENABLED=false
```

---

## 3. Occurrence logic (pure, testable)

New file: `src/lib/utils/importantDates.js`

No `date-fns`/`luxon`; the repo already prefers small local helpers and
date-only strings (see `netlify/lib/recurrence.js` and
`parseDueDateToLocal` in `src/pages/Ideas.jsx`). Never use
`new Date('YYYY-MM-DD')` for comparison — it parses as UTC. Parse to local
midnight.

Exports:

```js
export const EVENT_TYPES = ['birthday', 'anniversary', 'memorial', 'holiday', 'custom']
export const LEAD_DAY_OPTIONS = [0, 1, 3, 7]
export const GRACE_DAYS = 3

formatDateOnly(date)                       // local -> YYYY-MM-DD
parseDateOnly(value)                       // YYYY-MM-DD -> { y, m, d }
parseMonthDay('MM-DD')                     // -> { month, day }
daysInMonth(year, month)
occurrenceDateForYear(event, year)         // YYYY-MM-DD; Feb 29 -> Feb 28 in non-leap years
nextOccurrence(event, fromDate)            // { date, year } or null
occurrencesBetween(event, start, end)      // -> [{ date, year }]
yearsLabel(event, occurrence)              // "turning 67", "10 years", "3 years since", or null
relativeDayLabel(date, today)              // "today", "tomorrow", "in 12 days", "3 days ago"
buildMonthGrid(year, month)                // 6x7 cells, week starts Sunday
buildEventTask(event, occurrence, user)    // task draft (title/tags/…) or null
eventTaskDocumentId(eventId, occurrence)   // deterministic, <= 36 chars
isEventTaskDue(event, occurrence, today)   // lead/grace window check
```

Rules:

- **Yearly recurrence** uses `monthDay` as the anchor, exactly like the
  recurring task series anchor. `startYear` is display metadata only.
- **Feb 29**: in a non-leap year the occurrence is **Feb 28** (clamped), and the
  calendar may show a small "leap day" affordance. Document it in the UI.
- **One-off** (`recurrence: none`): occurs only in `startYear` (or the year
  stored when it was created). If no year is known, treat it as yearly until a
  year is supplied — the form should require a year when repeats are off.
- **Age/years**: only when `startYear` exists and is ≤ occurrence year.
  - birthday → "turning N"
  - anniversary → "N years"
  - memorial → "N years since"
- **Task titles** (`buildEventTask`):
  - birthday: `Wish {personName || title} a happy birthday`
  - anniversary: `Happy anniversary, {personName || title}`
  - memorial: `Remember {personName || title}`
  - holiday/custom: `title`
  - `taskTitle` overrides all of the above.
- **Tags**: `[eventType, 'important-date']`; never remove an existing
  `birthday`/`anniversary` tag convention.
- **Document ID**: `d{eventId}_{YYYYMMDD}` (readable) with a SHA-1 fallback when
  longer than 36 chars or not a valid Appwrite ID — mirror
  `occurrenceDocumentId` in `netlify/functions/recurring-scheduler.js`.

---

## 4. App state

New: `src/lib/context/dates.jsx` — `DatesProvider` / `useDates`.

Shape mirrors `IdeasProvider`:

```js
{
  current: DateEntry[],
  isLoading, error, hasPermission,
  init, add, update, remove, retry
}
```

- `init`: page through `important-dates` with `Query.limit(100)` +
  `Query.cursorAfter`, cap ~2,000 (same safety pattern as tasks). Query
  `active=true`; keep archived entries out of the UI.
- `add`: derive workspace + permissions from the workspace store; default to
  Personal if none; write `ownerId`/`ownerName`; push into state.
- `update` / `remove`: update state; `remove` is a real delete after the
  confirm dialog.
- Log to the activity log with existing action names (`task_created`,
  `task_updated`, `task_deleted`) plus `meta: { source: 'important-date' }`,
  or add new `important_date_*` labels to `ActivityLog.jsx`. Simpler v1:
  reuse the task actions with `meta.source`.
- Mount `DatesProvider` in `src/App.js` beside `IdeasProvider`, inside the
  authenticated route tree so it can read `useUser` and `useWorkspaces`.

---

## 5. Route and navigation

- `src/App.js`: add `<Route path="dates" element={<Dates />} />` to
  `ProtectedRoutes`.
- `src/lib/navigation.js`:
  - add a **Dates** card to `dashboardSections` (`faCakeCandles` or
    `faCalendarDays`, `/dashboard/dates`);
  - add a secondary link (or reuse the Main card only — avoid duplicate links);
  - extend the `more` bottom-nav `match` so `/dashboard/dates` keeps the More
    tab active.
- `src/components/Navbar.jsx`: add a "Dates" link for the desktop drawer.
- `src/pages/Dashboard.jsx`: add an **Upcoming dates** block (next 3 within 60
  days) with countdowns, linking to the page. This is the discoverability path.
- Bottom nav stays five items; Dates lives under More + the dashboard card.

Route options in the URL (like Ideas uses `?workspace=`):

- `?view=calendar|board`
- `?workspace=<id>`
- `?month=YYYY-MM` (calendar month, shareable)

---

## 6. The Dates page

New: `src/pages/Dates.jsx` plus components under `src/components/dates/`.

### Header

- Title "Dates", subtitle with the current workspace.
- `WorkspaceSwitcher` reused as on the Tasks page.
- View toggle: **Calendar / Board**.
- "Add date" button.
- Type filters: All, Birthdays, Anniversaries, Memorials, Other.
- Optional search by person/title.

### Calendar view (`DateCalendar.jsx`)

- Month header: prev / next / Today, month + year.
- 6×7 grid (Sunday first, matching `en-US` formatting elsewhere).
- Day cell:
  - today is outlined;
  - up to 2–3 event chips on desktop; colored dot(s) + count on mobile;
  - click selects the day and opens a compact day panel below/right;
  - "+" on hover/focus adds an event prefilled to that day.
- Event chip: type color, person/title, optional years. Click = edit.
- Selected-day panel: full list of that day's occurrences, with add button.
- Leap-day note when a Feb 29 event is rendered on Feb 28.
- Accessible buttons with `aria-label`s; arrow keys move the selected day,
  Enter opens it; Escape closes the day panel.

### Board view (`DateBoard.jsx`)

- Columns: Birthdays, Anniversaries, Memorials, Holidays, Other.
- Cards sorted by next occurrence; each shows:
  - title/person, type accent;
  - next date (e.g. "Sat, Mar 15");
  - countdown ("today", "tomorrow", "in 12 days");
  - years/age when known;
  - notes preview;
  - a small "wish task" state for the upcoming occurrence (pending /
    completed / not generated) when cheap to compute.
- Empty state per column with an "Add a birthday" style action.
- Desktop: horizontal columns. Mobile: horizontally scrollable snap columns
  (same visual language as the task board) rather than a cramped stacked grid.

### Add / edit form (`DateFormModal.jsx`)

- Title (auto-filled from person/type, editable).
- Person name (optional for holidays).
- Type select.
- Date: Month select + Day select + **optional** Year input. This avoids the
  native date input's mandatory year and lets unknown birth years stay
  unknown. Day options update with month/leap year.
- "Repeats every year" toggle; turning it off requires a year.
- Reminder: "On the day / 1 day before / 3 days before / 1 week before".
- "Create a wish task" toggle (default follows type).
- Workspace select (reuse `WorkspaceSelect`).
- Notes.
- Delete (confirm) when editing.
- Validation: title required, valid month/day, year 1900–(current+10) or blank,
  workspace valid.
- On save: toast, close, refresh/update state.
- On edit: offer to update the pending generated task for the upcoming
  occurrence (title/due date/workspace). On delete: ask whether to delete
  pending auto-generated tasks for this date (default yes).

### Empty state

"Add the first birthday or anniversary" with a one-field quick path.

---

## 7. Automatic wish task on the Tasks page

This is the heart of the request: the date becomes an actionable task without
manual recurring setup.

### Where it runs

1. User opens `/dashboard/ideas` (the Tasks page).
2. `ideas.init()` loads current tasks; `dates` are already in context.
3. An effect (guarded by both loading flags) calls
   `materializeEventTasks(...)`.
4. Generated tasks are pushed into task state, so they render immediately in
   the correct timeline column.

Also run the same effect on the Dashboard's mount? Recommendation: no for v1;
the requirement is the Tasks page. The Dashboard only *shows* upcoming dates.
(The provider-level hook could be widened later.)

### Algorithm (`src/lib/dates/materialize.js`)

```js
const GRACE_DAYS = 3

export async function materializeEventTasks({
  dates,            // active date entries
  tasks,            // ideas.current
  user,
  today,            // YYYY-MM-DD (local)
  createTask,       // ideas.addAutoEventTask
  dismissed,        // Set of `${eventId}_${occurrence}`
}) {
  const existing = new Set(
    tasks
      .filter(t => t.eventId && t.eventOccurrence)
      .map(t => `${t.eventId}_${t.eventOccurrence}`)
  )

  for (const event of dates) {
    if (!event.createTask || event.active === false) continue
    for (const occurrence of occurrencesBetween(
      event,
      addDays(today, -GRACE_DAYS),
      addDays(today, maxLeadDays)          // 30
    )) {
      const key = `${event.$id}_${occurrence.date}`
      if (existing.has(key) || dismissed?.has(key)) continue
      if (!isEventTaskDue(event, occurrence.date, today)) continue

      const draft = buildEventTask(event, occurrence.date, user)
      if (!draft) continue

      await createTask(
        draft,
        eventTaskDocumentId(event.$id, occurrence.date),
        { source: 'important-date', eventId: event.$id }
      )
      existing.add(key)
    }
  }
}
```

`isEventTaskDue` is true when:

```text
occurrence - reminderLeadDays <= today <= occurrence + GRACE_DAYS
```

So an event whose date passed while the app was closed still creates a
"belated" task for up to 3 days, and a 7-day reminder creates the task early
while keeping the due date on the event day.

Guards:

- A module-level `Set` of in-flight keys plus a single promise prevents
  duplicate work under React StrictMode and re-renders.
- Deterministic document ID makes the write idempotent even across tabs.
- `createTask` treats Appwrite `409` as success (already exists).
- Skip events whose workspace is missing/archived; log once.
- Skip silently when `REACT_APP_COLLECTION_ID_IMPORTANT_DATES` is unset.

### Generated task shape

```js
{
  title: 'Wish Mom a happy birthday',
  description: event.notes || '',
  dueDate: '2026-12-15',              // occurrence date, not today
  completed: false,
  completedAt: null,
  tags: ['birthday', 'important-date'],
  severity: 1,
  recurrence: null,                   // the date recurs; the task does not
  workspaceId: event.workspaceId,
  userId: user.$id,
  userName: user.name,
  entryDate: new Date().toISOString(),
  eventId: event.$id,
  eventOccurrence: '2026-12-15',
  autoGenerated: true,
}
```

### New method on the ideas context

`addAutoEventTask(draft, documentId, meta)`:

- Build defaults and `taskPermissions(workspace, ownerId)` exactly like `add`.
- `databases.createDocument(DATABASE_ID, COLLECTION_ID, documentId, data, perms)`.
- On `409`: return `true` (already exists); do not push to state.
- On success: prepend to `ideas` state; log `task_created` with
  `meta.source = 'important-date'`.
- Do not trigger the legacy recurring successor logic (no `recurrence`).

### Deletion and "don't ask again"

If the user deletes an auto-generated task, it must not immediately come back
on the next page load.

- In `ideas.remove` (or the Tasks page delete handler), when the task has
  `autoGenerated` + `eventId` + `eventOccurrence`, record
  `${eventId}_${eventOccurrence}` in `localStorage` under
  `importantDateTaskDismissedV1` (per device).
- The materializer reads that set and skips dismissed occurrences.
- A completed task needs no dismissal: the document remains in Appwrite, and
  the deterministic ID blocks regeneration.
- Document the per-device limitation; a DB-backed dismissal is a later option.

### Tasks page banner

Add a small, dismissible banner at the top of the Ideas page when an event
occurs today:

> 🎂 Mom's birthday today · 2 dates today

It links/scrolls to the generated task or opens the Dates page. This directly
serves "so that I can wish them" without adding a notification system.

---

## 8. Workspace behavior

- Dates use `effectiveWorkspaceId`-style scoping. `filterTasksByWorkspace` is
  task-named but only reads `workspaceId`/`userId`/`tags`; either reuse it or
  add a generic `filterByWorkspace` alias in `src/lib/workspaces/scope.js`.
- The Dates page follows the same active workspace as the Tasks page
  (`useWorkspaces`), so switching workspace in one place switches both.
- A date created in "All" must first pick a concrete workspace (same
  `WorkspacePicker` flow as task add).
- Sharing/household rules flow through unchanged: a date in a shared workspace
  is readable by the team; a household date by all signed-in users.
- Generated tasks inherit the date's workspace and permissions.
- Personal dates are private by default and never leave the user's Appwrite
  project.

---

## 9. Testing

### Unit tests (Jest, existing config)

`src/lib/utils/importantDates.test.js`

- `occurrenceDateForYear`: normal date, Feb 29 → Feb 28 in 2026, Feb 29 stays
  Feb 29 in 2028.
- Year boundary: December 31 → next occurrence wraps to next year.
- One-off with a year; one-off without a year is rejected by the form/util.
- `yearsLabel` for birthday/anniversary/memorial; blank when `startYear`
  missing or after the occurrence.
- `relativeDayLabel`: today/tomorrow/in N days/N days ago.
- `buildMonthGrid`: correct first weekday, 6 rows, adjacent-month cells.
- `buildEventTask`: titles per type, `taskTitle` override, tags,
  `eventId`/`eventOccurrence`.
- `eventTaskDocumentId`: stable, ≤ 36 chars, valid Appwrite charset, distinct
  per date, hash fallback for long IDs.

`src/lib/dates/materialize.test.js`

- Creates a task exactly once; a second run with `createTask` rejecting 409
  leaves no duplicate.
- Leading window: 7-day lead creates early; not before.
- Grace window: occurrence 2 days ago creates; 10 days ago does not.
- `createTask: false` is skipped.
- Dismissed key is skipped.
- Missing/archived workspace is skipped without throwing.
- Generated due date is the occurrence, not today.
- Correct workspace and `eventId`/`eventOccurrence`.

Component-level: a light render test for the month grid and board empty states
if it stays cheap. Manual QA covers the rest.

### Commands

```bash
CI=true npm test -- --watchAll=false
npm run build
```

Manual checks:

1. Add Mom's birthday, see it in Calendar on the right day, and in the Birthday
   board column with the right countdown.
2. On the due date (or a temporary fake `today` in a test), the task appears in
   the Tasks page, due that day; refresh and re-open — still one task.
3. Complete it; refresh — no new duplicate.
4. Delete it; refresh — it stays deleted that day.
5. Feb 29 entry renders Feb 28 in a non-leap year.
6. Shared/household workspace date is visible to the other account; personal
   date is not.
7. Mobile 320px and desktop widths; calendar grid, board scroll, modal focus,
   Escape.

---

## 10. Rollout

1. ~~Create the Appwrite table/columns/indexes and set the env var~~ — done
   2026-12-11: `important-dates` (16 columns, 3 indexes), `ideas-tracker`
   `eventId`/`eventOccurrence` + `event_ref`, and
   `REACT_APP_COLLECTION_ID_IMPORTANT_DATES=important-dates` in Netlify and
   `.env.example`.
2. ~~Ship the data layer + page + CRUD~~ — done (`src/lib/context/dates.jsx`,
   `src/pages/Dates.jsx`).
3. ~~Ship task materialization~~ — done (`src/lib/dates/materialize.js`,
   `addAutoEventTask`).
4. ~~Ship the dashboard card, nav entries, and Tasks page banner~~ — done.
5. Optional phase 2: hourly/daily Netlify function
   (`netlify/functions/important-dates-task-scheduler.js`) using
   `netlify/lib/appwrite.js` + the same deterministic IDs, so tasks exist even
   when the app was not opened. Reuse the operations patterns in
   `RECURRING_SCHEDULER.md` (`IMPORTANT_DATES_TASKS_ENABLED`, batch limits,
   idempotent creates). Only do this if client-side lazy generation proves
   insufficient.

### Rollback

- Unset `REACT_APP_COLLECTION_ID_IMPORTANT_DATES` → the page shows a
  configuration message and task generation no-ops.
- The new task columns and table are harmless if unused; no migration of
  existing tasks is needed.
- Deleting an event does not delete already-generated tasks unless the user
  opts in on the delete dialog.

---

## 11. Acceptance criteria

- [x] A new `/dashboard/dates` route is reachable from the dashboard, More,
      and desktop nav.
- [x] Dates can be created, edited, archived, and deleted, in a chosen
      workspace.
- [x] Calendar month view and board-by-type view both render the same data.
- [x] Countdowns, ages/years, Feb 29 handling, and date-only math are correct
      (`src/lib/utils/importantDates.test.js`).
- [x] On the Tasks page, an active date with `createTask` produces exactly one
      task in the right workspace and due on the occurrence date, subject to
      lead/grace windows, with no duplicates after refreshes, tabs, or
      completion (`src/lib/dates/materialize.test.js`; deterministic IDs make
      an attempted duplicate a harmless 409).
- [x] Deleting an auto-generated task keeps it deleted for that occurrence
      (per-device localStorage dismissal).
- [x] Workspace permissions match tasks: private dates are private, shared and
      household dates follow existing rules (`importantDatePermissions`).
- [x] `CI=true npm test -- --watchAll=false` (225 tests) and `npm run build`
      pass.
- [x] Appwrite table/columns/indexes created and the env var set in Netlify
      (2026-12-11).
- [ ] Manual QA in a browser against the live Appwrite project (§9).

---

## 12. Implementation order (small, reviewable PRs)

1. **Schema + pure logic**: Appwrite setup, `importantDates.js` + tests.
2. **State + page shell**: `dates` context, route, nav, empty Dates page.
3. **Calendar view**: month grid, day panel, add/edit form.
4. **Board view**: type columns, countdown cards, filters.
5. **Task materialization**: `addAutoEventTask`, materializer + tests,
   Tasks page effect, dismissal.
6. **Polish**: dashboard upcoming card, today banner, event-edit propagation
   to pending tasks, accessibility pass.

Keep generated output out of git (`build/` is rebuilt by Netlify). Edit scripts
in this plan are documentation, not source.
