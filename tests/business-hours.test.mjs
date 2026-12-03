import test from "node:test";
import assert from "node:assert/strict";
import { businessHours } from "../src/data/hours.mjs";
import {
  formatPeriods,
  getBusinessStatus,
  getRegularHoursRows,
  getScheduleForDate,
  validateBusinessHoursConfig,
} from "../src/public/business-hours.js";

const statusAt = (iso, config = businessHours) => getBusinessStatus(config, new Date(iso));
const withExceptions = ({ specialHours = [], temporaryClosures = [] } = {}) => ({
  ...structuredClone(businessHours),
  specialHours,
  temporaryClosures,
});

test("central configuration preserves the verified weekly schedule", () => {
  assert.deepEqual(validateBusinessHoursConfig(businessHours), []);
  assert.equal(businessHours.timeZone, "America/Chicago");
  assert.equal(formatPeriods(businessHours.regularHours.monday), "Closed");
  assert.equal(formatPeriods(businessHours.regularHours.tuesday), "10 AM – 7 PM");
  assert.equal(formatPeriods(businessHours.regularHours.saturday), "9:30 AM – 6 PM");
  assert.equal(formatPeriods(businessHours.regularHours.sunday), "11 AM – 5 PM");
  assert.deepEqual(getRegularHoursRows(businessHours, { groupConsecutive: true }).map(({ label }) => label), ["Monday", "Tue – Fri", "Saturday", "Sunday"]);
});

test("reports before opening, opening soon, open, closing soon, and exact boundaries", () => {
  assert.equal(statusAt("2026-12-01T15:00:00Z").label, "Closed · Opens at 10 AM");
  assert.equal(statusAt("2026-12-01T15:30:00Z").label, "Opening soon · Opens at 10 AM");
  assert.equal(statusAt("2026-12-01T16:00:00Z").label, "Open · Closes at 7 PM");
  assert.equal(statusAt("2026-12-02T00:30:00Z").label, "Closing soon · Closes at 7 PM");
  assert.equal(statusAt("2026-12-02T01:00:00Z").label, "Closed · Opens tomorrow at 10 AM");
});

test("finds the next opening across regular and consecutive closed days", () => {
  assert.equal(statusAt("2026-12-06T23:00:00Z").label, "Closed · Opens Tuesday at 10 AM");
  assert.equal(statusAt("2026-12-07T18:00:00Z").label, "Closed · Opens tomorrow at 10 AM");
});

test("date-specific holiday closures and modified hours override the weekly schedule", () => {
  const config = withExceptions({
    specialHours: [
      { date: "2026-12-24", label: "Christmas Eve", periods: [{ opens: "12:00", closes: "15:00" }] },
      { date: "2026-12-25", label: "Christmas Day", closed: true },
    ],
  });
  assert.equal(statusAt("2026-12-24T17:30:00Z", config).label, "Opening soon · Opens at 12 PM");
  assert.equal(statusAt("2026-12-24T18:00:00Z", config).label, "Open · Closes at 3 PM");
  assert.equal(statusAt("2026-12-25T18:00:00Z", config).label, "Closed · Opens tomorrow at 9:30 AM");
  assert.equal(getScheduleForDate(config, "2026-12-25").source, "special-hours");
});

test("supports multiple operating periods in one day", () => {
  const config = withExceptions({
    specialHours: [{
      date: "2026-12-03",
      label: "Split schedule",
      periods: [{ opens: "10:00", closes: "12:00" }, { opens: "14:00", closes: "18:00" }],
    }],
  });
  assert.equal(statusAt("2026-12-03T18:00:00Z", config).label, "Closed · Opens at 2 PM");
  assert.equal(statusAt("2026-12-03T19:30:00Z", config).label, "Opening soon · Opens at 2 PM");
  assert.equal(statusAt("2026-12-03T20:00:00Z", config).label, "Open · Closes at 6 PM");
});

test("temporary closures span days, months, and years before regular hours resume", () => {
  const holidayClosure = withExceptions({ temporaryClosures: [{ startDate: "2026-12-24", endDate: "2026-12-26", label: "Holiday closure" }] });
  assert.equal(statusAt("2026-12-25T18:00:00Z", holidayClosure).label, "Closed · Opens Sunday at 11 AM");

  const yearTransition = withExceptions({ temporaryClosures: [{ startDate: "2026-12-31", endDate: "2027-01-02", label: "Winter closure" }] });
  assert.equal(statusAt("2027-01-01T18:00:00Z", yearTransition).label, "Closed · Opens Sunday at 11 AM");
});

test("temporary closures take precedence over date-specific and regular hours", () => {
  const config = withExceptions({
    specialHours: [{ date: "2026-12-24", label: "Short day", periods: [{ opens: "12:00", closes: "15:00" }] }],
    temporaryClosures: [{ startDate: "2026-12-24", endDate: "2026-12-24", label: "Emergency closure" }],
  });
  assert.equal(getScheduleForDate(config, "2026-12-24").source, "temporary-closure");
  assert.equal(statusAt("2026-12-24T18:00:00Z", config).state, "closed");
});

test("America/Chicago calculations remain correct across daylight-saving transitions", () => {
  assert.equal(statusAt("2026-03-08T16:00:00Z").label, "Open · Closes at 5 PM");
  assert.equal(statusAt("2026-11-01T17:00:00Z").label, "Open · Closes at 5 PM");
  const sameInstant = new Date("2026-03-08T16:00:00Z");
  assert.equal(getBusinessStatus(businessHours, sameInstant).local.dateKey, "2026-03-08");
});

test("configuration validation rejects malformed and overlapping schedules", () => {
  const invalid = structuredClone(businessHours);
  invalid.regularHours.tuesday = [{ opens: "10:00", closes: "09:00" }, { opens: "08:00", closes: "12:00" }];
  invalid.specialHours = [{ date: "12/25/2026", periods: [] }];
  invalid.temporaryClosures = [{ startDate: "2027-01-02", endDate: "2027-01-01" }];
  assert.ok(validateBusinessHoursConfig(invalid).length >= 3);
});
