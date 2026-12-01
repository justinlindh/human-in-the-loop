import { describe, it, expect } from 'vitest';
import { createMonitorGame, gameWeight, GAME } from './monitor-game.js';

const staff = (o = {}) => ({ id: 's1', mood: 'ok', assignment: { type: 'project' }, founder: false, ...o });

// A person as sync keeps them: seated at their desk unless given a path.
function rec(id, o = {}) {
  return {
    id, staff: staff({ id, ...o.staff }), hidden: false, temp: null, path: [], seat: `d-${id}`,
    goal: { x: 0, z: 0, yaw: Math.PI, seated: true }, pos: { x: o.x ?? 0, z: o.z ?? 0 },
    char: { express() {}, lookAt() {}, head: {}, root: {} },
  };
}

function world(people) {
  const recs = new Map(people.map((r) => [r.id, r]));
  const screens = [];
  const office = { deskById: () => ({ screen: null }), setDeskScreen: (id, k) => screens.push([id, k]), startDeskGame() {} };
  const game = createMonitorGame({ office, recs, emote() {}, deskKind: () => 'work' });
  // One tick: the game, then the moment clock sync runs on r.temp.
  const tick = (dt, state = { seed: 7, week: 3 }) => {
    game.update(dt, state);
    for (const r of recs.values()) if (r.temp && (r.temp.t -= dt) <= 0) r.temp = null;
  };
  return { recs, game, tick, screens };
}

describe('monitor game', () => {
  it('lets idle, coasting and burnt-out staff play, never founders or anyone away', () => {
    expect(gameWeight(staff({ mood: 'coasting' }))).toBe(2);
    expect(gameWeight(staff({ mood: 'burnout' }))).toBe(1);
    expect(gameWeight(staff({ assignment: { type: 'idle' } }))).toBe(1);
    expect(gameWeight(staff())).toBe(0);
    expect(gameWeight(staff({ mood: 'coasting', founder: true }))).toBe(0);
    expect(gameWeight(staff({ mood: 'away' }))).toBe(0);
    expect(gameWeight(staff({ mood: 'coasting', assignment: { type: 'sabbatical' } }))).toBe(0);
  });

  it('runs one session at a time: none for 5 minutes after one, about one per 8 minutes', () => {
    const run = () => {
      const { game, tick } = world([rec('a', { staff: { mood: 'coasting' } }), rec('b', { staff: { mood: 'burnout' } })]);
      const starts = [];
      let was = null;
      for (let t = 0; t < 8 * 3600; t += 0.5) {
        tick(0.5);
        const s = game.session;
        if (s && !was) starts.push({ t, id: s.id, stall: s.stall });
        was = s;
      }
      return starts;
    };
    const starts = run();
    expect(starts[0].t).toBeGreaterThanOrEqual(GAME.quietS);
    for (let i = 1; i < starts.length; i++) expect(starts[i].t - starts[i - 1].t).toBeGreaterThan(GAME.quietS + GAME.minS);
    expect(starts.length).toBeGreaterThan(40);
    expect(starts.length).toBeLessThan(80);
    // Coasting weighs twice burnout; the burnt-out player stares.
    const a = starts.filter((s) => s.id === 'a').length;
    expect(a / starts.length).toBeGreaterThan(0.5);
    expect(starts.filter((s) => s.id === 'b').every((s) => s.stall)).toBe(true);
    // Seeded by the game and the week: the same run repeats.
    expect(run()).toEqual(starts);
  });

  it('a founder walking within 2 tiles snaps the player back to work; others do not', () => {
    const p = rec('p', { staff: { mood: 'coasting' } });
    const mate = rec('m', { x: 1, z: 0 });
    mate.path = [{ x: 2, z: 0 }];
    const boss = rec('f', { x: 3, z: 0, staff: { founder: true } });
    boss.path = [{ x: 0, z: 0 }];
    const { game, tick, screens } = world([p, mate, boss]);
    expect(game.start(p, 30)).toBe(true);
    expect(game.playing('p')).toBe(true);
    tick(0.1);
    expect(game.playing('p')).toBe(true);
    boss.pos.x = 1.9;
    tick(0.1);
    expect(game.playing('p')).toBe(false);
    expect(p.temp.stage.beat).toBe('snap');
    expect(screens.at(-1)).toEqual(['d-p', 'work']);
  });

  it('ends when a decision opens or the player stops being idle, coasting or burnt out', () => {
    const p = rec('p', { staff: { mood: 'coasting' } });
    const { game, tick } = world([p]);
    game.start(p, 30, { keep: false });
    tick(0.1, { seed: 1, week: 1, pendingDecision: { id: 'x' } });
    expect(game.session).toBe(null);
    expect(p.temp).toBe(null);
    game.start(p, 30, { keep: false });
    p.staff.mood = 'ok';
    tick(0.1);
    expect(game.session).toBe(null);
  });
});
