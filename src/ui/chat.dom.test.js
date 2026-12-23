// @vitest-environment happy-dom
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createChat } from './chat.js';

// The icon manifest is a network asset; the real icon code can use its built-in glyphs.
vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());

let listeners;
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  listeners = vi.spyOn(window, 'addEventListener');
});

afterEach(() => {
  for (const args of listeners.mock.calls) window.removeEventListener(...args);
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.replaceChildren();
});

it('switches the level between On and Off', () => {
  const root = document.createElement('div');
  document.body.append(root);
  createChat(root);
  const level = root.querySelector('.ylevel');
  expect(level.dataset.level).toBe('important');
  level.click();
  expect(level.dataset.level).toBe('off');
  level.click();
  expect(level.dataset.level).toBe('important');
});

it('counts a priority reply in the collapsed Yak badge and clears it when opened', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const chat = createChat(root);
  const head = root.querySelector('.chat-head');
  head.click();
  expect(chat.el.classList.contains('collapsed')).toBe(true);
  const badge = head.querySelector('.count');
  const channelBadge = root.querySelector('.ctab.on .cbadge');
  const message = { type: 'chat', channel: 'general', from: 'Sam', text: 'Lunch?' };
  chat.add({ ...message, id: 'post' }, 1);
  chat.add({ ...message, id: 'ordinary-reply', replyTo: 'post', text: 'Soon.' }, 1);
  expect(badge.textContent).toBe('');
  expect(badge.classList.contains('show')).toBe(false);
  expect(channelBadge.textContent).toBe('');

  chat.add({ ...message, id: 'priority-reply', replyTo: 'post', priority: true, text: 'On my way.' }, 1);
  expect(root.querySelector('.msg.reply[data-id="priority-reply"] .mtext')?.textContent).toBe('On my way.');
  expect(badge.textContent).toBe('1');
  expect(badge.classList.contains('show')).toBe(true);
  expect(channelBadge.textContent).toBe('1');
  expect(channelBadge.classList.contains('show')).toBe(true);

  head.click();
  expect(chat.el.classList.contains('collapsed')).toBe(false);
  expect(badge.textContent).toBe('');
  expect(badge.classList.contains('show')).toBe(false);
  expect(channelBadge.textContent).toBe('');
  head.click();
  expect(badge.classList.contains('show')).toBe(false);
});

it('leaves the collapsed badge alone for flavour and counts an incident', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const chat = createChat(root);
  const head = root.querySelector('.chat-head');
  head.click();
  expect(chat.el.classList.contains('collapsed')).toBe(true);
  chat.add({ type: 'chat', channel: 'general', from: 'Sam', text: 'Lunch?', id: 'a' }, 1);
  expect(head.querySelector('.count').textContent).toBe('');
  chat.add({ type: 'chat', channel: 'incidents', from: '@oncall', text: 'Paged.', id: 'b' }, 1);
  expect(head.querySelector('.count').textContent).toBe('1');
});

it('comes back from a card where the player was reading, or at the newest if they were there', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const chat = createChat(root);
  if (chat.el.classList.contains('collapsed')) root.querySelector('.chat-head').click();
  const body = root.querySelector('.chat-body');
  Object.defineProperty(body, 'scrollHeight', { value: 600 });
  Object.defineProperty(body, 'clientHeight', { value: 100 });
  body.scrollTop = 120;
  chat.hold(true); chat.hold(false);
  expect(body.scrollTop).toBe(120);
  body.scrollTop = 500;
  chat.hold(true); body.scrollTop = 0; chat.hold(false);
  expect(body.scrollTop).toBe(600);
});
