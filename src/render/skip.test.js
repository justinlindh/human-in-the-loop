import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');
// Each scene that has a close shot, played in the whole renderer on the studio engine, in a process of
// its own, and ended a second into its shot: by one press, or by the game itself.
function play() {
  return `
  const at = (p) => import(${JSON.stringify(`file://${ROOT}/`)} + p);
  const { createRuntime } = await at('scripts/studio/runtime.mjs');
  const { createMockSim } = await at('src/dev/mockSim.js');
  const C = await at('src/render/checks.js');
  const S = createMockSim({ scenario: 'floor', seed: 7 }).state;
  const { R, clock } = await createRuntime({ state: S, quality: 'medium' });
  const frame = () => { clock.tick(); R.sync(S); R.render(1 / 30, { draw: false }); };
  const run = (seconds) => { for (let i = 0; i < seconds * 30; i++) frame(); };
  const props = S.office.props ?? [];
  const setup = {
    y2k: () => C.setupY2kClock(R, S),
    printer_jam: () => {
      dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }));
      S.office.props = [...props];
      S.pendingDecision = { eventId: 'printer_jam', subjectId: S.staff[0].id, stage: { prop: 'printer_jammed', anchor: 'kitchen', x: 1, y: 1 } };
      run(1);
      S.pendingDecision = null;
      S.office.props.push({ id: 'wreck_prop', prop: 'printer_wrecked', x: 1, y: 1, since: S.week, until: { weeks: 2 } });
      R.handleEvents([{ type: 'decisionResolved', eventId: 'printer_jam', choice: 0, subjectId: S.staff[0].id }], S);
    },
    launch: () => C.setupLaunch(R, S, { first: true }),
    goodbye: () => C.setupGoodbye(R, S, { wait: true }),
    first_alarm: () => C.setupFirstAlarm(R, S, { down: false }),
  };
  let n = 0;
  const end = {
    press: () => dispatchEvent(Object.assign(new Event('pointerdown', { cancelable: true }), { pointerId: 1 })),
    game: () => R.swoop.cancel(),
  };
  const scene = (kind, how) => {
    R.endSpotlight(); run(12);
    R.swoop.setGame('skip' + n++); R.swoop.step(0, 601);
    setup[kind]();
    let i = 0;
    for (; i < 30 * 60 && !(R.swoop.debug?.kind === kind && R.swoop.debug.t >= 1); i++) frame();
    const before = { filmed: R.swoop.debug?.kind ?? null, spot: R.spotlight()?.kind ?? null };
    end[how]();
    frame();
    return { before, after: { filming: R.swoop.active, spot: R.spotlight()?.kind ?? null } };
  };
  run(6);
  const out = {};
  for (const kind of Object.keys(setup)) out[kind] = scene(kind, 'press');
  out.byGame = { y2k: scene('y2k', 'game'), printer_jam: scene('printer_jam', 'game') };
  console.log('RESULT ' + JSON.stringify(out));
  process.exit(0);
`;
}

const SPOT = { y2k: 'y2k_rollover', printer_jam: 'printer_jam', launch: 'launch', goodbye: 'goodbye', first_alarm: 'first_alarm' };

describe('a scene with a close shot', () => {
  let r;
  beforeAll(() => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e', play()], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 1 << 26 });
    const line = p.stdout.split('\n').find((l) => l.startsWith('RESULT '));
    if (!line) throw new Error(`no result: ${p.stderr.slice(-2000)}`);
    r = JSON.parse(line.slice(7));
  }, 260000);

  it.each(Object.keys(SPOT))('is over at one press during the shot: %s', (kind) => {
    expect(r[kind].before).toEqual({ filmed: kind, spot: SPOT[kind] });
    expect(r[kind].after).toEqual({ filming: false, spot: null });
  });

  it.each(['y2k', 'printer_jam'])('goes on when the game, not the player, ends the shot: %s', (kind) => {
    expect(r.byGame[kind].before.filmed).toBe(kind);
    expect(r.byGame[kind].after).toEqual({ filming: false, spot: SPOT[kind] });
  });
});
