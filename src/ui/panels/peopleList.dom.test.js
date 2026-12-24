// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { createGame } from '../../sim/index.js';
import { groupsOf, peopleList } from './peopleList.js';

const game = () => {
  const s = createGame({ seed: 3 });
  s.staff[0].assignment = { type: 'idle', targetId: null };
  return s;
};

describe('the people list', () => {
  it('takes a worn-out person out of their job group and puts them first', () => {
    const s = game();
    s.staff[1].strain = 90;
    const groups = groupsOf(s);
    expect(groups[0]).toMatchObject({ title: 'Worn out' });
    expect(groups.flatMap((g) => g.people).filter((p) => p.id === s.staff[1].id)).toHaveLength(1);
  });

  it('counts who is on maintenance and support against what they need', () => {
    const s = game();
    s.staff[1].assignment = { type: 'maintenance', targetId: null };
    const note = (key) => groupsOf(s).find((g) => g.key === key)?.note;
    s.ops = { ...s.ops, maintenanceShortfall: 0, supportShortfall: 0 };
    expect(note('maintenance')).toBe('1 on it, enough');
    expect(note('support')).toBeFalsy();
    s.products = [{ id: 'p1', name: 'Ledger', customers: 1000000, status: 'live' }];
    s.ops = { ...s.ops, maintenanceShortfall: 0.5 };
    expect(note('maintenance')).toBe('1 on it, not enough');
    s.staff[1].assignment = { type: 'idle', targetId: null };
    s.products[0].customers = 1000;
    // Customers and nobody on support, counted as of now.
    expect(note('support')).toBe('nobody on it, 0% covered, customers are leaving');
    expect(groupsOf(s).find((g) => g.key === 'maintenance')).toMatchObject({ note: 'nobody on it', people: [] });
  });

  it('shows each person the face for their mood, by name too', () => {
    const s = game();
    s.staff[1].mood = 'coasting';
    const list = peopleList({ getState: () => s }, { openCard: () => {}, compare: () => {} });
    list.update(s, true);
    const face = (p) => list.el.querySelector(`[data-staff="${p.id}"] [data-icon^="mood."]`);
    expect(face(s.staff[1]).dataset.icon).toBe('mood.coasting');
    expect(face(s.staff[1]).getAttribute('aria-label')).toBeTruthy();
    expect(face(s.staff[2] ?? s.staff[0]).dataset.icon).toBe('mood.ok');
  });

  it('never gives a worn-out person the smile', () => {
    const s = game();
    Object.assign(s.staff[0], { mood: 'ok', strain: 95 });
    const list = peopleList({ getState: () => s }, { openCard: () => {}, compare: () => {} });
    list.update(s, true);
    const face = list.el.querySelector(`[data-staff="${s.staff[0].id}"] [data-icon^="mood."]`);
    expect(face.dataset.icon).toBe('mood.coasting');
    expect(face.getAttribute('aria-label')).toBe('Worn out');
  });

  it('says why someone is away', () => {
    const s = game();
    const p = s.staff[1];
    p.mood = 'away';
    p.assignment = { type: 'sabbatical', targetId: null };
    p.sabbaticalWeeksLeft = 3;
    s.flags[`awayFor_${p.id}`] = 'Signed off sick';
    const list = peopleList({ getState: () => s }, { openCard: () => {}, compare: () => {} });
    list.update(s, true);
    expect(list.el.querySelector(`[data-staff="${p.id}"] .hud-p-doing`).textContent).toBe('Signed off sick (3w)');
  });

  it('offers an idle person jobs, and Leave it leaves them', () => {
    const s = game();
    const left = new Set();
    const ctx = {
      getState: () => s,
      act: vi.fn(() => ({ ok: true })),
      sfx: () => {},
      leftNeeds: { for: () => (k) => left.has(k), leave: (keys) => keys.forEach((k) => left.add(k)), signature: () => [...left].join() },
    };
    const openCard = vi.fn();
    const list = peopleList(ctx, { openCard, compare: () => {} });
    list.update(s, true);
    expect(list.el.querySelector('.hud-p-idle b').textContent).toContain(`${s.staff[0].name} is idle`);
    list.el.querySelector('.hud-p-else').click();
    expect(openCard).toHaveBeenCalledWith(s.staff[0].id, { work: true });
    list.el.querySelector('.hud-p-leave').click();
    expect(left.has(`idle:${s.staff[0].id}`)).toBe(true);
    expect(list.el.querySelector('.hud-p-idle b')?.textContent ?? '').not.toContain(s.staff[0].name);
    expect(ctx.act).not.toHaveBeenCalled();
  });
});
