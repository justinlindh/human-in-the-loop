import { describe, expect, it } from 'vitest';
import { createUserTest, TEST, TEST_S } from './user-test.js';
import { FIRST_TEST_PROBLEMS } from '../data/first-test.js';
import { drawStuck, STUCK } from './user-test-screen.js';
import { goRound } from './guest.js';

const DT = 1 / 30;
function play() {
  const g = { beats: [], at: [], clock: 0 };
  g.test = createUserTest({ on: (b) => { g.beats.push(b); g.at.push(g.clock); } });
  g.run = (seconds) => { for (let t = 0; t < seconds - 1e-6; t += DT) { g.clock += DT; g.test.tick(DT); } };
  return g;
}
const about = (list, want) => list.forEach((x, i) => expect(x).toBeCloseTo(want[i], 0.7));

describe('the way round somebody', () => {
  const near = (path, c) => Math.min(...path.slice(1).flatMap((q, i) => [0, 0.25, 0.5, 0.75, 1].map((k) => Math.hypot(path[i].x + (q.x - path[i].x) * k - c.x, path[i].z + (q.z - path[i].z) * k - c.z))));
  const c = { x: 0, z: 0.1 }, straight = [{ x: -2, z: 0 }, { x: 2, z: 0 }, { x: 2, z: 3 }];

  it('goes past at arm\'s length and picks the way up again', () => {
    const path = goRound(straight, c, 0.6);
    expect(near(straight, c)).toBeLessThan(0.2);
    expect(near(path, c)).toBeGreaterThan(0.57);
    expect(path[0]).toEqual(straight[0]);
    expect(path.slice(-2)).toEqual(straight.slice(1));
  });

  it('takes the other side when the short one is closed, and stays put when both are', () => {
    expect(goRound(straight, c, 0.6).some((q) => q.z < -0.3)).toBe(true);
    expect(goRound(straight, c, 0.6, (x, z) => z < -0.3).some((q) => q.z > 0.6 && q.x < 1)).toBe(true);
    expect(goRound(straight, c, 0.6, () => true)).toBe(straight);
  });

  it('leaves a way that starts or ends beside them alone', () => {
    const from = [{ x: 0.2, z: 0 }, { x: 2, z: 0 }], to = [...from].reverse();
    expect(goRound(from, c, 0.6)).toBe(from);
    expect(goRound(to, c, 0.6)).toBe(to);
  });
});

describe('before the card', () => {
  it('keeps the card closed for eight seconds, stuck on the problem once seated', () => {
    const g = play();
    g.run(2.5);
    g.test.arrive();
    expect(g.test.beat).toBe('stuck');
    g.run(5.4);
    expect(g.test.waiting).toBe(true);
    g.run(0.2);
    expect(g.test.waiting).toBe(false);
    expect(g.test.phase).toBe('card');
    expect(g.test.stuckT).toBeCloseTo(5.6, 1);
  });

  it('opens it after eight even if the stranger is still walking', () => {
    const g = play();
    g.run(8.1);
    expect(g.test.waiting).toBe(false);
    expect(g.test.beat).toBe('arrive');
  });

  it('opens it at once when skipped, and still plays what follows the choice', () => {
    const g = play();
    g.run(1);
    g.test.skip();
    expect(g.test.waiting).toBe(false);
    g.test.answer(0);
    g.run(1);
    expect(g.test.beat).toBe('stuck');
    expect(g.test.phase).toBe('watch');
  });
});

describe('after the choice', () => {
  const after = (choice) => { const g = play(); g.test.arrive(); g.run(8.1); g.beats.length = g.at.length = 0; g.clock = 0; g.test.answer(choice); g.run(12); return g; };

  it('watches for ten seconds: stuck again, a flinch, the stranger gives up, the result', () => {
    const g = after(0);
    expect(g.beats).toEqual(['flinch', 'leave', 'result', 'over']);
    about(g.at, [4, 6, 8, 10]);
  });

  it('explains for seven', () => {
    const g = after(1);
    expect(g.beats).toEqual(['run', 'show', 'bye', 'result', 'over']);
    about(g.at, [0, 2, 6, 7, 7]);
  });

  it('skips the test in three', () => {
    const g = after(2);
    expect(g.beats).toEqual(['bye', 'result', 'over']);
    about(g.at, [0, 3, 3]);
  });

  it('shows the result once when the player skips the scene, before it or after it', () => {
    for (const at of [1, 9]) {
      const g = play();
      g.test.arrive();
      g.run(8.1);
      g.test.answer(0);
      g.run(at);
      g.test.skip();
      g.run(3);
      expect(g.beats.filter((b) => b === 'result')).toHaveLength(1);
      expect(g.beats.at(-1)).toBe('over');
      expect(g.test.left).toBe(0);
    }
  });
});

it('never stops the clock longer than eighteen seconds besides the card', () => {
  expect(TEST_S).toBe(18);
  expect(TEST.before).toBe(8);
});

describe('the screen the stranger is stuck on', () => {
  // A canvas that notes what is written on it.
  function page() {
    const said = [];
    const ctx = new Proxy({}, { get: (o, k) => (k === 'fillText' ? (s) => said.push(String(s)) : k === 'measureText' ? (s) => ({ width: String(s).length * 12 }) : o[k] ?? (() => {})), set: (o, k, v) => { o[k] = v; return true; } });
    return { ctx, said };
  }
  it('has a picture for every problem the game can pick', () => {
    expect(Object.keys(STUCK).sort()).toEqual(Object.keys(FIRST_TEST_PROBLEMS).sort());
  });
  it('shows each one plainly', () => {
    const at = (problem, t) => { const p = page(); drawStuck(p.ctx, problem, t, 'Clippy Returns'); return p.said.join('|'); };
    expect(at('save_button', 3)).toMatch(/Not saved/);
    expect(at('save_button', 3)).not.toMatch(/(^|\|)Save(\||$)/);
    expect(at('long_form', 5)).toMatch(/Page 4 of 11/);
    expect(at('ok_cancel', 5).match(/Cancel/g).length).toBeGreaterThan(1);
    expect(at('logo_click', 5)).toMatch(/Clippy Returns/);
  });
});
