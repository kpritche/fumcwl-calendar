#!/usr/bin/env node
// @ts-check
/**
 * Reads Planning Center Calendar and writes the public files:
 *
 *   node feed/build-feed.mjs <output-dir>
 *
 * Needs PCO_APP_ID and PCO_SECRET (a personal access token of a PCO user who
 * can only view Calendar). Writes feed.json and calendar.ics. Exits non-zero
 * without writing anything if PCO cannot be read, so a failed run never
 * replaces a good calendar with an empty one.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildFeed } from './model.mjs';
import { pcoClient } from './pco.mjs';

/** How far ahead the page can look. */
const DAYS_AHEAD = 92;
/** Used only if PCO does not report the organization's time zone. */
const FALLBACK_TZ = 'America/Indiana/Indianapolis';

/** PCO reports Rails zone names for some orgs; Intl needs IANA names. @param {string} zone */
function usableZone(zone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return '';
  }
}

async function main() {
  const outDir = process.argv[2];
  if (!outDir) throw new Error('Usage: node feed/build-feed.mjs <output-dir>');
  const appId = process.env.PCO_APP_ID || '';
  const secret = process.env.PCO_SECRET || '';
  if (!appId || !secret) throw new Error('PCO_APP_ID and PCO_SECRET must be set.');

  const pco = pcoClient({ appId, secret });
  const now = new Date();
  // Look back two weeks so a long event that is still running stays on the page;
  // the model drops anything that has already ended.
  const from = new Date(now.getTime() - 14 * 86400000);
  const to = new Date(now.getTime() + DAYS_AHEAD * 86400000);

  const [zone, calendars, tagGroups, instancePages] = await Promise.all([
    pco.timeZone(), pco.calendars(), pco.tagGroups(), pco.eventInstances(from, to),
  ]);
  const tz = usableZone(zone) || FALLBACK_TZ;

  const { feed, ics } = buildFeed({
    calendars,
    tagGroups: tagGroups.groups,
    tags: tagGroups.tags,
    instancePages,
    now,
    tz,
    publicBase: process.env.PUBLIC_BASE || '',
  });

  // Zero events almost always means the token lost access, not an empty church.
  if (feed.events.length === 0 && process.env.ALLOW_EMPTY !== '1') {
    throw new Error('PCO returned no public events. Not publishing an empty calendar (set ALLOW_EMPTY=1 to override).');
  }

  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, 'feed.json'), JSON.stringify(feed));
  await writeFile(join(outDir, 'calendar.ics'), ics);
  console.log(`feed.json: ${feed.events.length} events, ${feed.calendars.length} calendars, `
    + `${feed.tagGroups.length} tag groups, zone ${tz}`);
}

main().catch((error) => {
  console.error(`build-feed failed: ${error.message}`);
  process.exit(1);
});
