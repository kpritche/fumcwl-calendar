// @ts-check
/**
 * A made-up church in the shape Planning Center Calendar v2 answers with.
 * No real names, events or people.
 */

/** @param {string} id @param {Record<string, any>} attributes @returns {any} */
const calendar = (id, attributes) => ({ type: 'Calendar', id, attributes: { color: 'blue', default: false, description: null, ...attributes } });

export const calendars = [
  calendar('1', { name: 'Main Church', default: true, description: 'Church-wide events.' }),
  calendar('2', { name: 'Partner Congregation', color: 'pink', description: 'They have their own site.' }),
  calendar('3', { name: 'Groups', color: 'teal', description: 'Small groups.\nShown by default on fumcwl.org' }),
  calendar('4', { name: 'Empty Calendar', color: 'not-a-color' }),
];

/** @param {string} id @param {string} name @param {number} position @param {string} color */
const tag = (id, name, position, color) => ({ type: 'Tag', id, attributes: { name, position, color } });
export const tags = [tag('t2', 'Learning', 200, '#F07828'), tag('t1', 'Worship', 100, '#114532'), tag('t3', 'Unused', 300, '#000000')];
export const tagGroups = [
  { type: 'TagGroup', id: 'g1', attributes: { name: 'Ministry' },
    relationships: { tags: { data: [{ type: 'Tag', id: 't2' }, { type: 'Tag', id: 't1' }, { type: 'Tag', id: 't3' }] } } },
  { type: 'TagGroup', id: 'g2', attributes: { name: 'Nothing Tagged' }, relationships: { tags: { data: [] } } },
];

/** @param {string} id @param {string} calendarId @param {Record<string, any>} [attributes] */
export const event = (id, calendarId, attributes = {}) => ({
  type: 'Event', id,
  attributes: { name: `Event ${id}`, featured: false, link_only: false, visible_in_church_center: true,
    description: null, summary: null, ...attributes },
  relationships: { calendar: { data: { type: 'Calendar', id: calendarId } }, owner: { data: { type: 'Person', id: '999' } } },
});

/**
 * @param {string} id @param {string} eventId @param {string} startsAt ISO UTC @param {string} endsAt ISO UTC
 * @param {Record<string, any>} [attributes] @param {string[]} [tagIds]
 */
export const instance = (id, eventId, startsAt, endsAt, attributes = {}, tagIds = []) => ({
  type: 'EventInstance', id,
  attributes: { name: `Event ${eventId}`, all_day_event: false, canceled: false, starts_at: startsAt, ends_at: endsAt,
    published_starts_at: startsAt, published_ends_at: endsAt, recurrence: 'None', compact_recurrence_description: 'Does not repeat',
    location: 'Main Church Building - 1 Example St, Townsville, IN 47900',
    church_center_url: `https://example.churchcenter.com/calendar/event/${id}`, ...attributes },
  relationships: { event: { data: { type: 'Event', id: eventId } }, tags: { data: tagIds.map((t) => ({ type: 'Tag', id: t })) } },
});

/** Rich text the way PCO stores it, with things that must not survive as markup. */
export const WORSHIP_NOTE = '<div>\n  <div>Blended worship with traditional elements.<br><a href="https://example.org/live">Click here</a> to watch live!&nbsp; All are welcome.</div>\n'
  + '<ul><li>Childcare &amp; coffee</li></ul><script>alert(1)</script><img src=x onerror=alert(2)><a href="javascript:alert(3)">bad link</a></div>\n';

/** Wednesday 2026-12-02, 1:00 PM Eastern. */
export const NOW = new Date('2026-12-02T18:00:00Z');
export const TZ = 'America/Indiana/Indianapolis';

/** Weekly worship, Sundays 11:00 AM Eastern (16:00 UTC), with an hour of set-up before the published time. */
const worship = ['2026-12-06', '2026-12-13', '2026-12-20', '2026-12-27'].map((d, i) => instance(`w${i}`, 'worship',
  `${d}T15:00:00Z`, `${d}T17:00:00Z`,
  { name: 'Sunday Worship', recurrence: 'Weekly', compact_recurrence_description: 'Every Sunday', published_starts_at: `${d}T16:00:00Z` }, ['t1']));
const classes = ['2026-12-06', '2026-12-13', '2026-12-20'].map((d, i) => instance(`c${i}`, 'class',
  `${d}T15:00:00Z`, `${d}T16:00:00Z`, { name: 'Sunday  Class', recurrence: 'Weekly', compact_recurrence_description: 'Every Sunday', location: null }, ['t2']));
const partner = ['2026-12-02', '2026-12-09'].map((d, i) => instance(`p${i}`, 'partner',
  `${d}T23:30:00Z`, `${d}T23:59:00Z`, { name: 'Partner Worship', recurrence: 'Weekly', compact_recurrence_description: 'Every Wednesday' }));

export const instancePages = [{
  data: [
    ...partner,
    instance('gone', 'yesterday', '2026-12-01T15:00:00Z', '2026-12-01T16:00:00Z', { name: 'Yesterday' }),
    instance('bridge', 'bridge', '2026-12-02T19:30:00Z', '2026-12-02T20:30:00Z', { name: 'Card Group' }),
    instance('hidden', 'staff', '2026-12-03T15:00:00Z', '2026-12-03T16:00:00Z', { name: 'Staff Meeting' }),
    instance('link', 'linkonly', '2026-12-03T15:00:00Z', '2026-12-03T16:00:00Z', { name: 'Private Party' }),
    instance('cancel', 'concert', '2026-12-03T23:00:00Z', '2026-12-04T00:00:00Z', { name: 'Concert', canceled: true }),
    // No published time at all, and it runs overnight into Saturday noon.
    instance('santa', 'santa', '2026-12-04T20:00:00Z', '2026-12-05T17:00:00Z', { name: 'Breakfast Party', published_starts_at: null, published_ends_at: null }),
    ...worship.slice(0, 1), ...classes.slice(0, 1),
  ],
  included: [
    event('partner', '2'), event('yesterday', '1'), event('bridge', '3'),
    event('staff', '1', { visible_in_church_center: false }), event('linkonly', '1', { link_only: true }),
    event('concert', '1', { description: '<div>Concert notes</div>' }), event('santa', '1', { featured: true, summary: 'Pancakes at 9.\nPhotos after.' }),
    event('worship', '1', { featured: true, description: WORSHIP_NOTE }), event('class', '1'),
  ],
}, {
  data: [
    ...worship.slice(0, 1), // the same row again across a page boundary
    ...worship.slice(1), ...classes.slice(1),
    // 7:00 PM Eastern on the 24th is already the 25th in UTC.
    instance('eve', 'eve', '2026-12-25T00:00:00Z', '2026-12-25T01:00:00Z', { name: 'Christmas Eve <img src=x onerror=alert(1)>', location: '' }, ['t1']),
    instance('retreat', 'retreat', '2027-01-09T00:00:00Z', '2027-01-11T00:00:00Z', { name: 'Retreat', all_day_event: true }),
  ],
  included: [event('worship', '1', { featured: true, description: WORSHIP_NOTE }), event('class', '1'), event('eve', '1'), event('retreat', '3')],
}];

export const input = () => ({ calendars, tagGroups, tags, instancePages, now: NOW, tz: TZ, publicBase: 'https://example.github.io/cal/' });
