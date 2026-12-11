import { useMemo } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faPlus } from '@fortawesome/free-solid-svg-icons'
import {
  EVENT_TYPE_COLORS,
  EVENT_TYPE_PLURALS,
  EVENT_TYPES,
  nextOccurrence,
  parseDateOnly,
  relativeDayLabel,
  yearsLabel,
} from '../../lib/utils/importantDates'

function formatOccurrence(dateKey) {
  const parsed = parseDateOnly(dateKey)
  if (!parsed) return dateKey
  return new Date(parsed.y, parsed.m - 1, parsed.d).toLocaleDateString(
    undefined,
    { weekday: 'short', month: 'short', day: 'numeric' }
  )
}

const ADD_LABELS = {
  birthday: 'Add a birthday',
  anniversary: 'Add an anniversary',
  memorial: 'Add a memorial',
  holiday: 'Add a holiday',
  custom: 'Add a date',
}

export function DateBoard({ dates, todayKey, onEdit, onAddForType }) {
  const columns = useMemo(() => {
    return EVENT_TYPES.map((type) => {
      const items = dates
        .filter((event) => {
          const normalizedType = EVENT_TYPES.includes(event.eventType)
            ? event.eventType
            : 'custom'
          return normalizedType === type
        })
        .map((event) => ({ event, occurrence: nextOccurrence(event, todayKey) }))
        .filter((item) => item.occurrence)
        .sort((a, b) => {
          if (a.occurrence.date !== b.occurrence.date) {
            return a.occurrence.date < b.occurrence.date ? -1 : 1
          }
          return String(a.event.personName || a.event.title).localeCompare(
            String(b.event.personName || b.event.title)
          )
        })

      return { type, items }
    })
  }, [dates, todayKey])

  return (
    <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 md:grid md:grid-cols-5 md:overflow-visible">
      {columns.map(({ type, items }) => (
        <section
          key={type}
          className="min-w-[78%] snap-start rounded-xl border border-td-border bg-td-bg md:min-w-0"
          aria-label={EVENT_TYPE_PLURALS[type]}
        >
          <div className="flex items-center gap-2 border-b border-td-border px-3 py-2.5">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: EVENT_TYPE_COLORS[type] }}
              aria-hidden
            />
            <h3 className="min-w-0 flex-1 truncate text-td-sm font-medium text-td-text">
              {EVENT_TYPE_PLURALS[type]}
            </h3>
            <span className="text-td-xs tabular-nums text-td-faint">
              {items.length}
            </span>
          </div>

          {items.length === 0 ? (
            <div className="px-3 py-4">
              <p className="text-td-xs text-td-faint">
                Nothing in {EVENT_TYPE_PLURALS[type].toLowerCase()} yet.
              </p>
              <button
                type="button"
                onClick={() => onAddForType(type)}
                className="mt-2 flex min-h-[36px] items-center gap-1.5 rounded-md border border-dashed border-td-border px-2.5 text-td-xs text-td-muted hover:border-td-border-strong hover:text-td-text"
              >
                <FontAwesomeIcon icon={faPlus} className="h-3 w-3" />
                {ADD_LABELS[type]}
              </button>
            </div>
          ) : (
            <ul className="space-y-1.5 p-2">
              {items.map(({ event, occurrence }) => {
                const years = yearsLabel(event, occurrence)
                return (
                  <li key={event.$id}>
                    <button
                      type="button"
                      onClick={() => onEdit(event)}
                      className="w-full rounded-lg border border-td-border bg-td-bg px-2.5 py-2 text-left transition-colors hover:bg-td-hover"
                      style={{ borderLeftColor: EVENT_TYPE_COLORS[type], borderLeftWidth: 3 }}
                    >
                      <p className="truncate text-td-sm font-medium text-td-text">
                        {event.personName || event.title}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-td-xs text-td-muted">
                        <span>{formatOccurrence(occurrence.date)}</span>
                        <span className="text-td-faint">
                          · {relativeDayLabel(occurrence.date, todayKey)}
                        </span>
                      </p>
                      {years && (
                        <p className="mt-0.5 text-td-xs text-td-faint">
                          {years}
                        </p>
                      )}
                      {event.notes && (
                        <p className="mt-1 line-clamp-2 text-td-xs text-td-faint">
                          {event.notes}
                        </p>
                      )}
                      {event.createTask && (
                        <p className="mt-1 inline-flex items-center rounded bg-td-hover px-1.5 py-0.5 text-[10px] text-td-muted">
                          Wish task on
                        </p>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}
