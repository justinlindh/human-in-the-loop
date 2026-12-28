// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { openStartWork } from './panels/startWork.js';
import { suggestCrew } from './crew.js';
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
  const crew = suggestCrew(s, { productId: 'p1' });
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
  const crew = suggestCrew(s, { productId: 'p1' });
  expect(crew[0]).toBe('d');
  expect(crew).toHaveLength(3);
});

it('leaves somebody on a job rather than emptying it, unless the crew would be empty', () => {
  const s = game();
  s.staff = [person(s, 'a', 'engineer', 'maintenance'), person(s, 'b', 'engineer', 'maintenance'), person(s, 'm', 'marketer', 'marketing')];
  expect(suggestCrew(s, { productId: 'p1' })).toEqual(['a']);
  s.staff = [person(s, 'a', 'engineer', 'maintenance')];
  expect(suggestCrew(s, { productId: 'p1' })).toEqual(['a']);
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
