const {
  addDays,
  anchorOf,
  firstOnOrAfter,
  isRecurrenceRule,
  nextOccurrence,
  normalizeDateOnly,
  todayInTimezone,
} = require("../../../netlify/lib/recurrence");

const anchorFrom = (date) => anchorOf(date);

describe("normalizeDateOnly", () => {
  test("keeps valid date-only strings", () => {
    expect(normalizeDateOnly("2026-12-09")).toBe("2026-12-09");
  });

  test("strips ISO timestamps", () => {
    expect(normalizeDateOnly("2026-12-09T18:30:00.000Z")).toBe("2026-12-09");
  });

  test("rejects impossible or malformed dates", () => {
    expect(normalizeDateOnly("2026-02-30")).toBeNull();
    expect(normalizeDateOnly("12/09/2026")).toBeNull();
    expect(normalizeDateOnly(null)).toBeNull();
  });
});

describe("addDays", () => {
  test("crosses month and year boundaries", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
  });
});

describe("nextOccurrence", () => {
  test("daily, weekly and biweekly", () => {
    expect(nextOccurrence("2026-12-09", "daily")).toBe("2026-12-10");
    expect(nextOccurrence("2026-12-09", "weekly")).toBe("2026-12-16");
    expect(nextOccurrence("2026-12-09", "biweekly")).toBe("2026-12-23");
  });

  test("monthly clamps to the end of short months without losing the anchor", () => {
    const anchor = anchorFrom("2026-01-31");
    const february = nextOccurrence("2026-01-31", "monthly", anchor);
    const march = nextOccurrence(february, "monthly", anchor);
    const april = nextOccurrence(march, "monthly", anchor);

    expect(february).toBe("2026-02-28");
    expect(march).toBe("2026-03-31");
    expect(april).toBe("2026-04-30");
  });

  test("monthly handles leap February", () => {
    const anchor = anchorFrom("2028-01-31");
    expect(nextOccurrence("2028-01-31", "monthly", anchor)).toBe(
      "2028-02-29"
    );
  });

  test("quarterly keeps the anchor day", () => {
    const anchor = anchorFrom("2026-01-31");
    expect(nextOccurrence("2026-01-31", "quarterly", anchor)).toBe(
      "2026-04-30"
    );
    expect(nextOccurrence("2026-04-30", "quarterly", anchor)).toBe(
      "2026-07-31"
    );
  });

  test("yearly recreates Feb 29 only in leap years", () => {
    const anchor = anchorFrom("2024-02-29");
    const dates = [];
    let current = "2024-02-29";
    for (let i = 0; i < 4; i += 1) {
      current = nextOccurrence(current, "yearly", anchor);
      dates.push(current);
    }

    expect(dates).toEqual([
      "2025-02-28",
      "2026-02-28",
      "2027-02-28",
      "2028-02-29",
    ]);
  });

  test("returns null for unknown rules", () => {
    expect(nextOccurrence("2026-12-09", "fortnightly")).toBeNull();
  });
});

describe("firstOnOrAfter", () => {
  test("skips missed occurrences up to the target", () => {
    const anchor = anchorFrom("2026-01-31");
    expect(
      firstOnOrAfter("2026-02-28", "monthly", anchor, "2026-06-15")
    ).toBe("2026-06-30");
  });

  test("returns the starting date when it is already on or after target", () => {
    expect(
      firstOnOrAfter("2026-06-30", "monthly", null, "2026-06-15")
    ).toBe("2026-06-30");
  });
});

describe("todayInTimezone", () => {
  const now = new Date("2026-01-01T02:00:00.000Z");

  test("uses the local calendar date", () => {
    expect(todayInTimezone("America/Los_Angeles", now)).toBe("2025-12-31");
    expect(todayInTimezone("Asia/Tokyo", now)).toBe("2026-01-01");
    expect(todayInTimezone("Pacific/Kiritimati", now)).toBe("2026-01-01");
  });

  test("falls back to UTC for invalid zones", () => {
    expect(todayInTimezone("Not/AZone", now)).toBe("2026-01-01");
  });
});

describe("isRecurrenceRule", () => {
  test("accepts the six supported rules", () => {
    ["daily", "weekly", "biweekly", "monthly", "quarterly", "yearly"].forEach(
      (rule) => expect(isRecurrenceRule(rule)).toBe(true)
    );
    expect(isRecurrenceRule("hourly")).toBe(false);
  });
});
