// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { figures, halves, moonshotCard, moonshotSection } from './moonshot.js';
import { createGame } from '../../sim/state.js';

const moonshot = (more = {}) => ({
  name: 'Lantern', spent: 1300000, weekly: 50000, halfYear: 1300000, total: 5200000,
  weeksWith: 65, weeksWithout: null, waiting: true, next: 'checkin', nextWeek: null, ...more,
});
const card = (eventId, more) => ({
  eventId, title: 'Project Lantern', text: 'The team presents.', moonshot: moonshot(more),
  choices: [{ label: 'One', available: true }, { label: 'Two', available: true }],
});

it('counts the half years behind the lab', () => {
  expect(halves(moonshot())).toEqual({ done: 1, total: 4 });
  expect(halves(moonshot({ spent: 9000000 }))).toEqual({ done: 4, total: 4 });
});

it('says what the cash does with the lab and without it', () => {
  expect(figures(moonshot(), 'checkin').textContent).toContain('65 weeks');
  expect(figures(moonshot(), 'checkin').textContent).toContain('doesn\'t run out');
  expect(figures(moonshot({ weeksWith: 0 }), 'pitch').textContent).toContain('already out');
});

it('takes an answer that ends the lab on the second press, and "Keep going" early at once', () => {
  const choose = vi.fn();
  const s = createGame({ seed: 4 });
  const buttons = (more) => {
    const host = document.createElement('div');
    host.append(...moonshotCard(s, card('moonshot_checkin', more), { choose }));
    return host.querySelectorAll('.hud-choice');
  };
  const waiting = buttons();
  waiting[1].click();
  expect(choose).not.toHaveBeenCalled();
  waiting[1].click();
  expect(choose).toHaveBeenCalledWith(1);
  choose.mockClear();
  buttons({ waiting: false, nextWeek: 40 })[0].click();
  expect(choose).toHaveBeenCalledWith(0);
});

it('has nothing in Reports without a running lab', () => {
  expect(moonshotSection(createGame({ seed: 4 }), () => {})).toBe(null);
});
