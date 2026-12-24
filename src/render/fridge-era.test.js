import { it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// A placed fridge through a change of era with somebody at its open door, on the studio engine.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createGame } = await at('src/sim/index.js');
  const { setupFridge } = await at('src/render/checks.js');
  const S = createGame({ seed: 5 });
  S.era = { ...S.era, id: 'web2' };
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const heard = [];
  window.addEventListener('hitl:fridge', (e) => heard.push(e.detail.open));
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); };
  for (let i = 0; i < 90; i++) frame();
  const { id, who } = await setupFridge(R, S);
  const door = () => R.perks.fridges.debug.find((d) => d.id === id);
  // How far the drawn door is turned, and whether it is the steel one, with a screen in it.
  const look = () => {
    const o = R.office.placed.get(id).obj, q = o.getObjectByName('fridge_door').quaternion;
    return { steel: !!o.getObjectByName('fridge_panel_screen'), turned: +(2 * Math.acos(Math.min(1, Math.abs(q.w)))).toFixed(1) };
  };
  const out = {};
  for (let i = 0; i < 30 * 40 && !(R.moments.staging(who)?.beat === 'stare' && door().ajar === 1); i++) frame();
  for (let i = 0; i < 30; i++) frame();      // until it is quite still: a moving door is redrawn anyway
  out.before = look();
  S.era = { ...S.era, id: 'agents' };
  for (let i = 0; i < 30; i++) frame();
  out.after = look();
  out.beat = R.moments.staging(who)?.beat;
  for (let i = 0; i < 30 * 14; i++) frame();
  out.end = look();
  out.heard = heard;
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

it('changes its look with the era, and keeps its door open for whoever is looking in', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(r.stderr.slice(-2000) || r.stdout.slice(-2000));
  const out = JSON.parse(line.slice(7));
  expect(out.before.steel).toBe(false);
  expect(out.before.turned).toBeGreaterThan(1.4);
  expect(out.after).toEqual({ steel: true, turned: out.before.turned });
  expect(out.beat).toBe('stare');
  expect(out.end).toEqual({ steel: true, turned: 0 });
  expect(out.heard).toEqual([true, false]);
}, 130000);
