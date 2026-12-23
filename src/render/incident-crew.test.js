import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// Who is at an outage when the camera gets there, whatever they were doing before: the whole renderer on
// the studio engine, in a process of its own.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const seam = 'const atIt = () =>';
  const transform = (file, src) => (file.endsWith('/render/sync.js') ? src.replace(seam, 'globalThis.__crew = () => ({ incidents, hub, standup, recs, hubAt, rig }); ' + seam) : src);
  const out = {};
  for (const [name, { rack = true, before, land = 'outage' }] of Object.entries({
    standup: { before: 'standup' },
    standupDesk: { rack: false, before: 'standup' },
    chat: { before: 'chat' },
    party: { before: 'party' },
    working: { rack: false, before: 'work' },
    small: { before: 'standup', land: 'small' },
    home: { rack: false, before: 'home' },
    allHome: { before: 'allHome' },
    hopeless: { before: 'work' },
  })) {
    const S = createMockSim({ scenario: 'floor' }).state;
    S.outage = null;
    if (!rack) S.office.placed = S.office.placed.filter((p) => p.itemId !== 'server_rack');
    const { R, clock } = await createRuntime({ state: S, quality: 'medium', transform });
    R.perks.hold = true;
    const play = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); note?.(i / 30); } };
    const lines = S.staff.map((p, i) => ({ staffId: p.id, text: i < 3 ? 'The next one ships today.' : null }));
    const standup = () => R.handleEvents([{ type: 'standup', mode: 'daily', lines }], S);
    play(170);
    const ids = ['s1', 's2', 's3'], productId = S.products[0].id, o = out[name] = {};
    if (before === 'standup') standup();
    if (before === 'party') R.handleEvents([{ type: 'celebrate', scope: 'company', cause: 'Clippy launched' }], S);
    if (before === 'chat') for (const id of ids) globalThis.__crew().recs.get(id).temp = { anim: 'idle', t: 5, goal: { x: 0, z: 0, yaw: 0, anim: 'idle' }, back: true, talk: true };
    play(2);
    o.gathered = ids.filter((id) => globalThis.__crew().recs.get(id).temp?.standup).length;
    if (/home/i.test(before)) for (const p of S.staff) p.remote = before === 'allHome' || ids.includes(p.id);
    // The attack's question, open for a while and then answered.
    S.pendingDecision = { eventId: 'ransomware', choices: [] };
    R.setPaused(true); play(3); R.setPaused(false);
    S.pendingDecision = null;
    if (land === 'outage') S.outage = { productId, kind: 'db_wipe', severity: 3, weeks: 0, unrecoverable: false, responderIds: ids, etaWeeks: 1, cost: { cash: 0, brand: 0, customers: 0 }, cause: '' };
    R.handleEvents([{ type: 'incident', kind: 'db_wipe', productId, caught: land !== 'outage', severity: land === 'outage' ? 3 : 1 }], S);
    const cam = () => { const { rig, hubAt } = globalThis.__crew(), h = hubAt(); return Math.hypot(rig.target.x - h.x, rig.target.z - h.z); };
    o.arrive = {};
    play(20, (t) => {
      const c = globalThis.__crew();
      if (cam() < 0.7) o.camera ??= t;
      // A standup is due as the scene plays.
      if (t === 6 && land === 'outage') { standup(); o.duringScene = !!globalThis.__crew().standup; }
      const here = [...c.recs.values()].filter((r) => r.temp?.respond && !r.path.length).map((r) => r.id);
      for (const id of here) o.arrive[id] ??= t;
      if (c.incidents.phase === 'work') o.atWork ??= { t, here: here.length, lead: c.hub?.lead?.id ?? null };
      if (t > 8 && c.incidents.phase === 'work') o.least = Math.min(o.least ?? 9, here.length);
      o.standupLeft = !!c.standup;
    });
    o.kind = globalThis.__crew().incidents.kind;
    if (name !== 'hopeless') continue;
    // The scene is over and the others hold a standup, when it turns out nobody can fix the outage.
    for (let i = 0; i < 15 && globalThis.__crew().incidents.phase !== 'hold'; i++) play(1);
    R.handleEvents([{ type: 'standup', mode: 'daily', lines: S.staff.map((p, i) => ({ staffId: p.id, text: i > 2 && i < 6 ? 'The next one ships today.' : null })) }], S);
    play(3);
    o.meeting = !!globalThis.__crew().standup;
    S.outage = { ...S.outage, unrecoverable: true };
    play(1);
    o.phase = globalThis.__crew().incidents.phase;
    o.meetingStays = !!globalThis.__crew().standup;
  }
  console.log('OUT' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('the people an outage names', () => {
  let out;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('OUT'));
    if (!line) throw new Error(p.stderr.slice(-3000));
    out = JSON.parse(line.slice(3));
    if (process.env.SHOW) console.log(JSON.stringify(out, null, 1));
  }, 250000);

  for (const [name, title] of [['standup', 'a standup that gathered while the question was open'], ['standupDesk', 'that standup, with no rack to work at'], ['chat', 'a chat'], ['party', 'a launch party'], ['working', 'their desks']]) {
    it(`come from ${title}, and stay to the end`, () => {
      const o = out[name];
      expect(Object.keys(o.arrive)).toEqual(expect.arrayContaining(['s1', 's2', 's3']));
      expect(Math.max(...['s1', 's2', 's3'].map((id) => o.arrive[id]))).toBeLessThan(6);
      expect(o.least).toBeGreaterThanOrEqual(3);
    });
  }

  it('are covered for by whoever is in when they all work from home', () => {
    const at = Object.keys(out.home.arrive);
    expect(at.length).toBeGreaterThanOrEqual(2);
    expect(at.filter((id) => ['s1', 's2', 's3'].includes(id))).toEqual([]);
    expect(out.home.kind).toBe('full');
    expect(out.home.least).toBeGreaterThanOrEqual(2);
  });

  it('are not filmed, nor the clock held, with nobody in the office', () => {
    expect([out.allHome.kind, Object.keys(out.allHome.arrive)]).toEqual(['short', []]);
  });

  it('are gathered first in the standup cases', () => {
    expect([out.standup.gathered, out.standupDesk.gathered, out.working.gathered]).toEqual([3, 3, 0]);
  });

  it('are there when the camera is, and the work starts with somebody in the chair', () => {
    for (const o of [out.standup, out.standupDesk, out.working]) expect(Math.min(...Object.values(o.arrive))).toBeLessThanOrEqual(o.camera + 0.5);
    expect(out.standupDesk.arrive[out.standupDesk.atWork.lead]).toBeLessThanOrEqual(out.standupDesk.atWork.t);
  });

  it('are not called to a standup in the middle of the scene', () => {
    for (const o of Object.values(out)) if (o !== out.small) expect([o.duringScene, o.standupLeft]).toEqual([false, false]);
  });

  it('leave the others to their standup when it turns out nobody can fix it', () => {
    expect([out.hopeless.meeting, out.hopeless.phase, out.hopeless.meetingStays]).toEqual([true, 'stuck', true]);
  });
});
