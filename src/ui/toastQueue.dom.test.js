// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToasts } from './toasts.js';
import { createAmbient, ambientDetail, incidentDetail, SHORT_MAX } from './ambient.js';
import { pTick, pReset } from './pclock.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());

let listeners;
beforeEach(() => {
  pReset();
  vi.useFakeTimers();
  listeners = vi.spyOn(globalThis, 'addEventListener');
});
afterEach(() => {
  for (const args of listeners.mock.calls) removeEventListener(...args);
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const make = () => {
  const root = document.createElement('div');
  document.body.append(root);
  const toasts = createToasts(root);
  const texts = () => [...root.querySelectorAll('.toast .tt')].map((n) => n.textContent);
  return { toasts, texts };
};

describe('the toast queue', () => {
  it('shows game-started toasts at least 30 s apart', () => {
    const { toasts, texts } = make();
    toasts.push('Goal complete: Launch it', 'good');
    pTick(1);
    pTick(5000);
    toasts.push('Hired Priya', 'good');
    pTick(24000);
    expect(texts()).toEqual(['Goal complete: Launch it']);
    pTick(1100);
    expect(texts()).toEqual(['Goal complete: Launch it', 'Hired Priya']);
  });

  it('drops an info or good toast that has waited 30 s', () => {
    const { toasts, texts } = make();
    toasts.push('Goal complete: Launch it', 'good');
    toasts.push('Sold the desk', 'info');
    pTick(1);
    pTick(31000);
    expect(texts()).toEqual(['Goal complete: Launch it']);
    pTick(60000);
    expect(texts()).toEqual(['Goal complete: Launch it']);
  });

  it('answers a toast that follows the player\'s own tap at once', () => {
    const { toasts, texts } = make();
    toasts.push('Goal complete: Launch it', 'good');
    pTick(1);
    window.dispatchEvent(new Event('pointerdown'));
    toasts.push('Priya joined the team!', 'good');
    expect(texts()).toEqual(['Goal complete: Launch it', 'Priya joined the team!']);
  });

  it('ranks warnings first and never drops one when the queue overflows', () => {
    const { toasts, texts } = make();
    toasts.push('Goal complete: Launch it', 'good');
    pTick(1);
    pTick(5000);
    for (let i = 0; i < 6; i++) toasts.push(`Plain news ${i}`, 'info');
    toasts.push('Cash is getting low', 'warn');
    toasts.push('Cash is very low', 'warn', { subject: 'cash' });
    pTick(25100);
    expect(texts()).toEqual(['Goal complete: Launch it', 'Cash is getting low']);
    pTick(31000);
    expect(texts()).toContain('Cash is very low');
  });

  it('holds toasts back while a decision is open', () => {
    let open = true;
    const root = document.createElement('div');
    document.body.append(root);
    const toasts = createToasts(root, { canShow: () => !open });
    toasts.push('Goal complete: Launch it', 'good');
    toasts.push('Production is down', 'bad');
    pTick(1000);
    expect(root.querySelectorAll('.toast')).toHaveLength(0);
    open = false;
    pTick(1000);
    expect(root.querySelectorAll('.toast').length).toBeGreaterThan(0);
  });

  it('folds news about one subject into the toast waiting or just shown', () => {
    const { toasts, texts } = make();
    toasts.push('Priya joined the team!', 'good', { subject: 'p1' });
    pTick(1);
    pTick(5000);
    toasts.push('Sold the desk', 'info');
    toasts.push('Priya is now a Lead.', 'good', { subject: 'p1' });
    expect(texts()).toEqual(['Priya is now a Lead.']);
    toasts.push('Priya earned a trait.', 'good', { subject: 'p1' });
    expect(texts()).toEqual(['Priya earned a trait.']);
    pTick(25000);
    expect(texts()).toEqual(['Priya earned a trait.', 'Sold the desk']);
  });

  it('lets a severe toast and a player refusal through at once', () => {
    const { toasts, texts } = make();
    toasts.push('Goal complete: Launch it', 'good');
    pTick(1);
    toasts.push('Production is down', 'bad');
    toasts.push('Not enough cash to hire', 'warn', { player: true });
    expect(texts()).toEqual(['Production is down', 'Not enough cash to hire', 'Goal complete: Launch it']);
  });

  it('keeps a second warning waiting its turn', () => {
    const { toasts, texts } = make();
    toasts.push('Cash is getting low', 'warn');
    pTick(1);
    expect(texts()).toEqual(['Cash is getting low']);
    toasts.push('Cash is lower', 'warn');
    pTick(1000);
    expect(texts()).toEqual(['Cash is getting low']);
  });
});

describe('status news', () => {
  it('is turned into a short ambient event for the world', () => {
    const d = ambientDetail({ topic: 'back', subjectId: 'p1', tone: 'good', text: 'Priya is back from the vacation, full of ideas.', short: 'Back from a long vacation with big ideas' });
    expect(d).toMatchObject({ topic: 'back', subjectId: 'p1', subjectKind: 'staff', icon: 'vacation', tone: 'good' });
    expect(d.text.length).toBeLessThanOrEqual(SHORT_MAX);
    expect(ambientDetail({ text: 'No topic' })).toBeNull();
  });

  it('uses the toast short, else the topic words, never the full text', () => {
    expect(ambientDetail({ topic: 'mood', short: 'Sam is wiped' }).text).toBe('Sam is wiped');
    expect(ambientDetail({ topic: 'mood', text: 'Sam looks completely exhausted after the long launch week.' }).text).toBe('Running low');
    expect(ambientDetail({ topic: 'mood' }).text).toBe('Running low');
    expect(ambientDetail({ topic: 'replyall' })).toMatchObject({ subjectKind: 'company', icon: 'mail', tone: 'info', text: 'Reply-all storm' });
  });

  it('is claimed by the renderer, or left to a toast when nobody draws it', () => {
    const target = new EventTarget();
    const ambient = createAmbient({ target });
    const news = { topic: 'mood', subjectId: 'p2', tone: 'warn', text: 'Sam looks exhausted.' };
    expect(ambient.send(news)).toBe(false);
    const seen = [];
    target.addEventListener('hitl:ambient', (e) => { seen.push(e.detail); e.preventDefault(); });
    expect(ambient.send(news)).toBe(true);
    expect(seen).toHaveLength(1);
    // The same subject and topic within 15 s folds in without a second event.
    expect(ambient.send(news)).toBe(true);
    expect(seen).toHaveLength(1);
    pTick(15100);
    expect(ambient.send(news)).toBe(true);
    expect(seen).toHaveLength(2);
  });
});

describe('minor incidents', () => {
  it('become ambient cues below severity 3 and keep their toast from 3 up', () => {
    expect(incidentDetail({ type: 'incident', productId: 'pr1', severity: 2, caught: false }))
      .toEqual({ topic: 'incident', subjectId: 'pr1', subjectKind: 'product', text: 'SEV4', icon: 'warn', tone: 'bad' });
    expect(incidentDetail({ type: 'incident', productId: 'pr1', severity: 1, caught: false }).text).toBe('SEV5');
    expect(incidentDetail({ type: 'incident', productId: 'pr1', severity: 2, caught: true }))
      .toMatchObject({ text: 'Caught early', icon: 'shield', tone: 'good' });
    expect(incidentDetail({ type: 'incidentResolved', productId: 'pr1', severity: 2 }))
      .toMatchObject({ text: 'All clear', icon: 'check', tone: 'good' });
    expect(incidentDetail({ type: 'incident', productId: 'pr1', severity: 3 })).toBeNull();
    expect(incidentDetail({ type: 'incidentResolved', productId: 'pr1', severity: 4 })).toBeNull();
  });

  it('keeps the incident and its all-clear as two cues, and falls back to a toast when unclaimed', () => {
    const target = new EventTarget();
    const ambient = createAmbient({ target });
    const down = incidentDetail({ type: 'incident', productId: 'pr1', severity: 2 });
    const clear = incidentDetail({ type: 'incidentResolved', productId: 'pr1', severity: 2 });
    expect(ambient.sendDetail(down)).toBe(false);
    const seen = [];
    target.addEventListener('hitl:ambient', (e) => { seen.push(e.detail.text); e.preventDefault(); });
    expect(ambient.sendDetail(down)).toBe(true);
    expect(ambient.sendDetail(clear)).toBe(true);
    expect(seen).toEqual(['SEV4', 'All clear']);
  });
});