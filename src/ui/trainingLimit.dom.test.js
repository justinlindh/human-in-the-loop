// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../sim/state.js';
import { SIMX } from './simapi.js';
import { openTraining, staffPanel } from './panels/staff.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());

const WAIT = 'Trained recently. Can go again in 9 weeks';
const real = SIMX.trainReason;
let state, person;
beforeEach(() => { state = createGame({ seed: 11 }); state.cash = 1e6; person = state.staff[0]; });
afterEach(() => { SIMX.trainReason = real; document.body.replaceChildren(); });

const open = () => {
  openTraining({ getState: () => state, act: vi.fn(), sfx: vi.fn(), openModal: ({ body }) => { document.body.append(body); return () => {}; } }, person.id);
  return [...document.querySelectorAll('.trcard .btn.blue')];
};
const card = (arg) => {
  const panel = staffPanel({ getState: () => state, act: vi.fn(() => ({ ok: true })), sfx: vi.fn(), toast: vi.fn(), open: vi.fn(), growth: { hasUnseen: () => false, unseen: () => null, markSeen: () => {},timeline: () => [] } }, { staffId: person.id, ...arg });
  document.body.append(panel.el);
  panel.update(state, true);
  return document.body;
};

describe('training limit', () => {
  it('turns all three programs off during the wait and says when, once', () => {
    SIMX.trainReason = () => WAIT;
    const buttons = open();
    expect(buttons).toHaveLength(3);
    expect(buttons.every((b) => b.disabled)).toBe(true);
    expect(document.body.textContent.split(WAIT)).toHaveLength(2);
    expect(document.body.textContent).toContain(person.name);
  });

  it('shows a program\'s own refusal beside its button', () => {
    SIMX.trainReason = (_s, _id, program) => (program ? 'Not enough cash' : null);
    const buttons = open();
    expect(buttons.every((b) => b.disabled)).toBe(true);
    expect([...document.querySelectorAll('.trcard .why')].map((e) => e.textContent)).toEqual(['Not enough cash', 'Not enough cash', 'Not enough cash']);
  });

  it('leaves the programs on when the person can go', () => {
    SIMX.trainReason = () => null;
    expect(open().some((b) => b.disabled)).toBe(false);
  });

  it('does not suggest training someone who cannot go', () => {
    SIMX.trainReason = () => WAIT;
    const body = card({ focus: 'training', note: 'Send them to training.' });
    expect(body.textContent).not.toContain('Suggested: training');
    expect(body.textContent).not.toContain('Send them to training.');
    expect(body.querySelector('.advhi')).toBe(null);
    expect(body.textContent).toContain(WAIT);
  });

  it('still suggests it when they can', () => {
    SIMX.trainReason = () => null;
    const body = card({ focus: 'training', note: 'Send them to training.' });
    expect(body.textContent).toContain('Suggested: training');
    expect(body.querySelector('.advhi')).not.toBe(null);
  });
});
