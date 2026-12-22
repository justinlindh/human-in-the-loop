import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The office through the title screen, a new company, the title again and the save continued, on the
// studio engine: the whole renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  // Each character remembers what it was made from.
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const transform = (file, src) => (file.endsWith('/render/sync.js')
    ? src.replace('const char = createCharacter(', 'globalThis.__made = (globalThis.__made ?? 0) + 1; const char = createCharacter(')
      .replace('const r = {\\n      id: s.id, char,', 'const r = {\\n      madeFor: JSON.stringify([s.name, s.role, s.appearance]), id: s.id, char,')
      .replace('const recs = new Map();', 'const recs = globalThis.__recs = new Map();') : src);
  const { createGame } = await at('src/sim/index.js');
  const title = createGame({ seed: 11 });
  title.pets = [{ id: 'pet1', species: 'cat', name: 'Title cat', ownerId: null, arrivedWeek: 0 }];
  const { R, clock } = await createRuntime({ state: title, quality: 'medium', transform });
  const run = (S, frames) => { for (let i = 0; i < frames; i++) { clock.tick(); R.sync(S); R.advance(1 / 30); } };
  const people = () => [...globalThis.__recs.values()];
  const look = (S) => ({
    right: S.staff.map((s) => globalThis.__recs.get(s.id)?.madeFor === JSON.stringify([s.name, s.role, s.appearance])),
    extra: people().length - S.staff.length,
    walking: people().filter((r) => r.path.length || r.mode !== 'placed').length,
    drawn: (() => { const ids = []; R.scene.traverse((o) => { if (o.userData.staffId) ids.push(o.userData.staffId); }); return ids.sort().join(); })(),
    pets: R.pets.count, made: globalThis.__made,
  });
  const out = {};
  run(title, 60);
  // Something of the title's under way: a walk across the room, papers on the floor, prize balloons and someone gone.
  const desk = title.office.placed.find((p) => /desk/.test(p.itemId));
  R.handleEvents([{ type: 'incentive', staffId: 's1', reward: 'balloons' }], title);
  R.loose?.burst([0, 1, 0], { kinds: ['sheet'], n: 8 });
  run(title, 5);
  out.title = look(title);
  out.papers = R.loose?.live.length ?? 0;
  const own = createGame({ seed: 5, companyName: 'Test Co' });
  out.shared = own.staff.filter((s) => title.staff.some((t) => t.id === s.id)).length;
  R.sync(own);
  out.first = { ...look(own), papers: R.loose?.live.length ?? 0 };
  run(own, 90);
  out.own = look(own);
  const title2 = createGame({ seed: 23 });
  run(title2, 10);
  out.title2 = look(title2);
  const save = JSON.parse(JSON.stringify(own));
  R.sync(save);
  out.continued = look(save);
  run(save, 90);
  out.later = look(save);
  // Within the game, a hire walks in and someone who leaves walks out, as ever.
  save.staff.pop();
  R.sync(save);
  out.left = { extra: people().length - save.staff.length, drawn: look(save).drawn };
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

describe('the office when another company is loaded', () => {
  it('has something of the title company to get wrong', () => {
    expect(out.shared).toBeGreaterThan(0);
    expect(out.papers).toBeGreaterThan(0);
    expect(out.title.pets).toBe(1);
  });

  it('shows the people of the company on show, every time', () => {
    for (const step of ['title', 'first', 'own', 'title2', 'continued', 'later']) {
      expect(out[step].right.every(Boolean), step).toBe(true);
      expect(out[step].extra, step).toBe(0);
    }
  });

  it('puts them in place at once, with nobody walking out or in', () => {
    expect(out.first.walking).toBe(0);
    expect(out.continued.walking).toBe(0);
    expect(out.first.drawn.split(',').length).toBe(out.first.right.length);
  });

  it('keeps no pets or papers of the last company', () => {
    expect(out.first.pets).toBe(0);
    expect(out.first.papers).toBe(0);
  });

  it('makes nobody again while a game goes on', () => {
    expect(out.own.made).toBe(out.first.made);
    expect(out.later.made).toBe(out.continued.made);
  });

  it('still lets someone who leaves walk out', () => {
    expect(out.left.extra).toBe(0);
    expect(out.left.drawn.split(',').length).toBeGreaterThan(out.later.right.length - 1);
  });
});
