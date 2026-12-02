// @ts-check
import { mount } from './render.mjs';

// The build swaps this placeholder for the stylesheet.
const CSS_TEXT = '__FCAL_CSS__';

for (const host of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-fumc-calendar]'))) {
  if (host.dataset.mounted) continue;
  host.dataset.mounted = 'true';
  mount(host, { feedUrl: host.dataset.fumcCalendar || '', css: CSS_TEXT });
}
