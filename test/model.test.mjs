// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe, linkUrl, plainText } from '../feed/describe.mjs';
import { buildFeed, isRecurring } from '../feed/model.mjs';
import { event, input, instance, NOW, TZ, calendars, tagGroups, tags } from './fixtures/pco.mjs';

const { feed, ics } = buildFeed(input());
const byId = Object.fromEntries(feed.events.map((e) => [e.id, e]));

test('only public, current events reach the feed', () => {
  for (const id of ['hidden', 'link', 'cancel', 'gone']) assert.equal(byId[id], undefined, id);
  assert.ok(byId.bridge && byId.santa && byId.eve);
});

test('nothing from an unpublished event, and nothing about people, rides along', () => {
  const text = JSON.stringify(feed) + ics;
  for (const secret of ['Staff Meeting', 'Private Party', 'Concert', '"owner"', '999', 'churchcenter']) {
    assert.equal(text.includes(secret), false, secret);
  }
});

test('times are the church\'s clock and the published time wins over set-up time', () => {
  assert.deepEqual([byId.w0.date, byId.w0.start, byId.w0.end], ['2026-12-06', '11:00', '12:00']);
  assert.deepEqual([byId.eve.date, byId.eve.start], ['2026-12-24', '19:00']);
});

test('an event with no published time falls back to its start, and keeps its end day', () => {
  assert.deepEqual([byId.santa.date, byId.santa.start, byId.santa.endDate, byId.santa.end], ['2026-12-04', '15:00', '2026-12-05', '12:00']);
});

test('with no published time, an event shows its own time block, never set-up or tear-down', () => {
  /** @param {Array<[string, string, string, boolean?]>} blocks name, start, end, visible */
  const feedFor = (blocks, /** @type {string|null} */ published = null) => {
    const one = input();
    const occurrence = /** @type {any} */ (instance('x', 'e', '2026-12-04T20:00:00Z', '2026-12-05T17:00:00Z',
      { published_starts_at: published, published_ends_at: published && '2026-12-05T16:00:00Z' }));
    occurrence.relationships.event_times = { data: blocks.map((_, i) => ({ type: 'EventTime', id: `b${i}` })) };
    /** @type {any[]} */
    const included = [event('e', '1'), ...blocks.map(([name, starts, ends, visible], i) => (
      { type: 'EventTime', id: `b${i}`, attributes: { name, starts_at: starts, ends_at: ends, visible_on_widget_and_ical: Boolean(visible) } }))];
    one.instancePages = [{ data: [occurrence], included }];
    const e = buildFeed(one).feed.events[0];
    return [e.date, e.start, e.end, e.endDate];
  };
  const setup = /** @type {[string, string, string]} */ (['Setup', '2026-12-04T20:00:00Z', '2026-12-05T14:00:00Z']);
  const party = /** @type {[string, string, string]} */ (['Breakfast Party', '2026-12-05T14:00:00Z', '2026-12-05T16:00:00Z']);
  const teardown = /** @type {[string, string, string]} */ (['Teardown', '2026-12-05T16:00:00Z', '2026-12-05T17:00:00Z']);
  assert.deepEqual(feedFor([setup, party, teardown]), ['2026-12-05', '09:00', '11:00', undefined]);
  assert.deepEqual(feedFor([['Set-up', setup[1], setup[2]], party, ['Tear Down', teardown[1], teardown[2]]]), ['2026-12-05', '09:00', '11:00', undefined]);
  assert.deepEqual(feedFor([setup, teardown]), ['2026-12-04', '15:00', '12:00', '2026-12-05'], 'nothing but set-up and tear-down: the whole booking');
  assert.deepEqual(feedFor([]), ['2026-12-04', '15:00', '12:00', '2026-12-05'], 'no blocks at all: the whole booking');
  assert.deepEqual(feedFor([setup, party, teardown], '2026-12-05T15:00:00Z'), ['2026-12-05', '10:00', '11:00', undefined], 'a published time always wins');
});

test('all-day events keep the dates PCO wrote', () => {
  assert.deepEqual([byId.retreat.date, byId.retreat.endDate, byId.retreat.allDay, byId.retreat.start], ['2027-01-09', '2027-01-10', true, '']);
});

test('recurring comes from PCO recurrence, never from names', () => {
  assert.equal(byId.w0.recurring, true);
  assert.equal(byId.w0.repeats, 'Every Sunday');
  assert.equal(byId.santa.recurring, false);
  assert.equal(byId.santa.repeats, '');
  assert.equal(isRecurring('Weekly', [1]), true);
  assert.equal(isRecurring('Monthly', [1]), true);
  assert.equal(isRecurring('None', [1, 2, 3, 4]), false);
  assert.equal(isRecurring('Daily', [1, 2]), false, 'a two-day event is not a weekly gathering');
  assert.equal(isRecurring('Daily', [1, 2, 3, 4, 5, 6, 7]), true);
  assert.equal(isRecurring('', [0, 1, 2]), true, 'no recurrence field: three occurrences are a series');
  assert.equal(isRecurring(null, [0, 1]), false);
});

test('featured is PCO\'s flag', () => {
  assert.equal(byId.w0.featured, true);
  assert.equal(byId.c0.featured, false);
});

test('filters list only calendars and tags that have something to show, in PCO order', () => {
  assert.deepEqual(feed.calendars.map((c) => c.name), ['Main Church', 'Partner Congregation', 'Groups']);
  assert.deepEqual(feed.tagGroups.map((g) => [g.name, g.tags.map((t) => t.name)]), [['Ministry', ['Worship', 'Learning']]]);
});

test('a new tag group in PCO becomes a new section with no code change', () => {
  const more = input();
  more.tagGroups = [...tagGroups, { type: 'TagGroup', id: 'g9', attributes: { name: 'Age Group' }, relationships: { tags: { data: [{ type: 'Tag', id: 't9' }] } } }];
  more.tags = [...tags, { type: 'Tag', id: 't9', attributes: { name: 'Youth', position: 1, color: '#2DB7E1' } }];
  more.instancePages = [{ data: [instance('y', 'youth', '2026-12-05T15:00:00Z', '2026-12-05T16:00:00Z', {}, ['t9'])], included: [event('youth', '1')] }];
  const out = buildFeed(more).feed;
  assert.deepEqual(out.tagGroups.map((g) => g.name), ['Age Group']);
});

test('a calendar starts switched on only when it is PCO\'s default or its description says so', () => {
  assert.deepEqual(feed.calendars.map((c) => [c.name, c.hidden]), [['Main Church', false], ['Partner Congregation', true], ['Groups', false]]);
  const marked = input();
  marked.calendars = calendars.map((c) => (c.id === '2' ? { ...c, attributes: { ...c.attributes, description: 'shown  BY default' } } : c));
  assert.deepEqual(buildFeed(marked).feed.calendars.map((c) => c.hidden), [false, false, false]);
  const unmarked = input();
  unmarked.calendars = calendars.map((c) => ({ ...c, attributes: { ...c.attributes, description: null } }));
  assert.deepEqual(buildFeed(unmarked).feed.calendars.map((c) => c.hidden), [false, true, true], 'a calendar nobody marked stays off');
});

test('the default calendar is PCO\'s', () => {
  assert.deepEqual(feed.calendars.filter((c) => c.default).map((c) => c.id), ['1']);
});

test('titles are tidied, places are the building name', () => {
  assert.equal(byId.c0.title, 'Sunday Class');
  assert.equal(byId.bridge.where, 'Main Church Building');
  assert.equal(byId.c0.where, '');
  assert.equal(feed.subscribe, 'webcal://example.github.io/cal/calendar.ics');
});

test('a repeated row across pages is listed once, and the list is in time order', () => {
  assert.equal(feed.events.filter((e) => e.id === 'w0').length, 1);
  const keys = feed.events.map((e) => `${e.date} ${e.allDay ? '' : e.start}`);
  assert.deepEqual(keys, [...keys].sort());
});

test('a description is published as paragraphs of text and links, never as markup', () => {
  assert.deepEqual(feed.details.worship, [
    ['Blended worship with traditional elements.'],
    [['Click here', 'https://example.org/live'], ' to watch live! All are welcome.'],
    ['• Childcare & coffee'],
    ['bad link'],
  ]);
  const text = JSON.stringify(feed.details);
  for (const markup of ['<', 'alert', 'onerror', 'javascript:']) assert.equal(text.includes(markup), false, markup);
});

test('an event with no description uses its summary; one with neither has no entry', () => {
  assert.deepEqual(feed.details.santa, [['Pancakes at 9.'], ['Photos after.']]);
  assert.equal('class' in feed.details, false);
  assert.equal('concert' in feed.details, false, 'a canceled event\'s text is not published');
});

test('describe() handles what editors paste', () => {
  assert.deepEqual(describe(null), []);
  assert.deepEqual(describe('  \n '), []);
  assert.deepEqual(describe('Plain &lt;b&gt; text &#169; &#x263A; &bogus;'), [['Plain <b> text © ☺ &bogus;']]);
  assert.deepEqual(describe('<p>One</p><p></p><p>Two <strong>bold</strong> <em>it</em></p>'), [['One'], ['Two bold it']]);
  assert.deepEqual(describe('<a href=\'mailto:office@example.org\'>Email us</a> or <a href=tel:+17655550100>call</a>'), [[['Email us', 'mailto:office@example.org'], ' or ', ['call', 'tel:+17655550100']]]);
  assert.deepEqual(describe('<a href="https://example.org/a b">spaced</a><a>no address</a>'), [['spacedno address']]);
  assert.deepEqual(describe('<style>p{color:red}</style><!-- note -->Shown'), [['Shown']]);
  assert.equal(describe(`<p>${'x'.repeat(5000)}</p><p>later</p>`).map((p) => p.join('')).join('').length, 3001, 'long text is cut with an ellipsis');
  assert.deepEqual([linkUrl('https://a.example/x'), linkUrl('javascript:alert(1)'), linkUrl('https://a.example/\r\nX'), linkUrl(7)], ['https://a.example/x', '', '', '']);
  assert.equal(plainText([[['Click here', 'https://example.org/live'], ' now'], ['Two']]), 'Click here (https://example.org/live) now\n\nTwo');
});

test('subscription UIDs do not depend on what else is in the feed', () => {
  const lone = input();
  lone.instancePages = [{ data: [instance('x', 'e', '2026-12-05T15:00:00Z', '2026-12-05T16:00:00Z')], included: [event('e', '1')] }];
  assert.ok(buildFeed(lone).ics.includes('UID:pco-x@planningcenteronline.com'));
  assert.ok(ics.includes('UID:pco-w0@planningcenteronline.com'));
});

test('text from PCO cannot start a new line in the subscription file', () => {
  const bad = input();
  bad.instancePages = [{ data: [instance('x', 'e', '2026-12-05T15:00:00Z', '2026-12-05T16:00:00Z', { name: 'Party\r\nATTENDEE:mailto:x@example.com', location: 'Hall\nATTENDEE:mailto:y@example.com' })],
    included: [event('e', '1', { description: '<p>One</p><p>Two\r\nATTENDEE:mailto:z@example.com</p>' })] }];
  const lines = buildFeed(bad).ics.replace(/\r\n /g, '').split('\r\n');
  assert.equal(lines.some((line) => line.startsWith('ATTENDEE')), false);
  assert.ok(lines.includes('DESCRIPTION:One\\n\\nTwo ATTENDEE:mailto:z@example.com'));
});

test('the subscription file is valid iCalendar and leaves out calendars that start hidden', () => {
  const lines = ics.split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.equal(lines.at(-2), 'END:VCALENDAR');
  assert.equal(lines.filter((l) => l === 'BEGIN:VEVENT').length, lines.filter((l) => l === 'END:VEVENT').length);
  assert.ok(lines.every((l) => new TextEncoder().encode(l).length <= 75), 'lines folded at 75 octets');
  const unfolded = ics.replace(/\r\n /g, '');
  assert.equal(unfolded.includes('Partner Worship'), false);
  assert.ok(unfolded.includes('X-WR-CALNAME:Main Church'));
  assert.ok(unfolded.includes('DTSTART:20261206T160000Z'));
  assert.ok(unfolded.includes('DTSTART;VALUE=DATE:20270109\r\nDTEND;VALUE=DATE:20270111'));
  assert.ok(unfolded.includes('LOCATION:Main Church Building - 1 Example St\\, Townsville\\, IN 47900'));
  assert.ok(unfolded.includes('DESCRIPTION:Blended worship with traditional elements.\\n\\nClick here (https://example.org/live) to watch live! All are welcome.'));
  assert.equal(/^URL:/m.test(unfolded), false, 'no link back to Church Center');
  assert.equal(unfolded.match(/^UID:/gm)?.length, new Set(unfolded.match(/^UID:.*$/gm)).size, 'UIDs are unique');
});

test('the feed says when it was made and in which zone', () => {
  assert.equal(feed.generated, '2026-12-02T18:00:00Z');
  assert.equal(feed.tz, TZ);
  assert.equal(feed.v, 1);
  assert.ok(NOW);
});
