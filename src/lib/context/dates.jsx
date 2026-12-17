import {
  createContext,
  useCallback,
  useContext,
  useState,
} from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { databases } from '../appwrite'
import { ID, Query } from 'appwrite'
import { useUser } from './user'
import { useWorkspaces } from './workspaces'
import { logAction } from '../activityLogger'
import { ALL_WORKSPACES_ID } from '../constants/workspaces'
import { importantDatePermissions } from '../workspaces/permissions'
import { dateQueryKey } from '../query/keys'
import { isPermissionError } from '../query/errors'
import {
  EVENT_TYPES,
  clampLeadDays,
  defaultCreateTaskForType,
  parseMonthDay,
} from '../utils/importantDates'

export const DATES_DATABASE_ID = process.env.REACT_APP_DATABASE_ID
export const DATES_COLLECTION_ID =
  process.env.REACT_APP_COLLECTION_ID_IMPORTANT_DATES

const PAGE_SIZE = 100
const MAX_DATES = 2000

const WRITABLE_FIELDS = [
  'title',
  'personName',
  'eventType',
  'monthDay',
  'startYear',
  'recurrence',
  'reminderLeadDays',
  'createTask',
  'taskTitle',
  'notes',
  'workspaceId',
  'ownerId',
  'ownerName',
  'color',
  'active',
  'lastGeneratedFor',
]

/**
 * Strip Appwrite metadata and empty values before a create. On update pass
 * `includeEmpty` so clearing an optional field (year, notes, task title)
 * actually persists as null/empty instead of silently keeping the old value.
 */
export function toDateWriteData(input = {}, { includeEmpty = false } = {}) {
  const data = {}
  for (const key of WRITABLE_FIELDS) {
    const value = input[key]
    if (value === undefined) continue
    if (!includeEmpty) {
      if (value === null) continue
      if (typeof value === 'string' && value.trim() === '') continue
    }
    data[key] = value
  }
  return data
}

function normalizeEventData(input) {
  const eventType = EVENT_TYPES.includes(input.eventType)
    ? input.eventType
    : 'birthday'
  const anchor = parseMonthDay(input.monthDay)
  const startYear = Number(input.startYear)
  const recurrence = input.recurrence === 'none' ? 'none' : 'yearly'

  if (!String(input.title || '').trim()) {
    return { error: 'Give this date a title' }
  }
  if (!anchor) {
    return { error: 'Choose a valid month and day' }
  }
  if (recurrence === 'none' && !Number.isInteger(startYear)) {
    return { error: 'One-off dates need a year' }
  }

  return {
    data: {
      title: String(input.title).trim(),
      personName: String(input.personName || '').trim(),
      eventType,
      monthDay: `${String(anchor.month).padStart(2, '0')}-${String(
        anchor.day
      ).padStart(2, '0')}`,
      startYear:
        Number.isInteger(startYear) && startYear > 0 ? startYear : null,
      recurrence,
      reminderLeadDays: clampLeadDays(input.reminderLeadDays),
      createTask:
        typeof input.createTask === 'boolean'
          ? input.createTask
          : defaultCreateTaskForType(eventType),
      taskTitle: String(input.taskTitle || '').trim(),
      notes: String(input.notes || '').trim(),
      color: input.color || null,
      active: input.active !== false,
    },
  }
}

const INERT_DATES = {
  current: [],
  isLoading: false,
  error: null,
  hasPermission: true,
  isConfigured: false,
  init: async () => {},
  add: async () => ({ ok: false, error: 'Important Dates is not configured' }),
  update: async () => ({ ok: false, error: 'Important Dates is not configured' }),
  archive: async () => ({ ok: false, error: 'Important Dates is not configured' }),
  remove: async () => ({ ok: false, error: 'Important Dates is not configured' }),
  retry: async () => {},
}

/**
 * Fetch all active important dates in monthDay order. At module scope so
 * React Query can dedupe concurrent callers through a single cache entry.
 */
export async function fetchImportantDates() {
  let allDates = []
  let cursor = null

  while (allDates.length < MAX_DATES) {
    const queries = [
      Query.equal('active', true),
      Query.orderAsc('monthDay'),
      Query.limit(PAGE_SIZE),
    ]
    if (cursor) queries.push(Query.cursorAfter(cursor))

    const response = await databases.listDocuments(
      DATES_DATABASE_ID,
      DATES_COLLECTION_ID,
      queries
    )
    const page = response?.documents || []
    allDates = allDates.concat(page)

    if (page.length < PAGE_SIZE) break
    cursor = page[page.length - 1].$id
  }

  if (allDates.length >= MAX_DATES) {
    console.warn(
      `Important dates fetch hit the ${MAX_DATES}-document safety cap.`
    )
  }

  return allDates
}

const EMPTY_DATES = []

const DatesContext = createContext(INERT_DATES)

export function useDates() {
  return useContext(DatesContext)
}

export function DatesProvider({ children }) {
  const { current: user } = useUser()
  const userId = user?.$id || null
  const queryClient = useQueryClient()
  const [mutationError, setMutationError] = useState(null)
  const [mutationDenied, setMutationDenied] = useState(false)

  const isConfigured = Boolean(DATES_DATABASE_ID && DATES_COLLECTION_ID)

  const dateQuery = useQuery({
    queryKey: dateQueryKey(userId),
    queryFn: fetchImportantDates,
    enabled: Boolean(isConfigured && userId),
  })

  const dates = dateQuery.data || EMPTY_DATES
  const queryDenied = isPermissionError(dateQuery.error)
  const hasPermission = !mutationDenied && !queryDenied
  const queryErrorMessage =
    dateQuery.error && !queryDenied
      ? dateQuery.error.message || 'Request failed'
      : null
  const error = mutationError ?? queryErrorMessage
  const isLoading = Boolean(isConfigured && userId) && dateQuery.status === 'pending'

  const handleError = useCallback((operationError) => {
    console.error('Important dates operation error:', operationError)
    if (isPermissionError(operationError)) {
      setMutationDenied(true)
      setMutationError(null)
    } else {
      setMutationError(operationError?.message || 'Request failed')
    }
  }, [])

  const getCachedDates = useCallback(() => {
    if (!userId) return EMPTY_DATES
    return queryClient.getQueryData(dateQueryKey(userId)) || EMPTY_DATES
  }, [queryClient, userId])

  const updateDatesCache = useCallback(
    (updater) => {
      if (!userId) return
      queryClient.setQueryData(dateQueryKey(userId), (previous) =>
        updater(previous || EMPTY_DATES)
      )
    },
    [queryClient, userId]
  )

  // Refresh through the shared cache entry. Concurrent callers join the
  // in-flight fetch instead of issuing duplicate reads.
  const init = useCallback(() => {
    if (!isConfigured || !userId) {
      setMutationDenied(false)
      setMutationError(null)
      return Promise.resolve()
    }

    return queryClient
      .query({
        queryKey: dateQueryKey(userId),
        queryFn: fetchImportantDates,
        staleTime: 0,
      })
      .then(() => {
        setMutationDenied(false)
        setMutationError(null)
      })
      .catch((operationError) => {
        console.error('Important dates operation error:', operationError)
        if (isPermissionError(operationError)) {
          setMutationDenied(true)
          setMutationError(null)
        } else {
          setMutationError(operationError?.message || null)
        }
      })
  }, [isConfigured, userId, queryClient])

  const add = useCallback(
    async (input, meta) => {
      if (!isConfigured) {
        return { ok: false, error: 'Important Dates is not configured' }
      }
      if (!hasPermission) {
        return { ok: false, error: 'You do not have permission to add dates' }
      }
      if (!user) {
        return { ok: false, error: 'Not signed in' }
      }

      const normalized = normalizeEventData(input)
      if (normalized.error) return { ok: false, error: normalized.error }

      try {
        const workspaceState = useWorkspaces.getState()
        let workspaceId = input.workspaceId
        if (!workspaceId || workspaceId === ALL_WORKSPACES_ID) {
          workspaceId = workspaceState.getCreationWorkspaceId()
        }

        const workspace = workspaceState.getWorkspace(workspaceId)
        const permissions = importantDatePermissions(workspace, user.$id)

        const data = toDateWriteData({
          ...normalized.data,
          workspaceId,
          ownerId: user.$id,
          ownerName: user.name || '',
        })

        const created = await databases.createDocument(
          DATES_DATABASE_ID,
          DATES_COLLECTION_ID,
          ID.unique(),
          data,
          permissions
        )

        updateDatesCache((previous) => [created, ...previous])
        logAction({
          action: 'task_created',
          taskId: created.$id,
          taskTitle: created.title,
          userId: user.$id,
          userName: user.name,
          before: null,
          after: data,
          meta: { ...meta, source: 'important-date' },
        })

        return { ok: true, date: created }
      } catch (operationError) {
        handleError(operationError)
        return {
          ok: false,
          error: operationError.message || 'Could not add the date',
        }
      }
    },
    [hasPermission, handleError, isConfigured, user, updateDatesCache]
  )

  const update = useCallback(
    async (id, updates, meta) => {
      if (!isConfigured) {
        return { ok: false, error: 'Important Dates is not configured' }
      }
      if (!hasPermission) {
        return { ok: false, error: 'You do not have permission to edit dates' }
      }

      const existing = getCachedDates().find((entry) => entry.$id === id)
      if (!existing) return { ok: false, error: 'Date not found' }

      try {
        const payload = toDateWriteData(updates, { includeEmpty: true })
        let permissions

        if (Object.prototype.hasOwnProperty.call(payload, 'workspaceId')) {
          if (
            !payload.workspaceId ||
            payload.workspaceId === ALL_WORKSPACES_ID
          ) {
            return { ok: false, error: 'Choose a workspace for this date' }
          }
          const workspace = useWorkspaces
            .getState()
            .getWorkspace(payload.workspaceId)
          if (!workspace) return { ok: false, error: 'Unknown workspace' }
          permissions = importantDatePermissions(
            workspace,
            existing.ownerId || user?.$id
          )
        }

        const response = await databases.updateDocument(
          DATES_DATABASE_ID,
          DATES_COLLECTION_ID,
          id,
          payload,
          permissions
        )

        updateDatesCache((previous) => {
          const next = response.active === false
            ? previous.filter((entry) => entry.$id !== id)
            : previous.map((entry) => (entry.$id === id ? response : entry))
          return next
        })

        logAction({
          action: 'task_updated',
          taskId: id,
          taskTitle: response.title || existing.title,
          userId: user?.$id,
          userName: user?.name,
          before: existing,
          after: payload,
          meta: { ...meta, source: 'important-date' },
        })

        return { ok: true, date: response }
      } catch (operationError) {
        handleError(operationError)
        return {
          ok: false,
          error: operationError.message || 'Could not update the date',
        }
      }
    },
    [getCachedDates, updateDatesCache, hasPermission, handleError, isConfigured, user]
  )

  const archive = useCallback(
    (id, meta) => update(id, { active: false }, meta),
    [update]
  )

  const remove = useCallback(
    async (id, meta) => {
      if (!isConfigured) {
        return { ok: false, error: 'Important Dates is not configured' }
      }
      if (!hasPermission) {
        return { ok: false, error: 'You do not have permission to delete dates' }
      }

      const existing = getCachedDates().find((entry) => entry.$id === id)
      if (!existing) return { ok: false, error: 'Date not found' }

      try {
        await databases.deleteDocument(
          DATES_DATABASE_ID,
          DATES_COLLECTION_ID,
          id
        )
        updateDatesCache((previous) =>
          previous.filter((entry) => entry.$id !== id)
        )

        logAction({
          action: 'task_deleted',
          taskId: id,
          taskTitle: existing.title,
          userId: user?.$id,
          userName: user?.name,
          before: existing,
          after: null,
          meta: { ...meta, source: 'important-date' },
        })

        return { ok: true }
      } catch (operationError) {
        handleError(operationError)
        return {
          ok: false,
          error: operationError.message || 'Could not delete the date',
        }
      }
    },
    [getCachedDates, updateDatesCache, hasPermission, handleError, isConfigured, user]
  )

  return (
    <DatesContext.Provider
      value={{
        current: dates,
        isLoading,
        error,
        hasPermission,
        isConfigured,
        init,
        add,
        update,
        archive,
        remove,
        retry: init,
      }}
    >
      {children}
    </DatesContext.Provider>
  )
}
