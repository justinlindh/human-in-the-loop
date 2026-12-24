import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkSteps } from '../../scripts/tools/drive.mjs';
import { MENUS, NEXT_MENUS, SURFACES } from '../../scripts/tools/ui-surfaces.mjs';

const source = (f) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');

describe('the surfaces both interfaces offer a driving tool', () => {
  // A renamed class or menu word in the game would otherwise leave a tool waiting on nothing.
  it('names classes and menu words the game still has', () => {
    const next = ['question.js', 'smallQuestion.js', 'index.js', 'tips.js', 'chatChrome.js'].map((f) => source(`src/ui/next/${f}`)).join('\n');
    const classes = new Set(Object.values(SURFACES).join(' ').match(/\.nx-[a-z-]+/gi).map((c) => c.slice(1)));
    for (const c of classes) expect(next, c).toContain(c);
    for (const word of Object.values(NEXT_MENUS)) expect(next).toContain(`name: '${word}'`);
  });

  it('takes a menu and an answer step, and refuses a choice that is not a number', () => {
    expect(() => checkSteps([{ menu: 'staff' }, { answer: 0 }])).not.toThrow();
    expect(() => checkSteps([{ answer: 'yes' }])).toThrow(/choice number/);
    expect(() => checkSteps([{ menu: '' }])).toThrow(/has none of/);
    expect(() => checkSteps([{ menu: 'nonsense' }])).toThrow(/unknown menu "nonsense"; one of build/);
  });

  it('lists the menus of the bar', () => {
    const ids = [...source('src/ui/menu.js').matchAll(/\{ id: '([a-z]+)', label:/g)].map((m) => m[1]);
    expect(MENUS).toEqual(ids);
  });
});
