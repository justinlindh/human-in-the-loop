// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest';
import { compareView, columns } from './compare.js';
import { createMockSim } from '../../dev/mockSim.js';
import { h } from '../dom.js';

const setup = () => {
  const s = createMockSim({ scenario: 'floor' }).state;
  s.staff[1].assignment = { type: 'idle', targetId: null };
  s.staff[1].mood = 'ok';
  const openCard = vi.fn(), back = vi.fn(), assign = vi.fn(() => h('select.assign'));
  const view = compareView({ getState: () => s }, { openCard, back, assign });
  view.update(s, true);
  document.body.replaceChildren(view.el);
  const names = () => [...view.el.querySelectorAll('tbody .hud-c-name b')].map((b) => b.textContent);
  const head = (label) => [...view.el.querySelectorAll('th button')].find((b) => b.textContent.startsWith(label));
  return { s, view, openCard, back, assign, names, head };
};

describe('Compare the team', () => {
  it('sorts by pay from the top, and by any heading, turning over on a second press', () => {
    const { s, names, head } = setup();
    const pay = names().map((n) => s.staff.find((p) => p.name === n).salary);
    expect(pay).toEqual([...pay].sort((a, b) => b - a));
    head('Name').click();
    const up = names();
    expect(up).toEqual([...up].sort((a, b) => a.localeCompare(b)));
    head('Name').click();
    expect(names()).toEqual([...up].reverse());
  });

  it('opens a person from their row, and gives a job to whoever has none without opening them', () => {
    const { s, view, openCard, assign } = setup();
    view.el.querySelector(`tr[data-staff="${s.staff[0].id}"]`).click();
    expect(openCard).toHaveBeenCalledWith(s.staff[0].id);
    openCard.mockClear();
    expect(assign).toHaveBeenCalled();
    view.el.querySelector(`tr[data-staff="${s.staff[1].id}"] select`).click();
    expect(openCard).not.toHaveBeenCalled();
  });

  it('hands out the order it shows, for stepping through the team', () => {
    const { s, view, names, head } = setup();
    head('Name').click();
    expect(view.order(s).map((p) => p.name)).toEqual(names());
  });

  it('keeps Meaning out of the columns until it is revealed', () => {
    const { s } = setup();
    s.unlocks = { ...s.unlocks, meaning: null };
    expect(columns(s).map((c) => c.id)).not.toContain('meaning');
  });
});
