// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { pressOutlet } from './press.js';
import { PRESS } from '../data/press.js';
import { periodCopy } from '../data/period-content.js';
import { EARLY_ORDER } from '../data/early-eras.js';

it('gives every review outlet a picture, in every era', () => {
  for (const id of [...EARLY_ORDER, 'classic', 'agents']) {
    for (const row of PRESS) {
      const { name } = periodCopy({ era: { id } }, 'press', row);
      expect(pressOutlet(name).querySelector('.ic'), name).not.toBeNull();
    }
  }
});

it('shows a name it does not know as words alone', () => {
  expect(pressOutlet('techpress').querySelector('.ic')).toBeNull();
});
