// @vitest-environment happy-dom
// A build card that would cover a question steps aside, also after an open panel has moved the column.
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/index.js';
import { mountScreen } from './screen.testkit.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => document.body.replaceChildren());

const question = { eventId: 'none', title: 'A rival appears', text: 'Someone else makes this now.', choices: [{ label: 'Watch them' }] };
// The test document lays nothing out, so the boxes are given: the column beside an open panel, or under the keys.
const box = (el, at) => { for (const [key, value] of Object.entries(at)) Object.defineProperty(el, key, { configurable: true, get: typeof value === 'function' ? value : () => value }); };

function screen(panelFirst) {
  const s = createGame({ seed: 11 });
  s.projects = [{ id: 'j1', kind: 'new', name: 'Inboxer', progress: 20, pointsNeeded: 100 }];
  const ui = mountScreen(s);
  const builds = ui.layer.querySelector('.hud-builds');
  const card = ui.layer.querySelector('.hud-card');
  box(card, { offsetTop: 200, offsetLeft: 900, offsetWidth: 500, offsetHeight: 500 });
  box(builds, { offsetTop: 80, offsetWidth: 300, offsetLeft: () => (ui.layer.classList.contains('s-drawer') ? 300 : 1100) });
  const row = builds.querySelector('.hud-build');
  box(row, { offsetTop: 0, offsetHeight: 300 });
  const panel = async (open) => { ui.layer.classList.toggle('s-drawer', open); await Promise.resolve(); };
  const ask = async () => { if (panelFirst) await panel(true); s.pendingDecision = question; ui.update(); ui.layer.classList.add('asked'); await Promise.resolve(); };
  return { row, panel, ask };
}

describe('build cards under a question', () => {
  it('fold again when a panel that was open over the question closes', async () => {
    const t = screen(false);
    await t.ask();
    expect(t.row.style.visibility).toBe('hidden');
    await t.panel(true);
    expect(t.row.style.visibility).toBe('');
    await t.panel(false);
    expect(t.row.style.visibility).toBe('hidden');
  });

  it('fold when the panel open before the question closes', async () => {
    const t = screen(true);
    await t.ask();
    expect(t.row.style.visibility).toBe('');
    await t.panel(false);
    expect(t.row.style.visibility).toBe('hidden');
  });
});
