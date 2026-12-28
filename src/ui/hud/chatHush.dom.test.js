// @vitest-environment happy-dom
import { afterEach, expect, it } from 'vitest';
import { createGame } from '../../sim/state.js';
import { mountScreen } from './screen.testkit.js';

afterEach(() => { document.body.replaceChildren(); });

const parts = (layer) => ({
  yak: layer.querySelector('.hud-yak'),
  key: layer.querySelector('.hud-yakkey'),
  hush: layer.querySelector('.hud-hush'),
  reply: layer.querySelector('.hud-yakhead button'),
});

it('has the chat box in week 1 of a Classic company before any message, with nothing to reply to', () => {
  const s = createGame({ seed: 3 });
  s.chatLog = [];
  const { yak, key, hush, reply } = parts(mountScreen(s).layer);
  expect(yak.classList.contains('hud-notyet')).toBe(false);
  expect(key.hidden).toBe(false);
  expect(hush.hidden).toBe(false);
  expect(reply.hidden).toBe(true);
});

it('drops the quiet line and offers Reply once something is said', () => {
  const s = createGame({ seed: 3 });
  s.chatLog = [];
  const view = mountScreen(s);
  s.chatLog.push({ id: 'm1', week: 1, channel: 'general', from: 'Jules', text: 'Morning.' });
  view.update();
  const { hush, reply } = parts(view.layer);
  expect(hush.hidden).toBe(true);
  expect(reply.hidden).toBe(false);
});
