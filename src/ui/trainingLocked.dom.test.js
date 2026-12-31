// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../sim/state.js';
import { B } from '../sim/balance.js';
import { staffPanel } from './panels/staff.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());

const LINE = 'Opens at 5 people';
const was = B.bigTraining.enabled;
let state;
beforeEach(() => { B.bigTraining.enabled = true; state = createGame({ seed: 11 }); });
afterEach(() => { B.bigTraining.enabled = was; document.body.replaceChildren(); });

const open = (arg) => {
  const panel = staffPanel({ getState: () => state, act: vi.fn(() => ({ ok: true })), sfx: vi.fn(), toast: vi.fn(), open: vi.fn(), growth: { hasUnseen: () => false, unseen: () => null, markSeen: () => {}, timeline: () => [] } }, arg);
  document.body.append(panel.tabs, panel.tabsNote, panel.el);
  panel.update(state, true);
  return panel;
};
const grow = () => { while (state.staff.length < 5) state.staff.push({ ...structuredClone(state.staff[0]), id: `more${state.staff.length}` }); };
// Training and leave sit under a person's other work.
const work = (panel) => [...panel.el.querySelectorAll('.hud-pp-foot button')].find((b) => /work/i.test(b.textContent)).click();
const lockTab =(panel) => panel.tabs.querySelector('.lockkey');

describe('training before 5 people', () => {
  it('has a locked tab that only says what opens it', () => {
    const panel = open();
    expect(lockTab(panel).textContent).toContain('Training');
    expect(lockTab(panel).style.display).toBe('');
    expect(panel.tabsNote.hidden).toBe(true);
    lockTab(panel).click();
    expect(panel.tabsNote.hidden).toBe(false);
    expect(panel.tabsNote.textContent).toContain(`Training: ${LINE}`);
    expect(panel.el.querySelector('.trn')).toBe(null);
  });

  it('says it on a person\'s page too', () => {
    const panel = open({ staffId: state.staff[0].id });
    work(panel);
    expect(panel.el.querySelector('.act.lockcard').textContent).toContain(LINE);
  });

  it('opens with the fifth person', () => {
    const panel = open();
    lockTab(panel).click();
    grow();
    panel.update(state, true);
    expect(lockTab(panel).style.display).toBe('none');
    expect(panel.tabsNote.hidden).toBe(true);
    const tab = [...panel.tabs.querySelectorAll('button.tab:not(.lockkey)')].find((b) => b.textContent.includes('Training'));
    expect(tab.style.display).toBe('');
  });

  it('says nothing while big trainings are switched off', () => {
    B.bigTraining.enabled = false;
    const panel = open({ staffId: state.staff[0].id });
    work(panel);
    expect(lockTab(panel).style.display).toBe('none');
    expect(panel.el.querySelector('.lockcard')).toBe(null);
  });
});
