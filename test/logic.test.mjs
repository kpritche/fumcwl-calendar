// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFeed } from '../feed/model.mjs';
import { clock, deriveView, initialState, isStale, rangeLabel, reduce, shortClock, todayIn } from '../widget/src/logic.mjs';
import { event, input, instance, NOW } from './fixtures/pco.mjs';

const { feed } = buildFeed(input());
const TODAY = '2026-12-02'; // a Wednesday
/** @param {Array<Parameters<typeof reduce>[1]>} actions */
const after = (...actions) => actions.reduce(reduce, initialState());
/** @param {ReturnType<typeof deriveView>} v */
const titles = (v) => v.list.days.flatMap((d) => d.events.map((e) => e.title));

test('today is the church\'s date, not the visitor\'s', () => {
  assert.equal(todayIn(new Date('2026-12-03T03:30:00Z'), 'America/Indiana/Indianapolis'), '2026-12-02');
});

test('This Sunday is the coming Sunday on the calendar PCO marks default', () => {
  const v = deriveView(feed, initialState(), TODAY);
  assert.equal(v.sunday?.label, 'December 6');
  assert.deepEqual(v.sunday?.items.map((s) => [s.time, s.title]), [['10:00', 'Sunday Class'], ['11:00', 'Sunday Worship']]);
  assert.equal(deriveView(feed, initialState(), '2026-12-06').sunday?.label, 'December 6', 'on a Sunday it is today');
});

test('a changed Sunday schedule in PCO changes the band', () => {
  const moved = input();
  moved.instancePages = [{ data: [instance('w', 'worship', '2026-12-06T14:30:00Z', '2026-12-06T15:30:00Z', { name: 'Combined Service' })], included: [event('worship', '1')] }];
  const v = deriveView(buildFeed(moved).feed, initialState(), TODAY);
  assert.deepEqual(v.sunday?.items.map((s) => [s.time, s.title]), [['9:30', 'Combined Service']]);
});

test('no Sunday events on the default calendar hides the band', () => {
  const none = input();
  none.instancePages = [{ data: [instance('p', 'partner', '2026-12-06T16:00:00Z', '2026-12-06T17:00:00Z')], included: [event('partner', '2')] }];
  assert.equal(deriveView(buildFeed(none).feed, initialState(), TODAY).sunday, null);
});

test('Coming up is one-time Featured events only, and is never back-filled', () => {
  const v = deriveView(feed, initialState(), TODAY);
  assert.deepEqual(v.comingUp.map((f) => [f.month, f.day, f.title, f.when]), [['DEC', '4', 'Breakfast Party', 'Friday · 3:00 PM']]);
  const plain = { ...feed, events: feed.events.map((e) => ({ ...e, featured: false })) };
  assert.deepEqual(deriveView(plain, initialState(), TODAY).comingUp, []);
});

test('calendars start from PCO\'s default and a tap flips them', () => {
  const v = deriveView(feed, initialState(), TODAY);
  const cal = v.sections[0];
  assert.equal(cal.kind, 'calendar');
  assert.deepEqual(cal.options.map((o) => [o.label, o.on]), [['Main Church', true], ['Partner Congregation', false], ['Groups', true]]);
  assert.equal(titles(v).includes('Partner Worship'), false);
  const on = deriveView(feed, after({ type: 'calendar', value: '2' }), TODAY);
  assert.equal(titles(on).includes('Partner Worship'), true);
  const off = deriveView(feed, after({ type: 'calendar', value: '3' }), TODAY);
  assert.equal(titles(off).includes('Card Group'), false);
});

test('a calendar PCO stops hiding shows on load', () => {
  const open = { ...feed, calendars: feed.calendars.map((c) => ({ ...c, hidden: false })) };
  assert.equal(titles(deriveView(open, initialState(), TODAY)).includes('Partner Worship'), true);
});

test('tag sections come from the feed and narrow the list', () => {
  const v = deriveView(feed, initialState(), TODAY);
  assert.deepEqual(v.sections.slice(1).map((s) => [s.name, s.options.map((o) => o.label)]), [['Ministry', ['Worship', 'Learning']]]);
  const worship = deriveView(feed, after({ type: 'tag', value: 't1' }, { type: 'more' }, { type: 'more' }), TODAY);
  assert.deepEqual([...new Set(titles(worship))].sort(), ['Christmas Eve <img src=x onerror=alert(1)>', 'Sunday Worship']);
  const either = deriveView(feed, after({ type: 'tag', value: 't1' }, { type: 'tag', value: 't2' }), TODAY);
  assert.deepEqual([...new Set(titles(either))].sort(), ['Sunday Class', 'Sunday Worship']);
});

test('Hide recurring keeps Featured events', () => {
  const v = deriveView(feed, after({ type: 'recurring' }), TODAY);
  assert.equal(titles(v).includes('Sunday Class'), false);
  assert.equal(titles(v).includes('Sunday Worship'), true, 'recurring but Featured');
  assert.equal(titles(v).includes('Card Group'), true);
  assert.equal(v.list.days.flatMap((d) => d.events).find((e) => e.title === 'Sunday Worship')?.featured, true);
});

test('search matches titles and calendar names; reset clears everything', () => {
  assert.deepEqual(titles(deriveView(feed, after({ type: 'query', value: ' card ' }), TODAY)), ['Card Group']);
  assert.deepEqual(titles(deriveView(feed, after({ type: 'query', value: 'groups' }), TODAY)), ['Card Group']);
  const v = deriveView(feed, after({ type: 'query', value: 'zzz' }), TODAY);
  assert.equal(v.list.empty, true);
  assert.equal(v.changed, 1);
  const cleared = after({ type: 'query', value: 'zzz' }, { type: 'recurring' }, { type: 'calendar', value: '2' }, { type: 'reset' });
  assert.equal(deriveView(feed, cleared, TODAY).changed, 0);
});

test('the list runs through the Sunday after next and grows two weeks at a time', () => {
  const v = deriveView(feed, initialState(), TODAY);
  assert.equal(v.list.heading, 'December 2 – 13');
  assert.equal(v.list.days[0].isToday, true);
  assert.equal(v.list.days.at(-1)?.date, '2026-12-13');
  assert.equal(v.list.more, true);
  const more = deriveView(feed, after({ type: 'more' }), TODAY);
  assert.equal(more.list.heading, 'December 2 – 27');
  assert.equal(titles(more).some((t) => t.startsWith('Christmas Eve')), true);
  const all = deriveView(feed, after({ type: 'more' }, { type: 'more' }, { type: 'more' }), TODAY);
  assert.equal(all.list.more, false);
  assert.equal(all.list.heading, 'December 2 – January 9');
});

test('past days drop out as the clock moves, with no new feed', () => {
  const later = deriveView(feed, initialState(), '2026-12-07');
  assert.equal(titles(later).includes('Card Group'), false);
  assert.equal(later.sunday?.label, 'December 13');
  assert.deepEqual(later.comingUp, []);
});

test('an event under way is listed today, with its end day', () => {
  const v = deriveView(feed, initialState(), '2026-12-05');
  const first = v.list.days[0];
  assert.equal(first.isToday, true);
  assert.deepEqual(first.events.map((e) => [e.title, e.start, e.end]), [['Breakfast Party', '3:00 PM', 'to Sat 12:00 PM']]);
});

test('rows carry what the page prints', () => {
  const v = deriveView(feed, initialState(), TODAY);
  const card = v.list.days[0].events[0];
  assert.deepEqual([card.title, card.start, card.end, card.calendar, card.where, card.repeats, card.details], ['Card Group', '2:30 PM', 'to 3:30 PM', 'Groups', 'Main Church Building', '', null]);
  const worship = v.list.days.flatMap((d) => d.events).find((e) => e.title === 'Sunday Worship');
  assert.deepEqual(worship?.details?.[1], [['Click here', 'https://example.org/live'], ' to watch live! All are welcome.']);
  assert.equal(JSON.stringify(v).includes('churchcenter'), false, 'nothing on the page points at Church Center');
  const named = { ...feed, calendars: feed.calendars.map((c) => (c.id === '3' ? { ...c, name: 'Main Church' } : c)) };
  assert.equal(deriveView(named, initialState(), TODAY).list.days[0].events[0].where, '', 'a place that repeats the calendar name is dropped');
  const retreat = deriveView(feed, after({ type: 'more' }, { type: 'more' }, { type: 'more' }), TODAY).list.days.at(-1)?.events[0];
  assert.deepEqual([retreat?.start, retreat?.end], ['All day', 'to Jan 10']);
});

test('month grid: Featured as bars, recurring folded to a count, a picked day lists its events', () => {
  const v = deriveView(feed, after({ type: 'view', value: 'month' }), TODAY);
  assert.equal(v.month.heading, 'December 2026');
  assert.equal(v.month.cells.length % 7, 0);
  assert.equal(v.month.cells[0].date, '2026-11-29');
  assert.equal(v.month.prev, '');
  assert.equal(v.month.next, '2027-01');
  const cell = (/** @type {string} */ d) => v.month.cells.find((c) => c.date === d);
  assert.deepEqual(cell('2026-12-06')?.bars, ['Sunday Worship']);
  assert.equal(cell('2026-12-06')?.recurring, 1);
  assert.deepEqual(cell('2026-12-02')?.items.map((i) => i.text), ['2:30p Card Group']);
  assert.equal(cell('2026-12-01')?.isPast, true);
  assert.equal(v.month.picked, TODAY);
  const picked = deriveView(feed, after({ type: 'view', value: 'month' }, { type: 'day', value: '2026-12-06' }), TODAY);
  assert.deepEqual(picked.month.pickedEvents.map((e) => e.title), ['Sunday Class', 'Sunday Worship']);
  const jan = deriveView(feed, after({ type: 'month', value: '2027-01' }), TODAY);
  assert.deepEqual([jan.month.heading, jan.month.prev, jan.month.next, jan.month.picked], ['January 2027', '2026-12', '', '2027-01-09']);
  assert.deepEqual(['2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11'].map((d) => jan.month.cells.find((c) => c.date === d)?.total), [0, 1, 1, 0], 'a two-day event fills both days');
  assert.equal(deriveView(feed, after({ type: 'month', value: '2031-05' }), TODAY).month.key, '2026-12', 'a month outside the feed falls back');
});

test('filters apply to the month too', () => {
  const v = deriveView(feed, after({ type: 'view', value: 'month' }, { type: 'recurring' }), TODAY);
  assert.equal(v.month.cells.find((c) => c.date === '2026-12-06')?.recurring, 0);
});

test('a feed more than three days old is flagged', () => {
  assert.equal(isStale(feed, NOW), false);
  assert.equal(isStale(feed, new Date(NOW.getTime() + 2.9 * 86400000)), false);
  assert.equal(isStale(feed, new Date(NOW.getTime() + 3.1 * 86400000)), true);
  assert.equal(isStale({ ...feed, generated: 'nonsense' }, NOW), true);
});

test('time and range labels', () => {
  assert.deepEqual([clock('00:05'), clock('12:00'), clock('14:30'), clock('')], ['12:05 AM', '12:00 PM', '2:30 PM', '']);
  assert.deepEqual([shortClock('10:00'), shortClock('14:30')], ['10a', '2:30p']);
  assert.equal(rangeLabel('2026-12-28', '2027-01-10'), 'December 28 – January 10');
});
