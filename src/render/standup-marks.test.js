import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

// The marks over people with nothing to say at a standup, as the renderer plays it, on the studio engine.
const ROOT = resolve(__dirname, '../..');
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  const transform = (file, src) => (file.endsWith('/render/sync.js') ? src.replace('const recs = new Map();', 'const recs = globalThis.__recs = new Map();') : src);
  const { R, clock } = await createRuntime({ state: S, quality: 'low', transform });
  R.perks.hold = true;
  for (const p of S.staff) Object.assign(p, { mood: 'ok', strain: 0 });
  for (let i = 0; i < 180; i++) { clock.tick(); R.sync(S); R.advance(1 / 30); }
  const [idle, burnt, tired, talker] = S.staff.filter((p) => !p.founder && R.isSeated(p.id));
  const lines = [idle, burnt, tired].map((p) => ({ staffId: p.id, text: '' })).concat({ staffId: talker.id, text: 'The build is green.' });
  // Nobody's own mood shows a mark while the standup is watched.
  const frame = () => { for (const r of globalThis.__recs.values()) r.moodEmoteT = 99; clock.tick(); R.sync(S); R.advance(1 / 30); };
  for (let i = 0; i < 180; i++) frame();
  Object.assign(burnt, { mood: 'burnout' });
  Object.assign(tired, { strain: 80 });
  const watch = (seconds) => {
    const seen = { idle: [], burnt: [], tired: [], talker: [] };
    let staged = false;
    for (let i = 0; i < seconds * 30; i++) {
      frame();
      staged ||= !!R.stats.standup;
      for (const [k, p] of Object.entries({ idle, burnt, tired, talker })) { const e = globalThis.__recs.get(p.id).char.emote; if (e && !seen[k].includes(e)) seen[k].push(e); }
      if (staged && !R.stats.standup) break;
    }
    return { seen, staged, over: !R.stats.standup };
  };
  const out = {};
  R.handleEvents([{ type: 'standup', mode: 'daily', lines }], S);
  out.staged = watch(60);
  for (let i = 0; i < 150; i++) frame();
  S.week += 1;
  R.handleEvents([{ type: 'standup', mode: 'daily', lines }], S);
  out.desks = watch(2);
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

describe('someone with nothing to say at a standup', () => {
  let r;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
    r = JSON.parse(line.slice(7));
  }, 260000);

  it('has no mark in the ring when they are only out of work, and the tired marks when they are tired', () => {
    expect(r.staged.staged && r.staged.over).toBe(true);
    expect(r.staged.seen.idle).toEqual([]);
    expect(r.staged.seen.burnt).toEqual(['zzz']);
    expect(r.staged.seen.tired).toEqual(['sweat']);
  });

  it('has the same marks at their desk', () => {
    expect(r.desks.staged).toBe(false);
    expect(r.desks.seen).toEqual({ idle: [], burnt: ['zzz'], tired: ['sweat'], talker: ['lightbulb'] });
  });
});
