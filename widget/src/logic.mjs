// @ts-check
/**
 * Decides what the page shows from the feed, the visitor's filter choices and
 * today's date. Pure: no DOM, no clock, no network.
 *
 * Nothing here names a calendar, a tag or an event. Sections, chips, the
 * Sunday band and highlights are all read from what PCO put in the feed.
 */

/** A feed older than this is not shown as current. */
export const STALE_AFTER_DAYS = 3;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * @typedef {import('../../feed/model.mjs').Feed} Feed
 * @typedef {import('../../feed/model.mjs').FeedEvent} FeedEvent
 * @typedef {{ flipped: string[], tags: string[], hideWeekly: boolean, query: string,
 *   view: 'list'|'month', extraWeeks: number, month: string, day: string }} State
 */

/** @returns {State} */
export function initialState() {
  return { flipped: [], tags: [], hideWeekly: false, query: '', view: 'list', extraWeeks: 0, month: '', day: '' };
}

/** Today's date where the church is, whatever zone the visitor is in. @param {Date} now @param {string} tz */
export function todayIn(now, tz) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now);
  /** @type {Record<string, string>} */
  const p = {};
  for (const part of parts) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day}`;
}

/** @param {string} date */
const utc = (date) => new Date(`${date}T00:00:00Z`);
/** @param {string} date @param {number} n */
export function addDays(date, n) {
  const d = utc(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** 0 = Sunday. @param {string} date */
export const weekday = (date) => utc(date).getUTCDay();
/** @param {string} date */
const monthName = (date) => MONTHS[utc(date).getUTCMonth()];
/** @param {string} date */
const dayNum = (date) => utc(date).getUTCDate();

/** "14:30" -> "2:30 PM". @param {string} time */
export function clock(time) {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "Wednesday, Dec 2". @param {string} date */
export function dayLabel(date) {
  return `${DAYS[weekday(date)]}, ${monthName(date).slice(0, 3)} ${dayNum(date)}`;
}

/** "December 2 – 13" or "December 28 – January 10". @param {string} from @param {string} to */
export function rangeLabel(from, to) {
  if (from === to) return `${monthName(from)} ${dayNum(from)}`;
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  return `${monthName(from)} ${dayNum(from)} – ${sameMonth ? '' : `${monthName(to)} `}${dayNum(to)}`;
}

/** @param {Feed} feed @param {Date} now */
export function isStale(feed, now) {
  const made = Date.parse(feed.generated);
  return !Number.isFinite(made) || now.getTime() - made > STALE_AFTER_DAYS * 86400000;
}

/**
 * Which calendars are switched on: each starts from PCO's default and the
 * visitor's taps flip it.
 * @param {Feed} feed @param {State} state
 */
function shownCalendars(feed, state) {
  /** @type {Record<string, boolean>} */
  const shown = {};
  for (const c of feed.calendars) shown[c.id] = state.flipped.includes(c.id) ? c.hidden : !c.hidden;
  return shown;
}

/**
 * @param {Feed} feed @param {State} state @param {string} today YYYY-MM-DD at the church
 */
export function deriveView(feed, state, today) {
  /** @type {Record<string, import('../../feed/model.mjs').FeedCalendar>} */
  const calendar = {};
  for (const c of feed.calendars) calendar[c.id] = c;
  const shown = shownCalendars(feed, state);
  const upcoming = feed.events.filter((e) => (e.endDate || e.date) >= today && calendar[e.cal]);

  // Tag groups narrow: any tag within a group, every group that has a pick.
  const groupOf = new Map(feed.tagGroups.flatMap((g) => g.tags.map((t) => /** @type {[string, string]} */ ([t.id, g.id]))));
  /** @type {Map<string, string[]>} */
  const picks = new Map();
  for (const id of state.tags) {
    const group = groupOf.get(id);
    if (group) picks.set(group, [...(picks.get(group) || []), id]);
  }
  const query = state.query.trim().toLowerCase();

  /** @param {FeedEvent} e */
  const keep = (e) => {
    if (!shown[e.cal]) return false;
    for (const ids of picks.values()) if (!e.tags.some((t) => ids.includes(t))) return false;
    if (state.hideWeekly && e.weekly && !e.featured) return false;
    if (query && !`${e.title} ${calendar[e.cal].name} ${e.where}`.toLowerCase().includes(query)) return false;
    return true;
  };
  const kept = upcoming.filter(keep);

  /** @param {FeedEvent} e */
  const row = (e) => ({
    id: e.id,
    title: e.title,
    url: e.url,
    start: e.allDay ? 'All day' : clock(e.start),
    end: e.allDay ? (e.endDate ? `to ${dayLabel(e.endDate).split(', ')[1]}` : '')
      : e.end ? `to ${e.endDate ? `${DAYS[weekday(e.endDate)].slice(0, 3)} ` : ''}${clock(e.end)}` : '',
    calendar: calendar[e.cal].name,
    color: calendar[e.cal].color,
    where: e.where && !e.where.toLowerCase().startsWith(calendar[e.cal].name.toLowerCase()) ? e.where : '',
    repeats: e.repeats,
    featured: e.featured,
  });

  // This Sunday: the coming Sunday's events on the calendar PCO marks default.
  const sundayDate = addDays(today, (7 - weekday(today)) % 7);
  const sundayItems = upcoming
    .filter((e) => e.date === sundayDate && calendar[e.cal].default && !e.allDay)
    .map((e) => ({ time: clock(e.start).replace(/ (AM|PM)$/, ''), title: e.title, url: e.url }));

  // Coming up: one-time events PCO marks Featured, on calendars that start shown.
  const seen = new Set();
  const comingUp = upcoming
    .filter((e) => e.featured && !e.weekly && !calendar[e.cal].hidden && e.date >= today)
    .filter((e) => (seen.has(e.event) ? false : (seen.add(e.event), true)))
    .slice(0, 4)
    .map((e) => ({
      month: monthName(e.date).slice(0, 3).toUpperCase(),
      day: String(dayNum(e.date)),
      title: e.title,
      when: `${DAYS[weekday(e.date)]}${e.allDay ? '' : ` · ${clock(e.start)}`}`,
      url: e.url,
    }));

  // Filter chips.
  const chip = (/** @type {string} */ id, /** @type {string} */ label, /** @type {string} */ color, /** @type {boolean} */ on) =>
    ({ id, label, color, on });
  const sections = [];
  if (feed.calendars.length > 1) {
    sections.push({ kind: /** @type {'calendar'|'tag'} */ ('calendar'), name: 'Calendars',
      options: feed.calendars.map((c) => chip(c.id, c.name, c.color, shown[c.id])) });
  }
  for (const g of feed.tagGroups) {
    sections.push({ kind: /** @type {'calendar'|'tag'} */ ('tag'), name: g.name,
      options: g.tags.map((t) => chip(t.id, t.name, t.color, state.tags.includes(t.id))) });
  }
  const changed = state.flipped.length + [...picks.values()].flat().length + (state.hideWeekly ? 1 : 0) + (query ? 1 : 0);

  // List: today through the Sunday after next, plus two weeks per "show more".
  const lastDate = upcoming.reduce((max, e) => (e.date > max ? e.date : max), today);
  const sundayAfterNext = addDays(today, ((7 - weekday(today)) % 7) + 7);
  const listEnd = addDays(sundayAfterNext, 14 * state.extraWeeks);
  const inRange = kept.filter((e) => e.date <= listEnd);
  /** @type {Array<{ date: string, label: string, isToday: boolean, events: ReturnType<typeof row>[] }>} */
  const days = [];
  for (const e of inRange) {
    // An event already under way is listed under today.
    const date = e.date < today ? today : e.date;
    let day = days.find((d) => d.date === date);
    if (!day) { day = { date, label: dayLabel(date), isToday: date === today, events: [] }; days.push(day); }
    day.events.push(row(e));
  }
  days.sort((x, y) => x.date.localeCompare(y.date));

  // Month grid.
  const firstMonth = today.slice(0, 7);
  const lastMonth = lastDate.slice(0, 7);
  const month = state.month && state.month >= firstMonth && state.month <= lastMonth ? state.month : firstMonth;
  const monthStart = `${month}-01`;
  const gridStart = addDays(monthStart, -weekday(monthStart));
  const nextMonthStart = shiftMonth(month, 1) + '-01';
  const monthEnd = addDays(nextMonthStart, -1);
  const gridEnd = addDays(monthEnd, 6 - weekday(monthEnd));
  /** @type {Map<string, FeedEvent[]>} */
  const byDate = new Map();
  for (const e of kept) byDate.set(e.date, [...(byDate.get(e.date) || []), e]);
  const firstWithEvents = [...byDate.keys()].filter((d) => d.slice(0, 7) === month && d >= today).sort()[0];
  const picked = state.day && state.day.slice(0, 7) === month ? state.day
    : month === firstMonth ? today : firstWithEvents || '';
  const cells = [];
  for (let date = gridStart; date <= gridEnd; date = addDays(date, 1)) {
    const events = date < today ? [] : byDate.get(date) || [];
    const plain = events.filter((e) => !e.featured && !e.weekly);
    cells.push({
      date,
      num: dayNum(date),
      inMonth: date.slice(0, 7) === month,
      isToday: date === today,
      isPast: date < today,
      picked: date === picked,
      total: events.length,
      label: `${dayLabel(date)}, ${events.length === 1 ? '1 event' : `${events.length} events`}`,
      bars: events.filter((e) => e.featured).map((e) => e.title),
      items: plain.slice(0, 2).map((e) => ({ color: calendar[e.cal].color, text: `${e.allDay ? '' : `${shortClock(e.start)} `}${e.title}` })),
      more: Math.max(0, plain.length - 2),
      weekly: events.filter((e) => e.weekly && !e.featured).length,
      dots: [...new Set(events.map((e) => calendar[e.cal].color))].slice(0, 4),
    });
  }

  return {
    sunday: sundayItems.length ? { label: `${monthName(sundayDate)} ${dayNum(sundayDate)}`, short: `${monthName(sundayDate).slice(0, 3)} ${dayNum(sundayDate)}`, items: sundayItems } : null,
    comingUp,
    sections,
    changed,
    hideWeekly: state.hideWeekly,
    view: state.view,
    list: {
      heading: rangeLabel(today, listEnd > lastDate ? (lastDate > today ? lastDate : today) : listEnd),
      count: inRange.length === 1 ? '1 event' : `${inRange.length} events`,
      empty: inRange.length === 0,
      days,
      more: listEnd < lastDate,
    },
    month: {
      key: month,
      heading: `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`,
      prev: month > firstMonth ? shiftMonth(month, -1) : '',
      next: month < lastMonth ? shiftMonth(month, 1) : '',
      cells,
      picked,
      pickedLabel: picked ? dayLabel(picked) : '',
      pickedIsToday: picked === today,
      pickedEvents: picked ? (byDate.get(picked) || []).map(row) : [],
    },
    home: feed.home,
    subscribe: feed.subscribe,
  };
}

/** @param {string} month YYYY-MM @param {number} n */
export function shiftMonth(month, n) {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
}

/** "14:30" -> "2:30p", "10:00" -> "10a". @param {string} time */
export function shortClock(time) {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'a' : 'p'}`;
}

/**
 * The visitor's taps, as state changes.
 * @param {State} state
 * @param {{ type: 'calendar'|'tag'|'day'|'month'|'query', value: string }
 *   | { type: 'weekly'|'more'|'reset' } | { type: 'view', value: 'list'|'month' }} action
 * @returns {State}
 */
export function reduce(state, action) {
  /** @param {string[]} list @param {string} id */
  const toggle = (list, id) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  switch (action.type) {
    case 'calendar': return { ...state, flipped: toggle(state.flipped, action.value) };
    case 'tag': return { ...state, tags: toggle(state.tags, action.value) };
    case 'weekly': return { ...state, hideWeekly: !state.hideWeekly };
    case 'query': return { ...state, query: action.value };
    case 'reset': return { ...state, flipped: [], tags: [], hideWeekly: false, query: '' };
    case 'view': return { ...state, view: action.value };
    case 'more': return { ...state, extraWeeks: state.extraWeeks + 1 };
    case 'month': return { ...state, month: action.value, day: '' };
    case 'day': return { ...state, day: action.value };
    default: return state;
  }
}
