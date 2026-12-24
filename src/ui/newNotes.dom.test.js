// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { newNotes } from './newNotes.js';

afterEach(() => document.body.replaceChildren());

const shown = (notes, opts) => {
  document.body.append(...newNotes(notes, opts));
  return () => [...document.body.children].map((el) => el.textContent);
};

describe("a menu's what's-new notes", () => {
  it('are all shown on a desktop', () => {
    expect(shown(['Squads are open', 'Ten years'])()).toEqual(['Squads are open', 'Ten years']);
  });

  it('fold into one line on a phone and open on a press', () => {
    const text = shown(['Squads are open', 'Ten years'], { phone: true });
    expect(text()).toEqual(['2 new things in here']);
    document.body.querySelector('button').click();
    expect(text()).toEqual(['Squads are open', 'Ten years']);
  });

  it('count one as one, and add nothing when there are none', () => {
    expect(shown(['Ten years'], { phone: true })()).toEqual(['1 new thing in here']);
    expect(newNotes([], { phone: true })).toEqual([]);
  });
});
