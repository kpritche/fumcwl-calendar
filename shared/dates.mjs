// @ts-check
/**
 * Calendar dates as "YYYY-MM-DD" strings in the church's time zone. Both the
 * feed builder and the page use these, so "what day is it at the church" has
 * one answer.
 */

/**
 * Wall-clock date and time of an instant in a time zone.
 * @param {Date} instant @param {string} tz IANA zone
 * @returns {{ date: string, time: string }} "YYYY-MM-DD" and "HH:MM"
 */
export function localParts(instant, tz) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant);
  /** @type {Record<string, string>} */
  const p = {};
  for (const part of parts) p[part.type] = part.value;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** @param {string} date YYYY-MM-DD @param {number} days */
export function addDays(date, days) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
