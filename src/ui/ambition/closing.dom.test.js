// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { createAmbitionClosing } from './closing.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterEach(() => { document.body.replaceChildren(); document.documentElement.className = ''; });

const ending = () => {
  const s = createGame({ seed: 4 });
  const step = () => ({ target: 1, count: 1, week: 0, paid: 0 });
  s.ambition = { id: 'growth', pickedWeek: 0, stage: 3, closing: { id: 'growth', line: 'It flies.', canFail: false }, finished: [], paidSteps: [], steps: [step(), step(), step()] };
  return s;
};
const tell = (phase) => window.dispatchEvent(new CustomEvent('hitl:ambitionScene', { detail: { phase, id: 'growth' } }));
const setup = (scene) => createAmbitionClosing({ layer: document.body, act: () => {}, scene: () => scene });
const shown = () => !!document.querySelector('.amb-endwrap');

it('waits for the office\'s scene, holds the clock while it plays, and opens over its last picture', () => {
  const scene = { wanted: true, active: false, showing: false };
  const end = setup(scene);
  end.update(ending(), false, false);
  expect(shown()).toBe(false);
  expect(end.up).toBe(false);
  Object.assign(scene, { wanted: false, active: true, showing: true });
  tell('start');
  end.update(ending(), false, true);
  expect(shown()).toBe(false);
  expect(end.up).toBe(true);
  tell('settled');
  end.update(ending(), false, true);
  expect(shown()).toBe(true);
  expect(document.documentElement.classList.contains('amb-ending')).toBe(true);
});

it('opens at once where no scene will play, as on a loaded game', () => {
  const end = setup({ wanted: false, active: false, showing: false });
  end.update(ending(), false, false);
  expect(shown()).toBe(true);
});

it('waits its turn behind another card', () => {
  const end = setup(null);
  end.update(ending(), true, false);
  expect(shown()).toBe(false);
});
