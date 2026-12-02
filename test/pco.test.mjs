// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pcoClient, PcoError } from '../feed/pco.mjs';

const API = 'https://api.planningcenteronline.com/calendar/v2';
/** @param {any} body @param {number} [status] @param {Record<string, string>} [headers] */
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

/** @param {(url: string, init: any) => Response} answer */
function fake(answer) {
  /** @type {Array<{ url: string, init: any }>} */
  const calls = [];
  const fetchImpl = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init) => { calls.push({ url, init }); return answer(url, init); });
  return { calls, client: pcoClient({ appId: 'id', secret: 'shh', fetchImpl }) };
}

test('it only ever sends GET, with the token, to PCO', async () => {
  const { calls, client } = fake((url) => json(url.includes('offset=100') ? { data: [{ id: 'b' }], links: {} }
    : { data: [{ id: 'a' }], links: { next: `${API}/event_instances?offset=100` } }));
  const pages = await client.eventInstances(new Date('2026-12-01T00:00:00Z'), new Date('2026-12-31T00:00:00Z'));
  assert.equal(pages.length, 2);
  assert.ok(calls.every((c) => c.init.method === 'GET' && c.init.redirect === 'error' && c.url.startsWith(API)));
  assert.equal(calls[0].init.headers.Authorization, `Basic ${Buffer.from('id:shh').toString('base64')}`);
  const first = new URL(calls[0].url).searchParams;
  assert.equal(first.get('include'), 'event,tags,event_times');
  assert.equal(first.get('where[starts_at][gte]'), '2026-12-01T00:00:00Z');
  assert.equal(first.get('where[starts_at][lte]'), '2026-12-31T00:00:00Z');
});

test('it will not follow a next link to another host', async () => {
  const { calls, client } = fake(() => json({ data: [], links: { next: 'https://evil.example/steal' } }));
  await assert.rejects(() => client.calendars(), PcoError);
  assert.equal(calls.length, 1, 'the token never left for the other host');
});

test('a rate limit is waited out; a bad token is a clear failure', async () => {
  let n = 0;
  const limited = fake(() => (n++ === 0 ? json({}, 429, { 'Retry-After': '0.01' }) : json({ data: [{ id: 'c' }], links: {} })));
  assert.equal((await limited.client.calendars()).length, 1);
  await assert.rejects(() => fake(() => json({}, 401)).client.calendars(), /rejected the token/);
  await assert.rejects(() => fake(() => json({}, 403)).client.calendars(), /cannot view Calendar/);
  await assert.rejects(() => fake(() => json({}, 500)).client.calendars(), /PCO answered 500/);
});

test('tag groups arrive with their tags; the zone comes from PCO', async () => {
  const { client } = fake((url) => (url === API ? json({ data: { attributes: { time_zone: 'America/New_York' } } })
    : json({ data: [{ id: 'g' }], included: [{ type: 'Tag', id: 't' }], links: {} })));
  assert.deepEqual(await client.tagGroups(), { groups: [{ id: 'g' }], tags: [{ type: 'Tag', id: 't' }] });
  assert.equal(await client.timeZone(), 'America/New_York');
});
