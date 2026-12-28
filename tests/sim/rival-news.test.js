import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { ladderSystem } from '../../src/sim/ladder.js';
import { competition, targetCustomers } from '../../src/sim/products.js';
import { productCauses } from '../../src/sim/index.js';
import { runBot } from '../../src/sim/bots.js';
import { RIVAL_NAMES } from '../../src/data/ladder.js';
import { PERIOD_RIVAL_NAMES } from '../../src/data/period-content.js';
import { classicGame, addProduct, makeCtx, paceOffHere } from './helpers.js';

const FIRST = /^Syncopate is taking customers from (.+): about ([\d,]+) people who would buy it chose Syncopate instead\. A better version would win some of them back\.$/;
const LATER = /^Syncopate is taking more of (.+)'s customers: about ([\d,]+) now, up from ([\d,]+)\. A better version would win some of them back\.$/;
const number = (text) => Number(text.replaceAll(',', ''));

// A company with one product up against a rival, in week 200 of a Classic game.
function company(rival = {}) {
  const s = classicGame(3);
  s.flags.lockdownWeek = -1;
  s.week = 200;
  s.rival = { name: 'Syncopate', founderName: 'Pat Vance', logoColor: '#fff', categoryId: 'email', strength: 60, status: 'stalled', ...rival };
  const p = addProduct(s, { name: 'Ledgerly', model: null, angle: 'web' });
  return { s, p };
}
// One week of the rival's story: its Yak lines and its bubbles.
function week(s) {
  const ctx = makeCtx(s);
  ladderSystem(ctx);
  s.week++;
  return {
    lines: ctx.events.filter((e) => e.type === 'chat' && e.from === '@newsbot'),
    bubbles: ctx.events.filter((e) => e.type === 'toast' && e.topic === 'rival'),
    asks: ctx.events.filter((e) => e.type === 'askQueued' || e.type === 'decision'),
  };
}
const taken = (s, p) => targetCustomers({ ...s, rival: null }, p) - targetCustomers(s, p);
// The strength at which the rival takes this share of what the product would hold beside it.
function takes(s, p, share) {
  const c = competition({ ...s, rival: null }, p);
  s.rival.strength = 1;
  const per = competition(s, p).incumbent - c.incumbent;
  s.rival.strength = share * c.total / per;
}

describe('the rival taking customers (#2816)', () => {
  it('says so in Yak and in a bubble, without stopping the clock, and says it once', () => {
    const { s, p } = company();
    takes(s, p, 0.2);
    const n = taken(s, p);
    expect(n).toBeGreaterThan(B.rivalNews.people);
    const { lines, bubbles, asks } = week(s);
    expect(lines).toEqual([expect.objectContaining({ channel: 'random', important: true, text: expect.stringMatching(FIRST) })]);
    const [, product, said] = lines[0].text.match(FIRST);
    expect(product).toBe('Ledgerly');
    expect(number(said)).toBe(Number(n.toPrecision(2)));
    expect(bubbles).toEqual([expect.objectContaining({ tone: 'warn', subjectId: null, text: lines[0].text, short: 'Syncopate is taking customers' })]);
    expect(asks).toEqual([]);
    for (let i = 0; i < 120; i++) expect(week(s)).toMatchObject({ lines: [], bubbles: [] });
  });

  it('waits for a tenth of the customers and a hundred people', () => {
    const { s, p } = company();
    takes(s, p, B.rivalNews.share - 0.01);
    expect(week(s).lines).toEqual([]);
    takes(s, p, B.rivalNews.share + 0.01);
    p.score = 0.4;
    takes(s, p, 0.5);
    expect(taken(s, p)).toBeLessThan(B.rivalNews.people);
    expect(week(s).lines).toEqual([]);
  });

  it('speaks up again a year later if it takes clearly more, and three times at most', () => {
    const { s, p } = company();
    takes(s, p, 0.2);
    const first = number(week(s).lines[0].text.match(FIRST)[2]);
    takes(s, p, 0.6);
    expect(week(s).lines).toEqual([]);
    s.week += B.rivalNews.weeks;
    takes(s, p, 0.2 + B.rivalNews.more - 0.01);
    expect(week(s).lines).toEqual([]);
    takes(s, p, 0.4);
    const { lines, bubbles } = week(s);
    const [, product, now, before] = lines[0].text.match(LATER);
    expect([product, number(before)]).toEqual(['Ledgerly', first]);
    expect(number(now)).toBeGreaterThan(first);
    expect(bubbles[0].short).toBe('Syncopate is taking more');
    s.week += B.rivalNews.weeks;
    takes(s, p, 0.7);
    expect(week(s).lines).toHaveLength(1);
    s.week += B.rivalNews.weeks;
    takes(s, p, 2);
    expect(week(s).lines).toEqual([]);
  });

  it('names the product that loses the most, with that product\'s own number, and compares only what it said about it', () => {
    const { s, p } = company();
    p.score = 5;
    const big = addProduct(s, { name: 'Inboxer', model: null, angle: 'web', score: 8 });
    takes(s, big, 0.3);
    expect(taken(s, big)).toBeGreaterThan(taken(s, p));
    const [, product, said] = week(s).lines[0].text.match(FIRST);
    expect(product).toBe('Inboxer');
    expect(number(said)).toBe(Number(taken(s, big).toPrecision(2)));
    big.killed = true;
    const fresh = addProduct(s, { name: 'Postbox', model: null, angle: 'web', score: 9 });
    s.week += B.rivalNews.weeks;
    takes(s, fresh, 0.6);
    expect(week(s).lines[0].text).toMatch(FIRST);
  });

  it('points at the version being built', () => {
    const { s, p } = company();
    takes(s, p, 0.2);
    s.projects.push({ id: 'j1', kind: 'update', productId: p.id });
    expect(week(s).lines[0].text).toMatch(/chose Syncopate instead\. The version you're building should win some of them back\.$/);
  });

  it('stays quiet with nothing on sale in its market', () => {
    const { s, p } = company();
    takes(s, p, 0.5);
    p.killed = true;
    addProduct(s, { model: null, angle: 'web', category: 'notes' });
    expect(week(s)).toMatchObject({ lines: [], bubbles: [] });
  });

  it('fits every rival\'s name in the bubble or leaves it out', () => {
    for (const name of [...RIVAL_NAMES, ...PERIOD_RIVAL_NAMES]) {
      const { s, p } = company({ name });
      takes(s, p, 0.2);
      const { short } = week(s).bubbles[0];
      expect(short.length).toBeLessThanOrEqual(32);
      expect([`${name} is taking customers`, 'A rival is taking customers']).toContain(short);
    }
  });
});

describe('the rival closing (#2816)', () => {
  // Plays the week its story ends, over seeds until it ends that way.
  function closes(status, over) {
    for (let seed = 1; seed < 40; seed++) {
      const { s, p } = company();
      s.rng = classicGame(seed).rng;
      takes(s, p, 0.3);
      over?.(s, p);
      s.era = { id: 'consolidation', since: 100 };
      s.flags.rivalNews = { count: 1, week: s.week - 1, share: 0.3, taken: {} };
      const n = taken(s, p);
      const out = week(s);
      if (s.rival.status === status) return { ...out, n };
    }
    throw new Error(`never ${status}`);
  }

  it('says how many of its customers are free, in its own words for each ending', () => {
    const shut = closes('dead');
    expect(shut.lines).toHaveLength(1);
    expect(shut.lines[0].text).toMatch(/It is very long\. About [\d,]+ of its customers are looking for something new\.$/);
    expect(number(shut.lines[0].text.match(/About ([\d,]+)/)[1])).toBe(Number(shut.n.toPrecision(2)));
    expect(shut.bubbles).toEqual([expect.objectContaining({ tone: 'good', short: 'Syncopate shut down' })]);
    const bought = closes('acquired');
    expect(bought.lines[0].text).toMatch(/"the journey"\. The product is closing\. About [\d,]+ of its customers are looking for something new\.$/);
    expect(bought.bubbles).toEqual([expect.objectContaining({ short: 'Syncopate was bought' })]);
  });

  it('leaves the customers out when hardly any are free', () => {
    const none = (s, p) => { p.killed = true; };
    expect(closes('dead', none).lines[0].text).toMatch(/It is very long\.$/);
    expect(closes('acquired', none).lines[0].text).toMatch(/"the journey"\.$/);
    expect(closes('dead', none).bubbles).toHaveLength(1);
  });
});

describe('the rival among a product\'s causes (#2816)', () => {
  it('is named apart from the big company, with how many people chose it', () => {
    paceOffHere();
    const { s, p } = company();
    Object.assign(s.market.categories.email, { clones: 0, incumbentStrength: 0 });
    takes(s, p, 0.5);
    const out = productCauses(s, p.id);
    const c = out.find((x) => x.key === 'rival');
    expect(c).toMatchObject({ label: 'Syncopate is taking customers', detail: expect.stringMatching(/^About [\d,]+ people chose it instead$/), fix: 'update', urgent: false });
    expect(c.cost.amount).toBeGreaterThan(0);
    expect(out.map((x) => x.key)).not.toContain('rivals');
    s.projects.push({ id: 'j1', kind: 'update', productId: p.id });
    expect(productCauses(s, p.id).find((x) => x.key === 'rival').fix).toBeNull();
    s.rival.status = 'dead';
    expect(productCauses(s, p.id).map((x) => x.key)).not.toContain('rival');
  });

  it('leaves the big company\'s own pull as "Bigger rivals"', () => {
    const { s, p } = company();
    s.projects = [];
    Object.assign(s.market.categories.email, { clones: 0, incumbentStrength: 5000 });
    s.rival.strength = 1;
    const keys = productCauses(s, p.id).map((x) => x.key);
    expect(keys).toContain('rivals');
    expect(keys).not.toContain('rival');
  });

  it('drops below the share every cause needs', () => {
    const { s, p } = company();
    Object.assign(s.market.categories.email, { clones: 0, incumbentStrength: 0 });
    takes(s, p, B.causes.minShare / 2);
    expect(productCauses(s, p.id).map((x) => x.key)).not.toContain('rival');
  });
});

describe('the rival over whole games (#2816)', () => {
  it('speaks up in most games, three times at most, and never after it is gone', () => {
    let games = 0, spoke = 0;
    for (let seed = 1; seed <= 24; seed++) {
      let said = 0, last = -Infinity;
      runBot('balanced', seed, 420, { onWeek: (s, events) => {
        for (const e of events) {
          if (e.type !== 'chat' || !/ is taking (customers from|more of) /.test(e.text ?? '')) continue;
          expect(e.text).not.toMatch(/undefined|NaN|null/);
          expect(['rising', 'stalled']).toContain(s.rival.status);
          expect(s.week - last).toBeGreaterThanOrEqual(B.rivalNews.weeks);
          last = s.week;
          said++;
        }
      } });
      games++;
      if (said) spoke++;
      expect(said).toBeLessThanOrEqual(B.rivalNews.max);
    }
    expect(spoke).toBeGreaterThanOrEqual(games / 2);
  }, 240000);
});
