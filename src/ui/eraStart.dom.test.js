// @vitest-environment happy-dom
import { afterAll, afterEach, expect, it, vi } from 'vitest';
import { createTitle } from './title.js';
import { createGame } from '../sim/state.js';
import { ERA_STARTS, CAREER_MODES } from '../data/era-modes.js';
import { B } from '../sim/balance.js';
import { fmtMoney } from './dom.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); vi.clearAllTimers(); vi.useRealTimers(); });

const click = (text) => {
  const button = [...document.querySelectorAll('button')].find((b) => b.textContent.trim().endsWith(text));
  expect(button, text).toBeTruthy();
  button.click();
};
const card = () => document.querySelector('.fc-card');

// Opens a title screen and picks a year, which lands on the era step.
function open(controls = {}) {
  vi.useFakeTimers();
  const layer = document.createElement('div');
  document.body.append(layer);
  const title = createTitle({ layer, controls, sfx: () => {}, toast: () => {}, onStart: () => {}, openSettings: () => {} });
  title.show();
  click('Pick a year');
  return layer;
}

it('picks the year first, shows what it gives and costs, keeps the choice, and passes it to the sim', () => {
  let started;
  open({ newGame: (opts) => { started = createGame(opts); } });
  expect(document.querySelectorAll('.era-start')).toHaveLength(Object.keys(ERA_STARTS).length);
  expect(document.querySelector('[data-era="classic"]').getAttribute('aria-pressed')).toBe('true');
  expect(document.querySelector('[data-era="agents"]').textContent).toContain(`${Math.round(B.eraStarts.agents.scoreShare * 100)}% of Classic score`);
  document.querySelector('[data-era="agents"]').click();
  click('Next: company');
  expect(card().textContent).not.toContain('Skipped without rewards');
  click("What's different in 2025");
  expect(card().textContent).toContain(ERA_STARTS.agents.name);
  expect(card().textContent).toContain('Skipped without rewards');
  expect(card().textContent).toContain(`${Math.round(B.eraStarts.agents.scoreShare * 100)}% of a Classic game`);
  click('Year, colour and more');
  document.querySelector('[data-fund="family"]').click();
  expect(document.querySelector('[data-fund="family"]').textContent).toContain(fmtMoney(B.funding.family.cash + B.eraStarts.agents.cash));
  expect(card().textContent).toContain(`times ${B.funding.family.scoreMult} for outside money`);
  document.querySelector('.fc-year').click();
  expect(document.querySelector('[data-era="agents"]').getAttribute('aria-pressed')).toBe('true');
  click('Next: company');
  expect(document.querySelector('[data-fund="family"]').getAttribute('aria-pressed')).toBe('true');
  click('Start in 2025');
  expect(started.era.id).toBe('agents');
  expect(started.cash).toBe(B.funding.family.cash + B.eraStarts.agents.cash);
  expect(started.founding.funding).toBe('family');
  expect(started.week).toBe(0);
});

it('starts Classic from Play with no questions, the same game as a start with no era', () => {
  let options;
  const layer = document.createElement('div');
  document.body.append(layer);
  createTitle({ layer, controls: { newGame: (o) => { options = o; } }, sfx: () => {}, toast: () => {}, onStart: () => {}, openSettings: () => {} }).show();
  click('Play');
  expect(document.querySelector('.era-start')).toBeNull();
  expect(card().textContent).toContain('It is 2019. You have a garage, two desks and two people who said yes.');
  expect(card().textContent).not.toContain('Final score');
  click('Open the garage');
  expect(options.startEra).toBe('classic');
  const withEra = createGame(options);
  const { startEra, ...plain } = options;
  const without = createGame(plain);
  expect(withEra.era.id).toBe('classic');
  expect(withEra.cash).toBe(without.cash);
  expect(withEra.week).toBe(without.week);
  expect(withEra.staff.length).toBe(without.staff.length);
});

it('keeps the era dialog, cards and focus while picking each era in place', () => {
  open();
  const dialog = document.querySelector('.founding');
  const buttons = [...dialog.querySelectorAll('.era-start')];
  for (const button of [...buttons, buttons.find((b) => b.dataset.era === 'classic')]) {
    button.focus();
    button.click();
    expect(document.querySelector('.founding')).toBe(dialog);
    expect([...dialog.querySelectorAll('.era-start')]).toEqual(buttons);
    expect(document.activeElement).toBe(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect([...dialog.querySelectorAll('.era-start.on')]).toEqual([button]);
    expect(dialog.querySelectorAll('.era-start[aria-pressed="true"]')).toHaveLength(1);
    const route = Object.values(CAREER_MODES).find((m) => m.startEra === button.dataset.era);
    expect(button.textContent.includes(`Route: ${route?.name}`)).toBe(!!route);
  }
});

it('shows the kit, score and skipped goals for each year on the company card', () => {
  for (const id of Object.keys(ERA_STARTS)) {
    const kit = B.eraStarts[id];
    open();
    document.querySelector(`[data-era="${id}"]`).click();
    click('Next: company');
    const share = `${Math.round(kit.scoreShare * 100)}% of a Classic game`;
    expect(card().textContent.includes(share)).toBe(kit.scoreShare < 1);
    expect(!!document.querySelector('.fc-diff')).toBe(id !== 'classic');
    document.querySelector('.fc-diff')?.click();
    expect(card().textContent.includes('Skipped without rewards')).toBe(id !== 'classic' && ERA_STARTS[id].skippedGoals.length > 0);
    expect(card().textContent.includes('Already open')).toBe(id !== 'classic' && ERA_STARTS[id].unlocks.length > 0);
    const route = Object.values(CAREER_MODES).find((m) => m.startEra === id);
    if (id !== 'classic') expect(card().textContent.includes(`(${route?.name})`)).toBe(!!route);
    click('Year, colour and more');
    for (const funding of ['bootstrapped', 'family', 'preseed']) {
      expect(document.querySelector(`[data-fund="${funding}"] .fc-fig`).textContent).toBe(fmtMoney(B.funding[funding].cash + kit.cash));
    }
    expect(card().textContent.includes('era kit')).toBe(kit.cash > 0);
    document.body.replaceChildren();
  }
});
