#!/usr/bin/env node
// Exercise generated conversations while the real game loop continues ticking during their turns.
import { spawn, spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { IN_OFFICE, CLEAR_CARDS, IDLE } from '../../scripts/capture-manifest.js';

const after = IN_OFFICE + `s.policies.daily_standups=false;s.policies.async_standups=false;s.projects=[];s.pendingDecision=null;s.chatPrompts=[];
  for(const p of s.staff){p.mood='ok';p.assignment={type:'idle',targetId:null};}`;

// Every case opens the same stored game (seed 26, played by the balanced bot to week 110) through the
// game's own save and continue, so a change to how the sim plays can't move the office the meeting
// runs in. `--write-game` rebuilds it from the current sim; do that only on purpose.
const GAME = 'blender/checks/standup-live-game.json';
const GROUPS = 4;
const LOAD_GAME = `(async()=>{
  const st=await (await fetch('/${GAME}')).json();
  const {saveGame}=await import('/src/save/save.js');
  if(!saveGame(st,localStorage))throw Error('standup-live: could not save the stored game');
  const r=window.__HITL.controls.continueGame();
  if(!r.ok)throw Error('standup-live: could not load the stored game: '+(r.reason??''));
  const s=window.__HITL.state;
  ${after}
  ${IDLE};
})()`;

async function writeGame() {
  const root = resolve(fileURLToPath(import.meta.url), '../../..');
  const { createGame } = await import(join(root, 'src/sim/state.js'));
  const sim = await import(join(root, 'src/sim/index.js'));
  const b = await import(join(root, 'src/sim/bots.js'));
  const s = createGame({ seed: 26 });
  for (let i = 0; i < 110 && !s.gameOver; i++) { b.botDecide('balanced', s); b.botTurn('balanced', s); sim.tick(s); }
  b.botDecide('balanced', s);
  writeFileSync(join(root, GAME), JSON.stringify(s) + '\n');
  console.log(`standup-live: wrote ${GAME} (seed 26, week ${s.week}, ${s.staff.length} staff)`);
}

async function startConversation({ speed, path }) {
  const H = window.__HITL, S = H.state;
  const { standupSystem } = await import('/src/sim/standup.js');
  const { makeCtx } = await import('/src/sim/registry.js');
  if (path === 'outage' || path === 'replacement') {
    S.outage = { productId: S.products.find(p => !p.killed).id, kind: 'bug', severity: path === 'outage' ? 0.01 : 100, weeks: 0, unrecoverable: false };
    // The outage is filmed first, and no meeting gathers until its film is over.
    H.setSpeed(speed);
    for (let frame = 0; frame < 30 || window.__hitlRender.spotlight(); frame++) await new Promise(requestAnimationFrame);
  } else {
    S.flags.standupConversationRecent = [];
    for (const p of S.staff.slice(2)) {
      if (path === 'remote') p.remote = true;
      else if (path === 'sabbatical') { p.mood = 'away'; p.sabbaticalWeeksLeft = 30; p.assignment = { type: 'sabbatical', targetId: null }; }
      else p.mood = path;
    }
  }
  S.policies.daily_standups = true;
  // Only some daily standups hold a conversation; this check needs one, so it forces the roll for this
  // meeting. The system also draws 3 to 5 random speakers from whoever is active; at a low active
  // headcount that draw can miss the second speaker a conversation needs, so retry with a fresh draw
  // until one lands, or give up after enough tries that a genuinely empty office is the real story.
  const { B } = await import('/src/sim/balance.js');
  const chance = B.standupConversationChance;
  B.standupConversationChance = 1;
  let ctx;
  try {
    for (let tries = 0; tries < 20; tries++) {
      ctx = makeCtx(S);
      standupSystem(ctx);
      if (S.flags.standupConversation?.script) break;
    }
  } finally { B.standupConversationChance = chance; S.policies.daily_standups = false; }
  window.__standupScript = S.flags.standupConversation?.script ?? null;
  const event = ctx.events.find(e => e.type === 'standup');
  window.__standupCheck = { path, speed, lines: event.lines, frames: [], startedWeek: S.week };
  H.setSpeed(speed); H.emit([event]);
  const record = () => {
    const check = window.__standupCheck;
    check.frames.push({ week: S.week, outage: !!S.outage, replaced: !!check.replaced,
      text: [...document.querySelectorAll('.hitl-say')].map(e => e.textContent), meeting: window.__hitlRender.stats.standup });
    requestAnimationFrame(record);
  };
  requestAnimationFrame(record);
  if (path === 'replacement') {
    for (let frame = 0; frame < 30; frame++) await new Promise(requestAnimationFrame);
    S.outage = { ...S.outage, weeks: 0, kind: 'replacement' };
    window.__standupCheck.replaced = true;
  }
}

async function assertConversation() {
  if (window.__standupError) throw Error(window.__standupError);
  const c = window.__standupCheck;  const { holdSeconds } = await import('/src/render/reading.js');
  // At 4x and above standups are skipped: no sampled frame may show a staged meeting.
  if (c && c.speed >= 4) {
    if (!c.frames.length || c.frames.at(-1).week <= c.startedWeek) throw Error('standup-live: real clock did not advance at 4x');
    if (c.frames.some(f => f.meeting)) throw Error('standup-live: a meeting was staged at 4x');
    (window.__captureMarks ??= []).push({ label: 'standup-live-pass', path: c.path, speed: c.speed, staged: false });
    return;
  }
  if (!c || !c.frames.some(f => f.meeting) || c.frames.at(-1).meeting || c.frames.at(-1).week <= c.startedWeek) throw Error('standup-live: meeting or real clock did not complete');
  // Only the meeting's own lines count: people away from the ring may talk while it runs.
  const REVISION = ['The incident changed. Let us check the latest update.', 'What do we need to carry forward?', 'The facts, the next step, and who is checking it.'];
  const own = new Set([...c.lines.map(l => l.text), ...REVISION]);
  if (c.frames.some(f => f.meeting && f.text.filter(t => own.has(t)).length > 1)) throw Error('standup-live: overlapping bubbles');
  const changed = c.path === 'outage' || c.path === 'replacement';
  const expected = changed ? REVISION : c.lines.slice(0, 5).map(l => l.text);
  const { STANDUP_EXCHANGES } = await import('/src/data/standup.js');
  const script = STANDUP_EXCHANGES.find(e => e.id === window.__standupScript);
  if (!changed && !script) throw Error('standup-live: no conversation was picked');
  if (!changed && expected[2] !== script.lines[2]) throw Error('standup-live: two speakers lost the answer');
  for (const text of expected) {
    const dwell = c.frames.filter(f => f.text.includes(text)).length / 30;
    if (dwell < holdSeconds(text, c.speed) - 0.05) throw Error('standup-live: missing or shortened turn: ' + text);
  }
  const shown = [];
  for (const f of c.frames) for (const text of f.text) if (expected.includes(text) && shown.at(-1) !== text) shown.push(text);
  if (JSON.stringify(shown) !== JSON.stringify(expected)) throw Error('standup-live: turn order changed');
  if (changed) {
    const first = c.frames.findIndex(f => c.path === 'outage' ? !f.outage : f.replaced);
    if (first < 0) throw Error('standup-live: live premise never changed');
    // Permit the observing callback's one-frame lead over the renderer on the transition itself.
    if (c.frames.slice(first + 1).some(f => f.text.some(text => c.lines.some(l => l.text === text)))) throw Error('standup-live: stale conversation survived its premise');
  }
  (window.__captureMarks ??= []).push({ label: 'standup-live-pass', path: c.path, speed: c.speed, expected, shown });
}

// A meeting takes under 41 s. An outage is filmed first, with the clock held for up to 22 s of it.
const seconds = ({ path }) => (path === 'outage' || path === 'replacement' ? 75 : 45);

export const ITEMS = [
  ...[1, 2, 4].map(speed => ({ path: 'outage', speed })),
  { path: 'replacement', speed: 2 },
  ...['remote', 'sabbatical', 'burnout', 'coasting'].map(path => ({ path, speed: 1 })),
].map(options => ({
  id: `standup-live-${options.path}-${options.speed}`, title: 'Standup live premise and complete exchange',
  query: 'seed=26&speed=0&time=day', warmup: 0, still: true, fps: 30, size: '1280x800', screenshots: [seconds(options)],
  setup: `(async()=>{await ${LOAD_GAME};setInterval(()=>{${CLEAR_CARDS};${IDLE};if(window.__HITL.state.pendingDecision)window.__HITL.dispatch({type:'resolveDecision',choice:0});},100);window.__HITL.setSpeed(1);})()`,
  actions: [
    // Not awaited: it waits for frames, and the capture draws the next one only after this returns.
    { at: 4, js: `void (${startConversation.toString()})(${JSON.stringify(options)}).catch((e) => { window.__standupError = String(e?.stack ?? e); })` },
    { at: seconds(options) - 0.1, js: `(${assertConversation.toString()})()` },
  ],
}));

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url) && process.argv.includes('--write-game')) await writeGame();
else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // The render lock comes before the time limit, so the limit bounds the capture and not the wait in the queue. The
  // mode is the one capture.js asks for. Taking it may run this command again under it.
  // --foreground keeps the capture in this process group, so a caller's own time limit or interrupt reaches it.
  const { holdRenderLock } = await import('../../scripts/lib/gl.js');
  holdRenderLock(process.argv.includes('--software') ? 'software' : 'gpu');
  // Each run has a browser of its own: on a card short of memory (HITL_GPU_SHORT, from the render lock)
  // they play one after another.
  const codes = [];
  if (process.env.HITL_GPU_SHORT === '1') for (let group = 0; group < GROUPS; group++) codes.push(await playGroup(group));
  else codes.push(...await Promise.all(Array.from({ length: GROUPS }, (_, group) => playGroup(group))));
  process.exitCode = codes.find(code => code !== 0) ?? 0;
}

// Plays every GROUPS-th case in its own capture run, with its own output folder and time limit. The
// parent-death signal ends the run and its browser when this process dies.
function playGroup(group) {
  const ids = ITEMS.filter((_, i) => i % GROUPS === group).map(item => item.id);
  let cmd = ['timeout', '--foreground', '-k', '15', '480', 'nice', '-n', '10', 'node', 'scripts/capture.js', '--manifest', fileURLToPath(import.meta.url),
    '--out', `shots/standup-live/${group + 1}`, '--only', ids.join(','), '--no-webm', ...process.argv.filter(a => a === '--gpu' || a === '--software')];
  if (spawnSync('setpriv', ['--pdeathsig', 'TERM', 'true'], { stdio: 'ignore' }).status === 0) cmd = ['setpriv', '--pdeathsig', 'TERM', ...cmd];
  return new Promise((done) => {
    const child = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', 'pipe', 'pipe'] });
    // Whole lines only, so the runs' output doesn't interleave; capture's progress rewrites are dropped.
    for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      createInterface({ input: from }).on('line', (line) => { if (line && !/^standup-live-\S+: \d+\/[\d.]+s$/.test(line)) to.write(`${line}\n`); });
    }
    // A case the capture stops at leaves no line of its own, so a failed run names itself and its cases.
    const end = (code, how) => {
      if (code !== 0) process.stderr.write(`standup-live: run ${group + 1} FAILED (${how}); its cases, in order: ${ids.join(', ')}\n`);
      done(code);
    };
    child.on('error', error => end(1, error.message));
    child.on('close', (code, signal) => end(code ?? 1, signal ? `signal ${signal}` : `exit ${code}`));
  });
}
