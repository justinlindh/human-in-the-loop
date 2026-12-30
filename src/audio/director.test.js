import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createDirector, voiceBank, bedSeconds } from './director.js';
import { ASSETS } from './loader.js';
import { BUSES, CUES, ON_EVENT, UI_CUES, MUSIC, GROUP_CUES, DUCK, PLAYLIST_MIN_S, PLAYLIST_PRELOAD_S, MOMENT_CUES, musicKey, AGENTS, TRAINING, BEADS, RED, crunch, SCENE_CUES, GROUP_CHEER } from './manifest.js';
import { ROCKET_BEATS, TREE_BEATS, TREE_POPS, HEART_BEATS, TRUST_BEATS } from '../render/ambition-beats.js';
import { B } from '../sim/balance.js';

const contract = readFileSync(new URL('../contract/contract.md', import.meta.url), 'utf8');
const eventTypes = () => {
  const out = new Set();
  // A section runs to the next heading, or to the end of the file for the last one.
  const re = /#+ (SimEvent shapes|Events|Content ladder events|Speech vs (?:Yak|Slackk))[^\n]*\n([\s\S]*?)(?=\n#+ |$(?![\s\S]))/g;
  for (const m of contract.matchAll(re)) for (const t of m[2].matchAll(/type: '([a-zA-Z]+)'/g)) out.add(t[1]);
  return [...out];
};

const staff = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, mood: 'ok', meaning: 70, strain: 0, voice: { set: i % 2 ? 'masc' : 'fem', variant: i } }));
const state = (extra = {}) => ({ week: 10, era: { id: 'classic' }, staff: staff(8), ...extra });

describe('audio manifest', () => {
  it('counts someone under 40 Energy on a project as crunching', () => {
    const on = (strain) => ({ mood: 'ok', strain, assignment: { type: 'project' } });
    expect(crunch({ staff: [on(61), on(60), on(0), { mood: 'ok', strain: 90 }] })).toBe(0.25);
  });

  it('lists every contract event type in ON_EVENT', () => {
    const types = eventTypes();
    expect(types.length).toBeGreaterThan(10);
    for (const t of types) expect(ON_EVENT, t).toHaveProperty(t);
  });
  it('points every cue at a real bus and every UI cue at a real cue', () => {
    for (const [id, c] of Object.entries(CUES)) {
      expect(BUSES, id).toHaveProperty(c.bus);
      expect(c.files.length, id).toBeGreaterThan(0);
      if (c.duck) expect(DUCK, id).toHaveProperty(c.duck);
    }
    for (const id of Object.values(UI_CUES)) expect(CUES, id).toHaveProperty(id);
    for (const r of Object.values(ON_EVENT)) if (typeof r === 'string') expect(CUES, r).toHaveProperty(r);
    for (const g of Object.values(GROUP_CUES)) expect(DUCK).toHaveProperty(g.duck);
    for (const era of ['classic', 'chatgbt', 'agents', 'consolidation', 'plateau', 'title']) expect(MUSIC).toHaveProperty(era);
  });
});

describe('audio director', () => {
  it('is deterministic for a fixed input', () => {
    const run = () => {
      const d = createDirector({ seed: 3 });
      const s = state();
      return [...d.update(s, 0, {}), ...d.events([{ type: 'launch', productId: 'p1' }, { type: 'hire', staffId: 's2' }], s, 1), ...d.poke('s3', s, 2)];
    };
    expect(run()).toEqual(run());
  });

  it('plays a burst of the same event once per batch and honours cooldowns', () => {
    const d = createDirector();
    const s = state();
    const burst = Array.from({ length: 10 }, () => ({ type: 'bubble', staffId: 's1' }));
    const a = d.events(burst, s, 1).filter((c) => c.cue === 'sfx.bubble');
    const b = d.events(burst, s, 1.05).filter((c) => c.cue === 'sfx.bubble');
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(0);
  });

  it('keeps each bus within its voice limit', () => {
    const d = createDirector();
    const s = state();
    let sfx = 0;
    for (let i = 0; i < 20; i++) sfx += d.events([{ type: 'incident', caught: true }, { type: 'award', text: 'x' }, { type: 'toast', tone: 'bad', text: `b${i}` }], s, 1 + i * 0.001).filter((c) => c.op === 'play' && c.bus === 'sfx').length;
    expect(sfx).toBeLessThanOrEqual(BUSES.sfx.limit);
  });

  it('cheers a launch with one recorded crowd cheer, under a cheer duck', () => {
    for (const quality of ['high', 'low']) {
      const cmds = createDirector({ quality }).events([{ type: 'launch', productId: 'p1' }], state(), 5);
      expect(cmds.filter((c) => c.cue === 'voice.cheer')).toEqual([expect.objectContaining({ file: GROUP_CUES.launch.file, bus: 'voice' })]);
      expect(cmds.filter((c) => c.cue === 'voice.bark' || c.cue === 'voice.crowd')).toEqual([]);
      expect(cmds.filter((c) => c.op === 'duck' && c.key === 'cheer').map((c) => c.on)).toEqual([true, false]);
    }
  });

  it('barks on a click with the person\'s own bank, once per cooldown', () => {
    const d = createDirector();
    const s = state();
    const first = d.poke('s3', s, 1);
    expect(first).toHaveLength(1);
    expect(first[0].file).toBe(`voice/${voiceBank(s.staff[3])}`);
    expect(d.poke('s3', s, 1.2)).toHaveLength(0);
    expect(d.poke('s3', s, 3)).toHaveLength(1);
    const tired = createDirector().poke('s1', { staff: [{ ...s.staff[1], strain: 80 }] }, 0)[0];
    expect(['tired', 'sighing']).toContain(tired.emotion);
  });

  it('starts the era bed, waits for the era card before crossfading, and drops music under a pause', () => {
    const d = createDirector();
    const s = state();
    const first = d.update(s, 0, {});
    expect(first.find((c) => c.op === 'music')).toMatchObject({ era: 'classic' });
    const s2 = state({ era: { id: 'chatgbt' } });
    d.events([{ type: 'era', eraId: 'chatgbt' }], s2, 10);
    expect(d.update(s2, 10.1, { menuPause: true }).find((c) => c.op === 'music')).toBeUndefined();
    const paused = d.update(s2, 10.2, { menuPause: true }).concat(d.update(s2, 10.1, { menuPause: true }));
    expect(d.musicState.lowpass).toBe(900);
    const after = d.update(s2, 12, {});
    expect(after.find((c) => c.op === 'music')).toMatchObject({ era: 'chatgbt' });
    expect(d.musicState.lowpass).toBe(null);
    expect(paused).toBeDefined();
  });

  it('keeps ambient barks rare: at most one per 30 s of play', () => {
    const d = createDirector();
    const s = state();
    let barks = 0;
    for (let t = 0; t < 600; t += 0.1) barks += d.update(s, t, { speed: 1, running: true }).filter((c) => c.cue === 'voice.bark').length;
    expect(barks).toBeGreaterThan(5);
    expect(barks).toBeLessThanOrEqual(20);
  });

  it('never barks on speech bubbles or Yak lines', () => {
    const d = createDirector();
    const cmds = d.events([{ type: 'say', staffId: 's1', text: 'hi' }, { type: 'chat', from: 'x', text: 'y' }], state(), 1);
    expect(cmds.filter((c) => c.cue === 'voice.bark')).toHaveLength(0);
  });

  it('muffles the music when the game is paused by speed 0, as for a menu', () => {
    const d = createDirector();
    const s = state();
    d.update(s, 0, { speed: 1, running: true });
    expect(d.musicState.lowpass).toBe(null);
    d.update(s, 1, { speed: 0, running: true });
    expect(d.musicState.lowpass).toBe(900);
    expect(d.musicState.level).toBe(0.5);
    d.update(s, 2, { speed: 1, running: true });
    expect(d.musicState.lowpass).toBe(null);
  });

  it('cheers only a new product, at most once per cooldown, even in a burst of launches', () => {
    const d = createDirector();
    const products = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, version: i % 3 === 0 ? 1 : 2 }));
    const s = state({ products });
    let cheers = 0, stingers = 0;
    for (let i = 0; i < 12; i++) {
      const cmds = d.events([{ type: 'launch', productId: `p${i}` }], s, 10 + i * 3, { speed: 1 });
      if (cmds.some((c) => c.op === 'duck' && c.key === 'cheer' && c.on)) cheers++;
      if (cmds.some((c) => c.cue === 'stinger.launch_short')) stingers++;
    }
    expect(stingers).toBe(4);   // p0, p3, p6, p9 are version 1; updates get a small chime instead
    expect(cheers).toBe(1);     // all within 36 s: the cooldown allows one
    // An update never cheers, even after the cooldown.
    const later = d.events([{ type: 'launch', productId: 'p1' }], s, 500, { speed: 1 });
    expect(later.some((c) => c.cue === 'voice.cheer')).toBe(false);
    expect(d.events([{ type: 'launch', productId: 'p0' }], s, 500).some((c) => c.cue === 'voice.cheer')).toBe(true);
  });

  it('does not cheer when a game starts or loads from the title', () => {
    const d = createDirector();
    const s = state();
    d.update(s, 0, { title: true });
    expect(d.musicState.era).toBe('title');
    const start = d.update(s, 1, { speed: 1, running: true });
    expect(start.find((c) => c.op === 'music')).toMatchObject({ era: 'classic' });
    expect(start.filter((c) => c.cue === 'voice.bark')).toHaveLength(0);
  });

  it('does not cheer an era it first sees after a trip back to the title, for a new game or a load', () => {
    const cheered = (cmds) => cmds.some((c) => c.op === 'duck' && c.key === 'cheer' && c.on);
    for (const next of ['classic', 'agents']) {
      const d = createDirector();
      d.update(state({ era: { id: 'chatgbt' } }), 0, { speed: 1, running: true });
      d.update(state({ era: { id: 'chatgbt' } }), 30, { speed: 1, running: true });
      d.update(state({ era: { id: 'chatgbt' } }), 40, { title: true });
      const s = state({ era: { id: next } });
      expect(cheered(d.update(s, 41, { speed: 1, running: true }))).toBe(false);
      expect(cheered(d.update(s, 50, { speed: 1, running: true }))).toBe(false);
    }
  });

  it('keeps single barks to VOICE.maxSingle at once', () => {
    const d = createDirector();
    const s = state();
    const out = ['s1', 's2', 's3', 's4'].flatMap((id) => d.poke(id, s, 1));
    expect(out.filter((c) => c.cue === 'voice.bark').length).toBe(2);
  });

  it('sends off a warm exit warmly and a burnout with a sigh', () => {
    const s = state();
    const play = (e) => createDirector().events([{ type: 'resign', staffId: 's2', ...e }], s, 5);
    for (const reason of ['moved_on', 'retired', 'poached']) {
      const c = play({ fired: false, reason });
      expect(c.find((x) => x.op === 'play' && x.bus === 'sfx')?.cue, reason).toBe('sfx.farewell');
      expect(c.find((x) => x.cue === 'voice.bark')?.emotion, reason).toBe('happy');
    }
    for (const e of [{ fired: false, reason: 'burnout' }, { fired: false }]) {
      const c = play(e);
      expect(c.find((x) => x.op === 'play' && x.bus === 'sfx')?.cue).toBe('sfx.resign');
      expect(c.find((x) => x.cue === 'voice.bark')?.emotion).toBe('sighing');
    }
    expect(play({ fired: true, reason: 'fired' }).filter((x) => x.op === 'play')).toHaveLength(0);
  });

  it('marks an outage starting and ending, and a door under hires and departures', () => {
    const d = createDirector();
    const s = state();
    d.update(s, 0, { speed: 1 });
    expect(d.update({ ...s, outage: { productId: 'p1' } }, 1, { speed: 1 }).some((c) => c.cue === 'sfx.outage')).toBe(true);
    expect(d.update(s, 20, { speed: 1 }).some((c) => c.cue === 'sfx.fixed')).toBe(true);
    expect(d.events([{ type: 'hire', staffId: 's1' }], s, 30).some((c) => c.cue === 'sfx.door')).toBe(true);
    expect(createDirector().events([{ type: 'resign', staffId: 's1', fired: true }], s, 30).some((c) => c.cue === 'sfx.door')).toBe(false);
  });

  it('sounds one alarm for an incident that opens an outage, whichever call comes first', () => {
    const incident = [{ type: 'incident', caught: false }];
    const down = { ...state(), outage: { productId: 'p1' } };
    const alarms = (cmds) => cmds.map((c) => c.cue).filter((c) => c === 'sfx.outage' || c === 'sfx.incident');
    const a = createDirector();
    a.update(state(), 0, { speed: 1 });
    expect(alarms([...a.events(incident, down, 20), ...a.update(down, 20, { speed: 1 })])).toEqual(['sfx.outage']);
    const b = createDirector();
    b.update(state(), 0, { speed: 1 });
    expect(alarms([...b.update(down, 20, { speed: 1 }), ...b.events(incident, down, 20)])).toEqual(['sfx.outage']);
    // Later incidents, the outage still on, get the short piece, spaced out.
    expect(alarms(b.events(incident, down, 30))).toEqual(['sfx.incident']);
    expect(alarms(b.events(incident, down, 31))).toEqual([]);
  });

  it('plays pets and coffee rarely, only with a pet or a coffee machine', () => {
    const d = createDirector();
    const s = state({ pets: [{ id: 'pet1', species: 'dog', ownerId: 's1' }], office: { placed: [{ itemId: 'espresso' }] } });
    let dog = 0, coffee = 0;
    for (let t = 0; t < 600; t += 0.5) {
      const c = d.update(s, t, { speed: 1, running: true });
      dog += c.filter((x) => x.cue === 'sfx.dog').length;
      coffee += c.filter((x) => x.cue === 'sfx.coffee').length;
    }
    expect(dog).toBeGreaterThanOrEqual(2);
    expect(dog).toBeLessThanOrEqual(7);
    expect(coffee).toBeGreaterThanOrEqual(1);
    expect(coffee).toBeLessThanOrEqual(5);
    const bare = createDirector();
    let none = 0;
    for (let t = 0; t < 600; t += 0.5) none += bare.update(state({ office: { placed: [{ itemId: 'water_cooler' }] } }), t, { speed: 1, running: true }).filter((x) => x.cue === 'sfx.dog' || x.cue === 'sfx.coffee').length;
    expect(none).toBe(0);
  });

  it('glugs now and then from a placed water cooler with someone in the office, and not otherwise', () => {
    const count = (s) => {
      const d = createDirector();
      let n = 0;
      for (let t = 0; t < 900; t += 0.5) n += d.update(s, t, { speed: 1, running: true }).filter((x) => x.cue === 'sfx.cooler').length;
      return n;
    };
    const glugs = count(state({ office: { placed: [{ itemId: 'water_cooler' }] } }));
    expect(glugs).toBeGreaterThanOrEqual(2);
    expect(glugs).toBeLessThanOrEqual(9);
    expect(count(state())).toBe(0);
    expect(count(state({ office: { placed: [{ itemId: 'espresso' }] } }))).toBe(0);
  });

  it('keeps the typing bed quiet, scaled by who is working, and off when paused or in lockdown', () => {
    const d = createDirector();
    const working = state({ staff: staff(4).map((p) => ({ ...p, assignment: { type: 'project' } })) });
    const loop = (cmds) => cmds.find((c) => c.op === 'loop');
    expect(loop(d.update(working, 0, { speed: 1 })).gain).toBeGreaterThan(0);
    expect(loop(d.update(working, 1, { speed: 0 })).gain).toBe(0);
    expect(loop(d.update(working, 2, { speed: 1 })).gain).toBeGreaterThan(0);
    expect(loop(d.update({ ...working, lockdown: { until: 99 }, week: 10 }, 3, { speed: 1 })).gain).toBe(0);
    expect(createDirector({ quality: 'low' }).update(working, 0, { speed: 1 }).find((c) => c.op === 'loop')).toBeUndefined();
  });

  it('plays a perk sound when a prop is in use, rate-limited', () => {
    const d = createDirector();
    expect(d.prop('foosball', 1).some((c) => c.cue === 'sfx.foosball')).toBe(true);
    expect(d.prop('foosball', 5)).toHaveLength(0);
    expect(d.prop('desk', 50)).toHaveLength(0);
  });

  it('plays a music night: one dance command with the genre track and a small cheer from the dancers after it', () => {
    const d = createDirector();
    const s = state();
    const cmds = d.events([{ type: 'incentive', staffId: 's1', reward: 'music_night', genre: 'motivational_polka', dancers: ['s2', 's3'] }], s, 10);
    const dance = cmds.find((c) => c.op === 'dance');
    expect(dance.file).toMatch(/^musicNight\/motivational_polka\/[01]$/);
    // The next music night in the same genre plays its other track, with that track's length.
    const again = d.events([{ type: 'incentive', staffId: 's1', reward: 'music_night', genre: 'motivational_polka' }], s, 60).find((c) => c.op === 'dance');
    expect(again.file).not.toBe(dance.file);
    const i = Number(again.file.split('/')[2]);
    expect(again.expect).toBe(ASSETS.musicNight.motivational_polka.tracks[i].duration);
    expect(dance.duck).toBe('dance');
    expect(dance.at).toBeCloseTo(10.4);
    // The announced length and lead come from the command, so a later frame time changes neither.
    expect(dance.startsIn).toBeCloseTo(0.4);
    expect(dance.expect).toBe(ASSETS.musicNight.motivational_polka.tracks[Number(dance.file.split('/')[2])].duration);
    expect(again.startsIn).toBeCloseTo(0.4);
    // The cheer is timed from the end of whatever buffer plays, so its offsets are small and positive.
    const [cheer] = dance.after.filter((c) => c.cue === 'voice.cheer');
    expect(cheer.at).toBeGreaterThan(0);
    expect(cheer.at).toBeLessThan(3);
    expect(dance.after.some((c) => c.op === 'duck' && c.key === 'cheer' && !c.on)).toBe(true);
    // Nothing else plays alongside: no fixed-time duck release and no reward sting.
    expect(cmds.filter((c) => c.op !== 'dance')).toHaveLength(0);
    // An unknown genre still plays a track.
    expect(createDirector().events([{ type: 'incentive', reward: 'music_night', genre: 'yodel' }], s, 1).some((c) => c.op === 'dance')).toBe(true);
  });

  it('sounds the office stinger as the new office lands, not when the move is bought', () => {
    const d = createDirector();
    expect(d.events([{ type: 'officeUpgrade' }], state(), 1).filter((c) => c.op === 'play')).toEqual([]);
    const [sting] = d.officeLanded(3.7);
    expect(sting).toMatchObject({ cue: 'stinger.office', at: 3.7, duck: 'stinger' });
  });

  it('leaves a filmed ending to the score screen, and sounds an unfilmed one from the event', () => {
    const d = createDirector();
    const over = state({ gameOver: { won: true } });
    const stings = () => d.events([{ type: 'gameOver' }], over, 1).filter((c) => c.cue === 'stinger.win');
    d.ending({ phase: 'start', won: true });
    expect(stings()).toEqual([]);
    d.ending({ phase: 'end' });
    expect(stings()).toHaveLength(1);
  });

  it('ducks the music under every stinger for the buffer, not a fixed time', () => {
    const d = createDirector();
    const s = state({ products: [{ id: 'p1', version: 1 }] });
    const evs = [{ type: 'launch', productId: 'p1' }, { type: 'era', era: 'agents' }, { type: 'award' }];
    for (const [i, e] of evs.entries()) {
      const cmds = d.events([e], s, 100 + i * 10);
      const sting = cmds.find((c) => c.op === 'play' && (c.cue.startsWith('stinger.') || c.cue === 'sfx.award'));
      expect(sting?.duck, e.type).toBe('stinger');
      expect(cmds.some((c) => c.op === 'duck' && c.key === 'stinger'), e.type).toBe(false);
    }
    const over = d.events([{ type: 'gameOver' }], { ...s, gameOver: { won: true } }, 200).find((c) => c.cue === 'stinger.win');
    expect(over.duck).toBe('stinger');
    expect(DUCK.stinger.music).toBeCloseTo(0.25);
    expect(DUCK.stinger.attack).toBeCloseTo(0.3);
    expect(DUCK.stinger.release).toBeCloseTo(1);
  });

  it('pauses the dance track while the game is paused and resumes it after', () => {
    const d = createDirector();
    const s = state();
    d.update(s, 0, { speed: 1, running: true });
    const dp = (cmds) => cmds.find((c) => c.op === 'dancePause');
    expect(dp(d.update(s, 1, { speed: 1, running: true, menuPause: true })).paused).toBe(true);
    expect(dp(d.update(s, 2, { speed: 1, running: true, menuPause: true }))).toBeUndefined();
    expect(dp(d.update(s, 3, { speed: 1, running: true })).paused).toBe(false);
    expect(dp(d.update(s, 4, { speed: 0, running: false })).paused).toBe(true);
  });

  it('preloads the genre tracks once each time the genre pick appears', () => {
    // Only genre-track preloads count here; the playlist preloads its next bed on its own.
    const genre = (cmds) => cmds.find((c) => c.op === 'preload' && c.ids.some((id) => id.startsWith('musicNight/')));
    const d = createDirector();
    const s = state();
    expect(genre(d.update(s, 0, {}))).toBeUndefined();
    const pick = { ...s, pendingDecision: { id: 'music_night_genre', options: [{ id: 'sad_lofi' }, { id: 'motivational_polka' }] } };
    const pre = genre(d.update(pick, 1, { decision: true }));
    expect(pre.ids.some((id) => /^musicNight\/sad_lofi\/\d$/.test(id))).toBe(true);
    expect(pre.ids).toHaveLength(4);
    expect(genre(d.update(pick, 2, { decision: true }))).toBeUndefined();
    // The next music night's pick loads them again, since the tracks are released after playing.
    expect(genre(d.update(s, 3, {}))).toBeUndefined();
    expect(genre(d.update(pick, 4, { decision: true }))).toBeDefined();
    // Other decisions do not.
    const other = createDirector();
    expect(genre(other.update({ ...s, pendingDecision: { id: 'layoffs', options: [{ id: 'yes' }] } }, 1, {}))).toBeUndefined();
  });

  it('spaces cheer voices apart, deals emotions without repeats, and alternates takes', () => {
    const d = createDirector({ seed: 3 });
    d.update(state(), 0, { speed: 1, running: true });
    const era = state({ era: { id: 'chatgbt' } });
    d.events([{ type: 'era', eraId: 'chatgbt' }], era, 100);
    const barks = d.update(era, 101, { speed: 1, running: true }).filter((c) => c.cue === 'voice.bark');
    expect(barks.length).toBe(GROUP_CUES.era.maxVoices);
    for (let i = 1; i < barks.length; i++) expect(barks[i].at - barks[i - 1].at).toBeGreaterThanOrEqual(GROUP_CUES.era.stagger[0] - 1e-9);
    const n = GROUP_CUES.era.emotions.length;
    // The first n voices use n different emotions.
    expect(new Set(barks.slice(0, n).map((b) => b.emotion)).size).toBe(n);
    // Voices sharing an emotion get consecutive take indexes, so a two-take bank alternates.
    const byEmotion = {};
    for (const b of barks) (byEmotion[b.emotion] ??= []).push(b.take);
    for (const takes of Object.values(byEmotion)) for (let i = 1; i < takes.length; i++) expect(takes[i] % 2).not.toBe(takes[i - 1] % 2);
  });

  it('plays the beds of an era as a playlist: switches on a loop boundary, never repeats one straight away', () => {
    const beds = { classic: ['classic/a', 'classic/b', 'classic/c'] };
    const d = createDirector({ seed: 5, beds });
    const s = state();
    const switches = [];
    let first = null;
    for (let t = 0; t <= 900; t += 0.25) {
      for (const c of d.update(s, t, { speed: 1, running: true })) {
        if (c.op !== 'music') continue;
        if (!first) first = c; else switches.push(c);
      }
    }
    expect(first.bed).toMatch(/^classic\//);
    expect(switches.length).toBeGreaterThan(2);
    let prev = first.bed;
    for (const c of switches) { expect(c.bed).not.toBe(prev); prev = c.bed; }
    // The first switch waits at least PLAYLIST_MIN_S and lands on a whole number of the first bed's loops.
    expect(switches[0].at).toBeGreaterThanOrEqual(PLAYLIST_MIN_S);
    expect(switches[0].fade).toBeGreaterThan(0);
    const loops = switches[0].at / bedSeconds('classic', first.bed);
    expect(Math.abs(loops - Math.round(loops))).toBeLessThan(1e-6);
  });

  it('keeps playlist switches on the audio clock through a 2 s hitch', () => {
    const d = createDirector({ seed: 5, beds: { classic: ['classic/a', 'classic/b', 'classic/c'] } });
    const s = state();
    let frame = 0, audio = 100;
    let first = null;
    const switches = [];
    for (let i = 0; i < 4000; i++) {
      frame += 0.25; audio += 0.25;
      // One hitch: audio time moves 2 s while frame time moves one capped step.
      if (i === 200) audio += 2;
      for (const c of d.update(s, frame, { speed: 1, running: true, audioT: audio })) {
        if (c.op !== 'music') continue;
        if (!first) { first = c; d.musicStarted(c.bed, c.at); } else switches.push({ c, audio });
      }
    }
    expect(switches.length).toBeGreaterThan(1);
    for (const { c, audio: seenAt } of switches) expect(c.at).toBeGreaterThanOrEqual(seenAt);
    const loops = (switches[0].c.at - first.at) / bedSeconds('classic', first.bed);
    expect(Math.abs(loops - Math.round(loops))).toBeLessThan(1e-6);
  });

  it('sounds the fridge door once each way, and hums only while it is open and the game runs', () => {
    const d = createDirector();
    const s = { eraId: 'classic', office: { props: [], placed: [] }, staff: [] };
    const hum = (t, running = true) => d.update(s, t, { speed: running ? 1 : 0, running }).filter((c) => c.op === 'loop' && c.id === 'sfx/fridge_hum').map((c) => c.gain);
    expect(hum(1)).toEqual([]);
    expect(d.fridge({ open: true }, 2).map((c) => c.cue)).toEqual(['sfx.fridgeOpen']);
    expect(d.fridge({ open: true }, 2.1)).toEqual([]);
    expect(hum(3)).toEqual([0.3]);
    expect(hum(4, false)).toEqual([0]);
    expect(hum(5)).toEqual([0.3]);
    expect(d.fridge({ open: false }, 6).map((c) => c.cue)).toEqual(['sfx.fridgeClose']);
    expect(hum(7)).toEqual([0]);
    expect(d.fridge({ open: false }, 8)).toEqual([]);
    // A new company while the door is open: its fridge starts shut.
    d.fridge({ open: true }, 9);
    expect(hum(10)).toEqual([0.3]);
    const next = { ...s };
    expect(d.update(next, 11, { speed: 1, running: true }).filter((c) => c.id === 'sfx/fridge_hum').map((c) => c.gain)).toEqual([0]);
    expect(d.fridge({ open: true }, 12).map((c) => c.cue)).toEqual(['sfx.fridgeOpen']);
  });

  it('scores the sledgehammer parody: a looping drone, a sting on the run, a shatter on the screen hit', () => {
    const key = 'open_plan_office', id = 'm1';
    const plays = (cmds) => cmds.filter((c) => c.op === 'play').map((c) => c.cue);
    const loops = (cmds) => cmds.filter((c) => c.op === 'loop');
    const d = createDirector();
    // The moment's own start plays nothing (today's staging emits it with no screen); the screen beat starts the drone.
    expect(d.moment({ key, id, phase: 'start' }, 10)).toEqual([]);
    expect(loops(d.moment({ key, id, phase: 'beat', beat: 'screen' }, 10.5))).toMatchObject([{ id: 'sfx/sledge_leader', bus: 'sfx', gain: 0.6 }]);
    expect(loops(d.moment({ key, id, phase: 'beat', beat: 'screen' }, 11))).toEqual([]);
    expect(plays(d.moment({ key, id, phase: 'beat', beat: 'run' }, 14))).toEqual(['moment.sledge_run']);
    expect(d.moment({ key, id, phase: 'beat', beat: 'throw' }, 16)).toEqual([]);
    const hit = d.moment({ key, id, phase: 'hit', hit: 'screen' }, 16.5);
    expect(loops(hit)).toMatchObject([{ id: 'sfx/sledge_leader', gain: 0 }]);
    expect(plays(hit)).toEqual(['moment.sledge_shatter']);
    // The drone is already released: the end adds nothing, and an unknown beat or hit is silent.
    expect(d.moment({ key, id, phase: 'end' }, 20)).toEqual([]);
    expect(d.moment({ key, id, phase: 'beat', beat: 'nope' }, 21)).toEqual([]);
    // The card closing before any throw releases the drone.
    const d2 = createDirector();
    d2.moment({ key, id, phase: 'start' }, 10);
    d2.moment({ key, id, phase: 'beat', beat: 'screen' }, 10.5);
    expect(loops(d2.moment({ key, id, phase: 'end' }, 12))).toMatchObject([{ gain: 0 }]);
    // A moment that never emits the screen beat plays nothing at all.
    const d4 = createDirector();
    d4.moment({ key, id, phase: 'start' }, 10);
    expect(d4.moment({ key, id, phase: 'end' }, 12)).toEqual([]);
    // A new game clears the moment without an end: the next update releases the drone.
    const d3 = createDirector();
    d3.update(state(), 1, { speed: 1, running: true });
    d3.moment({ key, id, phase: 'start' }, 2);
    d3.moment({ key, id, phase: 'beat', beat: 'screen' }, 2.5);
    expect(loops(d3.update(state(), 3, { speed: 1, running: true }))).toMatchObject([{ id: 'sfx/sledge_leader', gain: 0 }]);
  });

  it('rings the handbell only from hitl:dealBell, never from the deal event itself', () => {
    const d = createDirector();
    const plays = (cmds) => cmds.filter((c) => c.op === 'play').map((c) => c.cue);
    const deal = (notable, extra = {}) => ({ type: 'deal', productId: 'p1', week: 1, notable, ...extra });
    const bells = [['preinternet', 'sfx.deal_bell_preinternet'], ['dotcom', 'sfx.deal_bell_dotcom'], ['web2', 'sfx.deal_bell_web2'],
      ['classic', 'sfx.deal_handbell'], ['agents', 'sfx.deal_bell_agents']];
    for (const [i, [era, cue]] of bells.entries()) {
      const s = state({ era: { id: era } });
      expect(plays(d.events([deal(true), deal(true, { boxed: true })], s, 100 + i * 100))).toEqual([]);
      expect(plays(d.dealBell({ staffId: 's1', seconds: 3 }, 100 + i * 100))).toEqual([cue]);
    }
    expect(plays(d.dealBell({ staffId: 's1' }, 500.5))).toEqual([]);
    expect(plays(d.dealBell({ staffId: 's1' }, 520))).toEqual([]);
    expect(plays(d.dealBell({ staffId: 's1' }, 531))).toEqual(['sfx.deal_bell_agents']);
    for (const [, cue] of bells) expect(CUES[cue]).toMatchObject({ bus: 'sfx', cooldown: 30, delivered: true });
    expect(CUES['sfx.sales_register']).toBeUndefined();
  });

  it('plays the feat unlock sting only when the interface asks for it, after any stinger still sounding', () => {
    const feat = { type: 'featEarned', featId: 'outlasted_rival' };
    const sting = (cmds) => cmds.find((c) => c.cue === 'stinger.feat');
    // The sim's featEarned alone is silent: the interface decides whether a pack newly unlocked.
    expect(sting(createDirector().events([feat], state(), 10))).toBeUndefined();
    expect(sting(createDirector().cue('packUnlocked', 10))).toMatchObject({ at: 10, file: 'stingers/feat', duck: 'stinger' });
    // The same batch as the era arrival that earns it: the era stinger first, then the sting.
    const batch = createDirector();
    batch.events([{ ...feat, featId: 'boxed_to_dotcom' }, { type: 'era', eraId: 'dotcom' }], state(), 10);
    expect(sting(batch.cue('packUnlocked', 10)).at).toBeCloseTo(10 + ASSETS.stingers.era_dotcom.duration);
    // A later cue, while a launch stinger is still sounding, and one after it has finished.
    const d = createDirector();
    d.events([{ type: 'launch', productId: 'p1' }], state(), 10);
    expect(sting(d.cue('packUnlocked', 11)).at).toBeCloseTo(10 + ASSETS.stingers.launch_short.duration);
    expect(sting(d.cue('packUnlocked', 60)).at).toBe(60);
    expect(sting(createDirector({ quality: 'low' }).cue('packUnlocked', 10))).toBeTruthy();
  });

  it('a boxed sale plays its own sound in every era, and eras without a bell fall back to the handbell', () => {
    const plays = (cmds) => cmds.filter((c) => c.op === 'play').map((c) => c.cue);
    for (const [i, era] of ['preinternet', 'dotcom', 'classic', 'agents'].entries()) {
      const d = createDirector();
      d.events([], state({ era: { id: era } }), 10 + i);
      expect(plays(d.dealBell({ staffId: 's1', boxed: true }, 100))).toEqual(['sfx.deal_box']);
    }
    const d = createDirector();
    d.events([], state({ era: { id: 'chatgbt' } }), 10);
    expect(plays(d.dealBell({ staffId: 's1' }, 100))).toEqual(['sfx.deal_handbell']);
    expect(plays(createDirector().dealBell({ staffId: 's1' }, 100))).toEqual(['sfx.deal_handbell']);
    expect(CUES['sfx.deal_box']).toMatchObject({ bus: 'sfx', cooldown: 30, delivered: true });
  });

  it('a boxed sale and an era bell share one 30 s clock', () => {
    const plays = (cmds) => cmds.filter((c) => c.op === 'play').map((c) => c.cue);
    const d = createDirector();
    d.events([], state({ era: { id: 'preinternet' } }), 0);
    expect(plays(d.dealBell({ boxed: true }, 10))).toEqual(['sfx.deal_box']);
    expect(plays(d.dealBell({ boxed: false }, 15))).toEqual([]);
    expect(plays(d.dealBell({ boxed: true }, 39))).toEqual([]);
    expect(plays(d.dealBell({ boxed: false }, 41))).toEqual(['sfx.deal_bell_preinternet']);
  });

  it('pings when a letter is presented, and stays quiet for a prompt or a decision', () => {
    const d = createDirector();
    const plays = (cmds) => cmds.filter((c) => c.op === 'play').map((c) => c.cue);
    const ask = (kind, extra) => ({ type: 'askPresented', askId: 'a1', kind, priority: 1, mailId: null, promptId: null, ...extra });
    expect(plays(d.events([ask('letter', { mailId: 'm1' })], state(), 10))).toEqual(['sfx.letter']);
    expect(plays(d.events([ask('prompt', { promptId: 'p1' }), ask('decision')], state(), 20))).toEqual([]);
    expect(CUES['sfx.letter']).toMatchObject({ bus: 'ui', files: ['sfx/letter_ping'] });
  });

  describe('office boombox radio', () => {
    const beds = { classic: ['classic/a'], radio_lofi: ['radio_lofi/a', 'radio_lofi/b'], radio_funk: ['radio_funk/a'] };
    const radio = (station, on = true) => state({ radio: { on, station } });
    const music = (cmds) => cmds.filter((c) => c.op === 'music');
    const run = (d, s, t) => d.update(s, t, { speed: 1, running: true });

    it('takes over from the era bed with a crossfade, and radio off returns to it', () => {
      const d = createDirector({ seed: 3, beds });
      expect(music(run(d, state(), 0))).toMatchObject([{ era: 'classic' }]);
      expect(music(run(d, radio('lofi'), 5))).toMatchObject([{ era: 'radio_lofi' }]);
      expect(music(run(d, radio('lofi'), 6))).toEqual([]);
      expect(music(run(d, radio('funk'), 10))).toMatchObject([{ era: 'radio_funk', bed: 'radio_funk/a' }]);
      expect(music(run(d, radio('funk', false), 15))).toMatchObject([{ era: 'classic' }]);
    });

    it('stays on the era bed with no radio state, an unknown station, or a station with no delivered beds', () => {
      const had = ASSETS.music.radio_polka;
      delete ASSETS.music.radio_polka;
      try {
        const d = createDirector({ seed: 3, beds });
        run(d, state(), 0);
        for (const [i, s] of [state(), radio('nope'), radio('polka'), radio('lofi', false)].entries()) expect(music(run(d, s, 5 + i))).toEqual([]);
      } finally { ASSETS.music.radio_polka = had; }
    });

    it('ships three beds for each of the six stations, every one a delivered file', () => {
      for (const id of ['lofi', 'synth88', 'polka', 'bossa', 'elevator', 'funk']) {
        const beds = ASSETS.music[`radio_${id}`]?.beds ?? [];
        expect(beds.map((b) => b.id), id).toEqual(['a', 'b', 'c']);
        for (const b of beds) expect(b.stems.full.file, id).toBe(`music/radio_${id}/${b.id}_full.ogg`);
      }
    });

    it('rotates a station beds as a playlist and does not cheer for a station change', () => {
      const d = createDirector({ seed: 3, beds });
      run(d, state(), 0);
      const cmds = [];
      for (let t = 5; t < 400; t += 0.5) cmds.push(...run(d, radio('lofi'), t));
      expect(music(cmds).map((c) => c.bed).filter((b) => b.startsWith('radio_lofi'))).toEqual(expect.arrayContaining(['radio_lofi/a', 'radio_lofi/b']));
      expect(cmds.filter((c) => c.op === 'play' && /cheer/.test(c.cue))).toEqual([]);
    });

    const cheered = (cmds) => cmds.some((c) => c.op === 'duck' && c.key === 'cheer' && c.on);
    const bedsEra = { ...beds, chatgbt: ['chatgbt/a'] };

    it('still cheers a new era while a station plays, and keeps the station', () => {
      const d = createDirector({ seed: 3, beds: bedsEra });
      run(d, state(), 0);
      run(d, radio('lofi'), 5);
      const era = { ...radio('lofi'), era: { id: 'chatgbt' } };
      d.events([{ type: 'era', eraId: 'chatgbt' }], era, 100);
      const cmds = run(d, era, 101);
      expect(cheered(cmds)).toBe(true);
      expect(music(cmds)).toEqual([]);
      expect(cheered(run(d, era, 102))).toBe(false);
    });

    it('does not replay the era cheer, or cheer at all, when the radio is turned off later', () => {
      const d = createDirector({ seed: 3, beds: bedsEra });
      run(d, state(), 0);
      run(d, radio('lofi'), 5);
      const era = { ...radio('lofi'), era: { id: 'chatgbt' } };
      d.events([{ type: 'era', eraId: 'chatgbt' }], era, 100);
      run(d, era, 101);
      const off = run(d, { ...era, radio: { on: false, station: 'lofi' } }, 400);
      expect(music(off)).toMatchObject([{ era: 'chatgbt' }]);
      expect(cheered(off)).toBe(false);
    });

    it('waits for the era card with a station on, then cheers once', () => {
      const d = createDirector({ seed: 3, beds: bedsEra });
      run(d, radio('lofi'), 0);
      const era = { ...radio('lofi'), era: { id: 'chatgbt' } };
      d.events([{ type: 'era', eraId: 'chatgbt' }], era, 100);
      expect(cheered(d.update(era, 101, { speed: 1, running: true, menuPause: true }))).toBe(false);
      expect(cheered(run(d, era, 110))).toBe(true);
    });

    it('ships the radio click and tuning cues, delivered', () => {
      for (const cue of ['sfx.radio_click', 'sfx.radio_tune']) expect(CUES[cue]).toMatchObject({ bus: 'sfx', delivered: true });
      const d = createDirector({ seed: 3, beds });
      const cues = (cmds) => cmds.filter((c) => c.op === 'play').map((c) => c.cue);
      run(d, state(), 0);
      expect(cues(run(d, radio('lofi'), 5))).toEqual(['sfx.radio_click']);
      expect(cues(run(d, radio('funk'), 10))).toEqual(['sfx.radio_tune']);
    });

    it('plays the tuning and click cues when they exist: a click on and off, tuning between stations', () => {
      const had = { ...CUES };
      CUES['sfx.radio_tune'] = { bus: 'sfx', files: ['sfx/radio_tune'], cooldown: 0, priority: 2 };
      CUES['sfx.radio_click'] = { bus: 'sfx', files: ['sfx/radio_click'], cooldown: 0, priority: 2 };
      try {
        const d = createDirector({ seed: 3, beds });
        const cues = (cmds) => cmds.filter((c) => c.op === 'play').map((c) => c.cue);
        run(d, state(), 0);
        expect(cues(run(d, radio('lofi'), 5))).toEqual(['sfx.radio_click']);
        expect(cues(run(d, radio('funk'), 10))).toEqual(['sfx.radio_tune']);
        expect(cues(run(d, radio('funk', false), 15))).toEqual(['sfx.radio_click']);
      } finally { delete CUES['sfx.radio_tune']; delete CUES['sfx.radio_click']; Object.assign(CUES, had); }
    });

  });

  it('does not count paused time toward the next bed, and keeps a single bed forever', () => {
    const d = createDirector({ seed: 5, beds: { classic: ['classic/a', 'classic/b'] } });
    const s = state();
    let switched = false;
    for (let t = 0; t <= 400; t += 0.25) {
      const cmds = d.update(s, t, { speed: 1, running: true, menuPause: t > 5 });
      if (t > 1 && cmds.some((c) => c.op === 'music')) switched = true;
    }
    expect(switched).toBe(false);
    const one = createDirector({ seed: 5, beds: { classic: ['classic/a'] } });
    let n = 0;
    for (let t = 0; t <= 900; t += 0.5) n += one.update(s, t, { speed: 1, running: true }).filter((c) => c.op === 'music').length;
    expect(n).toBe(1);
  });

  it('preloads the next bed shortly before its switch, and follows the real start of a late bed', () => {
    const d = createDirector({ seed: 9, beds: { classic: ['classic/a', 'classic/b'] } });
    const s = state();
    const startCmds = d.update(s, 0, { speed: 1, running: true });
    const first = startCmds.find((c) => c.op === 'music');
    // Nothing loads at the start: only the playing bed is held decoded.
    expect(startCmds.some((c) => c.op === 'preload')).toBe(false);
    // The host could only start the first bed 0.8 s late (its file was still decoding).
    d.musicStarted(first.bed, 0.8);
    let sw = null, pre = null, preAt = null;
    for (let t = 0.25; t <= 600 && !sw; t += 0.25) {
      const cmds = d.update(s, t, { speed: 1, running: true });
      const p = cmds.find((c) => c.op === 'preload');
      if (p) { expect(pre).toBeNull(); pre = p; preAt = t; }
      sw = cmds.find((c) => c.op === 'music') ?? null;
    }
    expect(pre.ids).toEqual([`music/${first.bed === 'classic/a' ? 'classic/b' : 'classic/a'}`]);
    expect(sw.bed).toBe(pre.ids[0].slice('music/'.length));
    // It loads about PLAYLIST_PRELOAD_S ahead, not a whole bed ahead.
    expect(sw.at - preAt).toBeGreaterThan(PLAYLIST_PRELOAD_S - 1);
    expect(sw.at - preAt).toBeLessThanOrEqual(PLAYLIST_PRELOAD_S + 0.5);
    const loops = (sw.at - 0.8) / bedSeconds('classic', first.bed);
    expect(Math.abs(loops - Math.round(loops))).toBeLessThan(1e-6);
  });

  it('preloads a moment cue while its decision is open, and starts and stops it on hitl:moment', () => {
    const d = createDirector();
    const s = state();
    const pick = { ...s, pendingDecision: { eventId: 'printer_jam', choices: [{}, {}] } };
    const pre = d.update(pick, 1, { decision: true }).filter((c) => c.op === 'preload' && c.ids.includes(MOMENT_CUES.printer_jam.file));
    expect(pre).toHaveLength(1);
    expect(d.update(pick, 2, { decision: true }).some((c) => c.op === 'preload' && c.ids.includes(MOMENT_CUES.printer_jam.file))).toBe(false);
    const start = d.moment({ phase: 'start', key: 'printer_jam', id: 'printer_jam-1' }, 5);
    expect(start).toEqual([expect.objectContaining({ op: 'moment', file: 'moments/printer_smash', id: 'printer_jam-1', at: 5, duck: 'dance' })]);
    expect(d.moment({ phase: 'end', key: 'printer_jam', id: 'printer_jam-1' }, 20)).toEqual([{ op: 'momentStop', id: 'printer_jam-1' }]);
    // Moments without a cue, and malformed details, do nothing.
    expect(d.moment({ phase: 'start', key: 'first_user_test', id: 'x' }, 5)).toEqual([]);
    expect(d.moment(null, 5)).toEqual([]);
  });

  it('sounds a few of the agents arriving and types while any are at work', () => {
    const d = createDirector();
    const s = state();
    const running = { speed: 1, running: true };
    const typing = (cmds) => cmds.find((c) => c.op === 'loop' && c.id === AGENTS.typing.id)?.gain;
    // An office opened with agents in it is silent but types, though its state has not been seen yet.
    d.update(state(), 1, running);
    expect(d.agents({ phase: 'here', fn: null, running: 2 }, 1.5)).toEqual([]);
    expect(typing(d.update(s, 2, running))).toBeGreaterThan(0);
    const arrivals = [0, 0.16, 0.32, 0.48].flatMap((dt, i) => d.agents({ phase: 'in', fn: 'qa', running: 3 + i }, 10 + dt));
    expect(arrivals.filter((c) => c.cue === 'sfx.agentIn')).toHaveLength(AGENTS.burst);
    expect(d.agents({ phase: 'out', fn: 'qa', running: 5 }, 20).map((c) => c.cue)).toEqual(['sfx.agentOut']);
    expect(typing(d.update(s, 21, { speed: 0, running: false }))).toBe(0);
    expect(typing(d.update(s, 22, running))).toBeGreaterThan(0);
    // The title screen keeps the company's state but none of its office sounds.
    expect(typing(d.update(s, 22.2, { ...running, title: true }))).toBe(0);
    expect(typing(d.update(s, 22.4, running))).toBeGreaterThan(0);
    expect(typing(d.update(state(), 23, running))).toBe(0);
  });

  it('gives the millennium countdown the room to itself and waits with it when the game stops', () => {
    const d = createDirector();
    const s = { ...state(), flags: { y2k: { stage: 'rollover' } } };
    const running = { speed: 1, running: true };
    const loads = (cmds) => cmds.some((c) => c.op === 'preload' && c.ids.includes(MOMENT_CUES.y2k_rollover.file));
    const mix = (cmds) => cmds.find((c) => c.op === 'musicMix')?.level;
    expect(loads(d.update(s, 1, running))).toBe(true);
    const start = d.moment({ phase: 'start', key: 'y2k_rollover', id: 'y2k-1' }, 2);
    expect(start).toEqual([expect.objectContaining({ op: 'moment', file: 'moments/y2k_clock', id: 'y2k-1' })]);
    const during = d.update(s, 2.1, running);
    expect(mix(during)).toBe(0);
    expect(d.update(s, 3, { speed: 1, running: false })).toContainEqual({ op: 'dancePause', paused: true });
    expect(d.update(s, 4, running)).toContainEqual({ op: 'dancePause', paused: false });
    expect(d.moment({ phase: 'end', key: 'y2k_rollover', id: 'y2k-1' }, 20)).toEqual([{ op: 'momentStop', id: 'y2k-1' }]);
    expect(mix(d.update(s, 20.1, running))).toBeGreaterThan(0);
  });

  it('keeps the music through the millennium countdown when effects are off', () => {
    const d = createDirector();
    const s = { ...state(), flags: { y2k: { stage: 'rollover' } } };
    const running = { speed: 1, running: true };
    const levels = (cmds) => cmds.filter((c) => c.op === 'musicMix').map((c) => c.level);
    d.update(s, 1, { ...running, effects: false });
    const [cue] = d.moment({ phase: 'start', key: 'y2k_rollover', id: 'y2k-1' }, 2);
    // Its own cue never ducks the music: only the director's level does, and only with effects on.
    expect(cue.duck).toBeNull();
    expect(levels(d.update(s, 2.1, { ...running, effects: false }))).not.toContain(0);
    expect(levels(d.update(s, 3, { ...running, effects: true }))).toEqual([0]);
    expect(levels(d.update(s, 4, { ...running, effects: false }))[0]).toBeGreaterThan(0);
  });

  it('lines the countdown sound up with its scene after a slow first frame', () => {
    const d = createDirector();
    const s = { ...state(), flags: { y2k: { stage: 'rollover' } } };
    const running = { speed: 1, running: true };
    d.update(s, 2, running);
    d.moment({ phase: 'start', key: 'y2k_rollover', id: 'y2k-1' }, 2);
    // The scene counts the 0.25 s frame it started in, so its clock leads a sound started now.
    let t = 2.25, scene = 0.25;
    const syncs = [];
    const step = (dt, ctx = running) => {
      syncs.push(...d.update(s, t, ctx).filter((c) => c.op === 'momentSync'));
      t += dt; if (ctx.running) scene += dt;
    };
    step(0.25);
    while (scene < 3) step(0.1);
    expect(syncs.length).toBeGreaterThan(0);
    for (const c of syncs) { expect(c.to).toBeGreaterThanOrEqual(1.2); expect(c.to).toBeLessThanOrEqual(1.52); }
    syncs.length = 0;
    step(0.1, { speed: 1, running: false });
    step(0.1, { speed: 1, running: false });
    while (scene < 12) step(0.25);
    expect(syncs.length).toBeGreaterThan(0);
    for (const c of syncs) { expect(c.to).toBeGreaterThanOrEqual(9.55); expect(c.to).toBeLessThanOrEqual(9.82); }
  });

  it('cheers a quick post that lands and winces at one that backfires', () => {
    const d = createDirector();
    const s = state();
    const cues = (outcome) => d.events([{ type: 'posted', id: 'pizza', chatId: 'm1', outcome }], s, 10, {}).filter((c) => c.op === 'play').map((c) => c.cue);
    expect(ON_EVENT.posted({ outcome: 'landed' })).toBe('sfx.reward');
    expect(ON_EVENT.posted({ outcome: 'backfired' })).toBe('sfx.bad');
    expect(ON_EVENT.posted({ outcome: 'flat' })).toBeNull();
    expect(cues('landed')).toContain('sfx.reward');
  });

  describe('office space nods', () => {
    // One game state per director, its props changed in place, as the real game does.
    const games = new WeakMap();
    const withProps = (d, props) => {
      const st = games.get(d) ?? { ...state(), office: {} };
      games.set(d, st);
      st.office.props = props.map((prop, i) => ({ id: `pp${i}`, prop }));
      return st;
    };
    const run = (d, props, t) => d.update(withProps(d, props), t, { speed: 1, running: true });
    const has = (cmds, pred) => cmds.some(pred);

    // Each case sets the asset entries it needs, so the real manifest's contents never matter.
    const withSfx = (entries, fn) => {
      const saved = ASSETS.sfx;
      ASSETS.sfx = { ...(saved ?? {}) };
      for (const k of ['stapler', 'memo', 'banner', 'printer_smash', 'printer_beep']) delete ASSETS.sfx[k];
      Object.assign(ASSETS.sfx, entries);
      try { fn(); } finally { ASSETS.sfx = saved; }
    };

    it('stay silent until their files are delivered', () => withSfx({}, () => {
      const d = createDirector();
      run(d, [], 0);
      const cmds = [...run(d, ['stapler', 'cover_sheets', 'banner_company', 'printer_jammed'], 1), ...run(d, ['printer_wrecked'], 2)];
      expect(has(cmds, (c) => ['sfx.stapler', 'sfx.memo', 'sfx.banner', 'sfx.printerSmash'].includes(c.cue))).toBe(false);
      expect(has(cmds, (c) => c.op === 'loop' && c.id === 'sfx/printer_beep')).toBe(false);
    }));

    it('play on props arriving and leaving once delivered, with the printer beep looping while jammed', () => withSfx(
      Object.fromEntries(['stapler', 'memo', 'banner', 'printer_smash', 'printer_beep'].map((k) => [k, { file: `sfx/office/${k}.ogg` }])), () => {
        const d = createDirector();
        run(d, [], 0);
        const a = run(d, ['stapler', 'cover_sheets', 'banner_company', 'printer_jammed'], 1);
        expect(a.filter((c) => c.op === 'play').map((c) => c.cue).sort()).toEqual(['sfx.banner', 'sfx.memo', 'sfx.stapler']);
        expect(a.find((c) => c.op === 'loop' && c.id === 'sfx/printer_beep').gain).toBeGreaterThan(0);
        // The choice clears the jammed printer and stages the wreck: the beep stops, and on Medium and
        // High there is no crash (the smash moment's cue has the hits).
        const b = run(d, ['stapler', 'printer_wrecked'], 2);
        expect(b.find((c) => c.op === 'loop' && c.id === 'sfx/printer_beep').gain).toBe(0);
        expect(b.some((c) => c.cue === 'sfx.printerSmash')).toBe(false);
        // Any moment playing keeps the beep quiet.
        run(d, ['stapler'], 3);
        d.moment({ phase: 'start', key: 'printer_jam', id: 'printer_jam-1' }, 4);
        expect(run(d, ['stapler', 'printer_jammed'], 5).find((c) => c.op === 'loop' && c.id === 'sfx/printer_beep')).toBeUndefined();
        // On Low, where there is no moment, the wreck appearing plays the crash.
        const low = createDirector();
        low.setQuality('low');
        run(low, ['printer_jammed'], 0);
        expect(run(low, ['printer_wrecked'], 1).some((c) => c.cue === 'sfx.printerSmash')).toBe(true);
      }));
  });

  it('plays growth cues only once delivered, with level-ups soft and spaced out', () => {
    const saved = ASSETS.sfx;
    try {
      ASSETS.sfx = { ...(saved ?? {}) };
      for (const k of ['level_up', 'promotion', 'trait']) delete ASSETS.sfx[k];
      const quiet = createDirector();
      expect(quiet.events([{ type: 'levelUp', staffId: 's1', level: 4 }, { type: 'promoted', staffId: 's1', seniority: 'mid' }], state(), 5).filter((c) => c.op === 'play')).toHaveLength(0);
      for (const k of ['level_up', 'promotion', 'trait']) ASSETS.sfx[k] = { file: `sfx/growth/${k}.ogg` };
      const d = createDirector();
      const cues = (evs, t, ctx) => d.events(evs, state(), t, ctx).filter((c) => c.op === 'play').map((c) => c.cue);
      expect(cues([{ type: 'levelUp', staffId: 's1', level: 4 }], 10)).toEqual(['sfx.levelUp']);
      expect(cues([{ type: 'levelUp', staffId: 's2', level: 3 }], 11)).toEqual([]);   // inside the cooldown
      expect(cues([{ type: 'promoted', staffId: 's1', seniority: 'senior' }], 11)).toEqual(['sfx.promotion']);
      // A level-up and the promotion it caused, in one batch: only the fanfare.
      expect(cues([{ type: 'levelUp', staffId: 's4', level: 10 }, { type: 'promoted', staffId: 's4', seniority: 'mid' }], 30)).toEqual(['sfx.promotion']);
      expect(cues([{ type: 'skillTrained', staffId: 's3', skill: 'polish', gain: 5 }], 20)).toEqual(['sfx.trait']);
      expect(cues([{ type: 'levelUp', staffId: 's1', level: 5 }], 40, { speed: 4 })).toEqual([]); // top speed drops it
    } finally { ASSETS.sfx = saved; }
  });

  it('plays the smash impact on every hit of the printer moment, and holds other sounds while it runs', () => {
    const saved = ASSETS.sfx;
    try {
      ASSETS.sfx = { ...(saved ?? {}), printer_smash: { file: 'sfx/office/printer_smash.ogg' }, level_up: { file: 'sfx/growth/level_up.ogg' } };
      const d = createDirector();
      d.setQuality('high');
      const id = 'printer_jam-1';
      d.moment({ phase: 'start', key: 'printer_jam', id }, 0);
      // The rap's four blows, 0.78 s apart at the closest.
      const hits = [10.46, 11.24, 12.98, 13.94].flatMap((t, hit) => d.moment({ phase: 'hit', key: 'printer_jam', id, hit }, t));
      expect(hits.filter((c) => c.cue === 'sfx.printerSmash')).toHaveLength(4);
      // During the moment: a level-up chime, a Yak ping, a warn toast and a bark are held; a click is not.
      const during = d.events([{ type: 'levelUp', staffId: 's1', level: 3 }, { type: 'chatPrompt', promptId: 'cp1', chatId: 'm1' }, { type: 'toast', tone: 'warn', text: 'x' }, { type: 'hire', staffId: 's2' }], state(), 12);
      expect(during.filter((c) => c.op === 'play')).toHaveLength(0);
      expect(d.cue('click', 12.5).some((c) => c.cue === 'ui.click')).toBe(true);
      d.moment({ phase: 'end', key: 'printer_jam', id }, 15.7);
      expect(d.events([{ type: 'levelUp', staffId: 's1', level: 4 }], state(), 20).some((c) => c.cue === 'sfx.levelUp')).toBe(true);
      // A spotlight from the host holds unrelated sounds the same way.
      d.update(state(), 30, { speed: 1, running: true, spotlight: { kind: 'waffle_party' } });
      expect(d.events([{ type: 'levelUp', staffId: 's1', level: 5 }], state(), 31).some((c) => c.op === 'play')).toBe(false);
      d.update(state(), 40, { speed: 1, running: true, spotlight: false });
      expect(d.events([{ type: 'levelUp', staffId: 's1', level: 6 }], state(), 41).some((c) => c.cue === 'sfx.levelUp')).toBe(true);
    } finally { ASSETS.sfx = saved; }
  });

  describe('the waffle tune, twice', () => {
    const party = [{ type: 'incentive', reward: 'waffle_party', staffId: 's1' }];
    const held = { speed: 1, running: true, spotlight: { kind: 'waffle_party' } };
    const free = { speed: 1, running: true };
    const over = { active: false, kind: 'waffle_party' };
    const stops = (cmds) => cmds.filter((c) => c.op === 'stop' && c.tag === 'stingerAgain').length;
    const start = () => {
      const d = createDirector();
      const s = state();
      d.update(s, 0, free);
      const passes = d.events(party, s, 10).filter((c) => c.cue === 'stinger.waffle').map((c) => c.at);
      return { d, s, passes };
    };

    it('plays both passes of a party that runs its length', () => {
      const { d, passes } = start();
      expect(passes).toEqual([10, 18.65]);
      expect(d.sceneChange({ active: true, kind: 'waffle_party' }, 10.1)).toEqual([]);
      expect(d.sceneChange({ active: false, kind: 'printer_jam' }, 12)).toEqual([]);
      expect(d.sceneChange(over, 26)).toEqual([]);
    });

    it('drops the second pass of a party skipped as it starts, as at top speed', () => {
      const { d } = start();
      expect(stops(d.sceneChange(over, 10.1))).toBe(1);
      expect(d.sceneChange(over, 10.2)).toEqual([]);
    });

    it('drops it when a party that never held the clock is skipped', () => {
      const { d, s } = start();
      d.update(s, 12, free);
      expect(stops(d.sceneChange(over, 14))).toBe(1);
    });

    it('keeps it when a menu lets go of the clock and the party plays on', () => {
      const { d, s } = start();
      d.update(s, 12, held);
      expect(stops(d.update(s, 14, { ...free, menuPause: true }))).toBe(0);
      expect(stops(d.update(s, 16, held))).toBe(0);
    });

    it('drops it with the company, and a sting waiting for it no longer does', () => {
      const { d } = start();
      expect(stops(d.update(state(), 12, free))).toBe(1);
      const skipped = start();
      skipped.d.sceneChange(over, 11);
      const at = skipped.d.cue('packUnlocked', 11).find((c) => c.cue === 'stinger.feat').at;
      expect(at).toBeCloseTo(10 + ASSETS.stingers.waffle.duration);
    });
  });

  it('lets a spotlight keep its own sounds: a waffle party still cheers and plays its stinger', () => {
    const d = createDirector();
    d.setQuality('high');
    const st = state();
    d.update(st, 0, { speed: 1, running: true, spotlight: { kind: 'waffle_party' } });
    const cmds = d.events([{ type: 'incentive', reward: 'waffle_party', staffId: 's1' }], st, 1);
    expect(cmds.some((c) => c.cue === 'stinger.waffle')).toBe(true);
    expect(cmds.filter((c) => c.cue === 'voice.cheer')).toHaveLength(1);
    // An unrelated chime in the same spotlight is held, and a single bark too.
    expect(d.events([{ type: 'hire', staffId: 's2' }], st, 2).some((c) => c.op === 'play')).toBe(false);
    // A kind nobody listed keeps its cheers and stingers.
    const e = createDirector();
    e.update(st, 0, { speed: 1, running: true, spotlight: { kind: 'cake_day' } });
    expect(e.events([{ type: 'era', eraId: 'agents' }], st, 1).some((c) => c.cue === 'stinger.era')).toBe(true);
  });

  it('forgets moments when a new or loaded game arrives', () => {
    const saved = ASSETS.sfx;
    try {
      ASSETS.sfx = { ...(saved ?? {}), level_up: { file: 'sfx/growth/level_up.ogg' } };
      const d = createDirector();
      d.setQuality('high');
      d.update(state(), 0, { speed: 1, running: true });
      d.moment({ phase: 'start', key: 'printer_jam', id: 'p1' }, 1);
      expect(d.events([{ type: 'levelUp', staffId: 's1', level: 3 }], state(), 2).some((c) => c.op === 'play')).toBe(false);
      d.update(state(), 3, { speed: 1, running: true });   // a new state object: a new or loaded game
      expect(d.events([{ type: 'levelUp', staffId: 's1', level: 4 }], state(), 4).some((c) => c.cue === 'sfx.levelUp')).toBe(true);
    } finally { ASSETS.sfx = saved; }
  });

  it('plays the era-mode beds: the bust has its own, and a return to an era takes the other piece', () => {
    const d = createDirector();
    const dot = (phase) => state({ era: { id: 'dotcom' }, flags: { dotcom: { phase } } });
    const bed = (cmds) => cmds.find((c) => c.op === 'music');
    const a = bed(d.update(dot('boom'), 1));
    expect(a).toMatchObject({ era: 'dotcom', bed: 'dotcom/a' });
    const bust = bed(d.update(dot('bust'), 10));
    expect(bust).toMatchObject({ era: 'dotcom_bust', bed: 'dotcom_bust/a' });
    expect(bed(d.update(dot('recovery'), 20))).toMatchObject({ era: 'dotcom', bed: 'dotcom/b' });
    expect(bed(d.update(dot('bust'), 30))).toMatchObject({ era: 'dotcom_bust', bed: 'dotcom_bust/b' });
    expect(musicKey(state({ era: { id: 'web2' } }))).toBe('web2');
  });

  it('plays each period era its own arrival stinger and chat ping, and keeps Yak silent', () => {
    const cue = (cmds) => cmds.find((c) => c.op === 'play')?.cue;
    const d = createDirector();
    expect(cue(d.events([{ type: 'era', eraId: 'dotcom' }], state({ era: { id: 'dotcom' } }), 10))).toBe('stinger.era_dotcom');
    expect(cue(d.events([{ type: 'era', eraId: 'web2' }], state({ era: { id: 'web2' } }), 30))).toBe('stinger.era_web2');
    expect(cue(d.events([{ type: 'era', eraId: 'agents' }], state({ era: { id: 'agents' } }), 50))).toBe('stinger.era');
    const chat = { type: 'chat', channel: 'general', from: 'Sam', text: 'hi' };
    expect(cue(d.events([chat], state({ era: { id: 'preinternet' } }), 100))).toBe('ui.desknet_ping');
    expect(cue(d.events([chat], state({ era: { id: 'dotcom' } }), 110))).toBe('ui.awayim_ping');
    expect(cue(d.events([chat], state({ era: { id: 'web2' } }), 120))).toBe('ui.hipcheck_ping');
    expect(cue(d.events([chat], state({ era: { id: 'classic' } }), 130))).toBeUndefined();
    // A second message inside the cooldown stays quiet.
    expect(cue(d.events([chat], state({ era: { id: 'web2' } }), 121))).toBeUndefined();
  });

  it('adds the period context cues: bust sting, disk seek, CD tray, retail box and the bell', () => {
    const plays = (cmds) => cmds.filter((c) => c.op === 'play' && !c.cue.startsWith('voice.')).map((c) => c.cue);
    const d = createDirector();
    const pre = state({ era: { id: 'preinternet' }, products: [{ id: 'p1', version: 1, angle: 'web' }, { id: 'p2', version: 1, angle: 'onprem' }] });
    expect(plays(d.events([{ type: 'launch', productId: 'p1' }], pre, 10))).toEqual(['stinger.launch_short', 'sfx.disk_seek']);
    expect(plays(d.events([{ type: 'launch', productId: 'p2' }], pre, 100))).toEqual(['stinger.launch_short', 'sfx.retail_box']);
    const dot = { ...pre, era: { id: 'dotcom' } };
    expect(plays(d.events([{ type: 'launch', productId: 'p1' }], dot, 200))).toEqual(['stinger.launch_short', 'sfx.cd_tray']);
    expect(plays(d.events([{ type: 'launch', productId: 'p1' }], state({ products: pre.products }), 300))).toEqual(['stinger.launch_short']);
    expect(plays(d.events([{ type: 'decisionResolved', eventId: 'dotcom_ipo_frenzy', choice: 1 }], dot, 400))).toEqual(['sfx.dotcom_bell']);
    expect(plays(d.events([{ type: 'decisionResolved', eventId: 'dotcom_ipo_frenzy', choice: 0 }], dot, 500))).toEqual([]);
    // The bust stings when the market turns in play, not when a save loads into it.
    const dd = createDirector();
    const phase = (p) => state({ era: { id: 'dotcom' }, flags: { dotcom: { phase: p } } });
    expect(plays(dd.update(phase('bust'), 1))).toEqual([]);
    const live = createDirector();
    live.update(phase('boom'), 1);
    expect(plays(live.update(phase('bust'), 50))).toEqual(['stinger.dotcom_bust']);
  });
});

describe('filmed first alarm', () => {
  const state = { eraId: 'classic', office: { props: [], placed: [] }, staff: [{ id: 's1', voice: ASSETS.voiceVariants?.fem?.[0] ?? 'fem' }] };
  const incident = [{ type: 'incident', caught: false }];
  const sounds = (cmds) => cmds.filter((c) => c.op === 'play' || c.op === 'voice').map((c) => c.cue ?? c.op);

  it('holds the alarm and the grumble until a screen turns red', () => {
    const today = sounds(createDirector().events(incident, state, 10));
    expect(today).toContain('sfx.incident');
    expect(today.length).toBeGreaterThan(1);
    const d = createDirector();
    d.firstAlarm({ phase: 'start' }, 10);
    expect(sounds(d.events(incident, state, 10))).toEqual([]);
    expect(sounds(d.firstAlarm({ phase: 'red' }, 11.35))).toHaveLength(today.length);
    expect(d.firstAlarm({ phase: 'red' }, 20)).toEqual([]);
  });

  it('plays both while the close-up holds the spotlight', () => {
    const today = sounds(createDirector().events(incident, state, 10));
    const d = createDirector();
    d.firstAlarm({ phase: 'start' }, 10);
    d.events(incident, state, 10);
    d.update(state, 11, { running: true, title: false, spotlight: { kind: 'first_alarm' } });
    expect(sounds(d.firstAlarm({ phase: 'red' }, 11.35))).toEqual(today);
  });

  it('keeps the whole alarm for the red screen when the filmed incident opens an outage', () => {
    // One object, as the game's state is: a new one is a new company.
    const down = { ...state };
    const d = createDirector();
    d.update(down, 0, { running: true, title: false });
    d.firstAlarm({ phase: 'start' }, 10);
    down.outage = { productId: 'p1' };
    expect(sounds(d.events(incident, down, 10))).toEqual([]);
    expect(sounds(d.update(down, 11, { running: true, title: false, spotlight: { kind: 'first_alarm' } }))).not.toContain('sfx.outage');
    const red = sounds(d.firstAlarm({ phase: 'red' }, 11.35));
    expect(red).toContain('sfx.outage');
    expect(red).not.toContain('sfx.incident');
  });

  it('leaves every other incident as it was', () => {
    const d = createDirector();
    d.firstAlarm({ phase: 'start' }, 10);
    d.events(incident, state, 10);
    d.firstAlarm({ phase: 'red' }, 11);
    expect(sounds(d.events(incident, state, 30))).toContain('sfx.incident');
  });

  it('plays as usual when the screen is already red before the event arrives', () => {
    const d = createDirector();
    d.firstAlarm({ phase: 'start' }, 10);
    expect(d.firstAlarm({ phase: 'red' }, 10)).toEqual([]);
    expect(sounds(d.events(incident, state, 10))).toContain('sfx.incident');
  });
});

describe('the rocket scene', () => {
  const s = state();
  const start = { phase: 'start', id: 'growth' };
  // Frames from the scene's first picture, at 10 s, up to `until` seconds into it.
  const play = (d, until) => {
    const out = [];
    for (let k = 1; k <= Math.round(until * 20); k++) out.push(...d.update(s, 10 + k / 20, { spotlight: 'ambition' }));
    return out.filter((c) => c.tag === 'scene');
  };
  const begun = () => { const d = createDirector(); d.ambitionScene(start, 10); return d; };

  it('plays each sound on its beat and lets the last ones ring out', () => {
    const d = begun();
    const plays = play(d, ROCKET_BEATS.settled);
    expect(plays.map((c) => c.cue)).toEqual(SCENE_CUES.growth.map(([, , id]) => id));
    plays.forEach((c, i) => {
      const [beat, lead] = SCENE_CUES.growth[i];
      expect(Math.abs(c.at - 10 - ROCKET_BEATS[beat] - lead)).toBeLessThan(0.051);
    });
    expect(d.ambitionScene({ phase: 'settled', id: 'growth' }, 10 + ROCKET_BEATS.settled)).toEqual([]);
  });

  it('stops everything when the player presses past it', () => {
    const d = begun();
    play(d, ROCKET_BEATS.fire + 0.5);
    expect(d.ambitionScene({ phase: 'settled', id: 'growth' }, 10 + ROCKET_BEATS.fire + 0.5)).toEqual([{ op: 'stop', tag: 'scene' }]);
    expect(play(d, ROCKET_BEATS.settled)).toEqual([]);
  });

  it('is silent for a scene with no sounds of its own', () => {
    const d = createDirector();
    expect(d.ambitionScene({ phase: 'start', id: 'none' }, 10)).toEqual([]);
    expect(play(d, ROCKET_BEATS.settled)).toEqual([]);
  });

  it('plays the treehouse mix from the first face and its cheer on the beat', () => {
    const d = createDirector();
    d.ambitionScene({ phase: 'start', id: 'people' }, 10);
    const plays = play(d, TREE_BEATS.settled);
    expect(plays.map((c) => c.cue)).toEqual(['sfx.scene_treehouse', 'sfx.scene_treehouse_cheer']);
    expect(Math.abs(plays[0].at - 10 - TREE_POPS[0])).toBeLessThan(0.051);
    expect(Math.abs(plays[1].at - 10 - TREE_BEATS.cheer - 0.05)).toBeLessThan(0.051);
    expect(d.ambitionScene({ phase: 'end', id: 'people' }, 30)).toEqual([{ op: 'stop', tag: 'scene' }]);
  });

  it('plays the pixel heart mix from the walk up and its cheer on the beat', () => {
    const d = createDirector();
    d.ambitionScene({ phase: 'start', id: 'craft' }, 10);
    const plays = play(d, HEART_BEATS.settled);
    expect(plays.map((c) => c.cue)).toEqual(['sfx.scene_heart', 'sfx.scene_heart_cheer']);
    expect(Math.abs(plays[0].at - 10 - HEART_BEATS.step + 0.05)).toBeLessThan(0.051);
    expect(Math.abs(plays[1].at - 10 - HEART_BEATS.cheer - 0.05)).toBeLessThan(0.051);
  });

  it('plays the lighthouse mix from the first clap and its cheer on the beat', () => {
    const d = createDirector();
    d.ambitionScene({ phase: 'start', id: 'trust' }, 10);
    const plays = play(d, TRUST_BEATS.settled);
    expect(plays.map((c) => c.cue)).toEqual(['sfx.scene_lighthouse', 'sfx.scene_lighthouse_cheer']);
    expect(Math.abs(plays[0].at - 10 - TRUST_BEATS.clap)).toBeLessThan(0.051);
    expect(Math.abs(plays[1].at - 10 - TRUST_BEATS.cheer)).toBeLessThan(0.051);
  });

  it('loads a scene\'s sounds once, as soon as its closing is waiting', () => {
    const d = createDirector();
    const loads = (st, t) => d.update(st, t).filter((c) => c.op === 'preload' && c.ids.some((id) => id.startsWith('sfx/scene_treehouse')));
    const st = state({ ambition: { id: 'people', closing: null } });
    expect(loads(st, 1)).toEqual([]);
    st.ambition.closing = { id: 'people' };
    expect(loads(st, 2)).toEqual([{ op: 'preload', ids: ['sfx/scene_treehouse', 'sfx/cheer_whoo'] }]);
    expect(loads(st, 3)).toEqual([]);
  });

  it('marks its sounds to keep their place in the picture', () => {
    expect(play(begun(), ROCKET_BEATS.settled).every((c) => c.sync)).toBe(true);
  });
});

describe('a step toward what the company is for', () => {
  const person = (id, set, variant) => ({ id, voice: { set, variant } });
  const s = state({ staff: [person('a', 'fem', 4), person('b', 'fem', 6), person('c', 'masc', 1)] });
  const cues = (out) => out.map((c) => c.cue);

  it('gives two of one voice set who cheer together different recordings', () => {
    const d = createDirector();
    expect(cues(d.ambitionCheer({ staffId: 'a' }, s, 10))).toEqual(['sfx.step_cheer_fem_1']);
    expect(cues(d.ambitionCheer({ staffId: 'b' }, s, 10.03))).toEqual(['sfx.step_cheer_fem_2']);
    expect(cues(d.ambitionCheer({ staffId: 'c' }, s, 10.05))).toEqual(['sfx.step_cheer_masc_2']);
    d.ambitionStep({ inView: true }, 20);
    expect(cues(d.ambitionCheer({ staffId: 'b' }, s, 21))).toEqual(['sfx.step_cheer_fem_1']);
    expect(d.ambitionCheer({ staffId: 'gone' }, s, 30)).toEqual([]);
  });

  it('never plays one recording twice in one cheer, however many cheer or however late', () => {
    for (const set of ['fem', 'masc']) {
      for (const variants of [[0, 0, 0, 0], [0, 1, 0, 1], [1, 1, 1, 0]]) {
        const crowd = state({ staff: variants.map((v, k) => person(`p${k}`, set, v)) });
        const d = createDirector();
        for (const start of [10, 100]) {
          d.ambitionStep({ inView: true }, start);
          const heard = variants.flatMap((_, k) => cues(d.ambitionCheer({ staffId: `p${k}` }, crowd, start + 0.7 + k * [0.03, 1.5][k % 2])));
          expect(heard.sort()).toEqual([`sfx.step_cheer_${set}_1`, `sfx.step_cheer_${set}_2`]);
        }
      }
    }
  });

  it('is quieter, cheers and all, when it happens out of the picture', () => {
    const d = createDirector();
    const [pop] = d.ambitionStep({ inView: false }, 10);
    const [voice] = d.ambitionCheer({ staffId: 'a' }, s, 11);
    const [seen] = d.ambitionStep({ inView: true }, 20);
    const [loud] = d.ambitionCheer({ staffId: 'a' }, s, 21);
    expect(20 * Math.log10(pop.gain / seen.gain)).toBeCloseTo(-8, 0);
    expect(20 * Math.log10(voice.gain / loud.gain)).toBeCloseTo(-8, 0);
  });
});

describe('filmed launch', () => {
  const s = state({ era: { id: 'preinternet' }, products: [{ id: 'p1', version: 1 }] });
  const scene = { active: true, productId: 'p1', first: true, press: 2, cheer: 2.4, seconds: 5.5 };
  const launched = [{ type: 'launch', productId: 'p1' }];
  const cues = (cmds) => cmds.filter((c) => c.op === 'play').map((c) => c.cue);
  const filmed = () => {
    const d = createDirector();
    d.launchScene(scene, 10);
    expect(cues(d.events(launched, s, 10))).toEqual([]);
    return d;
  };

  it('holds the launch sounds for the press and the arms', () => {
    const d = filmed();
    expect(cues(d.update(s, 11.9, {}))).toEqual([]);
    const press = d.update(s, 12, {});
    expect(cues(press)).toEqual(['sfx.launch_press', 'stinger.launch', 'sfx.disk_seek']);
    // The floppy waits out the sting, as it does after an unfilmed launch.
    expect(press.filter((c) => c.op === 'play').map((c) => +(c.at - 12).toFixed(2))).toEqual([0, 0.12, 3.62]);
    const arms = d.update(s, 12.4, {});
    expect(cues(arms)).toContain('voice.cheer');
    expect([...press, ...arms].filter((c) => c.op === 'play').every((c) => c.tag === 'launch')).toBe(true);
    expect(cues(d.update(s, 13, {}))).not.toContain('stinger.launch');
  });

  it('gives a later filmed launch the short fanfare', () => {
    const d = createDirector();
    d.launchScene({ ...scene, first: false, press: 1.2, cheer: 1.42, seconds: 3 }, 10);
    d.events(launched, s, 10);
    const press = cues(d.update(s, 11.2, {}));
    expect(press).toContain('stinger.launch_short');
    expect(press).not.toContain('stinger.launch');
  });

  it('plays them through the spotlight the scene holds', () => {
    const d = filmed();
    expect(cues(d.update(s, 12, { spotlight: 'launch' }))).toEqual(['sfx.launch_press', 'stinger.launch', 'sfx.disk_seek']);
    expect(cues(d.update(s, 12.4, { spotlight: 'launch' }))).toContain('voice.cheer');
  });

  it('lets the tails ring when the scene runs through', () => {
    const d = filmed();
    d.update(s, 12.4, {});
    expect(d.launchScene({ active: false, productId: 'p1' }, 15.5)).toEqual([]);
  });

  it('stops everything when the player skips', () => {
    const d = filmed();
    expect(d.launchScene({ active: false, productId: 'p1' }, 11)).toEqual([{ op: 'stop', tag: 'launch' }]);
    expect(cues(d.update(s, 12.4, {}))).toEqual([]);
  });

  it('cheers when the arms go up, even straight after another cheer', () => {
    const d = createDirector();
    d.events([{ type: 'incentive', reward: 'waffle_party' }], s, 8);
    d.launchScene(scene, 10);
    d.events(launched, s, 10);
    expect(cues(d.update(s, 12.4, {}))).toContain('voice.cheer');
  });

  it('holds nothing back for a sting that was skipped', () => {
    const d = filmed();
    d.launchScene({ active: false, productId: 'p1' }, 11);
    const [feat] = d.cue('packUnlocked', 11.5);
    expect(feat.at).toBe(11.5);
  });

  it('leaves a launch that is not filmed as it was', () => {
    const d = createDirector();
    expect(cues(d.events(launched, s, 10))).toContain('stinger.launch_short');
  });
});

describe('bead knocks', () => {
  const beads = (d, count, t, together = false) => d.beads({ count, together }, t);

  it('knocks once as one bead lands', () => {
    const [c, ...rest] = beads(createDirector(), 1, 10);
    expect(rest).toEqual([]);
    expect(c).toMatchObject({ cue: 'sfx.bead', bus: 'sfx', rate: 1 });
    expect(c.at).toBeCloseTo(10 + BEADS.slide);
  });

  it('knocks a run in step with the beads, each higher, inside the longest slide', () => {
    for (const n of [2, 3, 6, 10]) {
      const out = beads(createDirector(), n, 0);
      expect(out).toHaveLength(n);
      for (let i = 1; i < n; i++) {
        expect(out[i].rate).toBeGreaterThan(out[i - 1].rate);
        expect(out[i].at - out[i - 1].at).toBeLessThanOrEqual(BEADS.gap + 1e-9);
        expect(out[i].file).not.toBe(out[i - 1].file);
      }
      expect(out[n - 1].at).toBeLessThanOrEqual(BEADS.longest + 1e-9);
    }
  });

  it('knocks once, fuller, when beads fall together', () => {
    const out = beads(createDirector(), 5, 0, true);
    expect(out.map((c) => c.cue)).toEqual(['sfx.beadDrop']);
    expect(out[0].at).toBeCloseTo(BEADS.drop);
  });

  it('knocks an agreed choice home sooner and closer, one knock a bead even for a big fall', () => {
    const out = createDirector().beads({ count: 5, together: false, kind: 'agree' }, 10);
    expect(out.map((c) => c.cue)).toEqual(Array(5).fill('sfx.bead'));
    out.forEach((c, i) => expect(c.at).toBeCloseTo(10 + BEADS.agree.slide + i * BEADS.agree.gap));
  });

  it('counts a whole run as one sound and rests after its last knock', () => {
    const d = createDirector();
    const last = beads(d, 6, 0).at(-1).at;
    expect(beads(d, 1, last + BEADS.rest - BEADS.slide - 0.05)).toEqual([]);
    expect(beads(d, 1, last + BEADS.rest - BEADS.slide + 0.01)).toHaveLength(1);
  });

  it('never plays the same take twice running', () => {
    const d = createDirector();
    const files = Array.from({ length: 40 }, (_, i) => beads(d, 1, i * 2)[0].file);
    files.slice(1).forEach((f, i) => expect(f).not.toBe(files[i]));
  });

  it('is silent on a phone on Low', () => {
    expect(beads(createDirector({ quality: 'low', phone: true }), 2, 1)).toEqual([]);
    const d = createDirector({ phone: true });
    d.setQuality('low');
    expect(beads(d, 2, 1)).toEqual([]);
  });

  it('knocks on a computer on Low and on a phone on High', () => {
    expect(beads(createDirector({ quality: 'low' }), 2, 1)).toHaveLength(2);
    expect(beads(createDirector({ quality: 'high', phone: true }), 2, 1)).toHaveLength(2);
  });

  it('is silent at 4x and for no beads', () => {
    const d = createDirector();
    d.update(state(), 0, { speed: 4 });
    expect(beads(d, 2, 1)).toEqual([]);
    expect(beads(createDirector(), 0, 1)).toEqual([]);
    expect(createDirector().beads(undefined, 1)).toEqual([]);
  });
});

describe('moulded button presses', () => {
  it('gives the ordinary and the main button their own delivered sounds', () => {
    const d = createDirector();
    expect(d.cue('press', 1).map((c) => [c.cue, c.file, c.bus])).toEqual([['ui.press', 'ui/press', 'ui']]);
    expect(d.cue('pressMain', 2).map((c) => [c.cue, c.file, c.bus])).toEqual([['ui.press_main', 'ui/press_main', 'ui']]);
    for (const id of ['ui/press', 'ui/press_main']) expect(ASSETS.ui[id.slice(3)].file).toBe(`${id}.ogg`);
  });
  it('keeps the player\'s own presses through a staged moment', () => {
    const d = createDirector();
    d.moment({ key: 'printer_jam', phase: 'start', id: 'm1' }, 1);
    expect(d.cue('press', 2)).toHaveLength(1);
    expect(d.cue('pressMain', 3)).toHaveLength(1);
  });
});

describe('training scene sounds', () => {
  const plays = (out) => out.filter((c) => c.op === 'play').map((c) => c.cue);

  it('has a delivered file for every take and loop', () => {
    const files = [...Object.values(TRAINING.loops), ...Object.entries(CUES).filter(([id]) => id.startsWith('train.')).flatMap(([, c]) => c.files)];
    for (const f of files) expect(ASSETS.sfx[f.slice(4)]?.file, f).toBeTruthy();
  });

  it('plays each named sound, with the three stat steps kept apart', () => {
    const d = createDirector();
    let t = 1;
    for (const sound of TRAINING.sounds) expect(plays(d.training({ sound }, t += 3)), sound).toHaveLength(1);
    for (const step of [1, 2, 3]) expect(plays(d.training({ sound: 'stat', step }, t += 3))).toEqual([`train.stat${step}`]);
    expect(plays(d.training({ sound: 'stat', step: 9 }, t += 3))).toEqual(['train.stat3']);
    expect(d.training({ sound: 'nothing' }, t += 3)).toEqual([]);
    expect(d.training(undefined, t += 3)).toEqual([]);
  });

  it('never plays the same take twice running', () => {
    const d = createDirector();
    for (const sound of ['greeting', 'held', 'zero']) {
      const files = Array.from({ length: 20 }, (_, i) => d.training({ sound }, i * 3)[0].file);
      files.slice(1).forEach((f, i) => expect(f).not.toBe(files[i]));
    }
  });

  it('hushes the music for the pause', () => {
    expect(createDirector().training({ sound: 'held' }, 1)[0].duck).toBe('trainPause');
  });

  describe('a group\'s caps', () => {
    const who = [['a', 'fem', 0], ['b', 'masc', 0], ['c', 'fem', 0], ['d', 'masc', 1]];
    const s = state({ staff: who.map(([id, set, variant]) => ({ id, voice: { set, variant } })) });
    const people = who.map(([staffId]) => ({ staffId }));
    const open = (d, n = 4) => d.trainingCard({ phase: 'open', size: 'full', people: people.slice(0, n) }, s, 1);

    it('pops and cheers once, a voice each, when the line saying what it means comes up', () => {
      const d = createDirector();
      expect(open(d)).toEqual([]);
      expect(d.trainingCard({ phase: 'person', size: 'full', i: 0 }, s, 4)).toEqual([]);
      const out = d.trainingCard({ phase: 'means', size: 'full' }, s, 8);
      expect(plays(out)).toEqual(['sfx.rocket_popper', 'sfx.step_cheer_fem_1', 'sfx.step_cheer_masc_1', 'sfx.step_cheer_fem_2', 'sfx.step_cheer_masc_2']);
      expect(out.map((c) => c.at)).toEqual([8, ...GROUP_CHEER.at.map((a) => 8 + a)]);
      expect(d.trainingCard({ phase: 'means', size: 'full' }, s, 9)).toEqual([]);
    });

    it('cheers as the caps go up in the small scene, and not again at its last line', () => {
      const d = createDirector();
      open(d, 2);
      expect(plays(d.trainingCard({ phase: 'person', size: 'medium', all: true }, s, 4))).toHaveLength(3);
      expect(d.trainingCard({ phase: 'means', size: 'medium' }, s, 6)).toEqual([]);
    });

    it('stays quiet for one person, for a skipped scene and for a small one at top speed', () => {
      const d = createDirector();
      open(d, 1);
      expect(d.trainingCard({ phase: 'means', size: 'full' }, s, 8)).toEqual([]);
      open(d);
      d.trainingCard({ phase: 'skip', size: 'full' }, s, 10);
      expect(d.trainingCard({ phase: 'means', size: 'full' }, s, 11)).toEqual([]);
      d.events([], s, 12, { speed: 4 });
      open(d);
      expect(d.trainingCard({ phase: 'person', size: 'medium', all: true }, s, 13)).toEqual([]);
      open(d);
      expect(plays(d.trainingCard({ phase: 'means', size: 'full' }, s, 20))).toHaveLength(5);
    });
  });

  it('keeps the closing sounds on Low, however fast the knocks before them came', () => {
    const d = createDirector({ quality: 'low' });
    d.training({ sound: 'held' }, 1);
    for (const [i, sound] of ['stat', 'stat', 'biggest'].entries()) d.training({ sound, step: i + 1 }, 1.1 + i * 0.1);
    expect(plays(d.training({ sound: 'chord' }, 1.35))).toEqual(['train.chord']);
    expect(plays(d.training({ sound: 'breakthrough' }, 1.4))).toEqual(['train.breakthrough']);
    expect(plays(d.training({ sound: 'idea' }, 1.45))).toEqual(['train.idea']);
  });

  it('is heard through the scene\'s own focus', () => {
    const d = createDirector();
    d.moment({ key: 'printer_jam', phase: 'start', id: 'm1' }, 1);
    expect(plays(d.training({ sound: 'chord' }, 2))).toEqual(['train.chord']);
  });

  it('is quiet at top speed unless the scene holds the clock', () => {
    const d = createDirector();
    d.update(state(), 0, { speed: 4 });
    expect(d.training({ sound: 'chord' }, 1)).toEqual([]);
    expect(d.training({ sound: 'loop', kind: 'course', on: true }, 2)).toEqual([]);
    expect(plays(d.training({ sound: 'chord', full: true }, 3))).toEqual(['train.chord']);
  });

  it('runs one room loop at a time and lets it go', () => {
    const d = createDirector();
    const loop = (kind, on, t) => d.training({ sound: 'loop', kind, on }, t).map((c) => [c.id, c.gain]);
    expect(loop('course', true, 1)).toEqual([[TRAINING.loops.course, 1]]);
    expect(loop('course', true, 2)).toEqual([]);
    expect(loop('workshop', true, 3)).toEqual([[TRAINING.loops.course, 0], [TRAINING.loops.workshop, 1]]);
    expect(loop('course', false, 4)).toEqual([]);
    expect(loop('workshop', false, 5)).toEqual([[TRAINING.loops.workshop, 0]]);
  });

  it('releases the loop when another game is loaded', () => {
    const d = createDirector();
    d.update(state(), 0, {});
    d.training({ sound: 'loop', kind: 'conference', on: true }, 1);
    const out = d.update(state(), 2, {}).filter((c) => c.op === 'loop' && c.id === TRAINING.loops.conference);
    expect(out.map((c) => c.gain)).toEqual([0]);
  });

  it('decodes the files once someone is away on training', () => {
    const d = createDirector();
    const s = state();
    s.staff[0].training = { program: 'course' };
    const preload = d.update(s, 0, {}).find((c) => c.op === 'preload' && c.ids.includes(TRAINING.loops.course));
    expect(preload).toBeTruthy();
    expect(d.update(s, 1, {}).some((c) => c.op === 'preload' && c.ids.includes(TRAINING.loops.course))).toBe(false);
  });

  it('skips the separate growth sounds of someone whose training just landed', () => {
    const events = (landed) => [{ type: 'trainingLanded', staffId: landed }, { type: 'levelUp', staffId: 's1' }, { type: 'skillTrained', staffId: 's1' }, { type: 'traitEarned', staffId: 's1' }];
    expect(plays(createDirector().events(events('s1'), state(), 1))).toEqual([]);
    expect(plays(createDirector().events(events('s2'), state(), 1))).toEqual(['sfx.levelUp', 'sfx.trait']);
  });

  it('keeps skipping them in later batches of the same week, and not after it', () => {
    const d = createDirector();
    d.events([{ type: 'trainingLanded', staffId: 's1' }], state(), 1);
    expect(plays(d.events([{ type: 'promoted', staffId: 's1' }], state(), 5))).toEqual([]);
    expect(plays(d.events([{ type: 'promoted', staffId: 's1' }], state({ week: 11 }), 20))).toEqual(['sfx.promotion']);
  });
});

describe('music in the red', () => {
  // Runs the director once every 0.1 s of audio time and returns what it asked for.
  const run = (d, s, from, to, ctx = {}) => {
    const out = [];
    for (let i = Math.round(from * 10); i < Math.round(to * 10); i++) out.push(...d.update(s, i / 10, { audioT: i / 10, speed: 1, running: true, ...ctx }));
    return out;
  };
  const mixes = (out) => out.filter((c) => c.op === 'musicMix');
  const ticks = (out) => out.filter((c) => c.tag === 'redPulse' && c.op === 'play');
  const red = (lowCashWeeks = 0) => state({ cash: -10, lowCashWeeks });

  it('darkens as soon as cash is below zero and opens at once when it is back', () => {
    const d = createDirector();
    const s = state({ cash: 100 });
    run(d, s, 0, 1);
    s.cash = -10;
    expect(mixes(run(d, s, 1, 2))).toEqual([{ op: 'musicMix', ...RED.mix, fade: RED.fadeIn }]);
    s.cash = 100;
    expect(mixes(run(d, s, 2, 3))).toEqual([{ op: 'musicMix', level: 1, lowpass: null, fade: RED.fadeOut }]);
  });

  it('does not darken again straight after coming back', () => {
    const d = createDirector();
    const s = red();
    run(d, s, 0, 1);
    s.cash = 5;
    run(d, s, 1, 2);
    s.cash = -5;
    expect(mixes(run(d, s, 2, 1 + RED.rejoin))).toEqual([]);
    expect(mixes(run(d, s, 1 + RED.rejoin, 2 + RED.rejoin)).map((c) => c.highpass)).toEqual([RED.mix.highpass]);
  });

  it('ticks only in the last losing weeks, harder each week, on an even grid', () => {
    const d = createDirector();
    const s = red(B.runwayLoseWeeks - 5);
    expect(ticks(run(d, s, 0, 5))).toEqual([]);
    const counts = [4, 3, 2, 1].map((left, i) => {
      s.lowCashWeeks = B.runwayLoseWeeks - left;
      // the first seconds are skipped: ticks already scheduled at the last week's strength
      const hits = ticks(run(d, s, 5 + i * 20, 25 + i * 20)).filter((c) => c.at > 7 + i * 20);
      expect(new Set(hits.map((c) => c.gain))).toEqual(new Set([RED.pulse[left][1]]));
      const gaps = hits.slice(1).map((c, j) => c.at - hits[j].at);
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1e-6);
      return hits.length;
    });
    expect(counts[1]).toBeGreaterThan(counts[0]);
    expect(counts[3]).toBeGreaterThan(counts[2]);
  });

  it('stops the ticks while the game is paused, on the title and when the run is over', () => {
    for (const ctx of [{ running: false, speed: 0 }, { decision: true }, { title: true }, { over: true }]) {
      const d = createDirector();
      const s = red(B.runwayLoseWeeks - 1);
      expect(ticks(run(d, s, 0, 2)).length).toBeGreaterThan(0);
      const after = run(d, s, 2, 4, ctx);
      expect(ticks(after)).toEqual([]);
      expect(after.filter((c) => c.op === 'stop' && c.tag === 'redPulse')).toHaveLength(1);
    }
  });

  it('starts in the right step when a save loads in the red', () => {
    const d = createDirector();
    const out = run(d, red(B.runwayLoseWeeks - 2), 0, 3);
    expect(mixes(out)[0]).toMatchObject(RED.mix);
    expect(ticks(out)[0].gain).toBe(RED.pulse[2][1]);
  });

  const over = (won, cash) => state({ cash, lowCashWeeks: 8, gameOver: { won } });

  it('stays dark when the run ends in the red, and fades out under the score screen cue', () => {
    const d = createDirector();
    run(d, red(7), 0, 2);
    const end = over(false, -10);
    const shot = run(d, end, 2, 5, { over: true, speed: 0, running: false });
    expect(mixes(shot).every((c) => c.highpass === RED.mix.highpass && c.lowpass <= RED.mix.lowpass && c.level <= RED.mix.level)).toBe(true);
    expect(ticks(shot)).toEqual([]);
    d.cue('gameover', 5);
    expect(mixes(run(d, end, 5, 8, { over: true }))).toEqual([expect.objectContaining({ level: 0, highpass: RED.mix.highpass, fade: RED.endFade })]);
    expect(mixes(run(d, state({ cash: 100 }), 8, 9))).toEqual([{ op: 'musicMix', level: 1, lowpass: null, fade: RED.fadeOut }]);
  });

  it('opens as usual when a run that was in the red ends in the black', () => {
    const d = createDirector();
    run(d, red(2), 0, 2);
    const back = mixes(run(d, state({ cash: 50 }), 2, 3));
    expect(back).toEqual([{ op: 'musicMix', level: 1, lowpass: null, fade: RED.fadeOut }]);
    const out = run(d, over(true, 50), 3, 5, { over: true });
    d.cue('fanfare', 5);
    out.push(...run(d, over(true, 50), 5, 6, { over: true }));
    expect(mixes(out)).toEqual([{ op: 'musicMix', level: 0.8, lowpass: null, fade: 0.4 }]);
  });

  it('comes back after Keep playing', () => {
    const d = createDirector();
    run(d, red(6), 0, 2);
    d.cue('fanfare', 2);
    run(d, over(true, -10), 2, 4, { over: true });
    // Long enough for the fanfare to finish, since ticks wait for it.
    const out = run(d, red(6), 4, 30);
    expect(mixes(out)).toEqual([expect.objectContaining(RED.mix)]);
    expect(ticks(out).length).toBeGreaterThan(0);
  });
});

