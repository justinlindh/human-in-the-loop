// @vitest-environment happy-dom
import { beforeEach, expect, it } from 'vitest';
import { createNewMarks, openedMarks } from './newMarks.js';
import { menuFor } from './next/model.js';

it('takes off every mark under the menu key that was opened', () => {
  const fresh = new Set(['marketing', 'ops', 'reports']);
  expect(openedMarks(fresh, 'build', menuFor)).toEqual(['marketing', 'ops']);
  expect(openedMarks(fresh, null, menuFor)).toEqual([]);
  expect(openedMarks(fresh, 'ops')).toEqual(['ops']);
});

const company = { flags: { saveSlot: 1 }, seed: 3, companyName: 'Acme' };
beforeEach(() => localStorage.clear());

it('keeps a mark across a reload until its menu is opened', () => {
  const marks = createNewMarks();
  marks.load(company);
  marks.add('marketing');
  marks.add('reports');
  expect(createNewMarks().load(company)).toEqual(['marketing', 'reports']);
  marks.opened('marketing');
  expect(createNewMarks().load(company)).toEqual(['reports']);
  expect(createNewMarks().load({ ...company, companyName: 'Other' })).toEqual([]);
});

it('keeps a mark made before the company had a save slot', () => {
  const marks = createNewMarks();
  marks.load({ flags: {} });
  marks.add('ops');
  marks.sync(company);
  expect(createNewMarks().load(company)).toEqual(['ops']);
});

it('gives back what a mark was about, once, after a reload too', () => {
  const marks = createNewMarks();
  marks.load(company);
  marks.add('marketing', 'New: Marketing.');
  const later = createNewMarks();
  later.load(company);
  expect(later.opened('marketing')).toEqual(['New: Marketing.']);
  expect(later.opened('marketing')).toEqual([]);
});
