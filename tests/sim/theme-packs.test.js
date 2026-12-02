import { describe, it, expect } from 'vitest';
import { createGame, dispatch, tick } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { raiseDecision, eventFitsEra } from '../../src/sim/events.js';
import { projectsSystem } from '../../src/sim/projects.js';
import { startOutage, clearOutage } from '../../src/sim/incidents.js';
import { newInventory } from '../../src/sim/boxed.js';
import { runBot } from '../../src/sim/bots.js';
import { featsSystem, packOn, packAllows } from '../../src/sim/packs.js';
import { EVENTS } from '../../src/data/events.js';
import { RUNNING_JOKES } from '../../src/data/talk.js';
import { periodCopy } from '../../src/data/period-content.js';
import { RESEARCH } from '../../src/data/research.js';
import { PACKS, BASE_PACKS, FEATS, INCIDENT_ROOM_LINES, RIVAL_TROPHY_LINES } from '../../src/data/packs.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { UNLOCKS_KEY, loadUnlocks, unlockedPacks, recordFeat, resetUnlocks } from '../../src/save/unlocks.js';
import { openEverything, addProduct, pinPacing } from './helpers.js';

pinPacing({ quietEvents: false, askQueue: false, askExpiry: false });

const BASE = ['cubicle_classics', 'incubator_season'];
const ALL = PACKS.map((p) => p.id);
const company = (packs, seed = 1) => openEverything(createGame({ seed, packs }));
const feats = (events) => events.filter((e) => e.type === 'featEarned').map((e) => e.featId);
const runFeats = (s) => { const ctx = makeCtx(s); featsSystem(ctx); return ctx.events; };
const posts = (events) => events.filter((e) => e.type === 'chat').map((e) => e.text);

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

describe('issue #547: founding packs', () => {
  it('founds with the two base packs when none are asked for', () => {
    expect(BASE_PACKS).toEqual(BASE);
    expect(createGame({ seed: 3 }).founding.packs).toEqual(BASE);
    expect(createGame({ seed: 3, packs: undefined }).founding.packs).toEqual(BASE);
  });

  it('keeps the packs asked for, known ids only, once each, in pack order', () => {
    expect(createGame({ seed: 3, packs: [] }).founding.packs).toEqual([]);
    expect(createGame({ seed: 3, packs: ['rival_trophies', 'nope', 'cubicle_classics', 'rival_trophies'] }).founding.packs)
      .toEqual(['cubicle_classics', 'rival_trophies']);
    expect(createGame({ seed: 3, packs: ALL }).founding.packs).toEqual(ALL);
  });

  it('loads a save without packs with the base packs, and keeps the packs a save started with', () => {
    const storage = memoryStorage();
    const old = createGame({ seed: 4 });
    delete old.founding.packs;
    saveGame(old, storage);
    expect(loadGame(storage).state.founding.packs).toEqual(BASE);
    const mine = createGame({ seed: 4, packs: ['incident_room'] });
    saveGame(mine, storage);
    expect(loadGame(storage).state.founding.packs).toEqual(['incident_room']);
  });

  it('bots found with the base packs', () => {
    expect(runBot('balanced', 2, 3).state.founding.packs).toEqual(BASE);
  });

  it('lists every gated event, each one real and in one pack only', () => {
    const listed = PACKS.flatMap((p) => p.events);
    expect(new Set(listed).size).toBe(listed.length);
    for (const id of listed) expect(EVENTS[id], id).toBeTruthy();
    expect(PACKS.find((p) => p.id === 'incubator_season').events).toContain('oat_milk');
    for (const p of PACKS.filter((x) => !x.base)) expect(FEATS[p.feat]?.pack, p.id).toBe(p.id);
  });
});

describe('issue #547: a pack switched off takes its events with it', () => {
  for (const pack of PACKS.filter((p) => p.events.length)) {
    it(`${pack.id} off: its events never fit, raise or queue`, () => {
      const off = company(ALL.filter((id) => id !== pack.id));
      const on = company(ALL);
      for (const id of pack.events) {
        expect(packAllows(off, id), id).toBe(false);
        expect(packAllows(on, id), id).toBe(true);
        for (const era of ['classic', 'chatgbt', 'agents', 'consolidation', 'plateau']) {
          off.era = { id: era, since: 0 };
          expect(eventFitsEra(off, EVENTS[id]), `${id} in ${era}`).toBe(false);
        }
        off.pendingDecision = null;
        expect(raiseDecision(makeCtx(off), id, off.staff[0].id), id).toBe(false);
        expect(off.pendingDecision).toBeNull();
      }
    });
  }

  it('leaves events outside every pack alone', () => {
    const s = company([]);
    expect(packAllows(s, 'ransomware')).toBe(true);
    expect(raiseDecision(makeCtx(s), 'ransomware', null)).toBe(true);
  });

  it('drops the tabs-or-spaces running joke when Incubator Season is off', () => {
    const joke = RUNNING_JOKES.find((j) => j.then === 'tabs_or_spaces');
    expect(joke.pack).toBe('incubator_season');
    let onRuns = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const off = createGame({ seed, packs: ['cubicle_classics'] });
      tick(off);
      expect(Object.keys(off.flags.talk.jokes), `seed ${seed}`).not.toContain(joke.id);
      const on = createGame({ seed });
      tick(on);
      if (joke.id in on.flags.talk.jokes) onRuns++;
    }
    expect(onRuns).toBeGreaterThan(0);
  });

  it('keeps Squish and its effects, and gates only its name and launch post', () => {
    for (const [packs, name, scored] of [[BASE, 'Squish', true], [['cubicle_classics'], 'Compression Tuning', false]]) {
      const s = company(packs);
      expect(periodCopy(s, 'research', RESEARCH.squish).name).toBe(name);
      expect(periodCopy(s, 'research', RESEARCH.squish).effect).toEqual(RESEARCH.squish.effect);
      s.research.done.push('ci_cd');
      s.cash = 1e7;
      const r = dispatch(s, { type: 'startProject', kind: 'research', researchId: 'squish' });
      expect(r.ok, r.reason).toBe(true);
      const j = s.projects.at(-1);
      expect(j.name).toBe(name);
      const ctx = makeCtx(s);
      const pts = { features: 1e4, reliability: 1e4, polish: 1e4, novelty: 1e4 };
      ctx.weekEffort = { [j.id]: pts }; ctx.weekStats = { [j.id]: pts }; ctx.contributors = {};
      projectsSystem(ctx);
      expect(s.research.done).toContain('squish');
      const wins = ctx.events.filter((e) => e.type === 'chat' && e.channel === 'wins').map((e) => e.text);
      expect(wins.some((t) => t.includes('Squish Score')), wins.join('\n')).toBe(scored);
      if (!scored) expect(wins).toEqual(['Compression Tuning shipped. Internal tools are the best tools.']);
      if (!scored) expect(JSON.stringify(ctx.events)).not.toMatch(/Squish/);
    }
  });
});

describe('issue #547: feats', () => {
  const rival = (status) => ({ name: 'Rivo', founderName: 'Dana', logoColor: '#e5484d', categoryId: 'crm', strength: 50, status });

  it('outlasted_rival: once, when the rival dies or is acquired, whatever the packs', () => {
    for (const status of ['dead', 'acquired']) {
      const s = company([]);
      s.rival = rival('rising');
      expect(feats(runFeats(s))).toEqual([]);
      s.rival.status = status;
      expect(feats(runFeats(s))).toEqual(['outlasted_rival']);
      s.week++;
      expect(feats(runFeats(s))).toEqual([]);
    }
    const merged = company(BASE);
    merged.rival = rival('merged');
    expect(feats(runFeats(merged))).toEqual([]);
  });

  it('is emitted by the weekly tick', () => {
    const s = company(BASE);
    s.rival = rival('dead');
    expect(feats(tick(s))).toEqual(['outlasted_rival']);
    expect(feats(tick(s))).toEqual([]);
  });

  it('boxed_to_dotcom: a pre-internet start that shipped a boxed product and reached Dot-com', () => {
    const boxed = (s) => { const p = addProduct(s); p.angle = 'boxed'; p.boxed = newInventory(); };
    const pre = createGame({ seed: 5, startEra: 'preinternet' });
    boxed(pre);
    expect(feats(runFeats(pre))).toEqual([]);
    pre.era = { id: 'dotcom', since: pre.week };
    expect(feats(runFeats(pre))).toEqual(['boxed_to_dotcom']);
    expect(feats(runFeats(pre))).toEqual([]);

    const noBox = createGame({ seed: 5, startEra: 'preinternet' });
    noBox.era = { id: 'dotcom', since: noBox.week };
    expect(feats(runFeats(noBox))).toEqual([]);

    const classic = company(BASE);
    boxed(classic);
    classic.era = { id: 'web2', since: classic.week };
    expect(feats(runFeats(classic))).toEqual([]);
  });

  describe('restored_from_backup', () => {
    const choice = (label) => EVENTS.ransomware.choices.findIndex((c) => c.label === label);
    function breach(s) {
      const p = addProduct(s);
      const ctx = makeCtx(s);
      startOutage(ctx, { productId: p.id, kind: 'ransomware', severity: 4 });
      s.pendingDecision = null;
      expect(raiseDecision(makeCtx(s), 'ransomware', p.id)).toBe(true);
    }
    const answer = (s, label) => dispatch(s, { type: 'resolveDecision', choice: choice(label) }).events;
    const recover = (s) => { const ctx = makeCtx(s); clearOutage(ctx, ''); return ctx.events; };

    it('is earned when the ransomware outage clears after a restore', () => {
      const s = company([]);
      breach(s);
      expect(feats(answer(s, 'Restore from backups'))).toEqual([]);
      expect(feats(recover(s))).toEqual(['restored_from_backup']);
      breach(s);
      answer(s, 'Restore from backups');
      expect(feats(recover(s))).toEqual([]);
    });

    it('is not earned by paying', () => {
      const s = company(BASE);
      s.cash = 1e7;
      breach(s);
      answer(s, 'Pay the ransom');
      expect(feats(recover(s))).toEqual([]);
    });

    it('is not carried from a restore whose outage never recovered to a later paid breach', () => {
      const s = company(BASE);
      s.cash = 1e7;
      breach(s);
      answer(s, 'Restore from backups');
      s.outage = null;
      breach(s);
      answer(s, 'Pay the ransom');
      expect(feats(recover(s))).toEqual([]);
    });

    it('is earned at the restore when the breach took nothing down', () => {
      const s = company(BASE);
      s.pendingDecision = null;
      expect(raiseDecision(makeCtx(s), 'ransomware', null)).toBe(true);
      expect(feats(answer(s, 'Restore from backups'))).toEqual(['restored_from_backup']);
    });
  });
});

describe('issue #547: Yak lines for the earned packs', () => {
  function outage(s) {
    const p = s.products[0] ?? addProduct(s);
    const ctx = makeCtx(s);
    startOutage(ctx, { productId: p.id, kind: 'db_wipe', severity: 3 });
    const said = posts(ctx.events);
    clearOutage(makeCtx(s), '');
    s.week++;
    return said;
  }

  it('Incident Room: one war-room line per outage, each line once', () => {
    expect(INCIDENT_ROOM_LINES).toHaveLength(3);
    const s = company(['incident_room']);
    const said = [];
    for (let i = 0; i < 5; i++) said.push(...outage(s).filter((t) => INCIDENT_ROOM_LINES.includes(t)));
    expect(said).toEqual(INCIDENT_ROOM_LINES);
    const off = company(BASE);
    for (let i = 0; i < 3; i++) expect(outage(off).filter((t) => INCIDENT_ROOM_LINES.includes(t))).toEqual([]);
  });

  it('Rival Trophies: a line on each of the first two anniversaries of outlasting the rival', () => {
    expect(RIVAL_TROPHY_LINES).toHaveLength(2);
    const lines = RIVAL_TROPHY_LINES.map((t) => t.replaceAll('{rival}', 'Rivo'));
    for (const [packs, expected] of [[['rival_trophies'], lines], [BASE, []]]) {
      const s = company(packs);
      s.rival = { name: 'Rivo', founderName: 'Dana', logoColor: '#e5484d', categoryId: 'crm', strength: 50, status: 'dead' };
      const start = s.week;
      const said = [];
      for (let w = 0; w <= 160; w++) {
        s.week = start + w;
        said.push(...posts(runFeats(s)).filter((t) => t.includes('Rivo')));
      }
      expect(said).toEqual(expected);
    }
  });

  it('packOn reads the founding packs', () => {
    const s = company(['incident_room']);
    expect(packOn(s, 'incident_room')).toBe(true);
    expect(packOn(s, 'cubicle_classics')).toBe(false);
  });
});

describe('issue #547: the unlock record', () => {
  it('starts empty, and every company can use the base packs', () => {
    const storage = memoryStorage();
    expect(loadUnlocks(storage)).toEqual({ packs: [] });
    expect(unlockedPacks(storage)).toEqual(BASE);
  });

  it('records the pack a feat earns once, and resets', () => {
    const storage = memoryStorage();
    expect(recordFeat(storage, 'outlasted_rival')).toBe('rival_trophies');
    expect(recordFeat(storage, 'outlasted_rival')).toBeNull();
    expect(recordFeat(storage, 'nope')).toBeNull();
    expect(recordFeat(storage, 'boxed_to_dotcom')).toBe('throwback');
    expect(loadUnlocks(storage)).toEqual({ packs: ['throwback', 'rival_trophies'] });
    expect(JSON.parse(storage.getItem(UNLOCKS_KEY))).toEqual({ packs: ['throwback', 'rival_trophies'] });
    expect(unlockedPacks(storage)).toEqual([...BASE, 'throwback', 'rival_trophies']);
    resetUnlocks(storage);
    expect(loadUnlocks(storage)).toEqual({ packs: [] });
    expect(unlockedPacks(storage)).toEqual(BASE);
  });

  it('reads a damaged record as empty, and drops ids it does not know', () => {
    const storage = memoryStorage();
    storage.setItem(UNLOCKS_KEY, '{nope');
    expect(loadUnlocks(storage)).toEqual({ packs: [] });
    storage.setItem(UNLOCKS_KEY, JSON.stringify({ packs: ['incident_room', 'cubicle_classics', 'gone', 7] }));
    expect(loadUnlocks(storage)).toEqual({ packs: ['incident_room'] });
  });

  it('survives storage that throws', () => {
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
    expect(loadUnlocks(broken)).toEqual({ packs: [] });
    expect(recordFeat(broken, 'outlasted_rival')).toBeNull();
    expect(() => resetUnlocks(broken)).not.toThrow();
  });
});
