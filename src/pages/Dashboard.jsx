import { Link } from 'react-router-dom'
import { useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faChevronRight,
  faCalendarDay,
  faCakeCandles,
  faExclamationTriangle
} from '@fortawesome/free-solid-svg-icons'
import { useUser } from '../lib/context/user'
import { useIdeas } from '../lib/context/ideas'
import { useDates } from '../lib/context/dates'
import { dashboardSections, dashboardSecondaryLinks } from '../lib/navigation'
import { useMobileNav } from '../lib/hooks/useMobileNav'
import { SHOPPING_WORKSPACE_ID } from '../lib/constants/workspaces'
import { effectiveWorkspaceId } from '../lib/workspaces/scope'
import {
  EVENT_TYPE_COLORS,
  addDays,
  formatDateOnly,
  nextOccurrence,
  parseDateOnly,
  relativeDayLabel
} from '../lib/utils/importantDates'

function formatUpcomingDate (dateKey) {
  const parsed = parseDateOnly(dateKey)
  if (!parsed) return dateKey
  return new Date(parsed.y, parsed.m - 1, parsed.d).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  })
}

export function Dashboard () {
  const { current: user } = useUser()
  const ideas = useIdeas()
  const dates = useDates()
  const isMobileNav = useMobileNav()
  const [greeting, setGreeting] = useState('')

  useEffect(() => {
    const hour = new Date().getHours()
    if (hour < 12) {
      setGreeting('Good morning')
    } else if (hour < 18) {
      setGreeting('Good afternoon')
    } else {
      setGreeting('Good evening')
    }
  }, [])

  const ideasHasLoaded = ideas.hasLoaded
  const ideasInit = ideas.init
  useEffect(() => {
    if (!ideasHasLoaded) {
      ideasInit()
    }
  }, [ideasHasLoaded, ideasInit])

  const snapshot = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    const pendingTasks = ideas.current.filter(
      (idea) =>
        !idea.completed &&
        effectiveWorkspaceId(idea) !== SHOPPING_WORKSPACE_ID
    )
    const overdueTasks = pendingTasks.filter((idea) => {
      if (!idea.dueDate) return false
      const dueDate = new Date(idea.dueDate)
      return dueDate < today
    })
    const tasksDueToday = pendingTasks.filter((idea) => {
      if (!idea.dueDate) return false
      const dueDate = new Date(idea.dueDate)
      const dueDay = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate())
      return dueDay.getTime() === today.getTime()
    })
    const shoppingItems = ideas.current.filter(
      (idea) =>
        !idea.completed &&
        effectiveWorkspaceId(idea) === SHOPPING_WORKSPACE_ID
    )

    return {
      pendingTasks: pendingTasks.length,
      overdueTasks: overdueTasks.length,
      tasksDueToday: tasksDueToday.length,
      shoppingItems: shoppingItems.length
    }
  }, [ideas])

  const upcomingDates = useMemo(() => {
    if (!dates.current?.length) return []

    const todayKey = formatDateOnly(new Date())
    const horizon = addDays(todayKey, 60)

    return dates.current
      .map((event) => ({
        event,
        occurrence: nextOccurrence(event, todayKey)
      }))
      .filter(
        (item) => item.occurrence && item.occurrence.date <= horizon
      )
      .sort((a, b) => (a.occurrence.date < b.occurrence.date ? -1 : 1))
      .slice(0, 3)
  }, [dates])

  const secondaryLinks = useMemo(
    () =>
      dashboardSecondaryLinks.filter(
        (link) => !dashboardSections.some((section) => section.to === link.to)
      ),
    []
  )

  const todayLabel = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  })

  return (
    <div className="mx-auto min-h-screen max-w-xl bg-td-bg pb-8">
      <header className="border-b border-td-border px-4 py-5 pt-[max(1rem,env(safe-area-inset-top))] md:pt-5">
        <p className="text-td-xs uppercase tracking-wider text-td-faint">{todayLabel}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-td-text md:text-xl">
          {greeting}, {user?.name || 'there'}
        </h1>
        <p className="mt-1 text-base text-td-muted md:text-td-sm">
          Jump to any section below
        </p>
      </header>

      {(snapshot.tasksDueToday > 0 || snapshot.overdueTasks > 0) && (
        <div className="mx-4 mt-4 space-y-2">
          {snapshot.tasksDueToday > 0 && (
            <Link
              to="/dashboard/ideas"
              className="flex items-center gap-3 border border-amber-200 bg-amber-50 px-3 py-3 text-td-sm text-amber-900 touch-manipulation hover:bg-amber-100"
            >
              <FontAwesomeIcon icon={faCalendarDay} className="h-4 w-4 shrink-0" />
              <span>
                {snapshot.tasksDueToday} task{snapshot.tasksDueToday !== 1 ? 's' : ''} due today
              </span>
              <FontAwesomeIcon icon={faChevronRight} className="ml-auto h-3 w-3 opacity-60" />
            </Link>
          )}
          {snapshot.overdueTasks > 0 && (
            <Link
              to="/dashboard/ideas"
              className="flex items-center gap-3 border border-red-200 bg-red-50 px-3 py-3 text-td-sm text-red-900 touch-manipulation hover:bg-red-100"
            >
              <FontAwesomeIcon icon={faExclamationTriangle} className="h-4 w-4 shrink-0" />
              <span>
                {snapshot.overdueTasks} overdue task{snapshot.overdueTasks !== 1 ? 's' : ''}
              </span>
              <FontAwesomeIcon icon={faChevronRight} className="ml-auto h-3 w-3 opacity-60" />
            </Link>
          )}
        </div>
      )}

      {upcomingDates.length > 0 && (
        <section className="px-4 pt-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-td-xs font-medium uppercase tracking-wider text-td-faint">
              Upcoming dates
            </h2>
            <Link
              to="/dashboard/dates"
              className="text-td-xs text-td-muted hover:text-td-text"
            >
              View all
            </Link>
          </div>
          <ul className="divide-y divide-td-border border border-td-border">
            {upcomingDates.map(({ event, occurrence }) => (
              <li key={event.$id}>
                <Link
                  to="/dashboard/dates"
                  className="flex items-center gap-3 px-3 py-2.5 hover:bg-td-hover"
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-td-hover"
                    style={{ color: EVENT_TYPE_COLORS[event.eventType] || EVENT_TYPE_COLORS.custom }}
                  >
                    <FontAwesomeIcon icon={faCakeCandles} className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-td-sm text-td-text">
                      {event.personName || event.title}
                    </span>
                    <span className="block text-td-xs text-td-faint">
                      {formatUpcomingDate(occurrence.date)}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-td-xs text-amber-800">
                    {relativeDayLabel(occurrence.date, formatDateOnly(new Date()))}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="px-4 py-5">
        <h2 className="mb-3 text-td-xs font-medium uppercase tracking-wider text-td-faint">
          Main
        </h2>
        <ul className="grid gap-3">
          {dashboardSections.map((section) => (
            <li key={section.id}>
              <Link
                to={section.to}
                className="flex min-h-[72px] items-center gap-3 border border-td-border bg-td-bg px-4 py-3 touch-manipulation hover:bg-td-hover md:min-h-0"
              >
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${section.accent}`}
                >
                  <FontAwesomeIcon icon={section.icon} className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-td-base font-medium text-td-text">{section.title}</p>
                  <p className="text-td-xs text-td-faint">{section.description}</p>
                </div>
                <FontAwesomeIcon icon={faChevronRight} className="h-3 w-3 shrink-0 text-td-faint" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="px-4 pb-6">
        <h2 className="mb-3 text-td-xs font-medium uppercase tracking-wider text-td-faint">
          At a glance
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <Link
            to="/dashboard/ideas"
            className="border border-td-border px-3 py-3 touch-manipulation hover:bg-td-hover"
          >
            <p className="text-td-xs text-td-faint">Pending tasks</p>
            <p className="mt-1 text-2xl font-semibold text-td-text">{snapshot.pendingTasks}</p>
          </Link>
          <Link
            to="/dashboard/shopping"
            className="border border-td-border px-3 py-3 touch-manipulation hover:bg-td-hover"
          >
            <p className="text-td-xs text-td-faint">Shopping items</p>
            <p className="mt-1 text-2xl font-semibold text-td-text">{snapshot.shoppingItems}</p>
          </Link>
        </div>
      </section>

      {!isMobileNav && (
        <section className="px-4 pb-8">
          <h2 className="mb-3 text-td-xs font-medium uppercase tracking-wider text-td-faint">
            More
          </h2>
          <ul className="divide-y divide-td-border border border-td-border">
            {secondaryLinks.map((item) => (
              <li key={item.id}>
                <Link
                  to={item.to}
                  className="flex items-center gap-3 px-4 py-3 text-td-sm text-td-text hover:bg-td-hover"
                >
                  <FontAwesomeIcon icon={item.icon} className="h-4 w-4 text-td-muted" />
                  <span>{item.title}</span>
                  <FontAwesomeIcon icon={faChevronRight} className="ml-auto h-3 w-3 text-td-faint" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
