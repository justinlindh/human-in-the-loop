// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createPopups, launchToastCarded, LAUNCH_GAP_MS, LAUNCH_GAP_FAST_MS, PRESS_GUARD_MS } from './popups.js';
import { shippedDetail } from './ambient.js';
import { pReset, pTick } from './pclock.js';
import { B } from '../sim/balance.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());

const product = (id, name) => ({ id, name, version: 1, score: 7, reviews: [{ outlet: 'techpress', score: 7, quote: 'Fine.' }], killed: false });
const state = () => ({ week: 3, gameOver: false, pendingDecision: null, products: [product(1, 'Alpha'), product(2, 'Beta')], projects: [], campaigns: [], staff: [] });

let speed;
const setup = () => {
  const layer = document.createElement('div');
  document.body.append(layer);
  const ctx = { controls: { getSpeed: () => speed, setSpeed: (n) => { speed = n; } }, sfx: vi.fn(), act: vi.fn(() => ({ ok: true })), getState: state };
  const toasts = { setDock: vi.fn() };
  const p = createPopups({ layer, ctx, toasts, restoreDock: vi.fn() });
  return { layer, p };
};
const heading = (layer) => layer.querySelector('.modal h2')?.textContent;

beforeEach(() => { pReset(); speed = 2; });
afterEach(() => { document.body.replaceChildren(); });

describe('launch cards', () => {
  it('drops the sim launch toast only when a card covers that product', () => {
    const text = 'Alpha launched! Reviews average 7.';
    expect(launchToastCarded(['Alpha'], text)).toBe(true);
    expect(launchToastCarded(['Beta'], text)).toBe(false);
    expect(launchToastCarded([], text)).toBe(false);
  });

  it('offers the next version on the card only when the office does not offer it itself', () => {
    const was = B.pace.enabled;
    onTestFinished(() => { B.pace.enabled = was; });
    for (const enabled of [false, true]) {
      B.pace.enabled = enabled;
      document.body.replaceChildren();
      const { layer, p } = setup();
      p.queueLaunch(1);
      p.update(state());
      expect(layer.querySelector('.lnew').textContent).toContain('New product');
      expect(layer.querySelector('.lnext').textContent.includes('Start v2')).toBe(!enabled);
    }
  });

  it('leaves Enter and Space to a focused button on the card, and closes on them otherwise', () => {
    const { layer, p } = setup();
    p.queueLaunch(1);
    p.update(state());
    pTick(PRESS_GUARD_MS + 10);
    const button = layer.querySelector('.modal button');
    const press = (target) => { const e = { key: 'Enter', code: 'Enter', target, preventDefault: vi.fn() }; p.onKey(e); return e; };
    expect(press(button).preventDefault).not.toHaveBeenCalled();
    expect(heading(layer)).toContain('Alpha');
    expect(press(document.body).preventDefault).toHaveBeenCalled();
    expect(heading(layer)).toBeUndefined();
  });

  it('a launch that lands while a card is open joins it, and the game resumes at the old speed', () => {
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    expect(heading(layer)).toBe('Alpha launched!');
    p.queueLaunch(2);
    p.update(s);
    expect(heading(layer)).toBe('2 launches');
    expect(layer.querySelectorAll('.lbrow')).toHaveLength(2);
    layer.querySelector('.lfoot > .btn:last-child').click();
    expect(speed).toBe(2);
  });

  it('paused time does not count toward the gap', () => {
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.lfoot > .btn:last-child').click();
    p.queueLaunch(2);
    speed = 0;
    pTick(200000);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    speed = 1;
    pTick(LAUNCH_GAP_MS - 1000);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    pTick(1500);
    p.update(s);
    expect(heading(layer)).toBe('Beta launched!');
  });

  it('a launch inside 90 s of the last card closing waits and shows after the gap', () => {
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.lfoot > .btn:last-child').click();
    p.queueLaunch(2);
    speed = 1;
    pTick(LAUNCH_GAP_MS - 1000);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    pTick(1500);
    p.update(s);
    expect(heading(layer)).toBe('Beta launched!');
  });

  const sceneEnded = (productId) => window.dispatchEvent(new CustomEvent('hitl:launchScene', { detail: { active: false, productId } }));

  it('a launch whose scene ended skips the gap, and waiting launches open with it', () => {
    const { layer, p } = setup();
    const s = state();
    s.products.push(product(3, 'Gamma'));
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.lfoot > .btn:last-child').click();
    p.queueLaunch(2);
    p.queueLaunch(3);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    sceneEnded(3);
    p.update(s);
    expect(heading(layer)).toBe('2 launches');
    layer.querySelector('.lfoot > .btn:last-child').click();
    p.queueLaunch(1);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
  });

  it('the card after a scene still waits behind an open question', () => {
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.lfoot > .btn:last-child').click();
    p.queueLaunch(2);
    s.pendingDecision = { id: 'd1', kind: 'event', title: 'A question', text: 'Now?', choices: [{ label: 'Yes' }] };
    sceneEnded(2);
    p.update(s);
    expect(heading(layer)).toBe('A question');
    s.pendingDecision = null;
    p.update(s);
    p.update(s);
    expect(heading(layer)).toBe('Beta launched!');
  });

  it('above 1x the gap is the sim\'s fast launch gap', () => {
    const realAttention = B.attention;
    B.attention = { ...B.attention, launchGap: 90, launchGapFast: 150 };
    onTestFinished(() => { B.attention = realAttention; });
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.lfoot > .btn:last-child').click();
    p.queueLaunch(2);
    speed = 2;
    pTick(LAUNCH_GAP_MS + 5000);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    pTick(LAUNCH_GAP_FAST_MS - LAUNCH_GAP_MS - 4000);
    p.update(s);
    expect(heading(layer)).toBe('Beta launched!');
  });

  it('with the attention clock:the gap is the clock\'s play seconds, not the UI\'s own total', () => {
    const clock = { playSeconds: 500, config: { gap: 90 } };
    const layer = document.createElement('div');
    document.body.append(layer);
    const ctx = { controls: { getSpeed: () => speed, setSpeed: (n) => { speed = n; }, attention: clock }, sfx: vi.fn(), act: vi.fn(() => ({ ok: true })), getState: state };
    const p = createPopups({ layer, ctx, toasts: { setDock: vi.fn() }, restoreDock: vi.fn() });
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.lfoot > .btn:last-child').click();
    p.queueLaunch(2);
    // Plenty of UI-clock time passes, but the attention clock has only run 89 s.
    speed = 1;
    pTick(LAUNCH_GAP_MS * 3);
    clock.playSeconds = 589;
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    clock.playSeconds = 590;
    p.update(s);
    expect(heading(layer)).toBe('Beta launched!');
  });

  it('never opens a card weeks after its launch: it becomes a note', () => {
    const { layer, p } = setup();
    const s = state();
    s.products[1].launchedWeek = 3;
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.lfoot > .btn:last-child').click();
    p.queueLaunch(2);
    p.update(s);
    s.week = 5;
    speed = 1;
    pTick(LAUNCH_GAP_MS + 1000);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    expect([...p.missed]).toEqual([2]);
  });

  it('takes no press for a moment when it opens by itself, and takes one at once when asked for', () => {
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    const card = () => layer.querySelector('.modal.launch');
    expect(card().classList.contains('fresh')).toBe(true);
    const keys = [['Enter', 'Enter'], [' ', 'Space'], ['Escape', 'Escape']];
    for (const [key, code] of keys) for (const target of [document.body, layer.querySelector('.btn.go')]) {
      const e = { key, code, target, preventDefault: vi.fn() };
      expect(p.onKey(e)).toBe(true);
      expect(e.preventDefault).toHaveBeenCalled();
      expect(card()).not.toBeNull();
    }
    pTick(PRESS_GUARD_MS + 10);
    expect(card().classList.contains('fresh')).toBe(false);
    layer.querySelector('.lfoot > .btn:last-child').click();
    p.openLaunch(2);
    expect(card().classList.contains('fresh')).toBe(false);
  });

  it('with the attention clock:a restarted clock forgets the last close', () => {
    const clock = { playSeconds: 900, config: { gap: 90 } };
    const layer = document.createElement('div');
    document.body.append(layer);
    const ctx = { controls: { getSpeed: () => speed, setSpeed: (n) => { speed = n; }, attention: clock }, sfx: vi.fn(), act: vi.fn(() => ({ ok: true })), getState: state };
    const p = createPopups({ layer, ctx, toasts: { setDock: vi.fn() }, restoreDock: vi.fn() });
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.lfoot > .btn:last-child').click();
    clock.playSeconds = 5;
    p.queueLaunch(2);
    p.update(s);
    expect(heading(layer)).toBe('Beta launched!');
  });

  it('describes an update as a shipped bubble, warn when the score fell', () => {
    const p = { id: 7, name: 'Alpha', version: 3, score: 8.44 };
    expect(shippedDetail(p, 7)).toMatchObject({ topic: 'shipped', subjectId: 7, subjectKind: 'product', text: 'v3: 8.4', tone: 'good' });
    expect(shippedDetail(p, 9).tone).toBe('warn');
    expect(shippedDetail(p, 8.9).tone).toBe('good');
    expect(shippedDetail(p, undefined).tone).toBe('good');
  });

  it('the shipped bubble says what the last version scored when this one scored lower', () => {
    const p = { id: 7, name: 'Alpha', version: 2, score: 6.6 };
    expect(shippedDetail(p, 7.8)).toMatchObject({ text: 'v2: 6.6, was 7.8', tone: 'warn' });
    expect(shippedDetail(p, 6.9)).toMatchObject({ text: 'v2: 6.6, was 6.9', tone: 'good' });
    expect(shippedDetail(p, 5.0).text).toBe('v2: 6.6');
    expect(shippedDetail(p, null).text).toBe('v2: 6.6');
  });

  it('a launch shows as it lands even while the quiet other cards wait out has not passed', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    let clear = true;
    const spacing = { ready: () => false, clear: () => clear };
    const ctx = { controls: { getSpeed: () => speed, setSpeed: (n) => { speed = n; } }, sfx: vi.fn(), act: vi.fn(() => ({ ok: true })), getState: state, spacing };
    const p = createPopups({ layer, ctx, toasts: { setDock: vi.fn() }, restoreDock: vi.fn() });
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    expect(heading(layer)).toBe('Alpha launched!');
  });

  it('a launch still waits for the frame after another popup closes', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    let clear = false;
    const ctx = { controls: { getSpeed: () => speed, setSpeed: (n) => { speed = n; } }, sfx: vi.fn(), act: vi.fn(() => ({ ok: true })), getState: state, spacing: { ready: () => true, clear: () => clear } };
    const p = createPopups({ layer, ctx, toasts: { setDock: vi.fn() }, restoreDock: vi.fn() });
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    clear = true;
    p.update(s);
    expect(heading(layer)).toBe('Alpha launched!');
  });

  it('pressing the launch sign opens that card with its reason, waiting or already closed, and never twice', () => {
    const layer = document.createElement('div');
    document.body.append(layer);
    const s = state();
    s.products = [{ ...product(9, 'Delta'), scoreReason: { cause: 'fit', effect: 'helped', text: 'Great fit for its category' } }, { ...product(10, 'Echo'), version: 2 }];
    const open = vi.fn();
    const ctx = { controls: { getSpeed: () => speed, setSpeed: (n) => { speed = n; } }, sfx: vi.fn(), act: vi.fn(() => ({ ok: true })), getState: () => s, open };
    const p = createPopups({ layer, ctx, toasts: { setDock: vi.fn() }, restoreDock: vi.fn() });
    const press = (productId) => window.dispatchEvent(new CustomEvent('hitl:launchSign', { detail: { productId } }));
    s.products.push(product(11, 'Foxtrot'));
    p.queueLaunch(9);
    p.queueLaunch(11);
    press(9);
    p.update(s);
    expect(heading(layer)).toBe('Delta launched!');
    expect(layer.querySelector('.final .scorereason').textContent).toBe('Great fit for its category');
    layer.querySelector('.lfoot > .btn:last-child').click();
    expect(speed).toBe(2);
    pTick(LAUNCH_GAP_MS * 2);
    p.update(s);
    expect(heading(layer)).toBe('Foxtrot launched!');
    layer.querySelector('.lfoot > .btn:last-child').click();
    press(9);
    expect(heading(layer)).toBe('Delta launched!');
    layer.querySelector('.lfoot > .btn:last-child').click();
    press(10);
    expect(heading(layer)).toBeUndefined();
    expect(open).toHaveBeenCalledWith('reports', { productId: 10 });
    expect(ctx.act).not.toHaveBeenCalled();
    s.products[0].launchNote = true;
    press(9);
    expect(ctx.act).toHaveBeenCalledWith({ type: 'dismissLaunchNote', productId: 9 });
  });
});
