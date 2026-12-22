// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/index.js';
import { createQuestion } from './question.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => document.body.replaceChildren());

describe('the question card', () => {
  it('writes no "null" when no choice moves a figure and nobody is asking', () => {
    const s = createGame({ seed: 11 });
    s.staff = [];
    const card = createQuestion({ root: document.body, choose: () => {}, onPreview: () => {} });
    card.update(s, { eventId: 'none', title: 'A rival appears', text: 'Someone else makes this now.', choices: [{ label: 'Watch them' }, { label: 'Ignore them' }] });
    expect(document.querySelector('.nx-have')).toBe(null);
    expect(document.querySelector('.nx-asker')).toBe(null);
    expect(document.querySelectorAll('.nx-choice')).toHaveLength(2);
    expect(document.body.textContent).not.toContain('null');
  });
});
