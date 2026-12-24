// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { dispatch } from '../../sim/index.js';
import { fillInProduct } from '../../sim/fill-in.js';
import { CATEGORY, ANGLE } from '../content.js';
import { startPreview } from './startPreview.js';
import { pickedIn } from './newPictures.js';
import { buildPanel } from './build.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); });

function mount(state, act = vi.fn(() => ({ ok: false, reason: 'no' }))) {
  const panel = buildPanel({ getState: () => state, act, closeDrawer: vi.fn(), toast: vi.fn(), sfx: vi.fn(), open: vi.fn() });
  const root = document.createElement('div');
  root.append(panel.el);
  document.body.append(root);
  panel.update(state, true);
  return { root, act, panel };
}
const slot = (root, id) => root.querySelector(`.hud-slot-${id}`);
const shown = (root) => [...root.querySelectorAll('.hud-options')].filter((g) => !g.hidden).map((g) => g.dataset.options);
const otherKind = (root) => [...root.querySelectorAll('[data-options="category"] .hud-tile')].find((o) => o.getAttribute('aria-pressed') === 'false');
const called = (root) => root.querySelector('.hud-nameslot b').textContent;

describe('the new product chosen by picture', () => {
  it('tells the office who is picked, for the rings round them', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    const named = s.staff.filter((p) => pickedIn(root)?.includes(String(p.id))).map((p) => p.name);
    expect(named.length).toBeGreaterThan(0);
    expect(named).toHaveLength(pickedIn(root).length);
    for (const name of named) expect(slot(root, 'team').getAttribute('aria-label')).toContain(name.split(' ')[0]);
  });

  it('arrives filled in with what the sim suggests, and starts exactly that', () => {
    const s = createGame({ seed: 11 });
    const fill = fillInProduct(s);
    const { root, act } = mount(s);
    expect(slot(root, 'category').textContent).toContain(CATEGORY[fill.category].name);
    expect(slot(root, 'angle').textContent).toContain(ANGLE[fill.angle].name);
    expect(root.querySelector('.hud-new')).toBeTruthy();
    root.querySelector('.hud-startfoot .btn.go').click();
    expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'startProject', category: fill.category, angle: fill.angle, size: fill.size }));
  });

  it('opens the pictures for the slot that is pressed, and keeps what is chosen', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    expect(shown(root)).toEqual(['category']);
    const other = otherKind(root);
    const name = other.querySelector('b').textContent;
    other.click();
    expect(slot(root, 'category').textContent).toContain(name);
    slot(root, 'size').click();
    expect(shown(root)).toEqual(['size']);
  });

  it('says on a greyed picture what stops it', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    const off = [...root.querySelectorAll('[data-options="size"] .hud-tile:disabled, [data-options="model"] .hud-tile:disabled')];
    expect(off.length).toBeGreaterThan(0);
    for (const t of off) expect(t.querySelector('.num').textContent).toMatch(/Needs a bigger office|Not out yet|Deprecated/);
  });

  it('asks who, and marks that slot, when nobody is on it', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    const team = slot(root, 'team');
    expect(team.classList.contains('go')).toBe(false);
    team.click();
    for (const b of root.querySelectorAll('[data-options="team"] button[aria-pressed="true"], [data-options="team"] button.on')) b.click();
    expect(team.textContent).toContain('Who?');
    expect(team.classList.contains('go')).toBe(true);
  });

  it('comes filled in again for the next product', () => {
    const s = createGame({ seed: 11 });
    const { root, panel } = mount(s, vi.fn((a) => dispatch(s, a)));
    root.querySelector('.hud-startfoot .btn.go').click();
    expect(s.projects).toHaveLength(1);
    [...panel.tabs.querySelectorAll('button')].find((b) => b.textContent.includes('New Product')).click();
    expect(slot(root, 'category').textContent).not.toContain('Kind?');
    expect(slot(root, 'angle').textContent).not.toContain('Made how?');
  });

  it('suggests a new name with a new kind of app, until one is typed', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    const first = called(root);
    otherKind(root).click();
    expect(called(root)).not.toBe(first);
    const input = root.querySelector('[data-options="name"] input');
    input.value = 'Mine';
    input.dispatchEvent(new Event('input'));
    otherKind(root).click();
    expect(called(root)).toBe('Mine');
  });

  it('names every job the team is taken off', () => {
    const s = createGame({ seed: 11 });
    const [a, b] = s.staff;
    a.assignment = { type: 'oversight', targetId: null };
    b.assignment = { type: 'sales', targetId: null };
    const p = startPreview(s, { kind: 'new', name: 'Two', category: 'notes', angle: s.market.unlockedAngles[0], model: null, size: 'small' }, [a.id, b.id]);
    const said = p.leaving.join(' ');
    expect(said).toContain(`${a.name.split(' ')[0]} stops checking the`);
    expect(said).toContain('Nobody is left checking.');
    expect(said).toContain(`${b.name.split(' ')[0]} leaves sales.`);
  });

  it('says who leaves what, and how much later it ships', () => {
    const s = createGame({ seed: 11 });
    const team = s.staff.map((p) => p.id);
    const action = { kind: 'new', name: 'One', category: 'email', angle: s.market.unlockedAngles[0], model: null, size: 'medium' };
    expect(dispatch(s, { type: 'startProject', ...action }).ok).toBe(true);
    const id = s.projects[0].id;
    for (const staffId of team) dispatch(s, { type: 'assign', staffId, assignment: { type: 'project', targetId: id } });
    const before = JSON.stringify(s);
    const p = startPreview(s, { ...action, name: 'Two', category: 'notes' }, [team[0]]);
    expect(p.weeks).toBeGreaterThan(0);
    expect(p.leaving.join(' ')).toMatch(/leaves One\..*(ships \d+ wk later|stops)/);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('counts the warnings on one line, maintenance first, and opens them', () => {
    const s = createGame({ seed: 11 });
    const [a, b] = s.staff;
    a.assignment = { type: 'sales', targetId: null };
    b.role = 'engineer';
    b.assignment = { type: 'maintenance', targetId: null };
    const { root, panel } = mount(s);
    for (const row of root.querySelectorAll('.picker .pick:not(.on)')) row.click();
    panel.update(s, true);
    const key = root.querySelector('.hud-riskkey');
    expect(key.hidden).toBe(false);
    expect(key.querySelector('.hud-riskline').textContent).toContain('leaves maintenance');
    expect(key.querySelector('.hud-riskmore').textContent).toMatch(/\+\d+ more/);
    key.click();
    expect(key.getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('.hud-risks').classList.contains('open')).toBe(true);
  });
});
