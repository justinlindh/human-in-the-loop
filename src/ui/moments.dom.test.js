// @vitest-environment happy-dom
import { it, expect, vi, afterAll } from 'vitest';
import { createMomentCaptions } from './moments.js';
import { pTick, pReset } from './pclock.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());

it('updates the active Y2K caption by beat and keeps Skip operable', () => {
  const layer = document.createElement('div');
  document.body.append(layer);
  let spot = { key: 'y2k-1', kind: 'y2k_rollover' };
  const endSpotlight = vi.fn(() => { spot = null; });
  const captions = createMomentCaptions(layer, { getRenderer: () => ({ spotlight: () => spot, endSpotlight }) });
  captions.update();
  window.dispatchEvent(new CustomEvent('hitl:moment', { detail: { phase: 'beat', id: 'y2k-1', key: 'y2k_rollover', caption: '23:59:59 · 1…' } }));
  expect(captions.shown).toBe('23:59:59 · 1…');
  window.dispatchEvent(new CustomEvent('hitl:moment', { detail: { phase: 'beat', id: 'other', key: 'printer_jam', caption: 'Unrelated' } }));
  expect(captions.shown).toBe('23:59:59 · 1…');
  layer.querySelector('.mcap-skip').click();
  expect(endSpotlight).toHaveBeenCalledOnce();
  captions.update(); expect(captions.shown).toBeNull();
  layer.remove();
});

it('says while a result line has the caption, so a tip can wait', () => {
  pReset();
  const captions = createMomentCaptions(document.createElement('div'));
  captions.result('She found the button.');
  pTick(10000);
  expect(captions.resultUp).toBe(true);
  pTick(6000);
  expect(captions.resultUp).toBe(false);
});

it('skips a spotlight at top speed, but lets a filmed office move swoop', () => {
  const layer = document.createElement('div');
  let spot = { key: 'move-1', kind: 'office_move', holds: true };
  const endSpotlight = vi.fn(() => { spot = null; });
  const captions = createMomentCaptions(layer, { getRenderer: () => ({ spotlight: () => spot, endSpotlight }), getSpeed: () => 4 });
  captions.update();
  expect(endSpotlight).not.toHaveBeenCalled();
  spot = { key: 'jam-1', kind: 'printer_jam' };
  captions.update();
  expect(endSpotlight).toHaveBeenCalledOnce();
});

it("keeps the goodbye's line in its shot, with no Skip, and lets it play at top speed", () => {
  const layer = document.createElement('div');
  let spot = { key: 'goodbye-1', kind: 'goodbye', holds: true, caption: 'Raj leaves after nine years.' };
  const endSpotlight = vi.fn();
  const captions = createMomentCaptions(layer, { getRenderer: () => ({ spotlight: () => spot, endSpotlight }), getSpeed: () => 4 });
  captions.update();
  const el = layer.querySelector('.moment-cap');
  expect(endSpotlight).not.toHaveBeenCalled();
  expect(captions.shown).toBe('Raj leaves after nine years.');
  expect(el.classList.contains('in-shot')).toBe(true);
  expect(el.classList.contains('spot')).toBe(false);
  spot = null;
  captions.update();
  expect(captions.shown).toBeNull();
  // It fades where it was, with its words; the next caption takes its usual place.
  expect(el.classList.contains('in-shot')).toBe(true);
  expect(el.textContent).toContain('Raj leaves after nine years.');
  window.dispatchEvent(new CustomEvent('hitl:moment', { detail: { phase: 'start', id: 'm1', key: 'x', caption: 'The printer jams.' } }));
  expect(el.classList.contains('in-shot')).toBe(false);
});

it('shows nothing for a goodbye with no line', () => {
  const layer = document.createElement('div');
  const captions = createMomentCaptions(layer, { getRenderer: () => ({ spotlight: () => ({ key: 'goodbye-2', kind: 'goodbye', holds: true }) }) });
  captions.update();
  expect(captions.shown).toBeNull();
});
