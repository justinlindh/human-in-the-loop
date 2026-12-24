// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from '../index.js';
import { createGame } from '../../sim/state.js';
import { EVENTS } from '../../data/events.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { localStorage.clear(); window.happyDOM.setURL('http://localhost/?ui=next'); });
afterEach(() => { document.body.replaceChildren(); });

it('leaves the flagged interview to the card that has its feed', () => {
  const s = createGame({ seed: 11 });
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: {} });
  const e = EVENTS.ai_interview_watch;
  s.pendingDecision = { eventId: 'ai_interview_watch', title: e.title, text: e.text, choices: e.choices };
  ui.update(s);
  expect(root.querySelector('.nx-title')).toBeNull();
  expect(root.querySelector('.modal.decision')).not.toBeNull();
});
