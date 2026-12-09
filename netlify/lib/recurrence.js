/**
 * Pure date helpers for recurring tasks.
 *
 * Recurrence is calendar-based: dates are `YYYY-MM-DD` strings with no time
 * component, so no DST math is involved. Month/year rules keep the series'
 * original day (and month) as an anchor and clamp at the end of shorter
 * months, e.g. Jan 31 -> Feb 28 -> Mar 31.
 */

const RULES = new Set([
  "daily",
  "weekly",
  "biweekly",
  "monthly",
  "quarterly",
  "yearly",
]);

const pad = (value) => String(value).padStart(2, "0");

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseDateOnly(value) {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(String(value).trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  if (day > daysInMonth(year, month)) return null;

  return { year, month, day };
}

function formatDateOnly({ year, month, day }) {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function normalizeDateOnly(value) {
  const parsed = parseDateOnly(value);
  return parsed ? formatDateOnly(parsed) : null;
}

function anchorOf(value) {
  const parsed = parseDateOnly(value);
  return parsed ? { month: parsed.month, day: parsed.day } : null;
}

function addDays(dateString, amount) {
  const parsed = parseDateOnly(dateString);
  if (!parsed) return null;
  const ms =
    Date.UTC(parsed.year, parsed.month - 1, parsed.day) +
    amount * 24 * 60 * 60 * 1000;
  const next = new Date(ms);
  return formatDateOnly({
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  });
}

function addMonths(dateString, amount, anchor) {
  const parsed = parseDateOnly(dateString);
  if (!parsed) return null;

  const months = parsed.year * 12 + (parsed.month - 1) + amount;
  const year = Math.floor(months / 12);
  const month = (months % 12) + 1;
  const anchorDay = anchor?.day ?? parsed.day;
  const day = Math.min(anchorDay, daysInMonth(year, month));

  return formatDateOnly({ year, month, day });
}

function addYears(dateString, amount, anchor) {
  const parsed = parseDateOnly(dateString);
  if (!parsed) return null;

  const year = parsed.year + amount;
  const month = anchor?.month ?? parsed.month;
  const day = Math.min(anchor?.day ?? parsed.day, daysInMonth(year, month));

  return formatDateOnly({ year, month, day });
}

function isRecurrenceRule(rule) {
  return RULES.has(rule);
}

/**
 * Next scheduled date after `dateString` for a rule. `anchor` should come from
 * the series' first due date so month/year rules do not drift after clamping.
 */
function nextOccurrence(dateString, rule, anchor) {
  switch (rule) {
    case "daily":
      return addDays(dateString, 1);
    case "weekly":
      return addDays(dateString, 7);
    case "biweekly":
      return addDays(dateString, 14);
    case "monthly":
      return addMonths(dateString, 1, anchor);
    case "quarterly":
      return addMonths(dateString, 3, anchor);
    case "yearly":
      return addYears(dateString, 1, anchor);
    default:
      return null;
  }
}

/**
 * Smallest occurrence on or after `target`, starting the iteration at
 * `dateString` (which is expected to already be an occurrence).
 */
function firstOnOrAfter(dateString, rule, anchor, target, maxSteps = 5000) {
  let current = normalizeDateOnly(dateString);
  let steps = 0;

  while (current && current < target && steps < maxSteps) {
    const next = nextOccurrence(current, rule, anchor);
    if (!next || next <= current) return current;
    current = next;
    steps += 1;
  }

  return current;
}

function utcDateOnly(now = new Date()) {
  return formatDateOnly({
    year: now.getUTCFullYear(),
    month: now.getUTCMonth() + 1,
    day: now.getUTCDate(),
  });
}

function isValidTimezone(timeZone) {
  if (!timeZone) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

/** Today's calendar date in an IANA timezone, as `YYYY-MM-DD`. */
function todayInTimezone(timeZone, now = new Date()) {
  if (!isValidTimezone(timeZone)) return utcDateOnly(now);

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

module.exports = {
  RULES,
  daysInMonth,
  parseDateOnly,
  formatDateOnly,
  normalizeDateOnly,
  anchorOf,
  addDays,
  addMonths,
  addYears,
  isRecurrenceRule,
  nextOccurrence,
  firstOnOrAfter,
  utcDateOnly,
  isValidTimezone,
  todayInTimezone,
};
