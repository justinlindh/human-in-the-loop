// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardPresses } from './pressGuard.js';

let off;
afterEach(() => { off?.(); document.body.replaceChildren(); });

function screen() {
  const office = document.createElement('canvas');
  const root = document.createElement('div');
  document.body.append(office, root);
  off = guardPresses(root);
  return { office, root };
}

// A card as it opens: one choice that answers when clicked.
function openCard(root) {
  const choose = vi.fn();
  const b = document.createElement('button');
  b.append(document.createElement('span'));
  b.addEventListener('click', choose);
  root.replaceChildren(b);
  return { b, choose };
}

const press = (el) => el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
// What a touch browser sends to whatever is under the finger as it lifts.
const lift = (el) => ['mousedown', 'mouseup', 'click'].map((type) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 })));

describe('a press and a card that opens under it', () => {
  it('takes nothing from a press that began before the card, and gives it no focus', () => {
    const { office, root } = screen();
    press(office);
    const card = openCard(root);
    const [focusing] = lift(card.b.firstChild);
    expect(focusing).toBe(false);
    expect(card.choose).not.toHaveBeenCalled();
  });

  it('takes nothing from a press that began on the card before this one', () => {
    const { root } = screen();
    const first = openCard(root);
    press(first.b);
    const next = openCard(root);
    lift(next.b);
    expect(next.choose).not.toHaveBeenCalled();
  });

  it('counts a press that began on the choice, even with its content redrawn since', () => {
    const { root } = screen();
    const card = openCard(root);
    press(card.b.firstChild);
    card.b.replaceChildren(document.createElement('span'));
    lift(card.b.firstChild);
    expect(card.choose).toHaveBeenCalledTimes(1);
  });

  it('counts a key or a call from code whatever was pressed last', () => {
    const { office, root } = screen();
    press(office);
    const card = openCard(root);
    card.b.click();
    expect(card.choose).toHaveBeenCalledTimes(1);
  });
});
