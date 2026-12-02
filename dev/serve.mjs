// Static server for the preview: `bun dev/serve.mjs [port]`, then open /dev/preview.html
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const types = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.mjs': 'text/javascript', '.css': 'text/css', '.ics': 'text/calendar' };
const port = Number(process.argv[2]) || 4173;
createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url || '/', 'http://x').pathname));
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(port, () => console.log(`http://localhost:${port}/dev/preview.html`));
