// @ts-check
/**
 * Turns the rich text Planning Center stores as an event's description into
 * plain paragraphs with links.
 *
 * The page prints these as text, so nothing an editor types in PCO can become
 * markup or script on the church site. Formatting other than paragraphs, list
 * bullets and links is dropped.
 */

/**
 * One paragraph: runs of text. A pair is a link, [text, address].
 * @typedef {Array<string | [string, string]>} Paragraph
 */

const BREAKS = new Set(['p', 'div', 'br', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'table',
  'blockquote', 'hr', 'section', 'article', 'pre']);
const SKIPPED = new Set(['script', 'style', 'head', 'title', 'iframe', 'object', 'template', 'svg']);
const ENTITIES = /** @type {Record<string, string>} */ ({ nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…' });
const MAX_CHARS = 3000;

/** @param {string} text */
function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    const key = String(code).toLowerCase();
    if (key.startsWith('#')) {
      const n = key[1] === 'x' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    }
    return ENTITIES[key] ?? whole;
  });
}

/** A web, mail or phone address with nothing odd in it; anything else is ''. @param {unknown} value */
export function linkUrl(value) {
  if (typeof value !== 'string' || /[\x00-\x20\x7f]/.test(value)) return '';
  try {
    return ['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(value).protocol) ? value : '';
  } catch {
    return '';
  }
}

/** @param {string|null|undefined} html @returns {Paragraph[]} */
export function describe(html) {
  /** @type {Paragraph[]} */
  const out = [];
  /** @type {Paragraph} */
  let para = [];
  /** @type {string|null} */
  let href = null; // null: not inside a link
  let linkText = '';
  let skipping = '';
  let size = 0;

  /** @param {string} text */
  const addText = (text) => {
    if (!text) return;
    const last = para[para.length - 1];
    if (typeof last === 'string') para[para.length - 1] = last + text;
    else para.push(text);
  };
  const endLink = () => {
    if (href === null) return;
    const text = linkText.replace(/\s+/g, ' ');
    if (href && text.trim()) para.push([text.trim(), href]);
    else addText(text);
    href = null;
    linkText = '';
  };
  const endParagraph = () => {
    endLink();
    const runs = para
      .map((run) => (typeof run === 'string' ? run.replace(/\s+/g, ' ') : run))
      .filter((run) => run !== '');
    if (typeof runs[0] === 'string') runs[0] = runs[0].trimStart();
    const end = runs.length - 1;
    if (typeof runs[end] === 'string') runs[end] = /** @type {string} */ (runs[end]).trimEnd();
    const kept = runs.filter((run) => run !== '');
    const text = kept.map((run) => (typeof run === 'string' ? run : run[0])).join('');
    if (text.replace(/[•\s]/g, '') && size < MAX_CHARS) {
      size += text.length;
      out.push(size > MAX_CHARS ? [`${text.slice(0, Math.max(0, text.length - (size - MAX_CHARS)))}…`] : kept);
    }
    para = [];
  };

  for (const token of (html || '').match(/<[^>]*>|[^<]+/g) || []) {
    if (token[0] !== '<') {
      if (skipping) continue;
      if (href !== null) linkText += decode(token);
      else addText(decode(token));
      continue;
    }
    const tag = /^<\s*(\/?)\s*([a-z][a-z0-9]*)/i.exec(token);
    if (!tag) continue; // a comment or stray bracket
    const closing = tag[1] === '/';
    const name = tag[2].toLowerCase();
    if (skipping) {
      if (closing && name === skipping) skipping = '';
    } else if (SKIPPED.has(name)) {
      if (!closing && !/\/\s*>$/.test(token)) skipping = name;
    } else if (name === 'a') {
      endLink();
      if (!closing) {
        const address = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(token);
        href = linkUrl(decode((address && (address[1] ?? address[2] ?? address[3])) || '').trim());
      }
    } else if (BREAKS.has(name)) {
      endParagraph();
      if (name === 'li' && !closing) para.push('• ');
    }
  }
  endParagraph();
  return out;
}

/** The same paragraphs as plain text, links written out. @param {Paragraph[]} paragraphs */
export function plainText(paragraphs) {
  return paragraphs
    .map((p) => p.map((run) => (typeof run === 'string' ? run : run[0] === run[1] ? run[0] : `${run[0]} (${run[1]})`)).join(''))
    .join('\n\n');
}
