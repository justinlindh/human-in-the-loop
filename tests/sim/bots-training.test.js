// The bots that train their people (#3423), on today's rules and on the new ones.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { assertFinite, runBot } from '../../src/sim/bots.js';
import { pickGroup } from '../../src/sim/bots-training.js';
import { B } from '../../src/sim/balance.js';
import { game, addStaff } from './helpers.js';

let keep;
beforeEach(() => { keep = B.bigTraining.enabled; });
afterEach(() => { B.bigTraining.enabled = keep; });

function play(training, enabled, { seed = 3, weeks = 420, bot = 'balanced', startEra = 'classic' } = {}) {
  B.bigTraining.enabled = enabled;
  const log = [];
  const r = runBot(bot, seed, weeks, { founding: { startEra }, options: training ? { training } : {}, onEvents: (events, action) => log.push(action), onWeek: (s) => { if (s.week % 50 === 0) assertFinite(s); } });
  const of = (type) => log.filter((a) => a.type === type);
  return { r, of, hash: [r.reason, r.weeks, r.score, r.state.cash, r.state.rng.s].join('|') };
}

describe('how much a bot trains', () => {
  it.each([['preinternet', 'sensible', 1], ['preinternet', 'balanced', 2], ['classic', 'follower', 1], ['classic', 'recklessHumans', 2], ['agents', 'balanced', 1], ['agents', 'automateAll', 2]])(
    'a company from %s that never trains ends its game the same with the new rules on (%s, seed %i)', (startEra, bot, seed) => {
      const [off, on] = [false, true].map((enabled) => play('none', enabled, { startEra, bot, seed, weeks: null }));
      expect(on.hash).toBe(off.hash);
      expect(on.r.state.chatLog).toEqual(off.r.state.chatLog);
      expect(on.r.state.learning.level).toBe('none');
    }, 60000);

  it('never sends the last person at work on maintenance, support or checking', () => {
    B.bigTraining.enabled = true;
    const s = game(1);
    s.staff = [];
    const add = (job, features) => addStaff(s, 'engineer', 'mid', { mood: 'ok', assignment: { type: job, targetId: null }, skills: { features, polish: 50, reliability: 50, novelty: 50 } });
    const only = [add('maintenance', 10), add('support', 10), add('oversight', 10)];
    const pair = [add('sales', 20), add('idle', 90)];
    const names = (n) => pickGroup(s, 'shipping_school', n).map((p) => p.id);
    expect(names(4)).toEqual(pair.map((p) => p.id));
    const second = add('support', 91);
    expect(names(4)).toEqual([...pair, only[1]].map((p) => p.id));
    second.mood = 'away';
    expect(names(4)).toEqual(pair.map((p) => p.id));
    expect(names(1)).toEqual([pair[0].id]);
  });

  it('sends the people whose work uses the skill most, and nobody who gains under 4 points for their work', () => {
    B.bigTraining.enabled = true;
    const s = game(1);
    s.staff = [];
    const add = (id, role, job, skills = {}) => { addStaff(s, role, 'mid', { mood: 'ok', assignment: { type: job, targetId: null }, skills: { features: 40, polish: 40, reliability: 40, novelty: 40, ...skills } }).id = id; };
    add('engineer selling', 'engineer', 'sales');
    add('engineer', 'engineer', 'project');
    add('engineer supporting', 'engineer', 'support');
    add('designer', 'designer', 'project');
    add('marketer', 'marketer', 'marketing');
    add('guard', 'security', 'security');
    add('nearly there', 'security', 'security', { reliability: 97 });
    add('second supporter', 'support', 'support', { polish: 98, reliability: 98, features: 98 });
    const goes = (id) => pickGroup(s, id, 9).map((p) => p.id);
    expect(goes('reliability_camp')).toEqual(['guard', 'engineer', 'engineer selling', 'engineer supporting']);
    expect(goes('design_school')).toEqual(['engineer supporting', 'designer']);
    expect(goes('shipping_school')).toEqual(['engineer selling', 'engineer', 'engineer supporting', 'designer']);
  });

  it('today: workshops, twice as often for a lot as for a little', () => {
    const [little, lot] = ['little', 'lot'].map((x) => play(x, false).of('train').length);
    expect(little).toBeGreaterThan(5);
    expect(lot).toBeGreaterThan(little * 1.4);
  });

  it('the new rules: the setting, and big trainings of two people or of everybody who can go', () => {
    const little = play('little', true), lot = play('lot', true);
    expect([little.r.state.learning.level, lot.r.state.learning.level]).toEqual(['little', 'lot']);
    for (const x of [little, lot]) expect(x.of('train')).toEqual([]);
    const sizes = (x) => x.of('startBigTraining').map((a) => a.staffIds.length);
    expect(sizes(little).length).toBeGreaterThan(1);
    expect(Math.max(...sizes(little))).toBeLessThanOrEqual(2);
    expect(sizes(lot).length).toBeGreaterThan(sizes(little).length);
    expect(Math.max(...sizes(lot))).toBeGreaterThan(2);
  });
});
