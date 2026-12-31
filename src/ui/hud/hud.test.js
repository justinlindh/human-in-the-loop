// The screen's rules that need no DOM.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGame } from '../../sim/index.js';
import { choiceView, hintBeyond, totals, upkeepShort, shortAmount,needRows, chatCarriesAward, sectionsFor, menuFor, firstWeekRows, arrived, menuHidden } from './model.js';
import { dueTip } from './tips.js';
import { moves, beadCount } from './beads.js';

describe('a menu with more than one panel', () => {
  const company = (unlocks, met = {}) => ({ unlocks, stats: { launches: 0, incidents: 0 }, flags: {}, staff: [], ...met });
  const ids = (id, unlocks) => sectionsFor(id, company(unlocks))?.tabs.map((t) => t.id) ?? null;

  const usable = (id, unlocks) => sectionsFor(id, company(unlocks)).tabs.filter((t) => !t.locked).map((t) => t.id);
  const locked = (id, unlocks, met) => sectionsFor(id, company(unlocks, met)).tabs.filter((t) => t.locked).map((t) => [t.label, t.locked]);

  it('lists what is still locked last, with the line that opens it', () => {
    expect(ids('build', { ops: 0 })).toEqual(['build', 'ops', 'marketing']);
    expect(locked('build', {})).toEqual([['Marketing', 'Unlocks with your first launch'], ['Ops', 'Unlocks after your first incident']]);
    expect(locked('reports', {})).toEqual([['Standups', 'Unlocks at 5 people']]);
    expect(locked('reports', { 'policy.craft_fridays': 9 })).toEqual([]);
    expect(locked('models', {})).toEqual([]);
    expect(locked('build', undefined)).toEqual([]);
  });

  it('says one that has met its condition and waits its turn is on the way', () => {
    const met = { stats: { launches: 1, incidents: 1 }, staff: [{}, {}, {}, {}, {}] };
    expect(locked('build', {}, met)).toEqual([['Marketing', 'Opens in a few weeks'], ['Ops', 'Opens in a few weeks']]);
    expect(locked('reports', {}, met)).toEqual([['Standups', 'Opens in a few weeks']]);
  });

  it('shows a tab once the company has it, and always while it is open', () => {
    expect(usable('build', {})).toEqual(['build']);
    expect(usable('build', { marketing: 3, ops: 9 })).toEqual(['build', 'marketing', 'ops']);
    expect(usable('marketing', {})).toEqual(['build', 'marketing']);
    expect(usable('ops', {})).toEqual(['build', 'ops']);
    expect(ids('build', undefined)).toEqual(['build', 'marketing', 'ops']);
    expect(ids('office', {})).toBe(null);
  });

  it('brings Policies to Company with the first policy or standups, and Automation to AI', () => {
    expect(usable('reports', {})).toEqual(['reports', 'goals']);
    expect(ids('reports', { standups: 4 })).toEqual(['reports', 'goals', 'policies']);
    expect(ids('reports', { 'policy.pairing': 12 })).toEqual(['reports', 'goals', 'policies']);
    expect(ids('models', {})).toEqual(['models']);
    expect(ids('models', { models: 30, automation: 30 })).toEqual(['models', 'automation']);
  });

  it('names the menu each panel is reached through', () => {
    expect(['ops', 'goals', 'policies', 'automation', 'staff'].map(menuFor)).toEqual(['build', 'reports', 'reports', 'models', 'staff']);
  });
});

describe('an award', () => {
  it('is left to the chat unless it is the one the chat never says', () => {
    expect(chatCarriesAward({ type: 'award', text: 'Most Trusted: Acme' })).toBe(true);
    expect(chatCarriesAward({ type: 'award', text: 'Worst Outage: Boxes. The trophy is a melted server.' })).toBe(false);
  });
});

const part = (key, amount, over = {}) => ({ key, label: key, amount, unit: 'points', direction: null, vague: false, who: 'company', whoIds: [], weeks: null, inWeeks: 0, good: true, ...over });

describe('a choice on the card', () => {
  const here = new Set(['a', 'b']);
  it('puts cash, stamina and brand in columns and skips people who are not on staff', () => {
    const v = choiceView([part('cash', 40000, { unit: 'cash' }), part('teamStrain', -15, { who: 'people', whoIds: ['a', 'stranger'] }), part('ik', -3)], here);
    expect(v.cells.cash.amount).toBe(40000);
    expect(v.cells.strain.amount).toBe(-15);
    expect(v.who).toEqual(['a']);
    expect(v.moved.ik).toBe(-3);
    expect(v.notes).toEqual(['ik -3']);
  });
  it('says hard to say for a vague part and keeps a delayed one out of the totals', () => {
    const v = choiceView([part('surprise', null, { vague: true }), part('cash', 500, { unit: 'cash', inWeeks: 4 })], here);
    expect(v.vague).toBe(true);
    expect(v.cells.cash).toBeUndefined();
  });
  it('leaves out the vague labels a hint with odds and stakes has already said', () => {
    const risk = part('cash', null, { label: 'Cash', vague: true, direction: 'down' });
    const rest = part('surprise', null, { vague: true });
    const said = choiceView([risk, rest], here, true, 'Half the time it comes out anyway: -$30k');
    expect(said).toMatchObject({ vague: false, notes: [] });
    // The hint names the brand and not the cash, so the cash label stays.
    const partly = choiceView([risk, rest], here, true, '4 in 10 that it leaks: a brand hit');
    expect(partly).toMatchObject({ vague: true, notes: ['Cash may fall'] });
    // Odds with nothing named, and a price paid before the odds.
    for (const hint of ['A coin flip: sympathy, or you look small', '-$10k and a coin flip: good press or a scandal', 'Risky']) {
      expect(choiceView([rest], here, true, hint).vague).toBe(true);
    }
  });
  it('adds up parts with the same key, and says when a meter is already at its end', () => {
    const s = { cash: 0, brand: 0, staff: [{ id: 'a', strain: 0, mood: 'ok' }, { id: 'b', strain: 0, mood: 'ok' }] };
    const v = choiceView([part('strain', -16, { who: 'people', whoIds: ['a'] }), part('strain', -8, { who: 'people', whoIds: ['b'] })], here);
    expect(totals(s, v).next.strain).toBe(88);
    expect(v.each.get('b')).toBe(-8);
    expect(shortAmount(part('strain', 0, { direction: 'up' }))).toBe('already full');
    expect(shortAmount(part('brand', 0, { direction: 'down' }))).toBe('already empty');
  });
  it('adds up only parts that land together', () => {
    const loan = choiceView([part('cash', 60000, { unit: 'cash' }), part('cash', -72000, { unit: 'cash', inWeeks: 26 })], here);
    expect(loan.cells.cash.amount).toBe(60000);
    expect(loan.notes.join()).toContain('in 26 wk');
    expect(choiceView([part('brand', 2, { whoIds: [] }), part('brand', 4, { whoIds: [] })], here).cells.brand.amount).toBe(6);
    const box = choiceView([part('brand', 1), part('brand', null, { vague: true, inWeeks: 30 })], here);
    expect(box.cells.brand.amount).toBe(1);
    expect(box.notes.join()).toContain('hard to say');
  });
  it('shares a stamina change over the whole team by how many it touches', () => {
    const s = { cash: 100, brand: 61, staff: [{ id: 'a', strain: 0, mood: 'ok' }, { id: 'b', strain: 0, mood: 'ok' }] };
    const t = totals(s, choiceView([part('strain', -20, { who: 'people', whoIds: ['a'] })], here));
    expect(t.now.strain).toBe(100);
    expect(t.next.strain).toBe(90);
  });
});

describe("a choice's hint", () => {
  const figures = ['Messy code -2', shortAmount(part('cash', -5000, { unit: 'cash' }))];
  it('goes when the figures beside it say all of it', () => {
    expect(hintBeyond('-$5K, messy code -2', figures)).toBe('');
  });
  it('gives way where the figure says there is nothing left to move', () => {
    expect(hintBeyond('-$5K, messy code -2', ['Messy code already empty', figures[1]])).toBe('');
  });
  it('keeps what only it says', () => {
    expect(hintBeyond('Messy code -2; no cash cost', figures)).toBe('No cash cost');
    expect(hintBeyond('No cost; web projects still include compatibility work', figures)).toBe('No cost; web projects still include compatibility work');
  });
  it('drops cash, brand and hype where each has its figure', () => {
    expect(hintBeyond('-$15k, brand +2, hype +10 on newest product', ['-$15,000', 'Brand +2', 'Hype +10'])).toBe('Hype +10 on newest product');
    expect(hintBeyond('-$5k, brand +2', ['-$5,000', 'Brand +2'])).toBe('');
  });
  it('never takes a following sentence, or words that are no figure, with a full meter', () => {
    expect(hintBeyond('-$40k, brand +5, hype +25. Needs the Office Floor', ['-$40,000', 'Brand +5', 'Hype already full'])).toBe('Needs the Office Floor');
    expect(hintBeyond('-$40k, brand +5, hype +25. Needs the Office Floor', ['-$40,000', 'Brand +5', 'Needs the Office Floor'])).toBe('Hype +25');
    expect(hintBeyond('Hype up now, fading over the next weeks; the team loves it', ['Hype already full'])).toBe('Hype up now, fading over the next weeks; the team loves it');
  });
  it('stays whole when it names a condition', () => {
    const review = 'Brand +2 for the coverage. Then, if your best product scores 7+: brand +4, hype +10. If not: brand -3, hype -6';
    expect(hintBeyond(review, ['Brand +2', 'Hype +10'])).toBe(review);
  });
});

describe('what the screen shows yet', () => {
  it('holds income, brand and the two risk meters back from a new company', () => {
    expect(arrived(createGame({ seed: 3 }))).toEqual({ income: false, brand: false, ik: false, debt: false });
  });

  it('brings each in with what makes it matter', () => {
    const s = createGame({ seed: 3 });
    s.stats.launches = 1;
    expect(arrived(s)).toMatchObject({ income: true, brand: true, ik: false, debt: false });
    s.stats.incidents = 1;
    expect(arrived(s)).toMatchObject({ ik: true, debt: true });
  });

  it('holds the risk meters back on a start founded with Ops open', () => {
    expect(arrived(createGame({ seed: 3, eraMode: 'web2', startEra: 'web2' }))).toMatchObject({ ik: false, debt: false });
  });

  it('shows a risk that is bad before anything has broken', () => {
    const s = createGame({ seed: 3 });
    s.comprehensionDebt = 45;
    s.institutionalKnowledge = 20;
    s.chatPrompts = [{ id: 'q', resolved: false }];
    expect(arrived(s)).toMatchObject({ ik: true, debt: true });
  });
});

describe('before the first product', () => {
  it('asks for it in one row that stays, instead of saying everyone is idle', () => {
    const s = createGame({ seed: 3 });
    expect(firstWeekRows(s, needRows(s)).map((r) => [r.key, r.stays ?? false, r.go])).toEqual([['first', true, ['build']]]);
  });

  it('goes once something is being built', () => {
    const s = createGame({ seed: 3 });
    s.projects.push({ id: 'j1', kind: 'new', name: 'One' });
    expect(firstWeekRows(s, needRows(s)).map((r) => r.key)).not.toContain('first');
  });
});

describe('menus that wait to be earned', () => {
  it('hides Office and Company until they arrive, and never a menu something points at', () => {
    const s = createGame({ seed: 3 });
    expect([menuHidden(s, 'office'), menuHidden(s, 'reports'), menuHidden(s, 'build')]).toEqual([true, true, false]);
    expect(menuHidden(s, 'reports', [{ go: ['reports'] }])).toBe(false);
    s.unlocks.office = 4;
    expect(menuHidden(s, 'office')).toBe(false);
    s.tipsSeen['menu.reports'] = 2;
    expect(menuHidden(s, 'reports')).toBe(false);
  });

  it('keeps a menu opened in week 0, before anything has been built', () => {
    const s = createGame({ seed: 3 });
    s.tipsSeen['menu.reports'] = 0;
    s.tipsSeen['menu.office'] = 0;
    expect([menuHidden(s, 'office'), menuHidden(s, 'reports')]).toEqual([false, false]);
  });

  it('shows both in a save from before menus arrived', () => {
    const s = createGame({ seed: 3 });
    s.unlocks.office = 0;
    s.unlocks.company = 0;
    expect([menuHidden(s, 'office'), menuHidden(s, 'reports')]).toEqual([false, false]);
  });
});

describe('a tip', () => {
  it('comes with its moment, once, and not to a company from before tips', () => {
    const s = createGame({ seed: 3 });
    expect(dueTip(s)).toBe(null);
    s.projects.push({ id: 'j1', kind: 'new' });
    expect(dueTip(s).key).toBe('clock');
    s.tipsSeen.clock = 2;
    expect(dueTip(s)).toBe(null);
    s.stats.launches = 1;
    expect(dueTip(s).key).toBe('shipped');
    s.tipsSeen = null;
    expect(dueTip(s)).toBe(null);
  });

  it('tells of a menu when it arrives, and asks for a desk only when none is free', () => {
    const s = createGame({ seed: 3 });
    s.unlocks.office = 9;
    expect(dueTip(s).text).toBe('A third person needs a third desk.');
    s.staff.pop();
    expect(dueTip(s).text).toBe('Desks, coffee and comfort live here.');
  });
});

describe('upkeep', () => {
  const company = (role, customers) => {
    const s = createGame({ seed: 3 });
    const who = s.staff.find((p) => p.role === role);
    who.assignment = { type: 'maintenance', targetId: null };
    s.products = [{ id: 'p1', name: 'Ledger', category: 'notes', customers, status: 'live' }];
    s.ops.maintenanceShortfall = 1;
    return s;
  };
  it('asks for more only as the team on it now falls short', () => {
    expect(upkeepShort(company('engineer', 400000))).toBeGreaterThan(1);
    // The recorded shortfall is from before they were on it, and they cover the need.
    expect(upkeepShort(company('engineer', 0))).toBe(0);
    const s = company('engineer', 400000);
    s.ops.maintenanceShortfall = 0;
    expect(upkeepShort(s)).toBe(0);
    for (const p of s.staff) p.assignment = { type: 'idle', targetId: null };
    s.ops.maintenanceShortfall = 1;
    expect(upkeepShort(s)).toBe(0);
  });
  it('gives no head count where the people on it cover nothing', () => {
    expect(upkeepShort(company('designer', 0))).toBe(Infinity);
  });
});

describe('the abacus', () => {
  it('counts a bead per ten points', () => {
    expect(beadCount(0)).toBe(0);
    expect(beadCount(61)).toBe(6);
    expect(beadCount(100)).toBe(10);
  });
  it('moves the bead nearest the gap first, never over 700 ms in all', () => {
    expect(moves(3, 5).order).toEqual([3, 4]);
    expect(moves(5, 3).order).toEqual([4, 3]);
    expect(moves(0, 10).total).toBeLessThanOrEqual(700);
  });
  it('drops four or more together', () => {
    expect(moves(9, 5)).toMatchObject({ delay: 0, total: 350 });
  });
});

// The shared styles reach any element by a bare class (`.hitl .act` stacks its children), so every class the
// HUD uses starts hud-.
describe('class names in the HUD', () => {
  it('are all prefixed', () => {
    const dir = new URL('.', import.meta.url);
    const bare = [];
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.js') && !f.includes('.test.'))) {
      // Filled-in parts of a template are dropped, so only the literal class names are read.
      const src = readFileSync(new URL(file, dir), 'utf8').replace(/\$\{[^}]*\}/g, 'x');
      const used = [
        ...[...src.matchAll(/\bh\((?:[^'`()]*\? )?['`]([a-z0-9]+(?:\.[^'`]*)?)['`]/g)].flatMap((m) => m[1].split('.').slice(1)),
        ...[...src.matchAll(/(?:toggleClass\([^,]+, |classList\.(?:add|remove|toggle)\()'([^']+)'/g)].map((m) => m[1]),
      ];
      bare.push(...used.filter((c) => c && c !== 'x' && !/^(has-)?hud(-|$)/.test(c) && c !== 'btn').map((c) => `${file}: ${c}`));
    }
    expect(bare).toEqual([]);
  });
});

describe('the needs list', () => {
  const idle = (id) => ({ id, name: `${id} B`, mood: 'ok', strain: 0, skills: {}, traits: [], salary: 0, assignment: { type: 'idle' } });
  const s = (week, ids) => ({ ...createGame({ seed: 1 }), week, staff: ids.map(idle), chatPrompts: [{ id: 'p1' }, { id: 'p2', resolved: { choice: 0 } }] });
  it('lists an open Yak question', () => {
    expect(needRows(s(1, [])).map((r) => r.key)).toContain('prompt:p1');
    expect(needRows(s(1, [])).map((r) => r.key)).not.toContain('prompt:p2');
  });
  it('leaves out the person who was left, and keeps the others', () => {
    const left = (key) => key === 'idle:a';
    expect(needRows(s(1, ['a']), [], left).some((r) => r.key === 'idle')).toBe(false);
    expect(needRows(s(1, ['a', 'b']), [], left).find((r) => r.key === 'idle').leave).toEqual(['idle:b']);
    // One idle person leads to the list, where the jobs are, not to their page.
    expect(needRows(s(1, ['a', 'b']), [], left).find((r) => r.key === 'idle').go).toEqual(['staff', { tab: 'team' }]);
  });
});
