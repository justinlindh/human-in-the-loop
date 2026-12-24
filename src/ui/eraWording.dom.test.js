// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createHud } from './hud.js';
import { doingText } from './panels/common.js';
import { boxedTarget } from './panels/marketing.js';
import { outageClock, backUpTitle, recoveryText } from './incident.js';
import { game, addProduct } from '../../tests/sim/helpers.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterEach(() => { document.body.replaceChildren(); });

const outage = (p, kind) => ({ productId: p.id, kind, severity: 3, weeks: 1, unrecoverable: false, responderIds: [], etaWeeks: 2, cost: { cash: 0, brand: 0, customers: 0 }, cause: '', misread: false });

function trayText(s) {
  const root = document.createElement('div');
  document.body.append(root);
  const hud = createHud({ root, controls: { getSpeed: () => 1 }, ui: { open() {}, setSpeed() {} } });
  root.append(hud.el);
  hud.update(s);
  return root.querySelector('.tray-card.alert .t')?.textContent ?? '';
}

it('the outage row on NEEDS YOU names a boxed product by what is wrong with its disks', () => {
  const s = game(1);
  const p = addProduct(s);
  p.boxed = { stock: 0 };
  s.outage = outage(p, 'supply_chain');
  expect(trayText(s)).toContain(`${p.name} ships infected disks`);
  s.outage = outage(p, 'outage');
  expect(trayText(s)).toContain(`${p.name} is broken on customers' machines`);
});

it('a service product still reads as down, in the tray and in a responder\'s line', () => {
  const s = game(1);
  const p = addProduct(s);
  s.outage = outage(p, 'outage');
  expect(trayText(s)).toContain(`${p.name} is down`);
  const person = s.staff[0];
  s.outage.responderIds = [person.id];
  expect(doingText(s, person)).toBe(`Responding: ${p.name} is down`);
  p.boxed = { stock: 0 };
  expect(doingText(s, person)).toBe(`Responding: ${p.name} is broken on customers' machines`);
});

it('the outage clock says recall for a boxed product and down for a service', () => {
  expect(outageClock({ boxed: {} }, 2)).toEqual({ short: '2w recall', long: 'Recall 2 weeks' });
  expect(outageClock({ boxed: {} }, 0).long).toBe('Recall this week');
  expect(outageClock({}, 1)).toEqual({ short: '1w down', long: 'Down 1 week' });
  expect(outageClock(undefined, 0).long).toBe('Down this week');
});

it('the all-clear says the disks are back for a boxed product and "back up" for a service', () => {
  const s = game(1);
  const p = addProduct(s);
  const r = { productId: p.id, kind: 'supply_chain', severity: 3, wentDown: true, weeks: 2 };
  expect(backUpTitle(s, r)).toBe(`${p.name} is back up · SEV3`);
  p.boxed = { stock: 0 };
  expect(backUpTitle(s, r)).toBe(`${p.name}'s fixed disks are back on shelves · SEV3`);
  expect(recoveryText(s, { ...r, kind: 'db_wipe' })).toBe(`${p.name} works on customers' machines again`);
});

it('Marketing says buyers for a boxed target and signups for a service one', () => {
  const s = game(1);
  const svc = addProduct(s);
  const box = addProduct(s);
  box.boxed = { stock: 0 };
  expect(boxedTarget(s, { kind: 'product', id: box.id })).toBe(true);
  expect(boxedTarget(s, { kind: 'product', id: svc.id })).toBe(false);
  s.projects.push({ id: 'jx', kind: 'new', angle: 'boxed' });
  expect(boxedTarget(s, { kind: 'project', id: 'jx' })).toBe(true);
});
