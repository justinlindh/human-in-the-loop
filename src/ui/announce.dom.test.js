// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { createAnnouncer } from './announce.js';

afterEach(() => { document.body.replaceChildren(); });

it('reads a queued card\'s figures when it opens, not when it was queued', () => {
  const layer = document.createElement('div'); document.body.append(layer);
  let ready = false;
  let cash = 2;
  const announcer = createAnnouncer({ layer, sfx: () => {}, openMenu: () => {}, canShow: () => ready });
  announcer.milestone({ title: 'Ten years in!', text: 'Cake.', fresh: () => ({ lines: [`you have $${cash}M`] }) });
  cash = 1;
  ready = true;
  announcer.pump();
  expect(layer.textContent).toContain('you have $1M');
  expect(layer.textContent).not.toContain('$2M');
});
