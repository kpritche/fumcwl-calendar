// @ts-check
/**
 * Read-only Planning Center Calendar client. It can only GET, and only from
 * PCO's API host, so the token is never sent anywhere else.
 */

const API = 'https://api.planningcenteronline.com/calendar/v2';
const PER_PAGE = 100;
const MAX_PAGES = 40;
const MAX_TRIES = 4;

export class PcoError extends Error {}

/** @param {{ appId: string, secret: string, fetchImpl?: typeof fetch }} options */
export function pcoClient({ appId, secret, fetchImpl = fetch }) {
  const auth = `Basic ${Buffer.from(`${appId}:${secret}`).toString('base64')}`;

  /** @param {string} url */
  async function get(url) {
    if (!url.startsWith(`${API}`)) throw new PcoError(`Refusing to send the PCO token to ${new URL(url).host}`);
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetchImpl(url, {
        method: 'GET',
        headers: { Authorization: auth, Accept: 'application/json' },
        redirect: 'error', // never carry the token to wherever a redirect points
        signal: AbortSignal.timeout(30000),
      });
      if (response.status === 429 && attempt < MAX_TRIES) {
        const wait = Number(response.headers.get('Retry-After')) || 2;
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
        continue;
      }
      if (response.status === 401) throw new PcoError('Planning Center rejected the token (401). Check PCO_APP_ID and PCO_SECRET.');
      if (response.status === 403) throw new PcoError('The PCO user behind this token cannot view Calendar (403).');
      if (!response.ok) throw new PcoError(`PCO answered ${response.status} for ${url.split('?')[0]}`);
      return /** @type {any} */ (await response.json());
    }
  }

  /** @param {string} path @param {Record<string, string>} params */
  async function pages(path, params) {
    /** @type {any[]} */
    const out = [];
    /** @type {string|null} */
    let url = `${API}${path}?${new URLSearchParams({ per_page: String(PER_PAGE), ...params })}`;
    while (url) {
      if (out.length >= MAX_PAGES) throw new PcoError(`More than ${MAX_PAGES} pages from ${path}; refusing to publish a cut-off calendar.`);
      const page = await get(url);
      out.push(page);
      url = page.links?.next || null;
    }
    return out;
  }

  return {
    /** The zone PCO keeps this church's clock in, or '' when PCO does not say. */
    async timeZone() {
      const root = await get(API);
      const zone = root.data?.attributes?.time_zone;
      return typeof zone === 'string' ? zone : '';
    },
    async calendars() {
      return (await pages('/calendars', {})).flatMap((p) => p.data || []);
    },
    async tagGroups() {
      const all = await pages('/tag_groups', { include: 'tags' });
      return { groups: all.flatMap((p) => p.data || []), tags: all.flatMap((p) => p.included || []) };
    },
    /** @param {Date} from @param {Date} to */
    async eventInstances(from, to) {
      const iso = (/** @type {Date} */ d) => d.toISOString().replace(/\.\d{3}Z$/, 'Z');
      return pages('/event_instances', {
        order: 'starts_at',
        include: 'event,tags,event_times',
        'where[starts_at][gte]': iso(from),
        'where[starts_at][lte]': iso(to),
      });
    },
  };
}
