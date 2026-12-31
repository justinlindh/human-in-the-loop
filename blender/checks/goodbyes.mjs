// node blender/checks/goodbyes.mjs [--office=2.3] [--view=0] [--staff=<id>] [--people=2] [--jobs=N]
// Whether the player sees someone wave goodbye before a course, and sees them again when they are back,
// in every office a bot moves through, from all four sides. See docs/toolkit/goodbyes.md.
import { spawn } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTemp } from '../../scripts/tools/tmp.mjs';

const CLEAR = 0.9;      // the camera sees this share of them at the worst moment: clearly seen
const HIDDEN = 0.5;     // below this they are hidden, which always fails
const MOST = 0.75;      // each office's share of goodbyes and returns that must be clearly seen
const SEEDS = 12;       // games to try for an office of every size

const args = {};
for (const a of process.argv.slice(2)) {
  const m = /^--(office|view|staff|people|jobs|state)=(.+)$/.exec(a);
  if (!m) { console.error(`goodbyes: unknown argument ${a}\nusage: node blender/checks/goodbyes.mjs [--office=2.3] [--view=0] [--staff=<id>] [--people=2] [--jobs=N]`); process.exit(2); }
  args[m[1]] = m[2];
}
for (const k of ['view', 'people', 'jobs']) if (args[k] != null && !/^\d+$/.test(args[k])) { console.error(`goodbyes: --${k} takes a whole number`); process.exit(2); }
if (args.view > 3) { console.error('goodbyes: --view is 0 to 3'); process.exit(2); }
if (args.people === '0' || args.jobs === '0') { console.error('goodbyes: --people and --jobs start at 1'); process.exit(2); }
const people = +(args.people ?? 2);

if (args.state) await playView(args.state, +args.view);
else await main();

async function main() {
  const { runBot } = await import('../../src/sim/bots.js');
  const { OFFICE_STAGES } = await import('../../src/data/office.js');
  const sizes = OFFICE_STAGES.flatMap((o, stage) => Array.from({ length: 1 + (o.expansions?.length ?? 0) }, (_, e) => `${stage}.${e}`));
  const offices = new Map(), needed = args.office ? sizes.filter((k) => k === args.office) : sizes;
  // Each size from the first game that reaches it, as it was in its last weeks there.
  for (let seed = 1; seed <= SEEDS && needed.some((k) => !offices.has(k)); seed++) {
    const last = new Map();
    runBot('sensible', seed, null, { onWeek: (a, b) => {
      const s = a?.staff ? a : b;
      if (s?.staff && s.week % 4 === 0) last.set(`${s.officeStage}.${s.office?.expansion ?? 0}`, JSON.stringify(s));
    } });
    for (const [k, json] of last) if (!offices.has(k)) offices.set(k, json);
  }
  const missing = needed.filter((k) => !offices.has(k));
  if (missing.length) { console.error(`FAIL no game of seeds 1 to ${SEEDS} reaches office ${missing.join(', ')}`); process.exit(1); }
  const keys = [...offices.keys()].sort().filter((k) => !args.office || k === args.office);
  if (!keys.length) { console.error(`goodbyes: no office ${args.office}; there are ${sizes.join(', ')}`); process.exit(2); }
  const dir = makeTemp('goodbyes-');
  const children = new Set();
  const stop = () => { for (const c of children) c.kill(); rmSync(dir, { recursive: true, force: true }); process.exit(130); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const todo = [];
  for (const k of keys) {
    writeFileSync(join(dir, `${k}.json`), offices.get(k));
    for (const v of args.view != null ? [+args.view] : [0, 1, 2, 3]) todo.push({ k, v });
  }
  const rows = [], errors = [];
  const one = ({ k, v }) => new Promise((done) => {
    const c = spawn(process.execPath, [fileURLToPath(import.meta.url), `--state=${join(dir, `${k}.json`)}`, `--view=${v}`, `--people=${people}`, ...(args.staff ? [`--staff=${args.staff}`] : [])], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    children.add(c);
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { err += d; });
    c.on('close', (code) => {
      children.delete(c);
      const line = out.split('\n').find((l) => l.startsWith('GOODBYES '));
      if (code || !line) errors.push(`${k} view ${v}: exit ${code} ${err.trim().split('\n').slice(-3).join(' | ')}`);
      else rows.push(...JSON.parse(line.slice(9)).map((r) => ({ office: k, view: v, ...r })));
      done();
    });
  });
  const jobs = Math.min(+(args.jobs ?? Math.max(1, Math.min(8, availableParallelism() >> 1))), todo.length);
  await Promise.all(Array.from({ length: jobs }, async () => { while (todo.length) await one(todo.shift()); }));
  rmSync(dir, { recursive: true, force: true });

  let failed = errors.length > 0;
  for (const e of errors) console.log(`FAIL ${e}`);
  for (const k of keys) {
    const mine = rows.filter((r) => r.office === k), clear = mine.filter((r) => r.seen >= CLEAR).length;
    const hidden = mine.filter((r) => r.seen < HIDDEN);
    // One person or one side is too few to hold to a share.
    const ok = mine.length > 0 && !hidden.length && (args.staff || args.view != null || clear >= MOST * mine.length);
    failed ||= !ok;
    console.log(`${ok ? 'PASS' : 'FAIL'} office ${k}: ${clear} of ${mine.length} clearly seen, ${hidden.length} hidden`);
    for (const r of mine.filter((x) => x.seen < CLEAR).sort((a, b) => a.seen - b.seen)) console.log(`     view ${r.view} ${r.part} ${r.id}: ${r.frames ? `${Math.round(100 * r.seen)}% seen, behind ${r.behind}` : 'never played'}`);
  }
  process.exit(failed ? 1 : 0);
}

async function playView(file, turned) {
  const { createRuntime } = await import('../../scripts/studio/runtime.mjs');
  const S = JSON.parse(readFileSync(file, 'utf8'));
  S.pendingDecision = null;
  S.gameOver = null;
  for (const p of S.staff) { p.training = null; if (p.mood === 'away') p.mood = 'ok'; }
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  window.dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: false, swoops: false } }));
  // The camera only moves overhead, and turns, in render(); the goodbye spot is searched with it.
  const step = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); R.scene.updateMatrixWorld(); R.camera.updateMatrixWorld(); };
  const steps = (n) => { for (let i = 0; i < n; i++) step(); };
  steps(90);
  for (let v = 0; v < turned; v++) { R.rotateView(1); steps(60); }
  const here = (p) => { const w = R.walkOf(p.id); return w && !w.hidden && w.mode === 'placed' && !w.temp; };
  const who = S.staff.filter((p) => !p.founder && p.mood === 'ok' && !p.remote && p.assignment?.type !== 'sabbatical' && here(p));
  const picked = args.staff ? S.staff.filter((p) => p.id === args.staff)
    : [...new Set(Array.from({ length: Math.min(people, who.length) }, (_, i) => who[Math.floor(((i + turned / 4) * who.length) / people) % who.length]))];
  const rows = [];
  for (const p of picked) {
    const part = { leave: [], back: [] };
    const see = (list) => { const m = R.probeViews(p.id, [0])?.[0]; if (m) list.push(m); };
    p.training = { program: 'course', startWeek: S.week, landsWeek: S.week + 2, focus: null };
    p.mood = 'away';
    for (let i = 0; i < 900 && !R.walkOf(p.id).hidden; i++) { step(); if (i % 5 === 0 && R.walkOf(p.id).anim === 'wave') see(part.leave); }
    S.week += 2;
    p.training = null;
    p.mood = 'ok';
    R.handleEvents([{ type: 'trainingLanded', staffId: p.id, program: 'course', focus: null, first: false, stats: [{ key: 'features', from: 65, to: 71 }], level: null, promoted: null, legend: false, breakthrough: false, idea: null, trait: null }], S);
    for (let i = 0; i < 1500; i++) {
      step();
      const scene = R.training.debug;
      if (scene?.phase === 'scene' && i % 5 === 0) see(part.back);
      if (!scene && part.back.length) break;
    }
    for (const [k, list] of Object.entries(part)) {
      const worst = list.reduce((a, b) => (a && a.visible <= b.visible ? a : b), null);
      rows.push({ part: k === 'leave' ? 'goodbye' : 'return', id: p.id, frames: list.length, seen: worst?.visible ?? 0, behind: worst?.occluder ?? null });
    }
    steps(60);
  }
  console.log(`GOODBYES ${JSON.stringify(rows)}`);
  process.exit(0);
}
