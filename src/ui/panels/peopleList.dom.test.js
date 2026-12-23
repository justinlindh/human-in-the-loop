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
    s.staff[1].stamina = 5;
    const groups = groupsOf(s);
    expect(groups[0]).toMatchObject({ title: 'Worn out' });
    expect(groups.flatMap((g) => g.people).filter((p) => p.id === s.staff[1].id)).toHaveLength(1);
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
    expect(list.el.querySelector('.nx-p-idle b').textContent).toContain(`${s.staff[0].name} is idle`);
    list.el.querySelector('.nx-p-else').click();
    expect(openCard).toHaveBeenCalledWith(s.staff[0].id);
    list.el.querySelector('.nx-p-leave').click();
    expect(left.has(`idle:${s.staff[0].id}`)).toBe(true);
    expect(list.el.querySelector('.nx-p-idle b')?.textContent ?? '').not.toContain(s.staff[0].name);
    expect(ctx.act).not.toHaveBeenCalled();
  });
});
