// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { createPopups, launchToastCarded, LAUNCH_GAP_MS, LAUNCH_GAP_FAST_MS } from './popups.js';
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
afterEach(() => { delete B.pacing; document.body.replaceChildren(); });

describe('oneLaunchCard', () => {
  it('drops the sim launch toast only when on and a card covers that product', () => {
    const text = 'Alpha launched! Reviews average 7.';
    B.pacing = { oneLaunchCard: true };
    expect(launchToastCarded(['Alpha'], text)).toBe(true);
    expect(launchToastCarded(['Beta'], text)).toBe(false);
    expect(launchToastCarded([], text)).toBe(false);
    B.pacing = { oneLaunchCard: false };
    expect(launchToastCarded(['Alpha'], text)).toBe(false);
    delete B.pacing;
    expect(launchToastCarded(['Alpha'], text)).toBe(false);
  });

  it('on: a launch that lands while a card is open joins it, and the game resumes at the old speed', () => {
    B.pacing = { oneLaunchCard: true };
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    expect(heading(layer)).toBe('Alpha launched!');
    p.queueLaunch(2);
    p.update(s);
    expect(heading(layer)).toBe('2 launches');
    expect(layer.querySelectorAll('.lbrow')).toHaveLength(2);
    layer.querySelector('.btn.go').click();
    expect(speed).toBe(2);
  });

  it('on: paused time does not count toward the gap', () => {
    B.pacing = { oneLaunchCard: true };
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.btn.go').click();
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

  it('on: a launch inside 90 s of the last card closing waits and shows after the gap', () => {
    B.pacing = { oneLaunchCard: true };
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.btn.go').click();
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

  it('on: a launch whose scene ended skips the gap, and waiting launches open with it', () => {
    B.pacing = { oneLaunchCard: true };
    const { layer, p } = setup();
    const s = state();
    s.products.push(product(3, 'Gamma'));
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.btn.go').click();
    p.queueLaunch(2);
    p.queueLaunch(3);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    sceneEnded(3);
    p.update(s);
    expect(heading(layer)).toBe('2 launches');
    layer.querySelector('.btn.go').click();
    p.queueLaunch(1);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
  });

  it('on: the card after a scene still waits behind an open question', () => {
    B.pacing = { oneLaunchCard: true };
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.btn.go').click();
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

  it('on: above 1x the gap is the sim\'s fast launch gap', () => {
    B.pacing = { oneLaunchCard: true };
    const realAttention = B.attention;
    B.attention = { ...B.attention, launchGap: 90, launchGapFast: 150 };
    onTestFinished(() => { B.attention = realAttention; });
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.btn.go').click();
    p.queueLaunch(2);
    speed = 2;
    pTick(LAUNCH_GAP_MS + 5000);
    p.update(s);
    expect(heading(layer)).toBeUndefined();
    pTick(LAUNCH_GAP_FAST_MS - LAUNCH_GAP_MS - 4000);
    p.update(s);
    expect(heading(layer)).toBe('Beta launched!');
  });

  it('on with the attention clock: the gap is the clock\'s play seconds, not the UI\'s own total', () => {
    B.pacing = { oneLaunchCard: true };
    const clock = { playSeconds: 500, config: { gap: 90 } };
    const layer = document.createElement('div');
    document.body.append(layer);
    const ctx = { controls: { getSpeed: () => speed, setSpeed: (n) => { speed = n; }, attention: clock }, sfx: vi.fn(), act: vi.fn(() => ({ ok: true })), getState: state };
    const p = createPopups({ layer, ctx, toasts: { setDock: vi.fn() }, restoreDock: vi.fn() });
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.btn.go').click();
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

  it('on with the attention clock: a restarted clock forgets the last close', () => {
    B.pacing = { oneLaunchCard: true };
    const clock = { playSeconds: 900, config: { gap: 90 } };
    const layer = document.createElement('div');
    document.body.append(layer);
    const ctx = { controls: { getSpeed: () => speed, setSpeed: (n) => { speed = n; }, attention: clock }, sfx: vi.fn(), act: vi.fn(() => ({ ok: true })), getState: state };
    const p = createPopups({ layer, ctx, toasts: { setDock: vi.fn() }, restoreDock: vi.fn() });
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    layer.querySelector('.btn.go').click();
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

  it('the launch card of an update that scored lower says by how much and why, once', () => {
    const { layer, p } = setup();
    const s = state();
    s.products[0] = { ...product(1, 'Alpha'), version: 2, score: 6.6 };
    p.queueLaunch(1, { prevScore: 7.8, dropReason: 'one junior on it' });
    p.update(s);
    expect(layer.querySelector('.droplead')?.textContent).toBe('Down from 7.8: one junior on it.');
    layer.querySelector('.btn.go').click();
    p.queueLaunch(1);
    p.update(s);
    expect(layer.querySelector('.droplead')).toBeNull();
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

  it('off: the open card stays alone and the next launch waits for its own card', () => {
    B.pacing = { oneLaunchCard: false };
    const { layer, p } = setup();
    const s = state();
    p.queueLaunch(1);
    p.update(s);
    p.queueLaunch(2);
    p.update(s);
    expect(heading(layer)).toBe('Alpha launched!');
    layer.querySelector('.btn.go').click();
    p.update(s);
    expect(heading(layer)).toBe('Beta launched!');
  });
});
