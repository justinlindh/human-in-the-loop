import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The cat on a desk and the dog on its rounds, on the studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: 'hq', quality: 'medium', width: 1280, height: 720 });
  const S = made ?? state, out = {};
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); };
  const pens = () => R.loose.live.filter((p) => p.kind === 'pen').length;
  S.pets = [{ id: 'cat', species: 'cat', name: 'Cat', look: 0 }];
  for (let i = 0; i < 60; i++) frame();
  // Sends the cat to a desk and waits until its paw is up. -> whether it got there
  const paw = () => {
    if (!R.pets.force('cat', 'knock')) return false;
    for (let i = 0; i < 30 * 60; i++) { frame(); const p = R.pets.peek('cat'); if (p.plan === 'knock' && p.pose === 'swipe' && p.y > 0.3) return true; }
    return false;
  };

  out.paw = paw();
  const before = pens();
  for (let i = 0; i < 30 * 3; i++) frame();
  out.knocked = pens() - before;

  // A scene starts while its paw is up, and is over two seconds later.
  out.again = paw();
  const start = pens(), key = R.spotlights.begin('million', null, 60, null, () => true);
  out.filmed = R.spotlight()?.kind ?? null;
  for (let i = 0; i < 30 * 2; i++) frame();
  out.during = pens() - start;
  R.spotlights.end(key);
  for (let i = 0; i < 30 * 2; i++) frame();
  out.after = pens() - start;

  // A dog goes to people at their desks: how far from them it sits.
  R.perks.hold = true;
  S.pets = [{ id: 'dog', species: 'dog', name: 'Dog', ownerId: null }];
  for (let i = 0; i < 60; i++) frame();
  const drawn = (id) => { let p = null; R.scene.traverse((o) => { if (o.userData.staffId === id) p = o.parent.position; }); return p; };
  const arrive = (id, moved = null) => {
    for (let i = 0; i < 400; i++) if (R.pets.force('dog', 'visit') && R.pets.peek('dog').target?.staffId === id) break;
    if (R.pets.peek('dog').target?.staffId !== id) return null;
    if (moved) { for (let i = 0; i < 15; i++) frame(); moved(); }
    for (let i = 0; i < 30 * 40; i++) {
      frame();
      const p = R.pets.peek('dog'), q = drawn(id);
      if (p.plan !== 'visit' || p.target?.staffId !== id) return null;   // given up: they are walking about
      if (!p.path && p.pose === 'sit') return +Math.hypot(p.pos[0] - q.x, p.pos[1] - q.z).toFixed(2);
    }
    return null;
  };
  const still = S.staff.filter((p) => { const w = R.walkOf(p.id); return w && !w.hidden && !w.path.length && !w.temp && w.goal?.seated; }).map((p) => p.id);
  out.gaps = still.slice(0, 6).map((id) => arrive(id));
  // Somebody is suddenly elsewhere while the dog is on its way to them.
  const id = still[0], nav = R.office.nav(), spots = [];
  for (let x = -6; x <= 6; x += 0.5) for (let z = -4; z <= 4; z += 0.5) if ([-1, 0, 1].every((i) => [-1, 0, 1].every((j) => !nav.isBlocked(x + i, z + j)))) spots.push({ x, z });
  const from = { ...drawn(id) }, to = spots.sort((a, b) => Math.hypot(b.x - from.x, b.z - from.z) - Math.hypot(a.x - from.x, a.z - from.z))[0];
  out.followed = arrive(id, () => { R.standAt(id, to.x, to.z); R.catchFor(id, { anim: 'idle', t: 60, moment: 'other' }); });
  console.log(JSON.stringify(out));
  process.exit(0);
`;
}

let out;
beforeAll(() => {
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 170000 });
  const line = run.stdout.split('\n').find((l) => l.startsWith('{'));
  if (!line) throw new Error(run.stderr.slice(-2000) || run.stdout.slice(-2000));
  out = JSON.parse(line);
}, 180000);

describe('the cat on a desk', () => {
  it('knocks a pen off', () => {
    expect(out.paw).toBe(true);
    expect(out.knocked).toBe(1);
  });

  it('waits with it while a scene has the camera', () => {
    expect(out.again).toBe(true);
    expect(out.filmed).toBe('million');
    expect(out.during).toBe(0);
    expect(out.after).toBe(1);
  });
});

describe('a dog visiting people', () => {
  it('sits far enough off to keep its head out of them', () => {
    // Not everybody has room for a dog beside their desk, or stays there.
    const reached = out.gaps.filter((gap) => gap !== null);
    expect(reached.length).toBeGreaterThanOrEqual(4);
    for (const gap of reached) { expect(gap).toBeGreaterThan(0.95); expect(gap).toBeLessThan(1.3); }
  });

  it('goes after somebody who moved meanwhile', () => {
    expect(out.followed).toBeGreaterThan(0.95);
    expect(out.followed).toBeLessThan(1.3);
  });
});
