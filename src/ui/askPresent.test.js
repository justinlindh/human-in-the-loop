import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bringAsk } from './askPresent.js';
import { B } from '../sim/balance.js';

const real = B.pacing;
beforeEach(() => { B.pacing = { askQueue: true }; });
afterEach(() => { B.pacing = real; });

const act = () => ({ openMail: vi.fn(), revealPrompt: vi.fn() });

it('a presented letter opens its card by the event\'s mailId, and an event without one does nothing', () => {
  const a = act();
  expect(bringAsk({ type: 'askPresented', kind: 'letter', mailId: 'm7' }, { mail: [{ id: 'm9' }] }, a)).toBe(true);
  expect(a.openMail).toHaveBeenCalledWith({ mailId: 'm7' });
  expect(bringAsk({ type: 'askPresented', kind: 'letter', mailId: null }, { mail: [{ id: 'm9' }] }, a)).toBe(false);
  expect(a.openMail).toHaveBeenCalledTimes(1);
  expect(a.revealPrompt).not.toHaveBeenCalled();
});

it('a presented prompt reveals it in Yak', () => {
  const a = act();
  expect(bringAsk({ type: 'askPresented', kind: 'prompt', promptId: 'p1' }, {}, a)).toBe(true);
  expect(a.revealPrompt).toHaveBeenCalledWith('p1');
  expect(a.openMail).not.toHaveBeenCalled();
});

it('a screen with its own box for small questions leaves Yak shut for those, and only those', () => {
  const a = { ...act(), smallBox: true };
  const s = { chatPrompts: [{ id: 'p1', size: 'small' }, { id: 'p2' }] };
  expect(bringAsk({ type: 'askPresented', kind: 'prompt', promptId: 'p1' }, s, a)).toBe(true);
  expect(a.revealPrompt).not.toHaveBeenCalled();
  bringAsk({ type: 'askPresented', kind: 'prompt', promptId: 'p2' }, s, a);
  expect(a.revealPrompt).toHaveBeenCalledWith('p2');
});

it('a decision, or the switch off, does nothing', () => {
  const a = act();
  expect(bringAsk({ type: 'askPresented', kind: 'decision' }, {}, a)).toBe(false);
  B.pacing = { askQueue: false };
  expect(bringAsk({ type: 'askPresented', kind: 'letter', mailId: 'm1' }, {}, a)).toBe(false);
  expect(bringAsk({ type: 'askPresented', kind: 'prompt', promptId: 'p1' }, {}, a)).toBe(false);
  expect(a.openMail).not.toHaveBeenCalled();
  expect(a.revealPrompt).not.toHaveBeenCalled();
});
