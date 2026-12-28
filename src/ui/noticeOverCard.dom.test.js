// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUI } from './index.js';
import { pReset, pTick } from './pclock.js';
import { BUILD_VERSION } from './title.js';
import { createGame } from '../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); pReset(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); document.body.replaceChildren(); });

function start() {
  const s = createGame({ seed: 11 });
  const root = document.createElement('div');
  document.body.append(root);
  const ui = createUI({ root, getState: () => s, dispatch: () => ({ ok: true }), controls: {} });
  // The page's clock runs too: a press at time zero reads as the tail of a building gesture.
  const run = () => { for (let i = 0; i < 2; i++) { ui.update(s); pTick(100); vi.advanceTimersByTime(100); } };
  run();
  ui.handleEvents([{ type: 'goal', goalId: 'first_launch' }], s);
  run();
  // The news line's own "Show me" button.
  const notice = () => [...root.querySelectorAll('button.hud-show')].find((b) => b.parentElement.textContent.includes('Goal complete'));
  const headings = () => [...root.querySelectorAll('.modal h2, .panel h2')].map((n) => n.textContent);
  const goals = () => headings().some((t) => /Goals|Company/.test(t) && t !== 'Company numbers');
  return { s, ui, root, run, notice, headings, goals };
}

it('puts an open card away when the "Goal complete" notice leads elsewhere', () => {
  const { root, run, notice, headings, goals } = start();
  root.querySelector('.hud-numbers').click();
  run();
  expect(headings()).toEqual(['Company numbers']);
  notice().click();
  run();
  expect(goals()).toBe(true);
  expect(headings()).not.toContain('Company numbers');
});

it('opens the page after a question card is answered, not behind it', () => {
  const { s, run, notice, goals } = start();
  // The one question that takes the middle of the screen; the others stand beside the page.
  s.pendingDecision = { id: 'd1', kind: 'event', eventId: 'ai_interview_watch', title: 'The interview', text: 'Watch?', choices: [{ label: 'Yes' }] };
  run();
  notice().click();
  run();
  expect(goals()).toBe(false);
  s.pendingDecision = null;
  run();
  expect(goals()).toBe(true);
});

// A real pointer press lands on the card's backdrop, with the notice's button under it.
const pressUnder = (backdrop, button) => {
  document.elementsFromPoint = () => [backdrop, button];
  backdrop.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  backdrop.click();
  delete document.elementsFromPoint;
};

it('leads elsewhere from a press on the backdrop of "Company numbers"', () => {
  const { root, run, notice, headings, goals } = start();
  root.querySelector('.hud-numbers').click();
  run();
  pressUnder(root.querySelector('.modal-back'), notice());
  run();
  expect(goals()).toBe(true);
  expect(headings()).not.toContain('Company numbers');
});

it.each([
  ['Settings', (ui) => ui.openSettings(), '.settings'],
  ["What's new", (ui, root) => root.querySelector('.wn-open').click(), '.wn-back'],
])('closes %s on the way to the page', async (name, open, selector) => {
  vi.mocked(fetch).mockImplementation(async () => ({ ok: true, json: async () => ({ version: BUILD_VERSION, id: 'x', items:[{ title: 'T', line: 'L', image: 'a.png' }] }) }));
  const { ui, root, run, notice, goals } = start();
  await vi.advanceTimersByTimeAsync(100);
  ui.openSettings();
  if (name !== 'Settings') open(ui, root);
  const card = root.querySelector(selector) ?? root.querySelector('.modal.settings');
  const back = card.closest('.modal-back') ?? card;
  expect(back.isConnected && back.style.display !== 'none').toBe(true);
  pressUnder(back, notice());
  run();
  expect(goals()).toBe(true);
  expect(back.isConnected && back.style.display !== 'none').toBe(false);
});

it('keeps an era card up on a press on "Show me", and opens the page after it', () => {
  const { s, ui, root, run, notice, goals } = start();
  ui.handleEvents([{ type: 'era', eraId: 'agents' }], s);
  run();
  const back = root.querySelector('.announce-back');
  expect(back).not.toBeNull();
  expect(root.querySelector('.hitl').classList.contains('announcing')).toBe(true);
  pressUnder(back, notice());
  run();
  expect(back.isConnected).toBe(true);
  expect(goals()).toBe(false);
  expect(root.querySelector('.hud-news .hud-show').textContent).toBe('Opens next');
  back.querySelector('button.btn.go').click();
  run();
  expect(goals()).toBe(true);
});

it('leads elsewhere from a press on the backdrop of a launch card', () => {
  const { s, ui, root, run, notice, goals } = start();
  s.products = [{ id: 1, name: 'Alpha', version: 1, score: 7, reviews: [{ outlet: 'techpress', score: 7, quote: 'Fine.' }], killed: false }];
  ui.handleEvents([{ type: 'launch', productId: 1 }], s);
  // A launch whose film has played shows at once.
  dispatchEvent(new CustomEvent('hitl:launchScene', { detail: { active: false, productId: 1 } }));
  run();
  const card = root.querySelector('.modal.launch');
  expect(card).not.toBeNull();
  pressUnder(card.closest('.modal-back'), notice());
  run();
  expect(root.querySelector('.modal.launch')).toBeNull();
  expect(goals()).toBe(true);
});

it('keeps a letter that waits for an answer, and opens the page after it', () => {
  const { s, ui, root, run, notice, goals } = start();
  s.mail = [{ id: 'L1', kind: 'investor_offer', week: s.week, from: { name: 'Priya Rao' }, category: 'investor', subject: 'A term sheet', body: 'Say the word.', read: null,
    options: [{ label: 'Take the meeting' }, { label: 'Decline' }], expiresWeek: s.week + 8, resolved: null, archived: false }];
  ui.handleEvents([{ type: 'askPresented', kind: 'letter', mailId: 'L1' }], s);
  run();
  notice().click();
  run();
  expect(root.querySelector('.letterdecision')).not.toBeNull();
  expect(goals()).toBe(false);
  [...root.querySelectorAll('.letterdecision button')].find((b) => b.textContent.includes('Take the meeting')).click();
  run();
  expect(root.querySelector('.letterdecision')).toBeNull();
  expect(goals()).toBe(true);
});

it('gives a press on the backdrop to the "Show me" button under it, which says the page is next', () => {
  const { s, ui, root, run, notice, goals } = start();
  s.mail = [{ id: 'L1', kind: 'investor_offer', week: s.week, from: { name: 'Priya Rao' }, category: 'investor', subject: 'A term sheet', body: 'Say the word.', read: null,
    options: [{ label: 'Take the meeting' }, { label: 'Decline' }], expiresWeek: s.week + 8, resolved: null, archived: false }];
  ui.handleEvents([{ type: 'askPresented', kind: 'letter', mailId: 'L1' }], s);
  run();
  const backdrop = root.querySelector('.letterdecision').closest('.modal-back');
  document.elementsFromPoint = () => [backdrop, notice()];
  backdrop.click();
  run();
  delete document.elementsFromPoint;
  expect(root.querySelector('.letterdecision')).not.toBeNull();
  expect(root.querySelector('.hud-news .hud-show').textContent).toBe('Opens next');
  [...root.querySelectorAll('.letterdecision button')].find((b) => b.textContent.includes('Take the meeting')).click();
  run();
  expect(goals()).toBe(true);
  expect(root.querySelector('.hud-news .hud-show').textContent).toBe('Show me');
});
