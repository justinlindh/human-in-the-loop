// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { B } from '../../sim/balance.js';

// Switched on, where the sim has ambitions, so the piece is read the way a real game reads it.
beforeAll(() => { if (B.ambition) B.ambition.enabled = true; });

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
// The piece's data belongs to the sim; this is the shape the contract gives it.
vi.mock('../../data/items.js', async (load) => {
  const real = await load();
  return { ...real, ITEMS: { ...real.ITEMS, ambition_piece: { id: 'ambition_piece', name: 'The Thing', desc: '', kind: 'ambition', costs: [0], effects: [{}], footprint: { w: 2, h: 2 }, minStage: 0 } } };
});

const { createBuildMode } = await import('../buildmode.js');
const { availableItems } = await import('../panels/office.js');
const { sceneTipText } = await import('../sceneTips.js');
const { AMBITION_LINES } = await import('./copy.js');

afterEach(() => { document.body.replaceChildren(); });

function game() {
  const state = createGame({ seed: 11 });
  const steps = [0, 1, 2].map(() => ({ target: 1, count: 0, week: null, paid: 0 }));
  state.ambition = { id: 'people', stage: 1, steps, paidSteps: [], finished: [], pickedWeek: 0, since: null };
  state.office.placed.push({ id: 'a1', itemId: 'ambition_piece', x: 3, y: 3, rot: 0, level: 1 });
  return state;
}

it('the shop leaves the piece out', () => {
  expect(availableItems(game())).not.toContain('ambition_piece');
});

it('its card says what it stands for and offers only moving it', () => {
  const state = game();
  let body = null;
  const ctx = { getState: () => state, act: vi.fn(), close: vi.fn(), toast: vi.fn(), sfx: vi.fn(), open: vi.fn(), openModal: vi.fn((o) => { body = o.body; return () => {}; }) };
  const layer = document.createElement('div');
  document.body.append(layer);
  createBuildMode({ layer, ctx, controls: { renderer: {} } }).openItemCard('a1');
  expect(body.textContent).toContain(AMBITION_LINES.people);
  const buttons = [...body.querySelectorAll('button')];
  expect(buttons).toHaveLength(1);
  expect(buttons[0].textContent).toContain('Move');
});

it('the hover tip says what it stands for', () => {
  expect(sceneTipText(game(), { kind: 'item', id: 'a1' })).toContain(AMBITION_LINES.people);
});
