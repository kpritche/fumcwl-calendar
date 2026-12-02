// @ts-check
/**
 * Builds dist/calendar-block.html, the one thing pasted into Squarespace.
 *
 *   bun widget/build.mjs
 *
 * The block is self-contained: its markup, styles and script are all inline and
 * it loads nothing but the feed. The feed address below is its only setting.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const FEED_URL = 'https://kpritche.github.io/fumcwl-calendar/feed.json';
const root = new URL('..', import.meta.url).pathname;

// @ts-ignore Bun is the build tool; Node only runs the feed.
const built = await Bun.build({ entrypoints: [`${root}widget/src/main.mjs`], format: 'iife', minify: true, target: 'browser' });
if (!built.success) {
  console.error(built.logs);
  process.exit(1);
}
const css = (await readFile(`${root}widget/src/styles.css`, 'utf8'))
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, ' ').replace(/\s*([{};,>])\s*/g, '$1').replace(/:\s+/g, ':').trim();
let js = await built.outputs[0].text();
if (!js.includes('"__FCAL_CSS__"')) throw new Error('stylesheet placeholder missing from the bundle');
js = js.replace('"__FCAL_CSS__"', () => JSON.stringify(css)).replace(/<\/script/gi, '<\\/script');

const block = [
  '<!-- First Church calendar. Source: https://github.com/kpritche/fumcwl-calendar. Events and filters come from Planning Center; nothing is configured here. -->',
  `<div data-fumc-calendar="${FEED_URL}"></div>`,
  `<script>${js.trim()}</script>`,
  '',
].join('\n');
await mkdir(`${root}dist`, { recursive: true });
await writeFile(`${root}dist/calendar-block.html`, block);
console.log(`dist/calendar-block.html ${block.length} bytes`);
