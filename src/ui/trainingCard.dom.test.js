// @vitest-environment happy-dom
import { it, expect, vi } from 'vitest';
import { createTrainingCard, headNote, meansLines, otherLine, offerLines } from './trainingCard.js';
import { createGrowth } from './growth.js';

const landed = {
  type: 'trainingLanded', staffId: 's1', program: 'course', first: true,
  stats: [{ key: 'knowledge', from: 30, to: 41 }, { key: 'features', from: 50, to: 50 }, { key: 'polish', from: 62, to: 70 }],
  level: { from: 4, to: 5 }, promoted: null, salary: { from: 1800, to: 2100 }, legend: false,
  breakthrough: null, idea: null,
};

const send = (detail) => window.dispatchEvent(new CustomEvent('hitl:trainingCard', { detail }));

it('shows old values, then each stat as its beat comes, and closes on the beat', () => {
  vi.useFakeTimers();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const layer = document.createElement('div');
  const card = createTrainingCard(layer, { getState: () => ({ staff: [{ id: 's1', name: 'Priya Rao' }] }) });
  send({ phase: 'open', size: 'full', landed, others: [], more: 0 });
  expect(layer.textContent).toContain('Priya Rao');
  expect([...layer.querySelectorAll('.trc-now')].map((e) => e.textContent)).toEqual(['30', '50', '62']);
  expect(layer.querySelectorAll('.trc-row.trc-lit')).toHaveLength(0);
  expect([...layer.querySelectorAll('.trc-row')].map((r) => r.classList.contains('trc-flat'))).toEqual([false, true, false]);
  expect([...layer.querySelectorAll('.trc-up')].map((e) => e.textContent)).toEqual(['+11', '', '+8']);

  send({ phase: 'stat', i: 0 });
  expect(layer.querySelectorAll('.trc-row.trc-lit')).toHaveLength(1);
  expect(layer.querySelector('.trc-now').textContent).toBe('41');

  send({ phase: 'skip' });
  expect([...layer.querySelectorAll('.trc-now')].map((e) => e.textContent)).toEqual(['41', '50', '70']);
  expect(layer.querySelector('.trc-means').classList.contains('trc-lit')).toBe(true);
  vi.advanceTimersByTime(1800);
  expect(card.open).toBe(false);
  expect(layer.children).toHaveLength(0);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('says what the training meant, and what others brought back', () => {
  expect(meansLines(landed, 'Priya Rao')).toEqual(['Level 4 \u203a 5', expect.stringContaining('Pay ')]);
  expect(meansLines({ ...landed, level: { from: 4, to: 4 }, salary: { from: 1, to: 1 } }, 'Priya Rao')).toEqual(['Priya knows their way around this place better.']);
  expect(otherLine(landed, 'Sam')).toBe('Sam: Know-how +11, Craft +8');
});

it('never says someone is back from a workshop they did at their desk', () => {
  const quiet = { program: 'workshop', first: false, stats: [], level: null, salary: null, promoted: null, legend: false };
  expect(headNote(quiet)).toBe('Finished the workshop');
  expect(meansLines(quiet, 'Priya Rao')).toEqual(['Priya finished. Not much stuck this time.']);
  expect(headNote({ ...quiet, program: 'course' })).toBe('Back from the course');
});

it('shows the range a program can give before paying', () => {
  const offer = { xp: 66, skills: [{ skill: 'polish', min: 0, max: 6 }, { skill: null, min: 0, max: 6 }], knowledge: { min: 0, max: 0 }, meaning: { min: 8, max: 8 }, brand: 0.5 };
  expect(offerLines(offer)).toEqual(['+66 XP', 'Craft +0 to +6', 'one other skill +0 to +6', 'meaning +8', 'a little brand']);
});

it('leaves the card alone from one frame to the next when no side of the person has room', () => {
  vi.useFakeTimers();
  const frames = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => frames.push(fn));
  const layer = document.createElement('div');
  // A person who fills the window leaves no room beside them, above or below.
  const whole = () => ({ left: 0, top: 0, width: window.innerWidth, height: window.innerHeight });
  createTrainingCard(layer, { getState: () => ({ staff: [{ id: 's1', name: 'Priya Rao' }] }), getRenderer: () => ({ screenRectOf: whole }) });
  send({ phase: 'open', size: 'medium', landed, others: [], more: 0 });
  const el = layer.querySelector('.trc');
  expect(el.classList.contains('trc-placed')).toBe(false);
  const seen = new MutationObserver(() => {});
  seen.observe(el, { attributes: true, attributeFilter: ['class'] });
  for (let i = 0; i < 3; i++) frames.shift()();
  expect(seen.takeRecords()).toEqual([]);
  send({ phase: 'close' });
  vi.runAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('lists the know-how a landing brought when no card tells it', () => {
  const [told] = createGrowth().add([landed, { type: 'skillTrained', staffId: 's1', skill: 'polish', gain: 8 }], 9);
  expect(told.trained).toEqual(['Know-how +11', 'Craft +8']);
});

it('raises nothing else for someone whose training landed', () => {
  const growth = createGrowth();
  const out = growth.add([landed, { type: 'levelUp', staffId: 's1', level: 5 }, { type: 'skillTrained', staffId: 's1', skill: 'polish', gain: 8 }], 9, new Set(['s1']));
  expect(out).toEqual([]);
  expect(growth.hasUnseen('s1')).toBe(false);
  expect(growth.timeline('s1')[0].text).toBe('Back from a course: Know-how +11, Craft +8');
});
