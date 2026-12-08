import { normalizeSeverity, SEVERITY_MAX, SEVERITY_MIN } from '../../lib/utils/taskSyntax'

const SEVERITY_OPTIONS = Array.from(
  { length: SEVERITY_MAX - SEVERITY_MIN + 1 },
  (_, index) => SEVERITY_MIN + index
)

const SEVERITY_HINTS = {
  1: 'lowest',
  4: 'highest',
}

/**
 * Compact 1–4 severity picker used by every task entry point.
 */
export function SeverityControl({
  value,
  onChange,
  label = 'Severity',
  hint = false,
  className = '',
}) {
  const current = normalizeSeverity(value)
  const showLabel = Boolean(label)

  return (
    <div className={className}>
      {showLabel && (
        <span className="block text-td-header uppercase tracking-wider text-td-muted mb-1">
          {label}
        </span>
      )}
      <div
        role="radiogroup"
        aria-label={label || 'Severity'}
        className="inline-flex border border-td-border"
      >
        {SEVERITY_OPTIONS.map((severity) => {
          const selected = current === severity
          const hintText = SEVERITY_HINTS[severity]

          return (
            <button
              key={severity}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`Severity ${severity}${hintText ? ` (${hintText})` : ''}`}
              title={`Severity ${severity}${hintText ? ` (${hintText})` : ''}`}
              onClick={() => onChange(severity)}
              className={`min-h-[36px] min-w-[36px] px-2 text-td-xs transition-colors md:min-h-0 md:min-w-[2rem] ${
                selected
                  ? 'bg-td-text text-white'
                  : 'text-td-muted hover:bg-td-hover hover:text-td-text'
              }`}
            >
              {severity}
            </button>
          )
        })}
      </div>
      {hint && (
        <p className="mt-1 text-td-xs text-td-faint">
          1 = lightest tint · 4 = strongest
        </p>
      )}
    </div>
  )
}
