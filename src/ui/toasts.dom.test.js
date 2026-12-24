// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createToasts } from './toasts.js';
import { pTick, pReset } from './pclock.js';

// The icon manifest is a network asset; the real icon code can use its built-in glyphs.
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

it('keeps a player refusal on top of a severe toast until its dock priority window ends', () => {
  const root = document.createElement('div');
  const dock = document.createElement('div');
  document.body.append(root);
  root.append(dock);
  const toasts = createToasts(root);
  toasts.setDock(dock);

  const refusal = 'Not enough cash to hire';
  const incident = 'Production is down';
  toasts.push(refusal, 'warn', { player: true });
  expect(dock.querySelector('.dtoast.warn .tt')?.textContent).toBe(refusal);

  pTick(2000);
  toasts.push(incident, 'bad');
  expect(dock.querySelector('.tt')?.textContent).toBe(refusal);
  expect(dock.querySelector('.more')?.textContent).toBe('+1');

  // A week refresh re-evaluates the dock while both toasts are still alive.
  pTick(1999);
  toasts.setWeek(1);
  expect(dock.querySelector('.tt')?.textContent).toBe(refusal);

  pTick(1);
  toasts.setWeek(2);
  expect(dock.querySelector('.dtoast.bad .tt')?.textContent).toBe(incident);
  expect(dock.querySelector('.more')?.textContent).toBe('+1');

  pTick(7000);
  expect(dock.querySelector('.dtoast')).toBeNull();
  expect(dock.querySelector('.dockidle')).not.toBeNull();
});

it('shows the queued toast after presentation time, not after the wall clock stalls', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const toasts = createToasts(root);
  toasts.setWeek(1);
  toasts.push('First note', 'info');
  const shown = () => [...root.querySelectorAll('.toast .tt')].map((n) => n.textContent);
  vi.advanceTimersByTime(0);
  pTick(16);
  toasts.push('Second note', 'info');
  expect(shown()).toEqual(['First note']);

  // A CPU stall moves the wall clock and no frames.
  vi.advanceTimersByTime(40000);
  expect(shown()).toEqual(['First note']);

  pTick(29900);
  expect(shown()).toEqual(['First note']);
  pTick(100);
  expect(shown()).toEqual(['First note', 'Second note']);
});

// How push() marks news raised just after the player's own tap: it skips the queue, so several can stack.
it("a phone's notice takes the new words of news about the same subject", () => {
  vi.spyOn(globalThis, 'matchMedia').mockReturnValue({ matches: true, addEventListener: () => {} });
  const root = document.createElement('div');
  document.body.append(root);
  const toasts = createToasts(root);
  toasts.push('Ana joined the team', 'bad', { subject: 'join' });
  toasts.push('Ana and Bo joined the team', 'bad', { subject: 'join' });
  expect(stackTexts(toasts)).toEqual(['Ana and Bo joined the team']);
});

const followsTap = { player: true, timed: true };
const stackTexts =(toasts) => [...toasts.el.querySelectorAll('.toast:not(.out) .tt')].map((n) => n.textContent);

it('a warning that arrives last in a burst sits at the top of the stack', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const toasts = createToasts(root);
  toasts.push('Moved to the Office Floor', 'good', followsTap);
  toasts.push('Desks unlocked', 'info', followsTap);
  expect(stackTexts(toasts)).toEqual(['Moved to the Office Floor', 'Desks unlocked']);
  toasts.push('The office chose a favourite chair', 'warn');
  pTick(1);
  toasts.push('Production is down', 'bad');
  expect(stackTexts(toasts)).toEqual(['The office chose a favourite chair', 'Production is down', 'Moved to the Office Floor', 'Desks unlocked']);
});

it('a full stack drops its oldest minor toast, not a warning', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const toasts = createToasts(root);
  toasts.push('Cash is low', 'warn');
  pTick(1);
  for (let i = 1; i <= 5; i++) { toasts.push(`News ${i}`, 'info', followsTap); pTick(800); }
  const texts = stackTexts(toasts);
  expect(texts[0]).toBe('Cash is low');
  expect(texts).not.toContain('News 1');
  expect(texts).toHaveLength(5);
});
