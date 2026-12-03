export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

const DAY_LABELS = Object.freeze({
  monday: "Monday",
  tuesday: "Tuesday",
  wednesday: "Wednesday",
  thursday: "Thursday",
  friday: "Friday",
  saturday: "Saturday",
  sunday: "Sunday",
});

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function dayLabel(day) {
  return DAY_LABELS[day] || day;
}

export function timeToMinutes(time) {
  if (!TIME_PATTERN.test(time || "")) throw new TypeError(`Invalid business-hours time: ${time}`);
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function formatTime(time) {
  const minutes = timeToMinutes(time);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  const period = hours >= 12 ? "PM" : "AM";
  const displayHour = hours % 12 || 12;
  return `${displayHour}${remainder ? `:${String(remainder).padStart(2, "0")}` : ""} ${period}`;
}

export function formatPeriods(periods = []) {
  if (!periods.length) return "Closed";
  return periods.map(({ opens, closes }) => `${formatTime(opens)} – ${formatTime(closes)}`).join(", ");
}

function parseDateKey(dateKey) {
  if (!DATE_PATTERN.test(dateKey || "")) throw new TypeError(`Invalid business-hours date: ${dateKey}`);
  const [year, month, day] = dateKey.split("-").map(Number);
  return { year, month, day };
}

export function addDays(dateKey, amount) {
  const { year, month, day } = parseDateKey(dateKey);
  return new Date(Date.UTC(year, month - 1, day + amount, 12)).toISOString().slice(0, 10);
}

export function weekdayForDate(dateKey) {
  const { year, month, day } = parseDateKey(dateKey);
  const sundayFirst = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  return sundayFirst[new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay()];
}

export function getZonedDateTime(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US-u-ca-gregory", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date).reduce((values, part) => {
    if (part.type !== "literal") values[part.type] = part.value;
    return values;
  }, {});

  const dateKey = `${parts.year}-${parts.month}-${parts.day}`;
  return {
    dateKey,
    day: parts.weekday.toLowerCase(),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export function getScheduleForDate(config, dateKey) {
  const closure = (config.temporaryClosures || []).find(({ startDate, endDate }) => startDate <= dateKey && dateKey <= endDate);
  if (closure) {
    return { periods: [], source: "temporary-closure", label: closure.label || "Temporary closure" };
  }

  const special = (config.specialHours || []).find((entry) => entry.date === dateKey);
  if (special) {
    return {
      periods: special.closed ? [] : (special.periods || []),
      source: "special-hours",
      label: special.label || (special.closed ? "Special closure" : "Special hours"),
    };
  }

  const day = weekdayForDate(dateKey);
  return { periods: config.regularHours?.[day] || [], source: "regular", label: null };
}

function nextOpening(config, dateKey, currentMinutes, maximumDays = 370) {
  for (let offset = 0; offset <= maximumDays; offset += 1) {
    const candidateDate = addDays(dateKey, offset);
    const schedule = getScheduleForDate(config, candidateDate);
    const periods = [...schedule.periods].sort((a, b) => timeToMinutes(a.opens) - timeToMinutes(b.opens));
    const period = periods.find(({ opens }) => offset > 0 || timeToMinutes(opens) > currentMinutes);
    if (period) return { dateKey: candidateDate, daysAway: offset, period, schedule };
  }
  return null;
}

function openingDetail(next) {
  const time = formatTime(next.period.opens);
  if (next.daysAway === 0) return `Opens at ${time}`;
  if (next.daysAway === 1) return `Opens tomorrow at ${time}`;
  return `Opens ${dayLabel(weekdayForDate(next.dateKey))} at ${time}`;
}

export function getBusinessStatus(config, now = new Date()) {
  const local = getZonedDateTime(now, config.timeZone);
  const schedule = getScheduleForDate(config, local.dateKey);
  const periods = [...schedule.periods].sort((a, b) => timeToMinutes(a.opens) - timeToMinutes(b.opens));
  const activePeriod = periods.find(({ opens, closes }) => timeToMinutes(opens) <= local.minutes && local.minutes < timeToMinutes(closes));
  const threshold = config.soonThresholdMinutes ?? 30;

  if (activePeriod) {
    const minutesUntilClose = timeToMinutes(activePeriod.closes) - local.minutes;
    const state = minutesUntilClose <= threshold ? "closing-soon" : "open";
    const status = state === "closing-soon" ? "Closing soon" : "Open";
    const detail = `Closes at ${formatTime(activePeriod.closes)}`;
    return { state, status, detail, label: `${status} · ${detail}`, local, schedule, activePeriod, minutesUntilChange: minutesUntilClose };
  }

  const next = nextOpening(config, local.dateKey, local.minutes);
  if (!next) {
    return { state: "closed", status: "Closed", detail: "Hours unavailable", label: "Closed · Hours unavailable", local, schedule, nextOpening: null };
  }

  const minutesUntilOpen = next.daysAway === 0 ? timeToMinutes(next.period.opens) - local.minutes : null;
  const state = next.daysAway === 0 && minutesUntilOpen <= threshold ? "opening-soon" : "closed";
  const status = state === "opening-soon" ? "Opening soon" : "Closed";
  const detail = openingDetail(next);
  return { state, status, detail, label: `${status} · ${detail}`, local, schedule, nextOpening: next, minutesUntilChange: minutesUntilOpen };
}

function scheduleSignature(periods) {
  return JSON.stringify(periods || []);
}

export function getRegularHoursRows(config, { groupConsecutive = false } = {}) {
  const rows = WEEKDAYS.map((day) => ({ day, label: dayLabel(day), periods: config.regularHours?.[day] || [] }));
  if (!groupConsecutive) return rows;

  return rows.reduce((groups, row) => {
    const previous = groups.at(-1);
    if (previous && scheduleSignature(previous.periods) === scheduleSignature(row.periods)) {
      previous.endDay = row.day;
      previous.label = `${dayLabel(previous.startDay).slice(0, 3)} – ${dayLabel(row.day).slice(0, 3)}`;
      return groups;
    }
    groups.push({ ...row, startDay: row.day, endDay: row.day });
    return groups;
  }, []);
}

export function validateBusinessHoursConfig(config) {
  const errors = [];
  if (!config || typeof config !== "object") return ["Configuration must be an object."];
  if (!config.timeZone) errors.push("timeZone is required.");
  else {
    try { new Intl.DateTimeFormat("en-US", { timeZone: config.timeZone }).format(); } catch { errors.push(`Invalid timeZone: ${config.timeZone}.`); }
  }
  if (!Number.isInteger(config.soonThresholdMinutes) || config.soonThresholdMinutes < 0) errors.push("soonThresholdMinutes must be a non-negative integer.");

  function validatePeriods(periods, context) {
    if (!Array.isArray(periods)) {
      errors.push(`${context} must be an array.`);
      return;
    }
    let previousClose = -1;
    for (const [index, period] of periods.entries()) {
      try {
        const opens = timeToMinutes(period.opens);
        const closes = timeToMinutes(period.closes);
        if (closes <= opens) errors.push(`${context}[${index}] must close after it opens.`);
        if (opens < previousClose) errors.push(`${context}[${index}] overlaps an earlier period.`);
        previousClose = closes;
      } catch (error) {
        errors.push(`${context}[${index}]: ${error.message}`);
      }
    }
  }

  for (const day of WEEKDAYS) validatePeriods(config.regularHours?.[day], `regularHours.${day}`);
  for (const [index, special] of (config.specialHours || []).entries()) {
    if (!DATE_PATTERN.test(special.date || "")) errors.push(`specialHours[${index}].date must use YYYY-MM-DD.`);
    if (!special.closed) validatePeriods(special.periods, `specialHours[${index}].periods`);
  }
  for (const [index, closure] of (config.temporaryClosures || []).entries()) {
    if (!DATE_PATTERN.test(closure.startDate || "") || !DATE_PATTERN.test(closure.endDate || "")) errors.push(`temporaryClosures[${index}] dates must use YYYY-MM-DD.`);
    else if (closure.endDate < closure.startDate) errors.push(`temporaryClosures[${index}].endDate must not precede startDate.`);
  }
  return errors;
}
