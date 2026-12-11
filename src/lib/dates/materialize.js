/**
 * Materializes wish/remembrance tasks for Important Dates.
 *
 * Runs when the Tasks page loads (v1). A generated task is written with a
 * deterministic document ID derived from the date and occurrence, so repeated
 * runs, React StrictMode double effects, and multiple tabs cannot create
 * duplicates: Appwrite answers 409 for the second write and `createTask`
 * treats that as success.
 *
 * An occurrence is eligible between `occurrence - reminderLeadDays` and
 * `occurrence + GRACE_DAYS`. That produces early tasks for reminders and a
 * short "belated" window for dates that arrived while the app was closed.
 */

import {
  GRACE_DAYS,
  MAX_LEAD_DAYS,
  addDays,
  buildEventTask,
  eventTaskDocumentId,
  formatDateOnly,
  isEventTaskDue,
  normalizeDateOnly,
  occurrencesBetween,
} from '../utils/importantDates'

export const DISMISSED_STORAGE_KEY = 'importantDateTaskDismissedV1'

const serverNow = new Date()
const DEFAULT_TODAY = formatDateOnly(serverNow)

// Keys currently being written. Shared across calls in this module so a second
// effect run cannot start the same create while the first is in flight.
const inFlightKeys = new Set()

export function eventTaskKey(eventId, occurrence) {
  return `${eventId}_${normalizeDateOnly(occurrence) || occurrence}`
}

function getStorage(storage) {
  if (storage) return storage
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** Read the per-device set of deleted auto-generated occurrences. */
export function readDismissedEventTasks(storage) {
  const target = getStorage(storage)
  if (!target) return new Set()

  try {
    const raw = target.getItem(DISMISSED_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set()
  }
}

/** Remember that the user deleted the generated task for this occurrence. */
export function dismissEventTask(eventId, occurrence, storage) {
  const key = eventTaskKey(eventId, occurrence)
  const target = getStorage(storage)
  const dismissed = readDismissedEventTasks(target)
  dismissed.add(key)

  if (target) {
    try {
      target.setItem(DISMISSED_STORAGE_KEY, JSON.stringify([...dismissed]))
    } catch {
      /* storage can be unavailable in private mode */
    }
  }

  return key
}

function toDismissedSet(dismissed) {
  if (!dismissed) return null
  if (dismissed instanceof Set) return dismissed
  if (Array.isArray(dismissed)) return new Set(dismissed)
  return null
}

/**
 * Create one task per due occurrence. `createTask(draft, documentId, meta)` is
 * expected to return truthy on success (409 already-counts-as-success is
 * handled inside the ideas context).
 */
export async function materializeEventTasks({
  dates,
  tasks,
  user,
  today,
  createTask,
  dismissed,
  workspaceExists,
}) {
  if (!Array.isArray(dates) || dates.length === 0) return { created: 0 }
  if (typeof createTask !== 'function') return { created: 0 }

  const todayKey = normalizeDateOnly(today) || DEFAULT_TODAY
  const dismissedSet = toDismissedSet(dismissed)

  const existing = new Set(
    (tasks || [])
      .filter((task) => task?.eventId && task?.eventOccurrence)
      .map((task) => eventTaskKey(task.eventId, task.eventOccurrence))
  )

  const windowStart = addDays(todayKey, -GRACE_DAYS)
  const windowEnd = addDays(todayKey, MAX_LEAD_DAYS)
  let created = 0

  for (const event of dates) {
    if (!event || event.active === false) continue
    if (!event.createTask) continue
    if (!event.$id || !event.workspaceId) continue
    if (workspaceExists && !workspaceExists(event.workspaceId)) continue

    const occurrences = occurrencesBetween(event, windowStart, windowEnd)

    for (const occurrence of occurrences) {
      const key = eventTaskKey(event.$id, occurrence.date)

      if (existing.has(key)) continue
      if (dismissedSet?.has(key)) continue
      if (inFlightKeys.has(key)) continue
      if (!isEventTaskDue(event, occurrence.date, todayKey)) continue

      const draft = buildEventTask(event, occurrence, user)
      if (!draft) continue

      inFlightKeys.add(key)
      try {
        const result = await createTask(
          draft,
          eventTaskDocumentId(event.$id, occurrence.date),
          { source: 'important-date', eventId: event.$id }
        )
        // Truthy means created or already present (409). Either way the
        // occurrence is settled and must not be retried this run.
        if (result) {
          existing.add(key)
          created += 1
        }
      } catch (error) {
        if (error?.code === 409) {
          existing.add(key)
        } else {
          console.error('Could not generate important-date task:', error)
        }
      } finally {
        inFlightKeys.delete(key)
      }
    }
  }

  return { created }
}
