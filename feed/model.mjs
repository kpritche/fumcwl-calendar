// @ts-check
/**
 * Turns Planning Center Calendar API responses into the public feed.
 *
 * Pure: no network, no clock. Everything the page shows is decided here from
 * PCO's own data, so the only place anyone configures the calendar is PCO.
 *
 *   - An event is public when PCO says it is visible in Church Center, it is
 *     not link-only, and the occurrence is not canceled.
 *   - A calendar starts switched on when it is PCO's default calendar or its
 *     PCO description says "shown by default". Every other calendar is still
 *     in the filters, switched off.
 *   - A highlighted event is one PCO marks Featured.
 *   - "Recurring" comes from PCO's recurrence field.
 *
 * An event's description is published, as text and links only (see
 * describe.mjs). Its owner and anything about people never are.
 */

import { addDays, localParts } from '../shared/dates.mjs';
import { describe, plainText } from './describe.mjs';

export const FEED_VERSION = 1;

/**
 * The domain in every subscription UID. It must never change: a calendar app
 * treats an event whose UID changed as a different event.
 */
const UID_DOMAIN = 'planningcenteronline.com';

/**
 * Marker a calendar's PCO description carries to start switched on. Opt-in, so
 * a calendar someone adds to PCO later does not appear on the website by itself.
 */
const SHOWN_MARKER = /shown\s+by\s+default/i;

/**
 * PCO names calendar colors instead of giving hex. These are only ever small
 * identification dots. An unknown name gets the fallback.
 */
const CALENDAR_COLORS = {
  blue: '#2966B5', aqua: '#1F9FC4', teal: '#218C8C', green: '#3D944F',
  yellow: '#D9A621', orange: '#DB7D24', pink: '#DE6B94', purple: '#7D4FA6',
  magenta: '#C73885', indigo: '#4B55B8',
  blue_bold: '#1A4F96', aqua_bold: '#127D9C', teal_bold: '#146B6B',
  green_bold: '#2A7339', yellow_bold: '#B38412', orange_bold: '#B8600F',
  pink_bold: '#C24674', purple_bold: '#5E3585', magenta_bold: '#A12068',
  indigo_bold: '#343D96',
};
const FALLBACK_COLOR = '#8A8F8C';
const HEX = /^#[0-9a-f]{6}$/i;

/** @param {string|null|undefined} text */
const clean = (text) => (text || '').replace(/\s+/g, ' ').trim();

/**
 * The days and times one occurrence covers, in the church's time zone.
 * PCO stamps all-day events at UTC midnight, so their dates are read as
 * written; converting them would move them to the evening before.
 * @param {Date} start @param {Date|null} end @param {boolean} allDay @param {string} tz
 */
function span(start, end, allDay, tz) {
  if (allDay) {
    const date = start.toISOString().slice(0, 10);
    let endDate = (end || start).toISOString().slice(0, 10);
    if (endDate > date && end && end.toISOString().slice(11, 16) === '00:00') endDate = addDays(endDate, -1);
    return { date, endDate: endDate < date ? date : endDate, start: '', end: '' };
  }
  const s = localParts(start, tz);
  const e = end ? localParts(end, tz) : null;
  let endDate = e ? e.date : s.date;
  // An event that ends exactly at midnight belongs to the day before.
  if (e && endDate > s.date && e.time === '00:00') endDate = addDays(endDate, -1);
  return { date: s.date, endDate, start: s.time, end: e ? e.time : '' };
}

/** A time block that books the room around an event, not the event itself. */
const SETUP_OR_TEARDOWN = /^\s*(set[\s-]?up|tear[\s-]?down|clean[\s-]?up)\b/i;

/**
 * When the event itself happens, without the set-up and tear-down booked
 * around it.
 *
 * PCO's published time is the answer when it has one: it spans the time blocks
 * someone marked visible. When no block is marked visible PCO publishes no
 * time at all, and the occurrence's own start and end cover everything from
 * set-up to tear-down. In that case use the blocks that are not set-up or
 * tear-down, and only if there are none, the whole booking.
 * @param {any} attributes the occurrence's attributes
 * @param {any[]} blocks its EventTime records
 * @returns {{ start: string, end: string }} ISO instants; '' when unknown
 */
function eventSpan(attributes, blocks) {
  if (attributes.published_starts_at) {
    return { start: attributes.published_starts_at, end: attributes.published_ends_at || attributes.ends_at || '' };
  }
  const timed = blocks.map((b) => b.attributes || {}).filter((b) => b.starts_at);
  const own = timed.filter((b) => !SETUP_OR_TEARDOWN.test(b.name || ''));
  if (own.length === 0) return { start: attributes.starts_at || '', end: attributes.ends_at || '' };
  const starts = own.map((b) => b.starts_at).sort();
  const ends = own.map((b) => b.ends_at || b.starts_at).sort();
  return { start: starts[0], end: ends[ends.length - 1] };
}

/**
 * Whether PCO's recurrence says this event is one of a repeating series.
 * "Daily" counts once it runs a week or more: a two-day "every day" event is a
 * special, not a routine. With no recurrence field at all, three or more
 * occurrences in the feed's window count as a series.
 * @param {string|null|undefined} recurrence PCO's value: None, Daily, Weekly, Monthly, ...
 * @param {number[]} starts epoch ms of the event's occurrences in the window
 */
export function isRecurring(recurrence, starts) {
  const rec = clean(recurrence).toLowerCase();
  if (rec === 'none') return false;
  if (rec === 'daily') return starts.length >= 7;
  if (rec) return true;
  return starts.length >= 3;
}

/**
 * @typedef {{ id: string, name: string, color: string, default: boolean, hidden: boolean }} FeedCalendar
 * @typedef {{ id: string, name: string, color: string }} FeedTag
 * @typedef {{ id: string, name: string, tags: FeedTag[] }} FeedTagGroup
 * @typedef {{ id: string, event: string, title: string, date: string, endDate?: string,
 *   start: string, end: string, allDay?: boolean, cal: string, tags: string[],
 *   recurring: boolean, repeats: string, featured: boolean, where: string }} FeedEvent
 * @typedef {{ v: number, generated: string, tz: string, subscribe: string, calendars: FeedCalendar[],
 *   tagGroups: FeedTagGroup[], events: FeedEvent[],
 *   details: Record<string, import('./describe.mjs').Paragraph[]> }} Feed  `details` is keyed by `FeedEvent.event`
 */

/**
 * @param {object} input
 * @param {any[]} input.calendars       `data` of GET /calendars, in PCO's order
 * @param {any[]} input.tagGroups       `data` of GET /tag_groups?include=tags
 * @param {any[]} input.tags            `included` Tag records of the same call
 * @param {any[]} input.instancePages   pages of GET /event_instances?include=event,tags,event_times
 * @param {Date}  input.now
 * @param {string} input.tz             IANA zone the church keeps its clock in
 * @param {string} [input.publicBase]   where feed.json is served from, for the subscribe link
 * @returns {{ feed: Feed, ics: string }}
 */
export function buildFeed({ calendars, tagGroups, tags, instancePages, now, tz, publicBase = '' }) {
  const today = localParts(now, tz).date;

  /** @type {Map<string, any>} */
  const parents = new Map();
  /** @type {Map<string, any>} */
  const timeBlocks = new Map();
  /** @type {any[]} */
  const instances = [];
  for (const page of instancePages) {
    for (const item of page.included || []) {
      if (item.type === 'Event') parents.set(item.id, item);
      else if (item.type === 'EventTime') timeBlocks.set(item.id, item);
    }
    for (const item of page.data || []) instances.push(item);
  }

  /** @type {Array<FeedEvent & { startMs: number, endMs: number, location: string }>} */
  const rows = [];
  /** @type {Map<string, number[]>} */
  const startsByEvent = new Map();
  /** @type {Map<string, string>} */
  const recurrenceByEvent = new Map();
  const seen = new Set();

  for (const instance of instances) {
    if (seen.has(instance.id)) continue; // a page boundary can repeat a row
    seen.add(instance.id);
    const a = instance.attributes || {};
    const parentId = instance.relationships?.event?.data?.id;
    const parent = parentId ? parents.get(parentId) : null;
    if (!parent) continue;
    const pa = parent.attributes || {};
    if (!pa.visible_in_church_center || pa.link_only || a.canceled) continue;
    const cal = parent.relationships?.calendar?.data?.id;
    if (!cal) continue;

    const blocks = (instance.relationships?.event_times?.data || [])
      .map((/** @type {any} */ ref) => timeBlocks.get(ref.id)).filter(Boolean);
    const { start: startIso, end: endIso } = eventSpan(a, blocks);
    if (!startIso) continue;
    const start = new Date(startIso);
    const end = endIso ? new Date(endIso) : null;
    if (Number.isNaN(start.getTime())) continue;

    const title = clean(a.name || pa.name);
    if (!title) continue;
    const allDay = Boolean(a.all_day_event);
    const when = span(start, end, allDay, tz);

    const list = startsByEvent.get(parentId) || [];
    list.push(start.getTime());
    startsByEvent.set(parentId, list);
    if (!recurrenceByEvent.has(parentId)) recurrenceByEvent.set(parentId, a.recurrence || '');

    if (when.endDate < today) continue; // already over

    const location = clean(a.location);
    const repeats = clean(a.compact_recurrence_description);
    /** @type {FeedEvent & { startMs: number, endMs: number, location: string }} */
    const row = {
      id: String(instance.id),
      event: String(parentId),
      title,
      date: when.date,
      start: when.start,
      end: when.end,
      cal: String(cal),
      tags: (instance.relationships?.tags?.data || []).map((/** @type {any} */ t) => String(t.id)),
      recurring: false,
      repeats: /^does not repeat$/i.test(repeats) ? '' : repeats,
      featured: Boolean(pa.featured),
      where: clean(location.split(' - ')[0]),
      startMs: start.getTime(),
      endMs: (end || start).getTime(),
      location,
    };
    if (when.endDate !== when.date) row.endDate = when.endDate;
    if (allDay) row.allDay = true;
    rows.push(row);
  }

  for (const row of rows) {
    const starts = (startsByEvent.get(row.event) || []).slice().sort((x, y) => x - y);
    row.recurring = isRecurring(recurrenceByEvent.get(row.event), starts);
  }
  rows.sort((x, y) => x.date.localeCompare(y.date) || Number(Boolean(y.allDay)) - Number(Boolean(x.allDay))
    || x.start.localeCompare(y.start) || x.title.localeCompare(y.title));

  // Filters list only what has something to show.
  const usedCalendars = new Set(rows.map((r) => r.cal));
  const usedTags = new Set(rows.flatMap((r) => r.tags));

  /** @type {FeedCalendar[]} */
  const feedCalendars = calendars
    .filter((c) => usedCalendars.has(String(c.id)))
    .map((c) => {
      const a = c.attributes || {};
      return {
        id: String(c.id),
        name: clean(a.name) || `Calendar ${c.id}`,
        color: CALENDAR_COLORS[/** @type {keyof typeof CALENDAR_COLORS} */ (a.color)] || FALLBACK_COLOR,
        default: Boolean(a.default),
        hidden: !(a.default || SHOWN_MARKER.test(a.description || '')),
      };
    });
  const knownCalendars = new Set(feedCalendars.map((c) => c.id));

  /** @type {Map<string, any>} */
  const tagById = new Map(tags.filter((t) => t.type === 'Tag').map((t) => [String(t.id), t]));
  /** @type {FeedTagGroup[]} */
  const feedTagGroups = tagGroups
    .map((g) => ({
      id: String(g.id),
      name: clean(g.attributes?.name),
      tags: (g.relationships?.tags?.data || [])
        .map((/** @type {any} */ ref) => tagById.get(String(ref.id)))
        .filter((/** @type {any} */ t) => t && usedTags.has(String(t.id)))
        .sort((/** @type {any} */ x, /** @type {any} */ y) => (x.attributes?.position || 0) - (y.attributes?.position || 0))
        .map((/** @type {any} */ t) => ({
          id: String(t.id),
          name: clean(t.attributes?.name),
          color: HEX.test(t.attributes?.color || '') ? t.attributes.color : FALLBACK_COLOR,
        })),
    }))
    .filter((g) => g.name && g.tags.length > 0);
  const groupedTags = new Set(feedTagGroups.flatMap((g) => g.tags.map((t) => t.id)));

  const events = rows
    .filter((r) => knownCalendars.has(r.cal))
    .map(({ startMs, endMs, location, ...event }) => ({ ...event, tags: event.tags.filter((t) => groupedTags.has(t)) }));

  // One description per event, however many times it repeats.
  /** @type {Feed['details']} */
  const details = {};
  for (const event of events) {
    if (event.event in details) continue;
    const pa = parents.get(event.event)?.attributes || {};
    const paragraphs = describe(pa.description);
    details[event.event] = paragraphs.length ? paragraphs : describe(String(pa.summary || '').replace(/</g, '&lt;').replace(/\n/g, '<br>'));
    if (!details[event.event].length) delete details[event.event];
  }
  const base = publicBase.replace(/\/+$/, '');

  /** @type {Feed} */
  const feed = {
    v: FEED_VERSION,
    generated: now.toISOString().replace(/\.\d{3}Z$/, 'Z'),
    tz,
    subscribe: base ? `${base.replace(/^https?:/, 'webcal:')}/calendar.ics` : '',
    calendars: feedCalendars,
    tagGroups: feedTagGroups,
    events,
    details,
  };

  const shown = new Set(feedCalendars.filter((c) => !c.hidden).map((c) => c.id));
  const calendarName = (feedCalendars.find((c) => c.default) || feedCalendars[0])?.name || 'Calendar';
  const ics = buildIcs(rows.filter((r) => shown.has(r.cal)), { name: calendarName, now, details });
  return { feed, ics };
}

/** @param {string} text */
const icsText = (text) => text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds a content line at 75 octets, as RFC 5545 asks. @param {string} line */
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out = [];
  let chunk = '';
  let size = 0;
  for (const ch of line) {
    const n = new TextEncoder().encode(ch).length;
    if (size + n > (out.length ? 74 : 75)) { out.push(chunk); chunk = ''; size = 0; }
    chunk += ch; size += n;
  }
  out.push(chunk);
  return out.join('\r\n ');
}

/** @param {number} ms */
const icsUtc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

/**
 * The subscription file: every public event on a calendar that starts shown.
 * @param {Array<FeedEvent & { startMs: number, endMs: number, location: string }>} rows
 * @param {{ name: string, now: Date, details: Feed['details'] }} meta
 */
function buildIcs(rows, { name, now, details }) {
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//fumcwl-calendar//feed//EN', 'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH', `X-WR-CALNAME:${icsText(name)}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ];
  for (const r of rows) {
    lines.push('BEGIN:VEVENT', `UID:pco-${r.id}@${UID_DOMAIN}`, `DTSTAMP:${icsUtc(now.getTime())}`);
    if (r.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${r.date.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${addDays(r.endDate || r.date, 1).replace(/-/g, '')}`);
    } else {
      lines.push(`DTSTART:${icsUtc(r.startMs)}`, `DTEND:${icsUtc(Math.max(r.endMs, r.startMs))}`);
    }
    lines.push(`SUMMARY:${icsText(r.title)}`);
    if (r.location) lines.push(`LOCATION:${icsText(r.location)}`);
    if (details[r.event]) lines.push(`DESCRIPTION:${icsText(plainText(details[r.event]))}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
