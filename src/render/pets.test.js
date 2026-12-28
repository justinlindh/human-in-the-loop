import { describe, it, expect, beforeAll } from 'vitest';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

// The cat on a desk, and the pets' visits to people, on the studio engine: the whole renderer, each in a process of
// its own.
const ROOT = resolve(__dirname, '../..');
function start(mock) {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: '${mock}', quality: 'medium', width: 1280, height: 720 });
  const S = made ?? state, out = {};
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); };
`;
}
const END = 'console.log(JSON.stringify(out)); process.exit(0);';

function onDesk() {
  return `${start('hq')}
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
  ${END}`;
}

// The dog and the cat go to people at their desks and to somebody standing, with the view as it is and turned once.
function visits(mock) {
  return `${start(mock)}
  const { Raycaster, Vector3 } = await import('three');
  S.pendingDecision = null; R.perks.hold = true;
  for (let i = 0; i < 60; i++) frame();
  const drawn = (id) => { let p = null; R.scene.traverse((o) => { if (o.userData.staffId === id) p = o.parent.position; }); return p; };
  const seated = S.staff.filter((p) => { const w = R.walkOf(p.id); return w && !w.hidden && !w.path.length && !w.temp && w.goal?.seated; }).map((p) => p.id);
  const send = (species, id) => {
    S.pets = [{ id: 'pet', species, name: 'Pet', ownerId: species === 'cat' ? id : null }]; R.pets.reset();
    for (let i = 0; i < 5; i++) frame();
    // It sets off from close by, so that it is soon there.
    const q = drawn(id), near = R.office.nav().freePoint(q.x + 2.5, q.z + 1.5);
    if (near) R.pets.standAt('pet', near.x, near.z);
    return R.pets.force('pet', 'visit', id);
  };
  const arrives = (id) => {
    for (let i = 0; i < 30 * 40; i++) {
      frame();
      const p = R.pets.peek('pet'), q = drawn(id);
      if (p.plan !== 'visit' || p.target?.staffId !== id) return null;   // given up: they are walking about
      if (!p.path && p.pose === 'sit') { for (let k = 0; k < 10; k++) frame(); return +Math.hypot(p.pos[0] - q.x, p.pos[1] - q.z).toFixed(2); }
    }
    return null;
  };
  // The share of the pet with nothing between it and the camera.
  const seen = () => {
    let pet = null; const own = new Set(), solid = [], dir = new Vector3(), v = new Vector3(), ray = new Raycaster();
    R.scene.traverse((o) => { if (o.name === 'pet') pet = o; }); pet.traverse((o) => own.add(o));
    R.scene.updateMatrixWorld(true); R.camera.getWorldDirection(dir).negate(); ray.camera = R.camera; ray.far = 15;
    R.scene.traverseVisible((o) => { if (o.isMesh && !own.has(o) && !o.material?.transparent && o.userData.staffId === undefined) solid.push(o); });
    let n = 0, open = 0;
    pet.traverse((o) => { const p = o.isMesh && o.geometry.attributes.position; if (p) for (let i = 0; i < p.count; i += 240) { n++; ray.set(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).addScaledVector(dir, 0.02), dir); if (!ray.intersectObjects(solid, false).length) open++; } });
    return +(open / n).toFixed(2);
  };

  out.visits = [];
  const go = (species, id, how) => { const m = send(species, id) ? arrives(id) : null; if (m !== null) out.visits.push({ species, how, m, seen: seen() }); };
  for (const turned of [false, true]) {
    if (turned) { R.rotateView(1); for (let i = 0; i < 60; i++) frame(); }
    for (const species of ['dog', 'cat']) for (const id of seated.slice(0, 3)) go(species, id, turned ? 'turned' : 'seated');
  }
  const id = seated[0], nav = R.office.nav(), L = R.office.current.L, spots = [], from = { ...drawn(id) };
  for (let x = 1 - L.W / 2; x <= L.W / 2 - 1; x += 0.5) for (let z = 1 - L.D / 2; z <= L.D / 2 - 1; z += 0.5) if ([-1, 0, 1].every((i) => [-1, 0, 1].every((j) => !nav.isBlocked(x + i, z + j)))) spots.push({ x, z });
  const to = spots.sort((a, b) => Math.hypot(b.x - from.x, b.z - from.z) - Math.hypot(a.x - from.x, a.z - from.z))[0];
  const stand = () => { R.standAt(id, to.x, to.z); R.catchFor(id, { anim: 'idle', t: 90, moment: 'other' }); };
  // Somebody is suddenly elsewhere while the dog is on its way to them, and then stands there.
  if (send('dog', id)) { for (let i = 0; i < 8; i++) frame(); stand(); out.followed = arrives(id); }
  for (const species of ['dog', 'cat']) { stand(); go(species, id, 'standing'); }
  ${END}`;
}

const run = (script) => new Promise((done, fail) => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { cwd: ROOT, timeout: 170000 });
  let said = '', wrong = '';
  child.stdout.on('data', (d) => { said += d; });
  child.stderr.on('data', (d) => { wrong += d; });
  child.on('close', () => {
    const line = said.split('\n').find((l) => l.startsWith('{'));
    if (line) done(JSON.parse(line)); else fail(new Error(wrong.slice(-2000) || said.slice(-2000)));
  });
});

describe('the cat on a desk', () => {
  let out;
  beforeAll(async () => { out = await run(onDesk()); }, 180000);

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

describe('a pet visiting people', () => {
  const OFFICES = ['garage', 'floor', 'hq'], got = {};
  beforeAll(async () => { await Promise.all(OFFICES.map(async (mock) => { got[mock] = await run(visits(mock)); })); }, 180000);

  it.each(OFFICES)('stops far enough off in the %s to keep its head out of them', (mock) => {
    const all = got[mock].visits, of = (species, how) => all.filter((v) => v.species === species && v.how === how).length;
    // Not everybody has room for one beside their desk, or stays there.
    for (const species of ['dog', 'cat']) for (const how of ['seated', 'standing']) expect(of(species, how), `${species}, ${how}`).toBeGreaterThan(0);
    for (const { species, m } of all) {
      expect(m).toBeGreaterThan(species === 'dog' ? 0.95 : 0.75);
      expect(m).toBeLessThan(1.3);
    }
  });

  it.each(OFFICES)('stops in the %s where the camera sees it, whichever way the view is turned', (mock) => {
    const seen = got[mock].visits.map((v) => v.seen).sort((a, b) => a - b);
    expect(seen[0]).toBeGreaterThan(0.2);
    expect(seen[Math.floor(seen.length / 4)]).toBeGreaterThan(0.5);
  });

  it.each(OFFICES)('goes after somebody who moved meanwhile in the %s', (mock) => {
    expect(got[mock].followed).toBeGreaterThan(0.95);
    expect(got[mock].followed).toBeLessThan(1.3);
  });
});
