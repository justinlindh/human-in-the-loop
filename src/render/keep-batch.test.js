import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Buying, selling and moving on the studio engine, in a process of its own: what the merged batch
// draws after each, and that a bought piece leaves it drawing while a sale or a move does not.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const S = createMockSim({ scenario: 'hq', seed: 7 }).state;
  const { R, clock } = await createRuntime({ state: S, quality: 'low' });
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); };
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) frame(); };
  const merged = () => { let n = 0; R.scene.traverse((o) => { if (o.userData.drawnByBatch) n++; }); return n; };
  // Meshes of a placed piece that draw by themselves, and through the batch.
  const piece = (id) => {
    const out = { own: 0, batch: 0 };
    R.office.placed.get(id).obj.children.forEach((m) => { if (!m.isMesh) return; if (m.userData.drawnByBatch) out.batch++; else if (m.visible) out.own++; });
    return out;
  };
  run(2);
  const out = { start: merged() };
  S.office.placed.push({ id: 'bought', itemId: 'water_cooler', level: 1, x: 2, y: 2, rot: 0 });
  frame();
  out.bought = { merged: merged(), piece: piece('bought') };
  run(4);
  out.settled = { merged: merged(), piece: piece('bought') };
  S.office.placed.push({ id: 'second', itemId: 'water_cooler', level: 1, x: 4, y: 2, rot: 0 });
  frame();
  S.office.placed = S.office.placed.filter((p) => p.id !== 'second');
  frame();
  out.soldUnmerged = merged();
  run(4);
  S.office.placed = S.office.placed.filter((p) => p.id !== 'bought');
  frame();
  out.sold = merged();
  run(4);
  out.afterSale = merged();
  S.office.placed[0].x += 1;
  frame();
  out.moved = merged();
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

let out;
beforeAll(() => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  out = JSON.parse(line.slice(7));
}, 130000);

describe('the merged furniture when something changes', () => {
  it('keeps drawing when a piece is bought, with the new one on its own', () => {
    expect(out.bought.merged, JSON.stringify(out)).toBe(out.start);
    expect(out.bought.piece.own, JSON.stringify(out)).toBeGreaterThan(0);
    expect(out.bought.piece.batch, JSON.stringify(out)).toBe(0);
  });

  it('takes the bought piece in once it has settled', () => {
    expect(out.settled.piece.batch, JSON.stringify(out)).toBeGreaterThan(0);
    expect(out.settled.piece.own, JSON.stringify(out)).toBe(0);
    expect(out.settled.merged, JSON.stringify(out)).toBeGreaterThan(out.start);
  });

  it('gives the originals back at once on a sale or a move, and merges again', () => {
    expect([out.soldUnmerged, out.sold, out.moved], JSON.stringify(out)).toEqual([0, 0, 0]);
    expect(out.afterSale, JSON.stringify(out)).toBe(out.start);
  });
});
