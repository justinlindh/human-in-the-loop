import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { CARD_GAP_S } from './training-beats.js';

// A busy stretch of people back from training, on the studio engine: the whole renderer, in a process
// of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createGame } = await at('src/sim/index.js');
  const S = createGame({ seed: 7 });
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  let heard = [], t = 0;
  window.addEventListener('hitl:trainingCard', ({ detail: d }) => heard.push({ t, what: d.phase, size: d.size, who: d.landed?.staffId, ids: d.ids }));
  window.addEventListener('hitl:swoop', (e) => { if (e.detail.kind !== 'training') heard.push({ t, what: e.detail.active ? 'film' : 'over' }); });
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.swoop.step(1 / 30); R.advance(1 / 30); t = +(t + 1 / 30).toFixed(3); } };
  const later = (seconds) => R.swoop.step(0, seconds);   // play that only the camera's limits see
  const back = (staffId, more) => ({ type: 'trainingLanded', staffId, program: 'course', first: false, stats: [{ key: 'features', from: 40, to: 46 }], ...more });
  const big = { breakthrough: { skill: 'features', gain: 8 } };
  let n = 0;
  const launch = () => {
    const id = 'p' + ++n;
    S.products.push({ id, name: 'Yak ' + id, category: 'crm', version: 1, quality: 60, users: 10, launchedWeek: S.week, scores: [], alive: true });
    return { type: 'launch', productId: id };
  };
  const land = (...events) => { S.week++; R.handleEvents(events, S); };
  const take = () => { const was = heard; heard = []; t = 0; return was; };
  const a = S.staff[0].id, b = S.staff.at(-1).id, out = { a, b };
  run(4);
  land(launch());   // the last staged scene is recent, so an ordinary return is small
  run(8);
  later(300);
  take();
  land(back(a));
  run(9);
  out.first = take();
  land(back(b));
  run(9);
  out.soon = take();
  land(back(b, { idea: { category: 'crm' } }));
  run(9);
  out.idea = take();
  R.setSpeed(4);
  land(back(b, big));
  run(16);
  R.setSpeed(1);
  out.top = take();
  land(back(a, big), back(b, big));
  run(36);
  out.pair = take();
  later(300);
  // Out of the office for real, so they walk in from the door with the bag.
  Object.assign(S.staff[0], { mood: 'away', training: { program: 'course', focus: null, startWeek: S.week, landsWeek: S.week + 3 } });
  run(16);
  take();
  Object.assign(S.staff[0], { mood: 'ok', training: null });
  land(launch(), back(a, big));
  run(16);
  land(back(b, { idea: { category: 'crm' } }));
  run(12);
  land(back(b));
  run(9);
  out.kept = { bag: R.training.bagDown(a) ? 'beside them' : R.training.bagOf(a) ? 'in hand' : 'gone', waiting: R.training.waiting };
  later(60);
  run(16);
  out.film = take();
  run(12);
  out.put = R.training.bagOf(a) === null;
  run(${CARD_GAP_S});
  later(300);
  take();
  land(back(b));
  run(0.1);
  land(back(a, big));
  run(60);
  out.compete = take();
  land(back(b, { program: 'workshop' }));
  run(14);
  out.shop = take();
  later(300);
  land(back(a, big), back(b, { program: 'workshop' }));
  run(36);
  out.beside = take();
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

const opened = (list) => list.filter((e) => e.what === 'open').map((e) => [e.who, e.size]);

describe('a busy stretch of training', () => {
  it('shows an ordinary return a small card, and the next one soon after none, so their notices show as usual', () => {
    expect(opened(r.first)).toEqual([[r.a, 'medium']]);
    expect(r.soon).toEqual([]);
  });

  it('still shows a product idea its card', () => {
    expect(opened(r.idea)).toEqual([[r.b, 'medium']]);
  });

  it('plays a breakthrough in full at top speed, however recent the last card', () => {
    expect(opened(r.top)).toEqual([[r.b, 'full']]);
  });

  it('gives each of two breakthroughs in one week its own scene', () => {
    expect(opened(r.pair)).toEqual([[r.a, 'full'], [r.b, 'full']]);
    expect(r.pair.filter((e) => e.what === 'due').flatMap((e) => e.ids).sort()).toEqual([r.a, r.b].sort());
  });

  it('keeps a breakthrough for its full scene after a film of the same week, and shows a product idea meanwhile', () => {
    expect(r.film.map((e) => e.what).filter((w) => ['film', 'over', 'open'].includes(w))).toEqual(['film', 'over', 'open', 'open']);
    expect(opened(r.film)).toEqual([[r.b, 'medium'], [r.a, 'full']]);
    // An ordinary return meanwhile has no card: its notices show as usual.
    expect(r.film.filter((e) => e.what === 'due').flatMap((e) => e.ids)).toEqual([r.a, r.b]);
  });

  it('leaves the bag beside someone at their desk whose breakthrough is still to come, and puts it away after', () => {
    expect(r.kept).toEqual({ bag: 'beside them', waiting: 1 });
    expect(r.put).toBe(true);
  });

  it('puts a breakthrough before a small card that has not opened yet, which waits its turn after it', () => {
    expect(opened(r.compete)).toEqual([[r.a, 'full'], [r.b, 'medium']]);
    const closed = r.compete.find((e) => e.what === 'close'), next = r.compete.filter((e) => e.what === 'open')[1];
    expect(next.t - closed.t).toBeGreaterThan(CARD_GAP_S - 0.2);
  });

  it('always shows what a workshop brought, however recent the last card', () => {
    expect(opened(r.shop)).toEqual([[r.b, 'medium']]);
  });

  it('puts a breakthrough before the card of a workshop that ends the same week', () => {
    expect(opened(r.beside)).toEqual([[r.a, 'full'], [r.b, 'medium']]);
  });
});
