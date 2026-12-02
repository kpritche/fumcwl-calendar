// @ts-check
/**
 * Draws the calendar into a shadow root and keeps it in step with the
 * visitor's taps. Every piece of PCO text goes in as text, never as markup.
 */
import { deriveView, initialState, isStale, reduce, todayIn } from './logic.mjs';

const CACHE_KEY = 'fcal-feed-v1';
const SVG = 'http://www.w3.org/2000/svg';

/**
 * @param {string} tag
 * @param {Record<string, any>} [props] `class`, `text`, `on<event>`, `dot` (a color), anything else is an attribute
 * @param {Array<Node|string|null|false|undefined>} [kids]
 */
function h(tag, props = {}, kids = []) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'dot') el.style.setProperty('--dot', /^#[0-9a-f]{6}$/i.test(value) ? value : '#8A8F8C');
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}

/** Replaces an element's children, skipping the blanks. @param {Element} el @param {Array<Node|string|null|false|undefined|0>} kids */
function fill(el, kids) {
  el.replaceChildren(...kids.filter((kid) => typeof kid === 'string' ? kid !== '' : Boolean(kid)).map((kid) => /** @type {Node|string} */ (kid)));
}

/** @param {string} d path data @param {number} [size] */
function icon(d, size = 18) {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ 'aria-hidden': 'true', width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    stroke: 'currentColor', 'stroke-width': 2.4, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) svg.setAttribute(k, String(v));
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}
const ICON = {
  down: 'M6 9l6 6 6-6',
  search: 'M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14zM20 20l-4-4',
  filter: 'M4 6h16M7 12h10M10 18h4',
  prev: 'M15 18l-6-6 6-6',
  next: 'M9 18l6-6-6-6',
};

/** Only links the feed is allowed to carry. @param {string} url @param {string[]} schemes */
function safeUrl(url, schemes) {
  try {
    return schemes.includes(new URL(url).protocol) ? url : '';
  } catch {
    return '';
  }
}

/** @param {any} feed */
function looksLikeFeed(feed) {
  return feed && feed.v === 1 && Array.isArray(feed.events) && Array.isArray(feed.calendars)
    && Array.isArray(feed.tagGroups) && typeof feed.tz === 'string' && typeof feed.generated === 'string';
}

/**
 * @param {HTMLElement} host   the empty element the calendar takes over
 * @param {{ feedUrl: string, css: string, now?: () => Date }} options
 */
export function mount(host, { feedUrl, css, now = () => new Date() }) {
  const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
  root.replaceChildren();

  // The page's own heading font, so the calendar follows the site's theme.
  const probe = document.createElement('h2');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
  (host.parentNode || document.body).insertBefore(probe, host);
  const probed = getComputedStyle(probe);
  if (probed.fontFamily) host.style.setProperty('--fcal-heading', probed.fontFamily);
  if (probed.fontWeight) host.style.setProperty('--fcal-heading-weight', probed.fontWeight);
  probe.remove();

  /** @type {import('./logic.mjs').Feed | null} */
  let feed = null;
  let state = initialState();
  let filtering = false;

  const style = document.createElement('style');
  style.textContent = css;

  const subscribeTop = h('a', { class: 'cta', text: 'Subscribe to the calendar', hidden: true });
  const notice = h('p', { class: 'notice', role: 'status', text: 'Loading the calendar…' });
  const sunday = h('section', { class: 'sunday', 'aria-label': 'This Sunday', hidden: true });
  const coming = h('section', { class: 'coming', 'aria-label': 'Coming up', hidden: true });
  const search = /** @type {HTMLInputElement} */ (h('input', { id: 'fcal-q', type: 'search', placeholder: 'Search events', autocomplete: 'off',
    oninput: () => dispatch({ type: 'query', value: search.value }) }));
  const sections = h('div', { class: 'sections' });
  const recurringSwitch = h('button', { type: 'button', class: 'switch', role: 'switch', 'aria-checked': 'false', 'data-key': 'recurring',
    onclick: () => dispatch({ type: 'recurring' }) }, [
    h('span', { class: 'main', text: 'Show only special events' }),
    h('span', { class: 'track', 'aria-hidden': 'true' }),
  ]);
  const reset = h('button', { type: 'button', class: 'reset', text: 'Reset filters', hidden: true, 'data-key': 'reset',
    onclick: () => { search.value = ''; dispatch({ type: 'reset' }); } });
  const filters = h('aside', { class: 'filters', 'aria-label': 'Filters' }, [
    h('div', { class: 'field' }, [
      h('label', { class: 'label', for: 'fcal-q', text: 'Search' }),
      h('div', { class: 'search' }, [icon(ICON.search), search]),
    ]),
    sections, recurringSwitch, reset,
  ]);
  const results = h('section', { class: 'results', 'aria-label': 'Events' });
  const quick = h('div', { class: 'quick' });
  const cols = h('div', { class: 'cols', hidden: true }, [quick, filters, results]);
  const dock = h('div', { class: 'dock', hidden: true });
  const panel = h('div', { class: 'panel' }, [notice, sunday, coming, cols, dock]);
  const shell = h('div', { class: 'fc' }, [
    h('div', { class: 'top' }, [h('h1', { class: 'title hf', text: 'Calendar' }), subscribeTop]),
    panel,
  ]);
  root.append(style, shell);

  /** @param {Parameters<typeof reduce>[1]} action */
  function dispatch(action) {
    state = reduce(state, action);
    draw();
  }

  /** Rows the visitor has opened, by occurrence id. */
  const opened = new Set();

  /**
   * One event. A row with a description opens to show it; the arrow on the
   * right is there only when there is something to open.
   * @param {ReturnType<typeof deriveView>['list']['days'][number]['events'][number]} e
   */
  function eventRow(e) {
    const details = e.details;
    const open = Boolean(details) && opened.has(e.id);
    const row = h('li', { class: ['row', e.featured && 'featured', details && 'can', open && 'open'].filter(Boolean).join(' ') }, [
      h('span', { class: 'when' }, [h('span', { class: 'start', text: e.start }), e.end && h('span', { class: 'end', text: e.end })]),
      h('span', { class: 'body' }, [
        details
          ? h('button', { type: 'button', class: 'name hf', text: e.title, 'aria-expanded': String(open), 'aria-controls': `fcal-d-${e.id}`, 'data-key': `row-${e.id}` })
          : h('span', { class: 'name hf', text: e.title }),
        h('span', { class: 'meta' }, [
          h('span', { class: 'cal' }, [h('span', { class: 'dot', dot: e.color, 'aria-hidden': 'true' }), e.calendar]),
          e.where && h('span', { text: e.where }),
          e.repeats && h('span', { text: e.repeats }),
        ]),
        details && open && h('div', { class: 'desc', id: `fcal-d-${e.id}` }, details.map((paragraph) => h('p', {}, paragraph.map((run) => {
          if (typeof run === 'string') return run;
          const address = safeUrl(run[1], ['https:', 'http:', 'mailto:', 'tel:']);
          return address ? h('a', { href: address, target: '_blank', rel: 'noopener noreferrer', text: run[0] }) : run[0];
        })))),
      ]),
      details && h('span', { class: 'round ind', 'aria-hidden': 'true' }, [icon(ICON.down)]),
    ]);
    if (details) {
      // The whole row opens it; the title button is what a keyboard or screen reader uses.
      row.addEventListener('click', (event) => {
        if (/** @type {Element} */ (event.target).closest('.desc')) return; // reading or following a link
        if (opened.has(e.id)) opened.delete(e.id);
        else opened.add(e.id);
        draw();
      });
    }
    return row;
  }

  /** @param {{ id: string, label: string, color: string, on: boolean }} o @param {'calendar'|'tag'} kind @param {string} where */
  function chip(o, kind, where) {
    return h('button', { type: 'button', class: 'chip', 'aria-pressed': String(o.on), 'data-key': `${where}-${kind}-${o.id}`,
      onclick: () => dispatch({ type: kind, value: o.id }) }, [h('span', { class: 'dot', dot: o.color, 'aria-hidden': 'true' }), o.label]);
  }

  /** @param {'list'|'month'} view @param {string} label @param {string} where */
  function viewButton(view, label, where) {
    return h('button', { type: 'button', text: label, 'aria-pressed': String(state.view === view), 'data-key': `${where}-view-${view}`,
      onclick: () => dispatch({ type: 'view', value: view }) });
  }

  function draw() {
    if (!feed) return;
    const focused = /** @type {HTMLElement|null} */ (root.activeElement)?.dataset?.key;
    const v = deriveView(feed, state, todayIn(now(), feed.tz));
    const stale = isStale(feed, now());
    const subscribe = safeUrl(v.subscribe, ['webcal:', 'https:']);

    notice.hidden = !stale;
    notice.textContent = 'This calendar may be out of date.';

    subscribeTop.hidden = !subscribe;
    if (subscribe) subscribeTop.setAttribute('href', subscribe);

    sunday.hidden = !v.sunday;
    if (v.sunday) {
      sunday.replaceChildren(
        h('h2', { class: 'hf' }, ['This Sunday', h('span', { class: 'date label', text: v.sunday.label }), h('span', { class: 'short', text: ` · ${v.sunday.short}` })]),
        h('ul', {}, v.sunday.items.map((s) => h('li', {}, [h('span', { class: 'time', text: s.time }), h('span', { class: 'what', text: s.title })]))),
      );
    }

    coming.hidden = v.comingUp.length === 0;
    coming.replaceChildren(
      h('h2', { class: 'hf', text: 'Coming up' }),
      h('div', { class: 'cards' }, v.comingUp.map((f) => h('div', { class: 'card' }, [
        h('span', { class: 'tile' }, [h('span', { class: 'mon', text: f.month }), h('span', { class: 'num hf', text: f.day })]),
        h('span', { class: 'txt' }, [h('span', { class: 'name hf', text: f.title }), h('span', { class: 'when', text: f.when })]),
      ]))),
    );

    sections.replaceChildren(...v.sections.map((s) => h('fieldset', { class: s.kind === 'calendar' ? 'cal-section' : '' }, [
      h('legend', { class: 'label', text: s.name }),
      h('div', { class: 'chips' }, s.options.map((o) => chip(o, s.kind, 'rail'))),
    ])));
    sections.hidden = v.sections.length === 0;
    recurringSwitch.setAttribute('aria-checked', String(v.hideRecurring));
    reset.hidden = v.changed === 0;

    const calendars = v.sections.find((s) => s.kind === 'calendar');
    fill(quick, [
      h('button', { type: 'button', class: 'open', 'aria-expanded': String(filtering), 'data-key': 'open',
        onclick: () => { filtering = !filtering; draw(); } }, [icon(ICON.filter, 16), v.changed ? `Filters · ${v.changed}` : 'Filters']),
      calendars && h('div', { class: 'chips' }, calendars.options.map((o) => chip(o, 'calendar', 'quick'))),
    ]);
    shell.classList.toggle('filtering', filtering);

    const views = h('div', { class: 'views', role: 'group', 'aria-label': 'View' }, [viewButton('list', 'List', 'bar'), viewButton('month', 'Month', 'bar')]);
    if (v.view === 'list') {
      fill(results, [
        h('div', { class: 'bar' }, [
          h('h2', { class: 'hf', text: v.list.heading }),
          h('div', { class: 'right' }, [h('p', { class: 'count', 'aria-live': 'polite', text: v.list.count }), views]),
        ]),
        v.list.empty && h('p', { class: 'empty', text: 'No events match those filters.' }),
        ...v.list.days.map((d) => h('div', { class: 'day' }, [
          h('h3', {}, [d.label, d.isToday && h('span', { class: 'today', text: 'Today' })]),
          h('ul', {}, d.events.map(eventRow)),
        ])),
        v.list.more && h('button', { type: 'button', class: 'cta more', text: 'Show the next two weeks', 'data-key': 'more', onclick: () => dispatch({ type: 'more' }) }),
      ]);
    } else {
      const m = v.month;
      const step = (/** @type {string} */ to, /** @type {string} */ label, /** @type {string} */ d) => h('button', { type: 'button', class: 'round',
        'aria-label': label, disabled: !to, 'data-key': label, onclick: () => to && dispatch({ type: 'month', value: to }) }, [icon(d)]);
      fill(results, [
        h('div', { class: 'bar' }, [
          h('div', { class: 'left' }, [step(m.prev, 'Previous month', ICON.prev), h('h2', { class: 'hf', 'aria-live': 'polite', text: m.heading }), step(m.next, 'Next month', ICON.next)]),
          h('div', { class: 'right' }, [views]),
        ]),
        h('div', { class: 'grid' }, [
          ...['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => h('div', { class: 'dow label', text: d })),
          ...m.cells.map((c) => h('button', { type: 'button', 'aria-label': c.label, 'aria-pressed': String(c.picked), 'data-key': `cell-${c.date}`,
            class: ['cell', !c.inMonth && 'out', c.isPast && 'past', c.isToday && 'now', c.picked && 'picked'].filter(Boolean).join(' '),
            onclick: () => dispatch({ type: 'day', value: c.date }) }, [
            h('span', { class: 'n', text: String(c.num) }),
            ...c.bars.map((t) => h('span', { class: 'feat', text: t })),
            ...c.items.map((i) => h('span', { class: 'item' }, [h('span', { class: 'dot', dot: i.color }), h('span', { text: i.text })])),
            c.more > 0 && h('span', { class: 'fold', text: `+ ${c.more} more` }),
            c.recurring > 0 && h('span', { class: 'fold', text: `+ ${c.recurring} recurring` }),
            h('span', { class: 'dots', 'aria-hidden': 'true' }, c.dots.map((color) => h('span', { class: 'dot', dot: color }))),
          ])),
        ]),
        m.picked && h('div', { class: 'day pickedday' }, [
          h('h3', {}, [m.pickedLabel, m.pickedIsToday && h('span', { class: 'today', text: 'Today' })]),
          m.pickedEvents.length ? h('ul', {}, m.pickedEvents.map(eventRow)) : h('p', { class: 'none', text: 'Nothing on the calendar this day.' }),
        ]),
      ]);
    }

    dock.hidden = false;
    fill(dock, [viewButton('list', 'List', 'dock'), viewButton('month', 'Month', 'dock'),
      subscribe && h('a', { href: subscribe, text: 'Subscribe' })]);
    cols.hidden = false;

    if (focused) /** @type {HTMLElement|null} */ (root.querySelector(`[data-key="${CSS.escape(focused)}"]`))?.focus();
  }

  /** @param {any} next */
  function show(next) {
    feed = next;
    draw();
  }

  async function load() {
    let cached = null;
    try {
      cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    } catch { /* private mode or a bad copy: go to the network */ }
    if (looksLikeFeed(cached)) show(cached);
    try {
      const response = await fetch(feedUrl, { cache: 'no-cache' });
      if (!response.ok) throw new Error(String(response.status));
      const fresh = await response.json();
      if (!looksLikeFeed(fresh)) throw new Error('unexpected feed');
      show(fresh);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify(fresh)); } catch { /* storage full or blocked */ }
    } catch {
      if (!feed) {
        notice.hidden = false;
        notice.textContent = 'The calendar could not be loaded. Please try again in a little while.';
      }
    }
  }

  return load();
}
