// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { openStartWork, maintenanceNote } from './panels/startWork.js';
import { suggestCrew, shortWithout, SHORT } from './crew.js';
import { startPreview } from './panels/startPreview.js';
import { RESEARCH } from '../data/research.js';
import { createGame, dispatch } from '../sim/index.js';
import { h } from './dom.js';

afterEach(() => document.body.replaceChildren());

const game = () => {
  const s = createGame({ seed: 11 });
  s.products.push({ id: 'p1', name: 'Inboxly', category: 'email', angle: 'boxed', model: null, size: 'small', version: 2, score: 7.1, health: 80, migrationDueWeek: null });
  s.cash = 100000;
  return s;
};
const person = (s, id, role, assignment) => ({ ...structuredClone(s.staff[0]), id, name: id, role, founder: false, mood: 'ok', assignment: { type: assignment, targetId: null } });

function open(s, action = { kind: 'update', productId: 'p1' }) {
  let body = null;
  const close = vi.fn(() => document.body.replaceChildren());
  const ctx = {
    getState: () => s,
    act: vi.fn((a) => dispatch(s, a)),
    sfx: () => {},
    openModal: (m) => { body = m.body; document.body.append(h('div', null, h('h2', { text: m.title }), m.body)); return close; },
  };
  openStartWork(ctx, action);
  return { ctx, close, body, go: () => body.querySelector('.btn.go') };
}

it('opens with a crew picked, and one press starts the work with them on it', () => {
  const s = game();
  const crew = suggestCrew(s, { kind: 'update', productId: 'p1' });
  expect(crew.length).toBeGreaterThan(0);
  const { go, close } = open(s);
  expect(document.querySelector('h2').textContent).toBe('Start Inboxly v3');
  expect(go().textContent).toContain(`Start with ${crew.length} ${crew.length === 1 ? 'person' : 'people'}`);
  go().click();
  const project = s.projects.find((j) => j.productId === 'p1');
  expect(s.staff.filter((p) => p.assignment.targetId === project.id).map((p) => p.id).sort()).toEqual([...crew].sort());
  expect(close).toHaveBeenCalled();
});

it('changes nothing until the button is pressed', () => {
  const s = game();
  const before = JSON.stringify(s);
  const { ctx, body } = open(s);
  body.querySelector('.pick').click();
  expect(ctx.act).not.toHaveBeenCalled();
  expect(JSON.stringify(s)).toBe(before);
});

it('says so in its button when nobody is picked', () => {
  const { body, go } = open(game());
  for (const row of body.querySelectorAll('.pick.on')) row.click();
  expect(go().textContent).toContain('Start, and add people later');
});

it('picks whoever shipped it and is free before other builders, up to a usual crew', () => {
  const s = game();
  s.staff.push(person(s, 'a', 'designer', 'idle'), person(s, 'b', 'designer', 'idle'), person(s, 'c', 'designer', 'idle'), person(s, 'd', 'designer', 'idle'));
  s.flags.releaseCrew = { p1: ['d'] };
  const crew = suggestCrew(s, { kind: 'update', productId: 'p1' });
  expect(crew[0]).toBe('d');
  expect(crew).toHaveLength(3);
});

// A company whose live product needs one level 5 engineer's worth of upkeep and a bit more.
const upkeep = (ids) => {
  const s = game();
  s.products[0] = { ...s.products[0], angle: 'summarizer', model: 'chatgbt', customers: 400, mrr: 4000, killed: false };
  s.staff = ids.map((id) => ({ ...person(s, id, 'engineer', 'maintenance'), name: `${id} Ng`, level: 5 }));
  return s;
};
const update = { kind: 'update', productId: 'p1' };

it('takes people off maintenance while it stays covered, up to a usual crew', () => {
  const s = upkeep(['a', 'b', 'c', 'd', 'e', 'f']);
  s.flags.releaseCrew = { p1: ['f'] };
  const crew = suggestCrew(s, update);
  expect(crew[0]).toBe('f');
  expect(crew.length).toBeGreaterThan(0);
  expect(crew.length).toBeLessThanOrEqual(3);
  expect(shortWithout(s, crew)).toBeLessThanOrEqual(SHORT);
  expect(maintenanceNote(s, new Set(crew))).toBeNull();
});

it('takes exactly one off maintenance when nobody can be spared, and says what that means', () => {
  const s = upkeep(['a', 'b']);
  s.products[0].customers = 100000;
  expect(shortWithout(s, ['a'])).toBeGreaterThan(SHORT);
  const crew = suggestCrew(s, update);
  expect(crew).toHaveLength(1);
  const covered = Math.round(100 * (1 - shortWithout(s, crew)));
  expect(maintenanceNote(s, new Set(crew), 1)).toBe(`Maintenance is only ${covered}% covered until ${crew[0]} is back. Your products wear out a little meanwhile.`);
  expect(maintenanceNote(s, new Set(['a', 'b']))).toContain('no engineer on maintenance');
});

it('says what the shortage does to the products by the time the work ships', () => {
  const s = upkeep(['a', 'b']);
  s.products[0].customers = 100000;
  const note = (weeks) => maintenanceNote(s, new Set(['a']), weeks);
  expect(note(1)).toContain('wear out a little meanwhile.');
  expect(note(null)).toContain('wear out fast meanwhile.');
  expect(note(1000)).toMatch(/If nobody takes over, Inboxly will be broken .+ a week by the time this ships\.$/);
  s.products[0].health = 30;
  expect(note(1000)).toContain('wear out fast meanwhile.');
});

it('takes whoever costs maintenance least until the work ships, not whoever leaves it least short', () => {
  const s = upkeep(['a', 'b']);
  s.products[0] = { ...s.products[0], size: 'large', customers: 100000 };
  s.staff[0].level = 9;
  s.staff[1].level = 1;
  const today = shortWithout(s, []);
  const cost = (id) => (shortWithout(s, [id]) - today) * startPreview(s, update, [id]).weeks;
  expect(shortWithout(s, ['b'])).toBeLessThan(shortWithout(s, ['a']));
  expect(suggestCrew(s, update)).toEqual([cost('a') <= cost('b') ? 'a' : 'b']);
});

it('says maintenance is already short, when it was before anybody left it', () => {
  const s = upkeep(['a', 'b']);
  s.products[0].customers = 100000;
  for (const p of s.staff) p.level = 1;
  expect(shortWithout(s, [])).toBeGreaterThan(SHORT);
  const covered = (ids) => Math.round(100 * (1 - shortWithout(s, ids)));
  expect(maintenanceNote(s, new Set(['a']), 1)).toBe(`Maintenance drops from ${covered([])}% to ${covered(['a'])}% covered without a. Your products wear out a little meanwhile.`);
  s.staff.push({ ...person(s, 'c', 'engineer', 'maintenance'), level: 1 });
  expect(maintenanceNote(s, new Set(['a', 'b']), 1)).toContain('covered without them.');
});

it('takes free builders before anybody on maintenance, for a migration or an internal tool too', () => {
  const s = upkeep(['a', 'b']);
  s.staff.push(person(s, 'd', 'designer', 'idle'));
  s.products[0].customers = 100000;
  s.products[0].migrationDueWeek = s.week + 10;
  for (const action of [{ kind: 'migration', productId: 'p1' }, { kind: 'research', researchId: Object.keys(RESEARCH)[0] }]) {
    expect(suggestCrew(s, action)).toEqual(['d']);
  }
});

it('warns when the ticked people would leave no engineer on maintenance', () => {
  const s = game();
  s.staff = [person(s, 'a', 'engineer', 'maintenance'), person(s, 'd', 'designer', 'idle')];
  const { body } = open(s);
  const note = () => body.querySelector('.swfoot .sumaint');
  const row = body.querySelector('.pick[data-staff="a"]');
  if (row.classList.contains('on')) row.click();
  expect(note().hidden).toBe(true);
  row.click();
  expect(note().hidden).toBe(false);
  expect(note().textContent).toContain('no engineer on maintenance');
});
