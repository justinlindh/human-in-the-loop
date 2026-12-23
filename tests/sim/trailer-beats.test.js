import { describe, it, expect } from 'vitest';
import { replayBeat } from './trailer-beats/replay.mjs';
import { PRE_UNTIL, IN_OFFICE, CHAT_HISTORY, YAK_ONLY, CLEAN } from '../../scripts/capture-manifest.js';
import { LOAD_PIN } from '../../scripts/trailer/pins.js';
import { pinPacing } from './helpers.js';

// A setup switches the question queue off itself, as a capture's page does. This only puts it back after each test.
pinPacing({});

// Loading the capture manifests is slow while the rest of the suite runs alongside.
describe('trailer and landing beat replay (#1175)', { timeout: 60000 }, () => {
  it('plays a PRE_UNTIL setup through the sim, ignoring the page code around it, and stops the week before the hit', async () => {
    const setup = `(async () => { await ${PRE_UNTIL({ weeks: 60, bot: 'balanced', prep: IN_OFFICE, after: CHAT_HISTORY, hit: '(c) => c.week === 20' })}; ${YAK_ONLY}; ${CLEAN}; })()`;
    const m = await replayBeat({ id: 't', query: 'seed=3&speed=1', setup });
    expect(m.error).toBeUndefined();
    expect(m).toMatchObject({ week: 19, era: 'classic', over: false });
    expect(m.next).toHaveProperty('raised');
  });

  it('the same setup lands on the same moment every time', async () => {
    const setup = PRE_UNTIL({ weeks: 200, bot: 'balanced', hit: '(c) => !!c.pendingDecision' });
    const a = await replayBeat({ id: 'a', query: 'seed=5', setup });
    const b = await replayBeat({ id: 'b', query: 'seed=5', setup });
    expect(b).toEqual(a);
    expect(a.decision).toBe(null);
    expect(a.next.decision).toBeTruthy();
  });

  it('loads a stored trailer pin through the save', async () => {
    const m = await replayBeat({ id: 'p', query: 'seed=62', setup: LOAD_PIN('meme') });
    expect(m.error).toBeUndefined();
    expect(m.week).toBeGreaterThan(0);
  });

  it('reports a setup that throws instead of failing the run', async () => {
    const m = await replayBeat({ id: 'x', query: 'seed=1', setup: "(async () => { throw new Error('capture: nothing here'); })()" });
    expect(m).toEqual({ error: 'capture: nothing here' });
  });
  // Coverage of every trailer, pin and landing beat is checked in trailer-beats.full.test.js.
});
