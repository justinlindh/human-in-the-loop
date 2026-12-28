import { describe, it, expect } from 'vitest';
import { runBot } from '../../src/sim/bots.js';
import { createGame } from '../../src/sim/index.js';
import { mottoLine, mottoOf, mottoSystem } from '../../src/sim/motto.js';
import { MOTTO_JOKES } from '../../src/data/motto.js';
import { TAGLINES } from '../../src/ui/founding.js';
import { B } from '../../src/sim/balance.js';
import { ERA_IDS } from '../../src/data/eras.js';
import { eraAllowsText, eraAtLeast } from '../../src/sim/eras.js';
import { saveGame, loadGame } from '../../src/save/save.js';
import { importantChat } from '../../src/yak-pacing.js';
import { makeCtx, openEverything, addProduct } from './helpers.js';

const MOTTOS = [...TAGLINES, 'no punctuation', 'Why not?', 'Go!', 'And then...', 'Say "hi"', '$& {product} $1', '.', '🚀', 'x'.repeat(48)];
const VALUES = { product: 'Notely', score: 8.4, rival: 'Goggle', model: 'Claudius' };
const isMotto = (e) => e.type === 'chat' && e.id.startsWith('motto-');

// The jokes a game tells, in order.
function told(bot, seed, founding, weeks = 1040) {
  const out = [];
  const run = runBot(bot, seed, weeks, { founding, onWeek: (s, events) => out.push(...events.filter(isMotto).map((e) => ({ ...e, at: s.week }))) });
  return { out, run };
}

describe('motto jokes', () => {
  it('quote any motto with punctuation that reads', () => {
    for (const { turns } of MOTTO_JOKES) {
      for (const [, text] of turns) {
        // The motto may end with its own punctuation, so none may follow the closing quotation mark but a comma.
        expect(text.replace(/\{motto\}($|,? )/, '')).not.toContain('{motto}');
        for (const motto of MOTTOS) {
          const line = mottoLine(text, VALUES, motto);
          expect(line).not.toMatch(/undefined|[^."]\."[ ,]/);
          if (text.includes('{motto}')) expect(line.split('"')).toHaveLength(3);
        }
      }
    }
    expect(mottoLine('We say {motto} a lot.', {}, 'Small team, big opinions.')).toBe('We say "Small team, big opinions" a lot.');
    expect(mottoLine('It says: {motto}', {}, 'Small team, big opinions.')).toBe('It says: "Small team, big opinions."');
    expect(mottoLine('We say {motto} a lot.', {}, 'Say "hi" for $& {product}')).toBe('We say "Say \'hi\' for $& {product}" a lot.');
    expect(mottoLine('We say {motto} a lot.', {}, 'And then...')).toBe('We say "And then..." a lot.');
  });

  it('fit every era, but for the one about an AI model', () => {
    const s = openEverything(createGame({ seed: 1 }));
    addProduct(s);
    s.stats.launches = 1;
    for (const id of ['preinternet', 'dotcom', 'web2', ...ERA_IDS]) {
      s.era = { id, since: 0 };
      for (const { id: joke, on, turns } of MOTTO_JOKES) {
        // The one about an AI model waits for the first era that has them.
        const fits = on !== 'model' || eraAtLeast(s, 'chatgbt');
        expect([joke, id, turns.every(([, text]) => eraAllowsText(s, text))]).toEqual([joke, id, fits]);
      }
    }
  });

  it('never name the day, since the feed may show one weeks after its moment', () => {
    for (const { turns } of MOTTO_JOKES) for (const [, text] of turns) expect(text).not.toMatch(/\b(first day|today|tonight|yesterday|tomorrow|this (morning|week))\b/i);
  });

  it('are never told by a company without a motto', () => {
    for (const tagline of ['', '   ']) expect(told('balanced', 3, { tagline }).out).toEqual([]);
    expect(mottoOf({})).toBe('');
  });

  it('come up a few times in a whole game, each once and never within a year of the last', () => {
    for (const [bot, seed] of [['balanced', 1], ['sensible', 2], ['follower', 3]]) {
      const { out, run } = told(bot, seed, { tagline: TAGLINES[1] });
      const roots = out.filter((e) => !e.replyTo);
      expect(roots.length).toBeGreaterThan(0);
      expect(roots[0].week).toBeGreaterThanOrEqual(B.motto.fromWeek);
      expect(new Set(roots.map((e) => e.id)).size).toBe(roots.length);
      roots.slice(1).forEach((e, i) => expect(e.week - roots[i].week).toBeGreaterThanOrEqual(B.motto.gapWeeks));
      // An important post, or any in #wins or #incidents, would light the unread badge.
      expect(out.filter(importantChat)).toEqual([]);
      // The first line of a joke, and only that, asks the feed to start it before other ordinary conversations.
      expect(out.filter((e) => e.rare === true)).toEqual(roots);
      expect(out.filter((e) => e.replyTo && 'rare' in e)).toEqual([]);
      for (const e of out.filter((x) => x.replyTo)) expect(roots.map((r) => r.id)).toContain(e.replyTo);
      expect(run.state.flags.motto.told).toHaveLength(roots.length);
      const files = new Map();
      const storage = { getItem: (k) => files.get(k) ?? null, setItem: (k, v) => files.set(k, v), removeItem: (k) => files.delete(k) };
      saveGame(run.state, storage);
      expect(loadGame(storage).state.flags.motto).toEqual(run.state.flags.motto);
    }
  }, 60000);

  it('change nothing else in the game', () => {
    const plain = (s) => {
      const { motto, ...flags } = s.flags;
      return { ...s, flags, founding: { ...s.founding, tagline: '' }, chatLog: s.chatLog.filter((e) => !isMotto(e)) };
    };
    for (const startEra of ['classic', 'preinternet']) {
      const week = { with: [], without: [] };
      const play = (key, tagline) => runBot('balanced', 5, 700, { founding: { startEra, tagline },
        onWeek: (s, events) => week[key].push([s.rng.s, s.cash, JSON.stringify(events.filter((e) => !isMotto(e)))]) }).state;
      const a = plain(play('with', 'Made by people, mostly.'));
      const b = plain(play('without', ''));
      expect(week.with).toEqual(week.without);
      // The log holds the last lines only, so a game with jokes in it reaches a little less far back.
      expect(b.chatLog.slice(-a.chatLog.length)).toEqual(a.chatLog);
      expect({ ...a, chatLog: null }).toEqual({ ...b, chatLog: null });
    }
  }, 60000);

  it('need the person they are about', () => {
    const s = openEverything(createGame({ seed: 1, tagline: 'Go!' }));
    addProduct(s);
    s.week = B.motto.oldWeeks;
    s.staff.forEach((p) => { p.mood = p.founder ? 'away' : p.mood; });
    for (; s.week < B.motto.oldWeeks + 60; s.week++) mottoSystem(makeCtx(s));
    expect(s.flags.motto?.told ?? []).not.toContain('four_seconds');
  });

  it('bring out the moving box after a move, not after an HQ extension', () => {
    const toldAt = (expansion) => {
      const s = openEverything(createGame({ seed: 1, tagline: 'Go!' }));
      s.office.expansion = expansion;
      for (s.week = B.motto.fromWeek; s.week < B.motto.fromWeek + 60; s.week++) {
        s.flags.officeMovedWeek = s.week;
        delete s.flags.motto;
        mottoSystem(makeCtx(s));
        if (s.flags.motto?.told.includes('fragile')) return true;
      }
      return false;
    };
    expect(toldAt(0)).toBe(true);
    expect(toldAt(1)).toBe(false);
  });
});
