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

const year = (id) => document.querySelector(`.yt-era[data-era="${id}"]`);
const choose = () => document.querySelector('.yt-choose').click();

// Opens a title screen and picks a year, which lands on the timeline.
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
  expect(document.querySelectorAll('.yt-era')).toHaveLength(Object.keys(ERA_STARTS).length);
  expect(year('classic').getAttribute('aria-pressed')).toBe('true');
  expect(year('classic').textContent).toContain('Best first game');
  year('agents').click();
  const share = `bout ${Math.round(B.eraStarts.agents.scoreShare * 100)}% of a 2019 game`;
  expect(document.querySelector('.yt-score b').textContent).toBe(`A${share}`);
  expect(document.querySelector('.yt-rows').textContent).toContain(`${fmtMoney(B.funding.bootstrapped.cash + B.eraStarts.agents.cash)} and ${B.eraStarts.agents.desks} desks`);
  choose();
  expect(card().textContent).not.toContain('Skipped without rewards');
  click("What's different in 2025");
  expect(card().textContent).toContain(ERA_STARTS.agents.name);
  expect(card().textContent).toContain('Skipped without rewards');
  expect(card().textContent).toContain(`a${share}`);
  click('Color and more');
  document.querySelector('[data-fund="family"]').click();
  expect(document.querySelector('[data-fund="family"]').textContent).toContain(fmtMoney(B.funding.family.cash + B.eraStarts.agents.cash));
  expect(card().textContent).toContain(`times ${B.funding.family.scoreMult} for outside money`);
  document.querySelector('.fc-year').click();
  expect(year('agents').getAttribute('aria-pressed')).toBe('true');
  expect(document.activeElement).toBe(document.querySelector('.yt-choose'));
  expect(document.querySelector('.yt-score small').textContent).toBe(`times ${B.funding.family.scoreMult} for outside money`);
  choose();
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
  expect(document.querySelector('.yt-era')).toBeNull();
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

it('keeps the card and the focus while picking each year in place', () => {
  open();
  const dialog = document.querySelector('.fc-card');
  for (const id of [...Object.keys(ERA_STARTS), 'classic']) {
    year(id).focus();
    year(id).click();
    expect(card()).toBe(dialog);
    expect(document.activeElement).toBe(year(id));
    expect([...document.querySelectorAll('.yt-era[aria-pressed="true"]')]).toEqual([year(id)]);
    expect(document.querySelector('.yt-head').textContent).toContain(ERA_STARTS[id].name);
  }
});

it('shows the kit, score and skipped goals for each year on the company card', () => {
  for (const id of Object.keys(ERA_STARTS)) {
    const kit = B.eraStarts[id];
    open();
    year(id).click();
    choose();
    const share = `about ${Math.round(kit.scoreShare * 100)}% of a 2019 game`;
    expect(card().textContent.includes(share)).toBe(kit.scoreShare < 1);
    expect(!!document.querySelector('.fc-diff')).toBe(id !== 'classic');
    document.querySelector('.fc-diff')?.click();
    expect(card().textContent.includes('Skipped without rewards')).toBe(id !== 'classic' && ERA_STARTS[id].skippedGoals.length > 0);
    expect(card().textContent.includes('Already open')).toBe(id !== 'classic' && ERA_STARTS[id].unlocks.length > 0);
    const route = Object.values(CAREER_MODES).find((m) => m.startEra === id);
    if (id !== 'classic') expect(card().textContent.includes(`(${route?.name})`)).toBe(!!route);
    click('Color and more');
    for (const funding of ['bootstrapped', 'family', 'preseed']) {
      expect(document.querySelector(`[data-fund="${funding}"] .fc-fig`).textContent).toBe(fmtMoney(B.funding[funding].cash + kit.cash));
    }
    expect(card().textContent.includes('era kit')).toBe(kit.cash > 0);
    document.body.replaceChildren();
  }
});
