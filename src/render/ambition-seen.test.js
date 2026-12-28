import { describe, it, expect, beforeAll } from 'vitest';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

// "Show me" for a step of what the company is for (ambition-step.js), on the studio engine: everybody the player
// hears cheer is seen to do it, arms included, from every side of every office, in a wide window and an upright one.
const ROOT = resolve(__dirname, '../..');
const SIZES = [[1280, 720], [390, 844]];
function play(mock) {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { R, S: made, state, clock } = await createRuntime({ mock: '${mock}', quality: 'medium', width: 1280, height: 720 });
  const { cheersSeen, setupAmbitionStep } = await at('src/render/checks.js');
  const S = made ?? state, voices = [];
  window.addEventListener('hitl:ambitionCheer', (e) => voices.push(e.detail.staffId));
  const cast = () => R.moments.active.filter(([, m]) => m === 'ambition_step').map(([id]) => id);
  const run = (seconds, note) => { for (let i = 0; i < seconds * 30; i++) { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); note?.(i); } };
  const canvas = document.body.children[0];
  const resize = (w, h) => { globalThis.innerWidth = canvas.clientWidth = w; globalThis.innerHeight = canvas.clientHeight = h; R.resize(); R.focusAt(home.x, home.z, home.zoom); };
  run(6);
  const home = R.view();
  await setupAmbitionStep(R, S, { id: 'growth', stage: 1 });
  run(9);
  const out = { shots: [] };
  for (let view = 0; view < 4; view++) {
    for (const [w, h] of ${JSON.stringify(SIZES)}) {
      resize(w, h);
      run(1);
      voices.length = 0;
      R.showAmbitionPiece();
      const good = {}, up = {}, why = new Set();
      let end = 0;
      run(7, (i) => {
        const now = cast();
        if (now.length) end = i / 30;
        // Twice each, once their arms are up.
        for (const id of now) if (R.moments.staging(id)?.beat === 'cheer') {
          up[id] = (up[id] ?? -1) + 1;
          if (up[id] !== 20 && up[id] !== 40) continue;
          const c = cheersSeen(R, id);
          (good[id] ??= []).push(c.good);
          for (const x of c.why) why.add(id + ' ' + x);
        }
      });
      const seen = Object.keys(good).filter((id) => good[id].length === 2 && good[id].every(Boolean));
      const V = R.view();
      out.shots.push({ view, size: w + 'x' + h, across: V.frame[0] / V.zoom * w / h, seen: seen.length, heard: [...voices], why: [...why], end });
    }
    R.rotateView(1);
  }

  // Somebody on their way past the piece while the others cheer.
  resize(1280, 720);
  run(1);
  const p = R.office.current.ambition.group.position, nav = R.office.nav(), yaw = Math.PI / 4;
  const beside = (side) => nav.freePoint(p.x + Math.sin(yaw) * 2.2 + Math.cos(yaw) * side, p.z + Math.cos(yaw) * 2.2 - Math.sin(yaw) * side);
  const a = beside(3), b = beside(-3);
  voices.length = 0;
  R.showAmbitionPiece();
  run(1);
  const who = S.staff.find((q) => { const o = R.walkOf(q.id); return o && !o.hidden && !o.temp && !q.remote && q.mood !== 'away' && q.mood !== 'burnout'; })?.id;
  if (who) {
    R.standAt(who, a.x, a.z);
    R.walkTo(who, b.x, b.z);
    out.passer = { joined: false, before: cast().includes(who) };
    run(7, () => { out.passer.joined ||= cast().includes(who); });
    out.passer.heard = voices.filter((id) => id === who).length;
    out.passer.over = !R.walkOf(who).temp;
  }
  process.stdout.write('OUT' + JSON.stringify(out));
  process.exit(0);
  `;
}

function film(mock) {
  return new Promise((done, fail) => {
    const p = spawn(process.execPath, ['--input-type=module', '-e', play(mock)], { cwd: ROOT });
    let text = '', errors = '';
    p.stdout.on('data', (d) => { text += d; });
    p.stderr.on('data', (d) => { errors += d; });
    p.on('close', () => { const at = text.lastIndexOf('OUT'); if (at < 0) fail(new Error(errors.slice(-2000))); else done(JSON.parse(text.slice(at + 3))); });
  });
}

describe('the cheer the player asked to see', () => {
  const offices = ['garage', 'floor', 'hq'], out = {};
  beforeAll(async () => { for (const [i, o] of (await Promise.all(offices.map(film))).entries()) out[offices[i]] = o; }, 240000);

  it.each(offices)('is seen from all four sides: %s', (office) => {
    expect(out[office].shots).toHaveLength(4 * SIZES.length);
    for (const s of out[office].shots) {
      expect(s.seen, JSON.stringify(s)).toBeGreaterThanOrEqual(2);
      expect(s.seen, JSON.stringify(s)).toBe(s.heard.length);
      expect(new Set(s.heard).size, JSON.stringify(s)).toBe(s.heard.length);
      expect(s.end, JSON.stringify(s)).toBeLessThan(5);
    }
  });
  it('is measured in a wide window and an upright one', () => {
    for (const { shots } of Object.values(out)) for (let i = 0; i < shots.length; i += 2) expect(shots[i + 1].across).toBeLessThan(shots[i].across * 0.8);
  });
  // In the garage nobody is left to walk past.
  it.each(['floor', 'hq'])('is joined by somebody who walks past: %s', (office) => {
    expect(out[office].passer).toEqual({ joined: true, before: false, heard: 1, over: true });
  });
});
