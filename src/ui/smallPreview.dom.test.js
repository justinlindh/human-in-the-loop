// @vitest-environment happy-dom
import { it, expect } from 'vitest';
import { createSmallPreview } from './smallPreview.js';

const state = (prompts) => ({ week: 1, chatPrompts: prompts, chatLog: [{ id: 'm1', text: 'Tabs or spaces?: It has started again.' }] });
const prompt = (id) => ({ id, size: 'small', chatId: 'm1', expiresWeek: 3, resolved: null, options: [] });

it('says what is asked and how long is left, and opens at that question', () => {
  const opened = [];
  const view = createSmallPreview({ onOpen: (id) => opened.push(id), secondsLeft: () => 42 });
  expect(view.update(state([prompt('cp1'), prompt('cp2')]))).toBe(true);
  expect(view.el.textContent).toContain('It has started again. (1 more waiting)');
  expect(view.el.textContent).toContain('42s of play left');
  view.el.click();
  expect(opened).toEqual(['cp1']);
});

it('is gone once nothing small waits, or with no place for it', () => {
  const view = createSmallPreview({ onOpen: () => {} });
  view.update(state([prompt('cp1')]));
  expect(view.update(state([{ ...prompt('cp1'), resolved: { choice: 0 } }]))).toBe(false);
  expect(view.el.hidden).toBe(true);
  expect(view.update(null)).toBe(false);
});
