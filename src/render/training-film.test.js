import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Someone back from a course while another moment is being filmed, on the studio engine: the whole
// renderer, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createGame } = await at('src/sim/index.js');
  const S = createGame({ seed: 7 });
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  let heard = [], t = 0;
  window.addEventListener('hitl:trainingCard', (e) => { if (e.detail.phase !== 'due') heard.push({ t, what: e.detail.phase, size: e.detail.size }); });
  window.addEventListener('hitl:swoop', (e) => heard.push({ t, what: e.detail.active ? 'film' : 'over', kind: e.detail.kind }));
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); t = +(t + 1 / 30).toFixed(3); } };
  const later = (seconds) => R.swoop.step(0, seconds);   // play that only the limits see
  const back = (staffId) => ({ type: 'trainingLanded', staffId, program: 'course', first: false, stats: [{ key: 'features', from: 40, to: 46 }] });
  let n = 0;
  const launch = () => {
    const id = 'p' + ++n;
    S.products.push({ id, name: 'Yak ' + id, category: 'crm', version: 1, quality: 60, users: 10, launchedWeek: S.week, scores: [], alive: true });
    return { type: 'launch', productId: id };
  };
  const land = (events) => { S.week++; R.handleEvents(events, S); };
  const take = () => { const was = heard; heard = []; run(31); t = 0; later(300); return was; };   // long enough for the next card
  const who = S.staff.at(-1).id, out = {};
  run(4);
  land([launch()]);   // the company's first launch; everything after it is a later one
  run(8);
  take();
  // Out of the office for real, so they walk in from the door as the launch is filmed.
  const p = S.staff.find((q) => q.id === who);
  p.mood = 'away';
  p.training = { program: 'course', focus: null, startWeek: S.week, landsWeek: S.week + 3 };
  run(16);
  take();
  p.mood = 'ok';
  p.training = null;
  land([launch(), back(who)]);
  run(16);
  out.together = take();
  land([back(who)]);
  for (let i = 0; i < 300 && !heard.some((e) => e.what === 'stat'); i++) run(1 / 30);
  R.handleEvents([launch()], S);
  run(14);
  out.unread = take();
  land([back(who)]);
  for (let i = 0; i < 300 && !heard.some((e) => e.what === 'means'); i++) run(1 / 30);
  run(1);
  R.handleEvents([launch()], S);
  run(14);
  out.read = take();
  land([back(who)]);
  S.officeStage = 1;
  R.handleEvents([{ type: 'officeUpgrade', stage: 1 }], S);
  run(20);
  out.move = take();
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

let r;
beforeAll(() => {
  const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
  const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
  r = JSON.parse(line.slice(7));
}, 260000);

const said = (list) => list.map((e) => e.what).join(' ');
const SMALL = 'open stat means close';

describe('a training card and a filmed moment', () => {
  it('waits for the launch film of the same week to end, then plays as usual', () => {
    expect(said(r.together)).toBe(`film over ${SMALL}`);
    expect(r.together[0].kind).toBe('launch_again');
  });

  it('comes down when a film starts before it was read, and plays again after it', () => {
    expect(said(r.unread)).toBe(`open stat film close over ${SMALL}`);
    const [, , film, close] = r.unread;
    expect(close.t - film.t).toBeLessThan(0.1);
  });

  it('is not shown twice when there was time to read it', () => {
    expect(said(r.read)).toBe('open stat means film close over');
  });

  it('waits for an office move, and still plays in the new office', () => {
    expect(said(r.move)).toBe(`film over ${SMALL}`);
    expect(r.move[0].kind).toBe('office_move');
  });
});
