// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { dispatch } from '../../sim/index.js';
import { fillInProduct } from '../../sim/fill-in.js';
import { CATEGORY, ANGLE } from '../content.js';
import { startPreview } from './startPreview.js';
import { pickedIn } from './newSentence.js';
import { buildPanel } from './build.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); });

function mount(state) {
  const act = vi.fn(() => ({ ok: false, reason: 'no' }));
  const panel = buildPanel({ getState: () => state, act, closeDrawer: vi.fn(), toast: vi.fn(), sfx: vi.fn(), open: vi.fn() });
  const root = document.createElement('div');
  root.append(panel.el);
  document.body.append(root);
  panel.update(state, true);
  return { root, act };
}
const chips = (root) => [...root.querySelectorAll('.nx-sentence .nx-chip')];
const shown = (root) => [...root.querySelectorAll('.nx-options')].filter((g) => !g.hidden).map((g) => g.dataset.options);

describe('the new product sentence', () => {
  it('tells the office who is picked, for the rings round them', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    const named = s.staff.filter((p) => pickedIn(root)?.includes(String(p.id))).map((p) => p.name);
    expect(named.length).toBeGreaterThan(0);
    expect(named).toHaveLength(pickedIn(root).length);
    const team = chips(root).find((c) => c.getAttribute('aria-label').startsWith('Team:'));
    for (const name of named) expect(team.getAttribute('aria-label')).toContain(name.split(' ')[0]);
  });

  it('arrives filled in with what the sim suggests, and starts exactly that', () => {
    const s = createGame({ seed: 11 });
    const fill = fillInProduct(s);
    const { root, act } = mount(s);
    const words = chips(root).map((c) => c.textContent);
    expect(words).toContain(`${CATEGORY[fill.category].name} app`);
    expect(words).toContain(ANGLE[fill.angle].name);
    expect(root.querySelector('.nx-new')).toBeTruthy();
    root.querySelector('.nx-startfoot .btn.go').click();
    expect(act).toHaveBeenCalledWith(expect.objectContaining({ type: 'startProject', category: fill.category, angle: fill.angle, size: fill.size }));
  });

  it('changes a word from the options under it', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    expect(shown(root)).toEqual(['category']);
    chips(root)[0].click();
    expect(shown(root)).toEqual(['size']);
    chips(root)[1].click();
    const other = [...root.querySelectorAll('[data-options="category"] .nx-option')].find((o) => o.getAttribute('aria-pressed') === 'false');
    const name = other.querySelector('b').textContent;
    other.click();
    expect(chips(root)[1].textContent).toBe(`${name} app`);
  });

  it('asks who, and marks that button, when nobody is on it', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    const team = chips(root).find((c) => c.getAttribute('aria-label').startsWith('Team'));
    expect(team.classList.contains('go')).toBe(false);
    team.click();
    for (const b of root.querySelectorAll('[data-options="team"] button[aria-pressed="true"], [data-options="team"] button.on')) b.click();
    expect(team.textContent).toBe('who?');
    expect(team.classList.contains('go')).toBe(true);
  });

  it('comes filled in again for the next product', () => {
    const s = createGame({ seed: 11 });
    let root = null;
    const act = vi.fn((a) => dispatch(s, a));
    const panel = buildPanel({ getState: () => s, act, closeDrawer: vi.fn(), toast: vi.fn(), sfx: vi.fn(), open: vi.fn() });
    root = document.createElement('div');
    root.append(panel.el);
    document.body.append(root);
    panel.update(s, true);
    root.querySelector('.nx-startfoot .btn.go').click();
    expect(s.projects).toHaveLength(1);
    [...panel.tabs.querySelectorAll('button')].find((b) => b.textContent.includes('New Product')).click();
    const words = chips(root).map((c) => c.textContent);
    expect(words).not.toContain('somehow');
    expect(words).not.toContain('something');
  });

  it('suggests a new name with a new kind of app, until one is typed', () => {
    const s = createGame({ seed: 11 });
    const { root } = mount(s);
    const name = () => chips(root).find((c) => c.getAttribute('aria-label').startsWith('Name')).textContent;
    const other = () => [...root.querySelectorAll('[data-options="category"] .nx-option')].find((o) => o.getAttribute('aria-pressed') === 'false');
    const first = name();
    other().click();
    expect(name()).not.toBe(first);
    const input = root.querySelector('[data-options="name"] input');
    input.value = 'Mine';
    input.dispatchEvent(new Event('input'));
    other().click();
    expect(name()).toBe('Mine');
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
});
