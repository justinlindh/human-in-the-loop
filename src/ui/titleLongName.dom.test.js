// @vitest-environment happy-dom
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { createTitle } from './title.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); });

const NAME = 'Single Pane of Glass Incorporated Holdings';

it('the Continue row for a long company name has no hover tooltip and keeps the full name for assistive tech', () => {
  const layer = document.createElement('div');
  document.body.append(layer);
  const controls = {
    listSaves: () => [{ id: 's1', companyName: NAME, logoColor: '#ffb020', week: 10, year: 1992, eraId: 'preinternet', savedAt: Date.now() }],
    loadCheck: () => ({ ok: true }), exportSave: () => 'x', deleteSave: () => ({ ok: true }), newGame() {}, maxSaves: 6,
  };
  createTitle({ layer, controls, sfx: () => {}, toast: () => {}, onStart: () => {}, openSettings: () => {} }).show();
  const slot = layer.querySelector('.tl-slot');
  expect(slot).toBeTruthy();
  expect(slot.dataset.tip).toBeUndefined();
  expect(slot.getAttribute('title')).toBeNull();
  expect(slot.getAttribute('aria-label')).toContain(NAME);
  [...layer.querySelectorAll('button')].find((b) => b.textContent === 'Save files').click();
  const exp = layer.querySelector('.tl-exp');
  expect(exp.dataset.tip).toBeUndefined();
  const del = layer.querySelector('.tl-del');
  expect(del.dataset.tip).toBeUndefined();
});
