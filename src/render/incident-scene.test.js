import { describe, expect, it } from 'vitest';
import { createIncidentScene, SCENE } from './incident-scene.js';

const DT = 1 / 30;
const DOWN = { unrecoverable: false }, HOPELESS = { unrecoverable: true };

// A scene with a game round it: what it asked of the clock, its beats in order, and seconds of each phase.
function stage() {
  const g = { outage: null, arrived: false, gone: false, busy: false, keys: 0, holding: false, heldS: 0, beats: [], phases: {} };
  const scene = createIncidentScene({
    free: () => !g.busy, hold: () => { g.holding = true; return ++g.keys; }, release: () => { g.holding = false; }, on: (b) => g.beats.push(b),
  });
  g.scene = scene;
  g.run = (seconds, until = () => false) => {
    let t = 0;
    for (; t < seconds && !until(); t += DT) {
      scene.tick(DT, g);
      if (g.holding) g.heldS += DT;
      if (scene.phase) g.phases[scene.phase] = (g.phases[scene.phase] ?? 0) + DT;
    }
    return t;
  };
  g.land = (o) => { if (o.outage) g.outage = o.hopeless ? HOPELESS : DOWN; return scene.land(o); };
  return g;
}
const over = (g) => () => !g.scene.phase;

describe('how long an incident plays', () => {
  it('holds the clock for the run and twelve seconds of work, then until it is fixed, then cheers', () => {
    const g = stage();
    g.land({ outage: true, severity: 3 });
    expect(g.scene.kind).toBe('full');
    g.run(2);
    g.arrived = true;
    g.run(30, () => g.scene.phase === 'hold');
    expect(g.phases.work).toBeCloseTo(12, 1);
    expect(g.holding).toBe(false);
    expect(g.heldS).toBeCloseTo(14, 1);
    g.run(5);
    expect(g.beats).not.toContain('clear');
    g.outage = null;
    g.run(10, over(g));
    expect(g.phases.clear).toBeCloseTo(3.5, 1);
    expect(g.beats).toEqual(['alarm', 'groan', 'clear', 'done']);
  });

  it('gives the worst fifteen, and never holds the clock past twenty with nobody there yet', () => {
    const g = stage();
    g.land({ outage: true, severity: 5 });
    g.run(60, () => g.scene.phase === 'hold');
    expect(g.phases.run).toBeCloseTo(5, 1);
    expect(g.phases.work).toBeCloseTo(15, 1);
    expect(g.heldS).toBeLessThanOrEqual(20.1);
  });

  it('shakes heads while the clock still waits when nobody can fix it, and cheers only when it is over', () => {
    const g = stage();
    g.arrived = true;
    g.land({ outage: true, hopeless: true });
    g.run(12.2);
    expect(g.scene.phase).toBe('stuck');
    expect(g.holding).toBe(true);
    g.run(30);
    expect(g.phases.stuck).toBeCloseTo(2, 1);
    expect(g.holding).toBe(false);
    expect(g.beats).toEqual(['alarm', 'groan', 'stuck']);
    g.outage = null;
    g.run(10, over(g));
    expect(g.beats.slice(-2)).toEqual(['clear', 'done']);
  });

  it('gives eight seconds to one that got through and six to one caught, with the clock running', () => {
    for (const [caught, work] of [[false, 8], [true, 6]]) {
      const g = stage();
      g.arrived = true;
      g.land({ caught });
      g.run(30, over(g));
      expect(g.phases.work).toBeCloseTo(work, 1);
      expect(g.phases.clear).toBeCloseTo(2, 1);
      expect(g.keys).toBe(0);
      expect(g.beats).toEqual(['alarm', 'clear', 'done']);
    }
  });

  it('works on for its full time when the outage is over sooner', () => {
    const g = stage();
    g.arrived = true;
    g.land({ outage: true });
    g.run(200, () => g.scene.phase === 'hold');
    g.outage = null;
    g.run(10, over(g));
    g.phases = {};
    g.land({ outage: true });
    expect(g.scene.kind).toBe('short');
    g.run(2);
    g.outage = null;
    g.run(30, over(g));
    expect(g.phases.work).toBeCloseTo(8, 1);
  });
});

describe('how often the full one plays', () => {
  it('waits five minutes of play from the last, whatever else was staged, and the first always gets it', () => {
    const g = stage();
    g.arrived = true;
    const next = () => { g.land({ outage: true }); const k = g.scene.kind; g.run(20); g.outage = null; g.run(20, over(g)); return k; };
    expect(next()).toBe('full');
    expect(next()).toBe('short');
    g.run(SCENE.again);
    expect(next()).toBe('full');
  });

  it('lets a scene that is being filmed end first, and drops it if the outage is over by then', () => {
    const g = stage();
    g.busy = true;
    g.land({ outage: true });
    g.run(3);
    expect(g.scene.active).toBe(false);
    g.busy = false;
    g.run(DT);
    expect(g.scene.kind).toBe('full');
    const h = stage();
    h.busy = true;
    h.land({ outage: true });
    h.run(1);
    h.outage = null;
    h.run(1);
    expect(h.scene.phase).toBeNull();
    expect(h.beats).toEqual(['done']);
  });

  it('starts their time again once when another lands, with no second alarm', () => {
    const g = stage();
    g.arrived = true;
    g.land({});
    g.run(5);
    expect(g.land({})).toBe(false);
    g.run(5);
    g.land({});
    g.run(30, over(g));
    expect(g.phases.work).toBeCloseTo(13, 1);
    expect(g.beats).toEqual(['alarm', 'clear', 'done']);
  });

  it('turns into an outage when the second one takes a product down', () => {
    const g = stage();
    g.arrived = true;
    g.land({ caught: true });
    g.run(3);
    g.land({ outage: true, severity: 4 });
    expect(g.scene.kind).toBe('full');
    expect(g.holding).toBe(true);
    g.run(40);
    expect(g.scene.phase).toBe('hold');
  });
});

describe('what cuts it short', () => {
  it('says it was skipped until it is over, and not for the next one', () => {
    const g = stage();
    g.arrived = true;
    g.land({ outage: true });
    expect(g.scene.skipped).toBe(false);
    g.run(3);
    g.scene.cut();
    g.run(3);
    g.outage = null;
    g.run(1);
    expect([g.scene.phase, g.scene.skipped]).toEqual(['clear', true]);
    g.run(10, over(g));
    g.land({ outage: true });
    expect(g.scene.skipped).toBe(false);
  });

  it('goes straight to the ending when skipped', () => {
    const g = stage();
    g.arrived = true;
    g.land({ outage: true, hopeless: true });
    g.run(3);
    g.scene.cut();
    expect(g.scene.phase).toBe('stuck');
    expect(g.scene.holding).toBe(false);
  });

  it('ends without a cheer when the product is shut down', () => {
    const g = stage();
    g.arrived = true;
    g.land({ outage: true });
    g.run(20);
    g.outage = null; g.gone = true;
    g.run(1);
    expect(g.beats).toEqual(['alarm', 'groan', 'done']);
  });

  it('puts people at an outage found in a loaded game, with no alarm', () => {
    const g = stage();
    g.outage = DOWN;
    g.scene.resume();
    g.run(5);
    expect(g.scene.active).toBe(true);
    expect(g.keys).toBe(0);
    g.outage = null;
    g.run(10, over(g));
    expect(g.beats).toEqual(['clear', 'done']);
  });
});

describe('what a question about the incident waits for', () => {
  it('is there from the moment it lands until the time to watch is up, shaking heads included', () => {
    const g = stage();
    g.arrived = true;
    expect(g.scene.watch).toBeNull();
    g.land({ outage: true, hopeless: true });
    expect(g.scene.watch).toBe('full');
    g.run(13);
    expect(g.scene.phase).toBe('stuck');
    expect(g.scene.watch).toBe('full');
    g.run(2);
    expect(g.scene.phase).toBe('hold');
    expect(g.scene.watch).toBeNull();
  });

  it('waits with a scene that waits for its turn, and says which kind it will be', () => {
    const g = stage();
    g.busy = true;
    g.land({ outage: true });
    expect(g.scene.watch).toBe('full');
    g.outage = null;
    g.run(1);
    g.land({});
    expect(g.scene.watch).toBe('through');
  });

  it('is gone with the relief after one that got through, and at once when the player skips', () => {
    const g = stage();
    g.arrived = true;
    g.land({});
    g.run(7.5);
    expect(g.scene.watch).toBe('through');
    g.run(1);
    expect(g.scene.watch).toBeNull();
    const h = stage();
    h.arrived = true;
    h.land({ outage: true, hopeless: true });
    h.run(3);
    h.scene.cut();
    expect(h.scene.phase).toBe('stuck');
    expect(h.scene.watch).toBeNull();
  });
});

it('shows a false hope half way: dark, a flicker of green, then red again', () => {
  const g = stage();
  g.arrived = true;
  g.land({ outage: true });
  const seen = [];
  g.run(12, () => { const l = g.scene.lights(); if (l !== seen.at(-1)) seen.push(l); return false; });
  expect(seen).toEqual(['red', 'dark', 'flicker', 'red']);
});
