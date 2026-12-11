import { useEffect, useMemo, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import {
  faCalendarDay,
  faChevronLeft,
  faChevronRight,
  faPlus,
} from '@fortawesome/free-solid-svg-icons'
import {
  EVENT_TYPE_COLORS,
  buildMonthGrid,
  occurrenceDateForYear,
  parseDateOnly,
  relativeDayLabel,
  yearsLabel,
} from '../../lib/utils/importantDates'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function shiftDate(dateKey, amount) {
  const parsed = parseDateOnly(dateKey)
  if (!parsed) return dateKey
  const shifted = new Date(
    Date.UTC(parsed.y, parsed.m - 1, parsed.d) + amount * 24 * 60 * 60 * 1000
  )
  return `${shifted.getUTCFullYear()}-${String(
    shifted.getUTCMonth() + 1
  ).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`
}

function longDate(dateKey) {
  const parsed = parseDateOnly(dateKey)
  if (!parsed) return dateKey
  return new Date(parsed.y, parsed.m - 1, parsed.d).toLocaleDateString(
    undefined,
    { weekday: 'long', month: 'long', day: 'numeric' }
  )
}

function eventName(event) {
  return event.personName || event.title
}

export function DateCalendar({
  year,
  month,
  dates,
  todayKey,
  selectedDate,
  onSelectDate,
  onPrevMonth,
  onNextMonth,
  onToday,
  onEdit,
  onAdd,
}) {
  const cells = useMemo(() => buildMonthGrid(year, month), [year, month])
  const [focusedDate, setFocusedDate] = useState(selectedDate || todayKey)

  useEffect(() => {
    if (selectedDate) setFocusedDate(selectedDate)
  }, [selectedDate])

  const eventsByDate = useMemo(() => {
    const map = new Map()
    const years = new Set(cells.map((cell) => cell.year))

    for (const event of dates) {
      for (const occurrenceYear of years) {
        const date = occurrenceDateForYear(event, occurrenceYear)
        if (!date) continue
        if (!map.has(date)) map.set(date, [])
        map.get(date).push({
          event,
          occurrence: { date, year: occurrenceYear },
        })
      }
    }

    for (const entries of map.values()) {
      entries.sort((a, b) =>
        eventName(a.event).localeCompare(eventName(b.event))
      )
    }

    return map
  }, [dates, cells])

  const monthLabel = new Date(year, month - 1, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  })

  const selectedEntries = eventsByDate.get(selectedDate) || []
  const selectedIsLeapClamp = selectedEntries.some(
    (entry) =>
      entry.event.monthDay === '02-29' &&
      parseDateOnly(entry.occurrence.date)?.d === 28
  )

  const moveFocus = (dateKey) => {
    setFocusedDate(dateKey)
    onSelectDate(dateKey)
  }

  const handleKeyDown = (event, dateKey) => {
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault()
        moveFocus(shiftDate(dateKey, -1))
        break
      case 'ArrowRight':
        event.preventDefault()
        moveFocus(shiftDate(dateKey, 1))
        break
      case 'ArrowUp':
        event.preventDefault()
        moveFocus(shiftDate(dateKey, -7))
        break
      case 'ArrowDown':
        event.preventDefault()
        moveFocus(shiftDate(dateKey, 7))
        break
      case 'Home':
        event.preventDefault()
        moveFocus(shiftDate(dateKey, -parseDateOnly(dateKey).d + 1))
        break
      case 'End': {
        event.preventDefault()
        const parsed = parseDateOnly(dateKey)
        const last = new Date(Date.UTC(parsed.y, parsed.m, 0)).getUTCDate()
        moveFocus(shiftDate(dateKey, last - parsed.d))
        break
      }
      case 'Escape':
        onSelectDate(null)
        break
      default:
        break
    }
  }

  return (
    <div className="rounded-xl border border-td-border bg-td-bg">
      <div className="flex items-center justify-between gap-2 border-b border-td-border px-3 py-2.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onPrevMonth}
            aria-label="Previous month"
            className="flex h-9 w-9 items-center justify-center rounded-md text-td-muted hover:bg-td-hover hover:text-td-text"
          >
            <FontAwesomeIcon icon={faChevronLeft} className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onNextMonth}
            aria-label="Next month"
            className="flex h-9 w-9 items-center justify-center rounded-md text-td-muted hover:bg-td-hover hover:text-td-text"
          >
            <FontAwesomeIcon icon={faChevronRight} className="h-3 w-3" />
          </button>
        </div>

        <h2 className="text-td-base font-semibold text-td-text">{monthLabel}</h2>

        <button
          type="button"
          onClick={onToday}
          className="flex min-h-[36px] items-center gap-1.5 rounded-md px-2 text-td-xs text-td-muted hover:bg-td-hover hover:text-td-text"
        >
          <FontAwesomeIcon icon={faCalendarDay} className="h-3 w-3" />
          Today
        </button>
      </div>

      <div
        role="grid"
        aria-label={`${monthLabel} calendar`}
        className="grid grid-cols-7 border-b border-td-border px-1 pt-2"
      >
        {WEEKDAYS.map((day) => (
          <div
            key={day}
            role="columnheader"
            className="pb-1 text-center text-[10px] font-medium uppercase tracking-wider text-td-faint"
          >
            {day}
          </div>
        ))}
      </div>

      <div
        role="grid"
        aria-label={`${monthLabel} dates`}
        className="grid grid-cols-7 gap-px bg-td-border p-px"
      >
        {cells.map((cell) => {
          const entries = eventsByDate.get(cell.date) || []
          const isToday = cell.date === todayKey
          const isSelected = cell.date === selectedDate
          const isLeapClamp = entries.some(
            (entry) =>
              entry.event.monthDay === '02-29' &&
              parseDateOnly(entry.occurrence.date)?.d === 28
          )

          return (
            <div
              key={cell.date}
              role="gridcell"
              className={`relative min-h-[68px] bg-td-bg p-1 sm:min-h-[92px] ${
                cell.isCurrentMonth ? '' : 'bg-td-hover/40'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectDate(cell.date)}
                onKeyDown={(event) => handleKeyDown(event, cell.date)}
                onFocus={() => setFocusedDate(cell.date)}
                tabIndex={cell.date === focusedDate ? 0 : -1}
                aria-label={`${longDate(cell.date)}, ${entries.length} ${
                  entries.length === 1 ? 'date' : 'dates'
                }`}
                aria-pressed={isSelected}
                className={`flex h-6 w-6 items-center justify-center rounded-full text-td-xs tabular-nums transition-colors ${
                  isToday
                    ? 'border border-td-text font-semibold text-td-text'
                    : cell.isCurrentMonth
                      ? 'text-td-text'
                      : 'text-td-faint'
                } ${isSelected ? 'bg-td-text text-white' : 'hover:bg-td-hover'}`}
              >
                {cell.day}
              </button>

              {entries.length > 0 && (
                <>
                  <div className="mt-0.5 flex flex-wrap gap-0.5 sm:hidden">
                    {entries.slice(0, 4).map((entry) => (
                      <span
                        key={`${entry.event.$id}-${entry.occurrence.date}`}
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor:
                            EVENT_TYPE_COLORS[entry.event.eventType] ||
                            EVENT_TYPE_COLORS.custom,
                        }}
                        aria-hidden
                      />
                    ))}
                    {entries.length > 4 && (
                      <span className="text-[9px] leading-none text-td-faint">
                        +{entries.length - 4}
                      </span>
                    )}
                  </div>

                  <div className="mt-1 hidden space-y-0.5 sm:block">
                    {entries.slice(0, 2).map((entry) => (
                      <button
                        key={`${entry.event.$id}-${entry.occurrence.date}`}
                        type="button"
                        onClick={() => onEdit(entry.event)}
                        title={`${eventName(entry.event)} — ${yearsLabel(
                          entry.event,
                          entry.occurrence
                        ) || entry.event.title}`}
                        className="flex w-full items-center gap-1 truncate rounded px-1 py-0.5 text-left text-[10px] leading-tight text-td-text hover:bg-td-hover"
                      >
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{
                            backgroundColor:
                              EVENT_TYPE_COLORS[entry.event.eventType] ||
                              EVENT_TYPE_COLORS.custom,
                          }}
                          aria-hidden
                        />
                        <span className="truncate">
                          {eventName(entry.event)}
                        </span>
                      </button>
                    ))}
                    {entries.length > 2 && (
                      <button
                        type="button"
                        onClick={() => onSelectDate(cell.date)}
                        className="w-full rounded px-1 text-left text-[10px] text-td-faint hover:text-td-text"
                      >
                        +{entries.length - 2} more
                      </button>
                    )}
                  </div>
                </>
              )}

              <button
                type="button"
                onClick={() => onAdd(cell.date)}
                aria-label={`Add a date on ${longDate(cell.date)}`}
                className="absolute bottom-1 right-1 hidden h-5 w-5 items-center justify-center rounded text-td-faint hover:bg-td-hover hover:text-td-text group-hover:flex focus:flex sm:flex"
              >
                <FontAwesomeIcon icon={faPlus} className="h-2.5 w-2.5" />
              </button>

              {isLeapClamp && (
                <span
                  className="absolute right-1 top-1 rounded bg-amber-100 px-1 text-[8px] font-medium leading-4 text-amber-800"
                  title="This date is Feb 29; shown on Feb 28 because this year is not a leap year"
                >
                  leap
                </span>
              )}
            </div>
          )
        })}
      </div>

      {selectedDate && (
        <div className="border-t border-td-border px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-td-sm font-medium text-td-text">
                {longDate(selectedDate)}
              </p>
              <p className="text-td-xs text-td-faint">
                {relativeDayLabel(selectedDate, todayKey)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onAdd(selectedDate)}
              className="flex min-h-[36px] items-center gap-1.5 rounded-md border border-td-border px-2.5 text-td-xs text-td-text hover:bg-td-hover"
            >
              <FontAwesomeIcon icon={faPlus} className="h-3 w-3" />
              Add date
            </button>
          </div>

          {selectedIsLeapClamp && (
            <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-td-xs text-amber-800">
              A Feb 29 date is shown on Feb 28 in non-leap years.
            </p>
          )}

          {selectedEntries.length === 0 ? (
            <p className="mt-3 text-td-sm text-td-muted">
              Nothing on this day.
            </p>
          ) : (
            <ul className="mt-3 space-y-1">
              {selectedEntries.map((entry) => {
                const years = yearsLabel(entry.event, entry.occurrence)
                return (
                  <li key={`${entry.event.$id}-${entry.occurrence.date}`}>
                    <button
                      type="button"
                      onClick={() => onEdit(entry.event)}
                      className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-td-hover"
                    >
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor:
                            EVENT_TYPE_COLORS[entry.event.eventType] ||
                            EVENT_TYPE_COLORS.custom,
                        }}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-td-sm text-td-text">
                          {eventName(entry.event)}
                        </span>
                        {years && (
                          <span className="block text-td-xs text-td-faint">
                            {years}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
