import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { allAtOnce, inSlices } from './training-spot.js';

describe('a search spread over several frames', () => {
  // Each step takes `cost` ms.
  function searched(steps, cost) {
    let now = 0, done = 0;
    const go = inSlices((function* () { for (; done < steps; done++) { now += cost; yield; } return 'found'; })(), () => now);
    const frames = [];
    for (let i = 0; i < 500; i++) { const from = now, { done: over, value } = go(); frames.push(now - from); if (over) return { frames, value, again: go() }; }
    return { frames };
  }

  it('does a few milliseconds of it in each, and has the answer at the end', () => {
    const { frames, value, again } = searched(60, 0.5);
    expect(value).toBe('found');
    expect(Math.max(...frames)).toBeLessThan(4);
    expect(frames.length).toBeGreaterThan(8);
    expect(frames.length).toBeLessThan(16);
    expect(again).toEqual({ done: true, value: 'found' });
  });

  it('goes on however slow a single step is', () => expect(searched(5, 40).frames.filter(Boolean)).toEqual([40, 40, 40, 40, 40]));

  it('finds the same as in one go', () => expect(allAtOnce((function* () { yield; yield; return 7; })())).toBe(7));
});

// Somebody back from a course with a colleague's workshop in the same week, on the studio engine in a process of
// its own. Its clock stands still within a frame, so the search gets one that moves on each time it looks.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createGame } = await at('src/sim/index.js');
  const hook = (s, a, b) => { if (!s.includes(a)) throw new Error('no hook ' + a); return s.replace(a, b); };
  globalThis.__ms = 0;
  globalThis.__began = 0;
  const transform = (file, src) => {
    if (file.endsWith('/render/training-spot.js')) return hook(src, 'now = () => performance.now()', 'now = () => (globalThis.__ms += 0.2)');
    if (file.endsWith('/render/training.js')) return hook(src, 'go: inSlices(steps())', 'go: (globalThis.__began++, inSlices(steps()))');
    return src;
  };
  const S = createGame({ seed: 7 });
  const { R, clock } = await createRuntime({ state: S, quality: 'medium', transform });
  let heard = [];
  window.addEventListener('hitl:trainingCard', (e) => { if (e.detail.phase === 'open') heard.push(e.detail.size); });
  const frame = () => { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); };
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) frame(); };
  const [mate, who] = S.staff, out = {};
  const back = (p, more) => ({ type: 'trainingLanded', staffId: p.id, program: 'course', first: true, stats: [{ key: 'features', from: 40, to: 46 }], ...more });
  run(4);
  // Lands both, and counts the frames until somebody has a place. turn: only the one from the course, with news that
  // waits until the camera is free again, and the view turns while it is looking.
  const land = (turn) => {
    who.mood = 'away';
    who.training = { program: 'course', focus: null, startWeek: S.week, landsWeek: S.week + 3 };
    run(16);
    who.mood = 'ok';
    who.training = null;
    S.week++;
    heard = [];
    globalThis.__began = 0;
    R.handleEvents(turn ? [back(who, { breakthrough: { skill: 'features', gain: 8 } })] : [back(who), back(mate, { program: 'workshop', first: false })], S);
    let frames = 0, looked = 0, slow = 0;
    for (; frames < 900 && !R.training.debug; frames++) {
      const was = globalThis.__ms;
      frame();
      const ms = globalThis.__ms - was;
      if (ms > 0) looked++;
      slow = Math.max(slow, ms);
      if (turn && looked === 3) { looked++; R.rotateView(1); }
    }
    const first = R.training.debug?.size;
    run(45);
    return { looked, slow, began: globalThis.__began, first, heard };
  };
  out.still = land(false);
  run(60);
  out.turned = land(true);
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('somebody back from a course, while their place is being looked for', () => {
  let r;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
    r = JSON.parse(line.slice(7));
  }, 260000);

  it('takes several frames over it, none of them long', () => {
    expect(r.still.looked).toBeGreaterThan(3);
    expect(r.still.slow).toBeLessThan(4);
    expect(r.still.began).toBe(1);
  });

  it('keeps their turn meanwhile: a colleague\'s smaller card comes after theirs', () => {
    expect(r.still.first).toBe('full');
    expect(r.still.heard).toEqual(['full', 'medium']);
  });

  it('looks again when the view turned before it was done, as soon as the camera is free', () => {
    expect(r.turned.began).toBeGreaterThan(1);
    expect(r.turned.heard).toEqual(['full']);
  });
});
