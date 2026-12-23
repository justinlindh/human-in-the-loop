// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createChat, ANSWER_READ_MS } from './chat.js';
import { createGame } from '../sim/state.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.spyOn(window, 'matchMedia').mockImplementation((q) => ({ media: q, matches: true, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); });

const ask = (id) => ({ id, size: 'small', chatId: 'm1', channel: 'general', week: 1, expiresWeek: 3, resolved: null, options: [{ label: 'Tabs' }, { label: 'Spaces' }] });

function opened(prompts) {
  const s = createGame({ seed: 11 });
  s.chatPrompts = prompts;
  const root = document.createElement('div');
  document.body.append(root);
  const chat = createChat(root, { getState: () => s });
  chat.revealPrompt(prompts[0].id);
  chat.update(s);
  expect(chat.maximized).toBe(true);
  const answer = () => {
    chat.el.querySelector('.yp-opt')?.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    s.chatPrompts = s.chatPrompts.map((p) => (p.id === prompts[0].id ? { ...p, resolved: { choice: 0 } } : p));
    chat.update(s);
  };
  const later = () => { vi.advanceTimersByTime(ANSWER_READ_MS + 50); chat.update(s); };
  return { s, chat, answer, later };
}

it('closes a moment after the one answer it was opened for', () => {
  const { chat, answer, later } = opened([ask('cp1')]);
  answer();
  expect(chat.maximized).toBe(true);
  later();
  expect(chat.maximized).toBe(false);
});

it('stays for a player who does anything else in it', () => {
  for (const type of ['pointerdown', 'wheel', 'keydown']) {
    const { chat, answer, later } = opened([ask('cp1')]);
    answer();
    chat.el.querySelector('.yak, .mlist, div').dispatchEvent(new Event(type, { bubbles: true }));
    later();
    expect(chat.maximized).toBe(true);
    chat.setMax(false);
    document.body.replaceChildren();
  }
});

it('stays while another question waits', () => {
  const { chat, answer, later } = opened([ask('cp1'), ask('cp2')]);
  answer();
  later();
  expect(chat.maximized).toBe(true);
});

it('stays when the player already had it open', () => {
  const s = createGame({ seed: 11 });
  s.chatPrompts = [ask('cp1')];
  const root = document.createElement('div');
  document.body.append(root);
  const chat = createChat(root, { getState: () => s });
  chat.setMax(true);
  chat.revealPrompt('cp1');
  chat.update(s);
  s.chatPrompts = [{ ...ask('cp1'), resolved: { choice: 0 } }];
  chat.update(s);
  vi.advanceTimersByTime(ANSWER_READ_MS + 50);
  expect(chat.maximized).toBe(true);
});
