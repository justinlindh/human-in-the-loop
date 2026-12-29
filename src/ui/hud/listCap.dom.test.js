// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { listCap, giveWay, SHED, BARE } from './listCap.js';

// A list at the top of the page whose header ends 50 px down and whose first answers end 140 px down.
function list(folded) {
  const needs = document.createElement('div');
  needs.innerHTML = `<button class="hud-needhead"></button>${folded ? '' : '<div class="hud-acts"></div>'}`;
  needs.classList.toggle('hud-folded', folded);
  const at = (el, box) => { if (el) el.getBoundingClientRect = () => box; };
  at(needs, { top: 0 });
  at(needs.querySelector('.hud-needhead'), { bottom: 50 });
  at(needs.querySelector('.hud-acts'), { bottom: 140 });
  return needs;
}

it('leaves the turn buttons a row only when the first answers still fit', () => {
  expect(listCap(list(false), 200, true)).toBe('144px');
  expect(listCap(list(false), 180, true)).toBe('180px');
});

it('never shrinks a folded list into its header', () => {
  expect(listCap(list(true), 68, true)).toBe('68px');
  expect(listCap(list(true), 110, true)).toBe('54px');
});

it('gives a wider window all the room', () => {
  expect(listCap(list(false), 200, false)).toBe('200px');
});

// A chat box standing on a 700 px floor: a 50 px head over it that rises 70 px above, and 100 px a line.
function chat(count) {
  const yak = document.createElement('div');
  yak.innerHTML = `<div class="hud-mascot"></div><div class="hud-lines">${'<div></div>'.repeat(count)}</div>`;
  const lines = yak.querySelector('.hud-lines');
  const tall = () => 50 + 100 * [...lines.children].filter((el) => !el.classList.contains(SHED)).length;
  Object.defineProperty(yak, 'offsetTop', { get: () => 700 - tall() });
  Object.defineProperty(yak.firstChild, 'offsetTop', { get: () => -70 });
  return { yak, lines };
}
const rows = (tall) => Object.defineProperties(document.createElement('div'), {
  scrollHeight: { value: tall }, offsetHeight: { value: 0 }, clientHeight: { value: 0 }, offsetTop: { value: 100 },
});
const gone = (lines) => [...lines.children].map((el) => el.classList.contains(SHED));

it('gives up the chat box oldest lines first, only as far as the list needs', () => {
  const { yak, lines } = chat(3);
  expect(giveWay(rows(280), yak, { lines, keep: 1 })).toBe('372px');
  expect(gone(lines)).toEqual([true, true, false]);
  expect(yak.classList.contains(BARE)).toBe(false);
  // A shorter list gives them all back.
  expect(giveWay(rows(100), yak, { lines, keep: 1 })).toBe('172px');
  expect(gone(lines)).toEqual([false, false, false]);
});

it('takes the head off the box when the lines are not enough, and the sheet with the last line', () => {
  const { yak, lines } = chat(2);
  expect(giveWay(rows(500), yak, { lines, keep: 1 })).toBe('442px');
  expect(yak.classList.contains(BARE)).toBe(true);
  giveWay(rows(500), yak, { lines, keep: 0 });
  expect(lines.classList.contains(SHED)).toBe(true);
});
