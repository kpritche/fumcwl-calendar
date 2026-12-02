// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFeed, isWeekly } from '../feed/model.mjs';
import { event, input, instance, NOW, TZ, calendars, tagGroups, tags } from './fixtures/pco.mjs';

const { feed, ics } = buildFeed(input());
const byId = Object.fromEntries(feed.events.map((e) => [e.id, e]));

test('only public, current events reach the feed', () => {
  for (const id of ['hidden', 'link', 'cancel', 'gone']) assert.equal(byId[id], undefined, id);
  assert.ok(byId.bridge && byId.santa && byId.eve);
});

test('nothing private rides along', () => {
  const text = JSON.stringify(feed) + ics;
  for (const secret of ['765-555-0100', 'Call Pat', 'Staff Meeting', 'Private Party', 'Concert', '"owner"', 'description', 'summary', '999']) {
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

test('all-day events keep the dates PCO wrote', () => {
  assert.deepEqual([byId.retreat.date, byId.retreat.endDate, byId.retreat.allDay, byId.retreat.start], ['2027-01-09', '2027-01-10', true, '']);
});

test('weekly comes from PCO recurrence, never from names', () => {
  assert.equal(byId.w0.weekly, true);
  assert.equal(byId.w0.repeats, 'Every Sunday');
  assert.equal(byId.santa.weekly, false);
  assert.equal(byId.santa.repeats, '');
  assert.equal(isWeekly('Weekly', [1]), true);
  assert.equal(isWeekly('Monthly', [1, 2, 3, 4]), false);
  assert.equal(isWeekly('Daily', [1, 2]), false, 'a two-day event is not a weekly gathering');
  assert.equal(isWeekly('Daily', [1, 2, 3, 4, 5, 6, 7]), true);
  const week = 7 * 86400000;
  assert.equal(isWeekly('', [0, week, 2 * week]), true, 'no recurrence field: weekly spacing');
  assert.equal(isWeekly(null, [0, 30 * 86400000, 60 * 86400000]), false);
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

test('a calendar starts hidden only when its PCO description says so', () => {
  assert.deepEqual(feed.calendars.map((c) => c.hidden), [false, true, false]);
  const flipped = input();
  flipped.calendars = calendars.map((c) => (c.id === '3' ? { ...c, attributes: { ...c.attributes, description: 'hidden  BY default' } } : c));
  assert.deepEqual(buildFeed(flipped).feed.calendars.map((c) => c.hidden), [false, true, true]);
});

test('the default calendar is PCO\'s', () => {
  assert.deepEqual(feed.calendars.filter((c) => c.default).map((c) => c.id), ['1']);
});

test('titles are tidied, places are the building name, links are Church Center\'s', () => {
  assert.equal(byId.c0.title, 'Sunday Class');
  assert.equal(byId.bridge.where, 'Main Church Building');
  assert.equal(byId.c0.where, '');
  assert.equal(byId.bridge.url, 'https://example.churchcenter.com/calendar/event/bridge');
  assert.equal(feed.home, 'https://example.churchcenter.com/calendar');
  assert.equal(feed.subscribe, 'webcal://example.github.io/cal/calendar.ics');
});

test('a repeated row across pages is listed once, and the list is in time order', () => {
  assert.equal(feed.events.filter((e) => e.id === 'w0').length, 1);
  const keys = feed.events.map((e) => `${e.date} ${e.allDay ? '' : e.start}`);
  assert.deepEqual(keys, [...keys].sort());
});

test('a link that is not https is dropped', () => {
  const bad = input();
  bad.instancePages = [{ data: [instance('x', 'e', '2026-12-05T15:00:00Z', '2026-12-05T16:00:00Z', { church_center_url: 'javascript:alert(1)' })], included: [event('e', '1')] }];
  assert.equal(buildFeed(bad).feed.events[0].url, '');
});

test('a link cannot smuggle a new line into the subscription file', () => {
  const bad = input();
  bad.instancePages = [{ data: [instance('x', 'e', '2026-12-05T15:00:00Z', '2026-12-05T16:00:00Z', { church_center_url: 'https://example.com/a\r\nATTENDEE:mailto:x@example.com' })], included: [event('e', '1')] }];
  const out = buildFeed(bad);
  assert.equal(out.feed.events[0].url, '');
  assert.equal(out.ics.includes('ATTENDEE'), false);
});

test('subscription UIDs do not depend on what else is in the feed', () => {
  const noLinks = input();
  noLinks.instancePages = [{ data: [instance('x', 'e', '2026-12-05T15:00:00Z', '2026-12-05T16:00:00Z', { church_center_url: null })], included: [event('e', '1')] }];
  assert.ok(buildFeed(noLinks).ics.includes('UID:pco-x@planningcenteronline.com'));
  assert.ok(ics.includes('UID:pco-w0@planningcenteronline.com'));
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
  assert.equal(unfolded.match(/^UID:/gm)?.length, new Set(unfolded.match(/^UID:.*$/gm)).size, 'UIDs are unique');
});

test('the feed says when it was made and in which zone', () => {
  assert.equal(feed.generated, '2026-12-02T18:00:00Z');
  assert.equal(feed.tz, TZ);
  assert.equal(feed.v, 1);
  assert.ok(NOW);
});
