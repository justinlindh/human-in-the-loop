// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { openStaffUp, staffUpPool } from './bulkAssign.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); });

// Opens Staff up with an idle pool of the given [role, seniority] pairs.
function open(people) {
  const s = createGame({ seed: 11 });
  const model = s.staff[0];
  s.staff = people.map(([role, seniority], i) => ({ ...model, id: `p${i}`, role, seniority, mood: 'content', assignment: { type: 'idle', targetId: null } }));
  s.projects = [{ id: 'j1', kind: 'update', productId: s.products[0]?.id ?? null, name: 'Update', team: [] }];
  expect(staffUpPool(s)).toHaveLength(people.length);
  let body = null;
  openStaffUp({ getState: () => s, act: vi.fn(), toast: vi.fn(), sfx: vi.fn(), openModal: (m) => { body = m.body; document.body.append(body); return () => {}; } }, 'j1');
  return body;
}
const labels = (body) => [...body.querySelectorAll('.sulabel')].map((x) => x.textContent);
const strayText = (body) => [...body.querySelector('.sufilters').childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent);

describe('Staff up filters', () => {
  it('leaves out the role and seniority rows when the pool has one of each, with no stray text', () => {
    const body = open([['engineer', 'mid'], ['engineer', 'mid']]);
    expect(labels(body)).toEqual(['From']);
    expect(strayText(body)).toEqual([]);
  });

  it('shows a row for each filter the pool has a choice in', () => {
    const body = open([['engineer', 'mid'], ['designer', 'senior']]);
    expect(labels(body)).toEqual(['From', 'Role', 'Seniority']);
    expect(strayText(body)).toEqual([]);
  });
});
