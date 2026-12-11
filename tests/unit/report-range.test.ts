import { describe, expect, it } from "vitest";
import { MAX_REPORT_DAYS, addDays, daysBetween, eachDay, parseRange, presets, tokyoDay } from "@/server/reports/range";

describe("days in shop time", () => {
  it("tokyoDay is the date in Japan, not UTC", () => {
    expect(tokyoDay(new Date("2026-12-10T15:00:00Z"))).toBe("2026-12-11");
    expect(tokyoDay(new Date("2026-12-10T14:59:59Z"))).toBe("2026-12-10");
    expect(tokyoDay(new Date("2026-12-31T15:30:00Z"))).toBe("2027-01-01");
  });

  it("adds days across months, years and leap days, and counts the days of a period inclusively", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(daysBetween("2026-12-01", "2026-12-01")).toBe(1);
    expect(daysBetween("2026-12-01", "2026-12-31")).toBe(31);
    expect(eachDay({ from: "2026-12-30", to: "2027-01-02" })).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  });
});

describe("the shortcuts", () => {
  it("today, yesterday, this week (Monday to today), this month so far, and the whole of last month", () => {
    // Friday 11 Dec 2026.
    expect(presets("2026-12-11")).toEqual({
      today: { from: "2026-12-11", to: "2026-12-11" },
      yesterday: { from: "2026-12-10", to: "2026-12-10" },
      thisWeek: { from: "2026-12-07", to: "2026-12-11" },
      thisMonth: { from: "2026-12-01", to: "2026-12-11" },
      lastMonth: { from: "2026-11-01", to: "2026-11-30" },
    });
  });

  it("handle a Monday, a Sunday, the start of a year and a short February", () => {
    expect(presets("2026-12-07").thisWeek).toEqual({ from: "2026-12-07", to: "2026-12-07" }); // Monday
    expect(presets("2026-12-13").thisWeek).toEqual({ from: "2026-12-07", to: "2026-12-13" }); // Sunday
    expect(presets("2027-01-05").lastMonth).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presets("2027-03-10").lastMonth).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(presets("2028-03-10").lastMonth).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(presets("2026-01-01").yesterday).toEqual({ from: "2025-12-31", to: "2025-12-31" });
  });
});

describe("parseRange (what comes from the address bar)", () => {
  const now = new Date("2026-12-11T03:00:00Z");

  it("takes a valid period", () => {
    expect(parseRange({ from: "2026-11-01", to: "2026-11-30" }, now)).toEqual({ from: "2026-11-01", to: "2026-11-30", clamped: false });
  });

  it("nothing, or nonsense, means this month so far", () => {
    for (const params of [{}, { from: "", to: "" }, { from: "yesterday", to: "tomorrow" }, { from: "2026-02-30", to: "2026-13-01" }, { from: "'; drop table sales; --" }]) {
      expect(parseRange(params, now), JSON.stringify(params)).toEqual({ from: "2026-12-01", to: "2026-12-11", clamped: false });
    }
  });

  it("one valid end alone is that single day; a reversed period is turned around", () => {
    expect(parseRange({ from: "2026-12-05" }, now)).toEqual({ from: "2026-12-05", to: "2026-12-05", clamped: false });
    expect(parseRange({ to: "2026-12-05", from: "x" }, now)).toEqual({ from: "2026-12-05", to: "2026-12-05", clamped: false });
    expect(parseRange({ from: "2026-12-10", to: "2026-12-01" }, now)).toEqual({ from: "2026-12-01", to: "2026-12-10", clamped: false });
  });

  it("a period longer than 366 days is cut to its last 366 days, and says so", () => {
    const result = parseRange({ from: "2020-01-01", to: "2026-12-11" }, now);
    expect(result).toMatchObject({ to: "2026-12-11", clamped: true });
    expect(daysBetween(result.from, result.to)).toBe(MAX_REPORT_DAYS);
    expect(parseRange({ from: "2025-12-11", to: "2026-12-11" }, now).clamped).toBe(false); // exactly 366 days
  });
});
