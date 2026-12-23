import { describe, it, expect } from 'vitest';
import { applyEffects } from '../../src/sim/effects.js';
import { decisionVars } from '../../src/sim/events.js';
import { makeCtx } from '../../src/sim/registry.js';
import { setMission } from '../../src/sim/purpose.js';
import { runBot } from '../../src/sim/bots.js';
import { loadGame, SAVE_KEY } from '../../src/save/save.js';
import { EVENTS } from '../../src/data/events.js';
import { classicGame, addStaff } from './helpers.js';

const HOLE = /\{[a-zA-Z_]+\}/;
const rival = { name: 'Quietly', founderName: 'Bram Voss', strength: 40 };
const purposeEffects = (id) => EVENTS[id].choices.find((c) => c.effects.purpose).effects;

function company() {
  const s = classicGame();
  setMission(s, 'people');
  s.rival = { ...rival };
  return s;
}

describe('the titles the Purpose card keeps', () => {
  it("names the rival, as the decision did", () => {
    const s = company();
    const ctx = makeCtx(s);
    applyEffects(ctx, purposeEffects('rival_megaround'), null, 'rival_megaround', decisionVars(s, ctx.rng, null));
    expect(s.purpose.tests.at(-1).text).toBe('Quietly raised a mega-round');
  });

  it('names the person the decision was about', () => {
    const s = company();
    const p = addStaff(s, 'engineer', 'mid');
    const ctx = makeCtx(s);
    applyEffects(ctx, purposeEffects('ceo_replace_support'), p.id, 'ceo_replace_support', decisionVars(s, ctx.rng, p.id));
    expect(s.purpose.tests.at(-1).text).toBe(`${p.name} has an idea`);
  });

  it('fills the title in without the decision\'s own values, and leaves the dice alone', () => {
    const s = company();
    const before = JSON.stringify(s.rng);
    applyEffects(makeCtx(s), { purpose: { people: 3 } }, null, 'rival_megaround');
    expect(s.purpose.tests.at(-1).text).toBe('Quietly raised a mega-round');
    expect(JSON.stringify(s.rng)).toBe(before);
  });

  it('fills in a title that an older save kept raw', () => {
    const s = company();
    s.purpose.tests = [
      { week: 0, text: '{rival} raised a mega-round', delta: 3 },
      { week: 0, text: '{name} has an idea', delta: -8 },
      { week: 0, text: 'The Plateau', delta: 2 },
    ];
    const map = new Map([[SAVE_KEY, JSON.stringify(s)]]);
    const loaded = loadGame({ getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) });
    expect(loaded.ok).toBe(true);
    expect(loaded.state.purpose.tests.map((t) => t.text)).toEqual(['Quietly raised a mega-round', 'Someone has an idea', 'The Plateau']);
  });
});

// The strings with a placeholder left in, with where they sit. Two kinds of text are kept raw on purpose: the lists
// of recently used lines, which nobody sees, and the effects of a scheduled event, filled in when it comes due.
function raw(x, at, out) {
  if (typeof x === 'string') { if (HOLE.test(x)) out.add(`${at}: ${x}`); return; }
  if (!x || typeof x !== 'object') return;
  for (const [k, v] of Object.entries(x)) {
    const path = `${at}.${Array.isArray(x) ? '#' : k}`;
    if (!/^state\.(flags\.(recentChat|standupRecent|standupRecentBy|talk\.recent)|scheduled\.#\.payload\.effects)$/.test(path)) raw(v, path, out);
  }
}

describe('whole games', () => {
  it('leave no placeholder in anything they keep or say', () => {
    const found = new Set();
    const titles = new Set();
    for (const [bot, startEra] of [['sensible', 'classic'], ['follower', 'preinternet'], ['trusting', 'web2'], ['sensible', 'agents']]) {
      runBot(bot, 1, 520, { founding: { startEra }, onWeek: (s, events) => {
        raw(s, 'state', found);
        raw(events, 'events', found);
        for (const t of s.purpose?.tests ?? []) titles.add(t.text);
      } });
    }
    expect([...found]).toEqual([]);
    // The rival's round is among the decisions these games keep, so the check has a title to look at.
    expect([...titles].some((t) => t.endsWith('raised a mega-round'))).toBe(true);
  }, 120000);
});
