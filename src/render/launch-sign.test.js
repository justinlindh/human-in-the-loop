import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createLaunchSigns, launchLines, launchMood } from './launch-sign.js';

const person = (id, x, z, hidden = false) => ({ id, pos: { x, z }, hidden });
const why = (text) => ({ cause: 'work', effect: 'helped', text });
const product = (more) => ({ id: 'p1', name: 'Tidymind', version: 1, score: 8.6, ...more });

describe('what a launch sign says', () => {
  it('gives a new product its score and the reason', () => {
    expect(launchLines(product(), { prevScore: null, scoreReason: why('Great fit for its category') })).toEqual({ title: 'Tidymind: 8.6', reason: 'Great fit for its category' });
  });
  it('holds an update against the version before', () => {
    const title = (score, prevScore) => launchLines(product({ version: 3, score }), { prevScore, scoreReason: why('x') }).title;
    expect(title(6.6, 7.8)).toBe('Tidymind v3: 6.6, down from 7.8');
    expect(title(8, 7.8)).toBe('Tidymind v3: 8.0, up from 7.8');
    expect(title(7.8, 7.8)).toBe('Tidymind v3: 7.8');
  });
  it('takes its color from the score', () => {
    expect([9.1, 8, 7.9, 5, 4.9, 1].map(launchMood)).toEqual(['good', 'good', 'fair', 'fair', 'poor', 'poor']);
  });
});

describe('when and where a launch sign goes up', () => {
  let shown, signs, recs, film, state;
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) signs.update(1 / 30); };
  beforeEach(() => {
    shown = []; film = false;
    recs = new Map([person('a', -4, 0), person('b', -2, 2), person('c', 8, 8), person('d', 0, 0, true)].map((r) => [r.id, r]));
    state = { products: [product(), product({ id: 'p2', name: 'Yak', version: 2, score: 5.5 })], projects: [{ id: 'j', productId: 'p2' }],
      staff: ['a', 'b', 'c'].map((id) => ({ id, assignment: { type: 'project', targetId: id === 'c' ? 'other' : 'j' } })) };
    signs = createLaunchSigns({ labels: { sign: (s) => shown.push(s) }, recs, office: { current: {} }, filming: () => film });
  });
  const isNew = { productId: 'p1', prevScore: null, scoreReason: why('Right on trend') }, isUpdate = { productId: 'p2', prevScore: 6, scoreReason: why('Weaker work than last time') };

  it('stands over the party, which keeps no banner of its own', () => {
    signs.launch(isNew, state);
    expect(signs.party('Yak launched', { x: 1, z: 1 })).toBe(false);
    expect(signs.party('Tidymind launched', { x: 3, z: 4 })).toBe(true);
    run(0.1);
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({ title: 'Tidymind: 8.6', reason: 'Right on trend', mood: 'good', follow: { x: 3, z: 4 } });
  });
  it('goes up over whoever is there when no party comes', () => {
    signs.launch(isNew, state);
    run(1);
    expect(shown[0].follow.x).toBeCloseTo(2 / 3);
  });
  it('stands over the people who built an update, though they are on something else by then', () => {
    signs.sync(state);
    state.projects = [];
    for (const p of state.staff) p.assignment = { type: 'idle' };
    signs.sync(state);
    signs.launch(isUpdate, state);
    run(0.1);
    expect(shown[0]).toMatchObject({ mood: 'fair', follow: { x: -3, z: 1 } });
  });
  it('waits while a launch is filmed', () => {
    film = true;
    signs.launch(isNew, state);
    run(5);
    expect(shown).toHaveLength(0);
    film = false;
    run(1);
    expect(shown).toHaveLength(1);
  });
  it('takes turns with a sign close by, and not with one across the room', () => {
    signs.sync(state);
    signs.launch(isUpdate, state);
    run(0.1);
    signs.launch(isNew, state);
    signs.party('Tidymind launched', { x: -2, z: 0 });
    run(1);
    expect(shown).toHaveLength(1);
    run(shown[0].seconds);
    expect(shown).toHaveLength(2);
    signs.launch(isNew, state);
    signs.party('Tidymind launched', { x: 9, z: 9 });
    run(0.1);
    expect(shown).toHaveLength(3);
  });
  it('shows one sign at a time in a narrow window, however far apart they are', () => {
    vi.stubGlobal('innerWidth', 390);
    signs.sync(state);
    signs.launch(isUpdate, state);
    run(0.1);
    signs.launch(isNew, state);
    signs.party('Tidymind launched', { x: 30, z: 30 });
    run(1);
    expect(shown).toHaveLength(1);
    run(shown[0].seconds);
    expect(shown).toHaveLength(2);
    vi.unstubAllGlobals();
  });
  it('asks for the full card when pressed', () => {
    const heard = [];
    vi.stubGlobal('CustomEvent', class { constructor(type, { detail }) { Object.assign(this, { type, detail }); } });
    vi.stubGlobal('window', { dispatchEvent: (e) => heard.push(e) });
    signs.launch(isNew, state);
    run(1);
    shown[0].onPress();
    expect(heard).toMatchObject([{ type: 'hitl:launchSign', detail: { productId: 'p1' } }]);
    vi.unstubAllGlobals();
  });
});
