import { describe, it, expect } from 'vitest';
import { createPacer, createFrameClock, LOGIC_STEP, MAX_CATCHUP, WEEK_SECONDS, MAX_STEP, readSeconds, createAttention, outsideClock, createFrameGate, createFramePacer, createRefreshMeter, refreshStride, lowStride, frameCapOn, FRAME_CAP, IDLE_CAP, speedOnStart, createFrameGuard, createWeekGuard, startFrames, markPressing } from './pacing.js';
import { B } from './sim/balance.js';
import { createGame, dispatch, clockHeld } from './sim/index.js';
import { needsAnswer, opensEarly, queueDecision } from './sim/asks.js';
import { EVENTS } from './data/events.js';
import { saveGame, loadGame } from './save/save.js';

// The rate a gate passes callbacks arriving at `hz` for a minute, each up to `jitter` ms early or late.
function passed(gate, hz, jitter = 0) {
  let n = 0;
  const total = Math.round(hz * 60);
  for (let i = 0; i < total; i++) if (gate.due((i * 1000) / hz + (i % 2 ? jitter : -jitter))) n++;
  return n / 60;
}

describe('createFrameGate', () => {
  it('holds a fast display or an unlimited browser to the cap', () => {
    for (const hz of [75, 90, 120, 144, 165, 240, 1000, 5000]) {
      for (const cap of [FRAME_CAP, IDLE_CAP]) {
        const rate = passed(createFrameGate(cap), hz);
        expect(rate, `${hz} Hz capped at ${cap}`).toBeGreaterThan(cap * 0.97);
        expect(rate, `${hz} Hz capped at ${cap}`).toBeLessThan(cap * 1.05);
      }
    }
  });

  it('passes every frame of a display at the cap or below it, jitter and all', () => {
    for (const hz of [24, 30, 50, 59.94, 60, 60.05]) {
      expect(passed(createFrameGate(FRAME_CAP), hz, 1.5), `${hz} Hz`).toBeCloseTo(Math.round(hz * 60) / 60, 5);
    }
  });

  it('draws every other frame of a 60 Hz display at the idle rate', () => {
    expect(passed(createFrameGate(IDLE_CAP), 60, 1.5)).toBeCloseTo(30, 0);
  });

  it('passes one frame after a long gap, not a burst', () => {
    const gate = createFrameGate(60);
    gate.due(0);
    expect(gate.due(5000)).toBe(true);
    expect(gate.due(5001)).toBe(false);
    expect(gate.due(5002)).toBe(false);
  });
});

describe('frameCapOn', () => {
  it('caps unless the address says off', () => {
    for (const param of [null, '', 'on', '0', 'nonsense']) expect(frameCapOn(param), String(param)).toBe(true);
    expect(frameCapOn('off')).toBe(false);
  });
});

// Offers a pacer `seconds` of callbacks at `hz`, each up to `jitter` ms early or late, and returns the
// times of its game frames and of the frames that drew. `still(i, t)` says whether the picture holds
// still at the i-th game frame.
function paced(pacer, hz, { seconds = 20, jitter = 0, still = () => false, from = 0 } = {}) {
  const frames = [], draws = [];
  for (let i = 0; i < Math.round(hz * seconds); i++) {
    const t = from + (i * 1000) / hz + (i % 2 ? jitter : -jitter);
    if (!pacer.due(t)) continue;
    if (pacer.draws(still(frames.length, t))) draws.push(t);
    frames.push(t);
  }
  return { frames, draws };
}
// The distinct gaps between times after the first `skip` ms, in refreshes of `hz`.
function spread(times, hz, skip = 3000) {
  const t = times.filter((x) => x > times[0] + skip);
  return [...new Set(t.slice(1).map((x, i) => Math.round(((x - t[i]) * hz) / 1000)))].sort((a, b) => a - b);
}
const perSecond = (times, from, to) => times.filter((t) => t >= from && t < to).length / ((to - from) / 1000);

describe('createRefreshMeter', () => {
  const read = (hz, jitter = 0, n = 200) => {
    const meter = createRefreshMeter();
    for (let i = 0; i < n; i++) meter.see((i * 1000) / hz + (i % 2 ? jitter : -jitter));
    return meter;
  };

  it('reads a steady display, jitter and the odd missed refresh included', () => {
    for (const hz of [30, 60, 75, 90, 120, 144, 165, 240, 360]) expect(read(hz, 20 / hz).hz, `${hz} Hz`).toBeCloseTo(hz, 0);
    const meter = createRefreshMeter();
    let t = 0;
    for (let i = 0; i < 200; i++) { t += (i % 20 === 7 ? 2000 : 1000) / 90; meter.see(t); }
    expect(meter.hz).toBeCloseTo(90, 0);
  });

  it('reads nothing from too few frames, an uneven stream or one faster than any display', () => {
    expect(read(60, 0, 30).hz).toBe(null);
    expect(read(5000).hz).toBe(null);
    const uneven = createRefreshMeter();
    let t = 0;
    for (let i = 0; i < 200; i++) { t += i % 3 ? 1 : 12; uneven.see(t); }
    expect(uneven.hz).toBe(null);
  });
});

describe('createFramePacer', () => {
  it('runs every refresh of a display under twice the cap', () => {
    for (const hz of [60, 75, 90, 100]) {
      const { frames } = paced(createFramePacer(), hz, { jitter: 0.3 });
      expect(spread(frames, hz), `${hz} Hz`).toEqual([1]);
    }
  });

  it('spaces game frames evenly on a faster display', () => {
    for (const [hz, stride] of [[119.88, 2], [120, 2], [144, 2], [165, 2], [180, 3], [240, 4], [360, 6]]) {
      expect(refreshStride(hz), `${hz} Hz`).toBe(stride);
      const { frames } = paced(createFramePacer(), hz, { jitter: 20 / hz });
      expect(spread(frames, hz), `${hz} Hz`).toEqual([stride]);
    }
  });

  it('runs Low at an even share of the refresh that stays at the cap or under', () => {
    for (const [hz, stride, rate] of [[60, 1, 60], [75, 2, 37.5], [90, 2, 45], [100, 2, 50], [120, 2, 60], [144, 3, 48], [165, 3, 55], [240, 4, 60]]) {
      expect(lowStride(hz), `${hz} Hz`).toBe(stride);
      const pacer = createFramePacer();
      pacer.low = true;
      const { frames } = paced(pacer, hz, { seconds: 20, jitter: 20 / hz });
      expect(spread(frames, hz), `${hz} Hz`).toEqual([stride]);
      expect(perSecond(frames, 5000, 15000), `${hz} Hz`).toBeCloseTo(rate, 0);
    }
  });

  it('keeps Low at the cap where no steady refresh shows, and follows the switch either way', () => {
    const pacer = createFramePacer();
    pacer.low = true;
    const uneven = [];
    let t = 0;
    for (let i = 0; i < 4000; i++) { t += i % 3 ? 1 : 12; if (pacer.due(t)) uneven.push(t); }
    expect(perSecond(uneven, 1000, t - 1000)).toBeLessThanOrEqual(FRAME_CAP + 1);

    const switching = createFramePacer();
    const seen = [];
    for (let i = 0; i < 90 * 30; i++) {
      switching.low = i >= 90 * 10 && i < 90 * 20;
      const at = (i * 1000) / 90;
      if (switching.due(at)) seen.push(at);
    }
    expect(perSecond(seen, 5000, 10000), 'before').toBeCloseTo(90, -1);
    expect(perSecond(seen, 13000, 19000), 'low').toBeCloseTo(45, 0);
    expect(perSecond(seen, 24000, 29000), 'after').toBeCloseTo(90, -1);
  });

  it('draws a still office evenly, about the idle rate', () => {
    for (const [hz, gap] of [[60, 2], [75, 3], [90, 3], [120, 4], [144, 4], [165, 6], [240, 8]]) {
      const { draws } = paced(createFramePacer(), hz, { jitter: 20 / hz, still: () => true });
      expect(spread(draws, hz), `${hz} Hz`).toEqual([gap]);
    }
  });

  it('draws a still Low office at an even share of the refresh at the idle rate or under', () => {
    for (const [hz, stride, rate] of [[60, 2, 30], [75, 3, 25], [90, 3, 30], [100, 4, 25], [120, 4, 30], [144, 5, 28.8], [165, 6, 27.5], [240, 8, 30]]) {
      const pacer = createFramePacer();
      pacer.low = true;
      pacer.holding = true;
      const { draws } = paced(pacer, hz, { seconds: 20, jitter: 20 / hz, still: () => true });
      expect(spread(draws, hz), `${hz} Hz`).toEqual([stride]);
      expect(perSecond(draws, 5000, 15000), `${hz} Hz`).toBeCloseTo(rate, 0);
    }
    const pacer = createFramePacer();
    pacer.low = true;
    const seen = [];
    for (let i = 0; i < 75 * 30; i++) {
      pacer.holding = i >= 75 * 10 && i < 75 * 20;
      const at = (i * 1000) / 75;
      if (pacer.due(at) && pacer.draws(pacer.holding)) seen.push(at);
    }
    expect(perSecond(seen, 5000, 10000), 'moving').toBeCloseTo(37.5, 0);
    expect(perSecond(seen, 13000, 19000), 'still').toBeCloseTo(25, 0);
    expect(perSecond(seen, 24000, 29000), 'moving again').toBeCloseTo(37.5, 0);
  });

  it('answers input on a still office at the next refresh, on every quality', () => {
    for (const low of [true, false]) {
      for (const hz of [60, 75, 90, 144]) {
        const period = 1000 / hz;
        // Input at each phase of a refresh, spread over a few still frames.
        for (let phase = 0; phase < 12; phase++) {
          const pacer = createFramePacer();
          pacer.low = low;
          const wakeAt = 6000 + (phase * 7 + 3) * period + (period * phase) / 12;
          let awake = false;
          let drewAt = null;
          for (let i = 0; i < hz * 10 && drewAt === null; i++) {
            const t = (i * 1000) / hz;
            if (!awake && t > wakeAt) { pacer.wake(); awake = true; }
            pacer.holding = !awake;
            if (pacer.due(t) && pacer.draws(!awake) && awake) drewAt = t;
          }
          expect(drewAt - wakeAt, `${low ? 'low' : 'normal'} ${hz} Hz phase ${phase}`).toBeLessThanOrEqual(period + 0.01);
        }
      }
    }
  });

  it('keeps the moving rate while input lands before every refresh', () => {
    for (const low of [true, false]) {
      for (const hz of [60, 75, 90, 120, 144]) {
        const rates = [false, true].map((input) => {
          const pacer = createFramePacer();
          pacer.low = low;
          const frames = [];
          for (let i = 0; i < hz * 12; i++) {
            const t = (i * 1000) / hz;
            // The picture is moving, so the game never reports it as still.
            pacer.holding = false;
            if (input) pacer.wake();
            if (pacer.due(t) && pacer.draws(false)) frames.push(t);
          }
          return perSecond(frames, 3000, 11000);
        });
        expect(rates[1], `${low ? 'low' : 'normal'} ${hz} Hz`).toBeCloseTo(rates[0], 5);
      }
    }
  });

  it('holds a stream faster than any display, and an uneven one, to the cap', () => {
    const fast = paced(createFramePacer(), 5000);
    expect(perSecond(fast.frames, 2000, 20000)).toBeCloseTo(FRAME_CAP, -0.5);
    // An unlimited browser under load: one long frame, then a run of quick ones.
    const pacer = createFramePacer();
    const frames = [];
    for (let i = 0, t = 0; t < 20000; i++) { t += i % 12 ? 0.4 : 9; if (pacer.due(t)) frames.push(t); }
    expect(perSecond(frames, 2000, 20000)).toBeLessThan(FRAME_CAP * 1.05);
  });

  it('never runs a steady stream at twice the cap or more', () => {
    for (const hz of [101, 117, 150, 200, 225, 300, 390, 480, 700, 1000]) {
      const { frames } = paced(createFramePacer(), hz);
      expect(perSecond(frames, 2000, 20000), `${hz} Hz`).toBeLessThan(FRAME_CAP * 2);
    }
  });

  it('follows a display that changes rate, and falls back when the stream turns unlimited', () => {
    const pacer = createFramePacer();
    paced(pacer, 144, { seconds: 5 });
    expect(spread(paced(pacer, 60, { seconds: 10, from: 5000 }).frames, 60)).toEqual([1]);
    const loose = paced(pacer, 4000, { seconds: 10, from: 15000 }).frames;
    expect(perSecond(loose, 15000, 16000)).toBeLessThan(FRAME_CAP * 2);
    expect(perSecond(loose, 17000, 25000)).toBeCloseTo(FRAME_CAP, -0.5);
  });

  it('keeps a still office at the idle rate after rapid switching between still and moving', () => {
    for (const hz of [60, 144]) {
      const pacer = createFramePacer();
      paced(pacer, hz, { seconds: 10, still: (i) => i % 2 === 0 });
      const { draws } = paced(pacer, hz, { seconds: 10, from: 10000, still: () => true });
      expect(perSecond(draws, 11000, 20000), `${hz} Hz`).toBeLessThan(IDLE_CAP * 1.25);
    }
  });

  it('draws the first frame and every moving one', () => {
    const pacer = createFramePacer();
    expect(pacer.draws(true)).toBe(true);
    const { frames, draws } = paced(createFramePacer(), 144);
    expect(draws).toEqual(frames);
  });
});

// The virtual-time tools (capture, the loop checks) offer one callback per frame at their own rate.
describe('a frame gate on a stepped clock', () => {
  it('passes every frame at the capture rates up to the cap', () => {
    for (const fps of [10, 24, 30, 60]) {
      const pacer = createFramePacer();
      let now = 0, dropped = 0;
      for (let i = 0; i < 600; i++) { now += 1000 / fps; if (!pacer.due(now)) dropped++; }
      expect(dropped, `${fps} fps`).toBe(0);
    }
  });
});

const say = (id, staffId, text, replyTo = null) => ({ type: 'say', id, week: 0, staffId, text, toId: null, replyTo });
const chat = (id, fromId, text) => ({ type: 'chat', id, fromId, from: fromId, text, replyTo: null, channel: 'general', reactions: {} });

// Steps the pacer at 30 fps for `seconds`, collecting releases with their real time.
function run(p, seconds, { speed = 1, running = true } = {}) {
  const out = [];
  for (let t = 0; t < seconds; t += 1 / 30) {
    p.step(1 / 30, { speed, running });
    for (const e of p.due()) out.push({ e, t: p.realT, g: p.gameT });
  }
  return out;
}

describe('readSeconds', () => {
  it('grows with length within its bounds, and speed shortens it only a little', () => {
    expect(readSeconds('')).toBe(B.readMinimumSeconds + B.readFadeSeconds);
    expect(readSeconds('x'.repeat(40))).toBeCloseTo(B.readBaseSeconds + B.readSecondsPerChar * 40);
    expect(readSeconds('x'.repeat(500))).toBe(B.readMaxSeconds);
    for (const text of ['ok', 'x'.repeat(40), 'x'.repeat(200)]) {
      expect(readSeconds(text, 2)).toBeGreaterThanOrEqual(0.7 * readSeconds(text, 1));
      expect(readSeconds(text, 4)).toBeLessThanOrEqual(readSeconds(text, 2));
    }
  });
  it('never drops below the time it takes to read the line at faster speeds', () => {
    for (const n of [10, 40, 70, 100, 140]) {
      const text = 'x'.repeat(n);
      const reading = Math.min(B.readMaxSeconds, B.readFloorSeconds + n / B.readCharsPerSecond);
      for (const speed of [1, 2, 4]) expect(readSeconds(text, speed)).toBeGreaterThanOrEqual(reading - 1e-9);
    }
    // A 70-character line: unchanged at 1x, held to its reading time at 2x and 4x.
    expect(readSeconds('x'.repeat(70), 1)).toBeCloseTo(B.readBaseSeconds + B.readSecondsPerChar * 70);
    expect(readSeconds('x'.repeat(70), 2)).toBeCloseTo(B.readFloorSeconds + 70 / B.readCharsPerSecond);
  });
});

describe('pacer clock', () => {
  it('ticks one week per WEEK_SECONDS / speed and caps long frames', () => {
    const p = createPacer();
    let weeks = 0;
    // WEEK_SECONDS real seconds at 2x is two weeks; one extra frame absorbs float drift.
    for (let i = 0; i <= 30 * WEEK_SECONDS; i++) if (p.step(1 / 30, { speed: 2, running: true })) weeks++;
    expect(weeks).toBe(2);
    const q = createPacer();
    q.step(10, { speed: 1, running: true });
    expect(q.acc).toBeCloseTo(MAX_STEP);
  });

  it('holds game time while not running but keeps real time', () => {
    const p = createPacer();
    expect(p.step(0.1, { speed: 1, running: false })).toBe(false);
    expect(p.acc).toBe(0);
    expect(p.realT).toBeCloseTo(0.1);
  });
});

describe('pacer scheduling', () => {
  it('presents immediate events now and spreads the rest', () => {
    const p = createPacer();
    const now = p.schedule([{ type: 'decision' }, { type: 'toast', text: 'a' }, { type: 'toast', text: 'b' }]);
    expect(now.map((e) => e.type)).toEqual(['decision']);
    const out = run(p, WEEK_SECONDS);
    expect(out.map((x) => x.e.text)).toEqual(['a', 'b']);
    expect(out[1].g).toBeGreaterThan(1);
  });

  it('presents an incident resolution with the postmortem decision raised in the same tick', () => {
    const p = createPacer();
    const now = p.schedule([{ type: 'incidentResolved', helped: ['a'], hurt: [] }, { type: 'decision' }]);
    expect(now.map((e) => e.type)).toEqual(['incidentResolved', 'decision']);
  });

  // The renderer has to hear of a departure while the person is still in the office.
  it('presents a resignation at once', () => {
    const p = createPacer();
    const now = p.schedule([{ type: 'toast', text: 'a' }, { type: 'resign', staffId: 's1', fired: false }]);
    expect(now.map((e) => e.type)).toEqual(['resign']);
  });

  it('presents what training gave someone at once, in order, and spreads other people\'s growth', () => {
    const p = createPacer();
    const mine = [{ type: 'trainingLanded', staffId: 'a' }, { type: 'skillTrained', staffId: 'a' }, { type: 'traitEarned', staffId: 'a' }, { type: 'levelUp', staffId: 'a' }, { type: 'promoted', staffId: 'a' }];
    const theirs = [{ type: 'levelUp', staffId: 'b' }, { type: 'bubble', staffId: 'a' }];
    expect(p.schedule([theirs[0], ...mine, theirs[1]])).toEqual(mine);
    expect(run(p, WEEK_SECONDS).map((x) => x.e)).toEqual(theirs);
    expect(p.schedule([{ type: 'levelUp', staffId: 'a' }])).toEqual([]);
  });

  it('releases a reply only after the line it answers has been up for its reading time', () => {
    const gaps = {};
    for (const speed of [1, 2]) {
      const p = createPacer();
      const first = say('v1', 's1', 'x'.repeat(50));
      const second = say('v2', 's2', 'ok then', 'v1');
      p.schedule([first, second, say('v3', 's1', 'good', 'v2')]);
      const out = run(p, 3 * WEEK_SECONDS / speed, { speed });
      expect(out.map((x) => x.e.id)).toEqual(['v1', 'v2', 'v3']);
      expect(out[1].t - out[0].t).toBeGreaterThanOrEqual(readSeconds(first.text, speed) - 1e-6);
      expect(out[1].t - out[0].t).toBeLessThan(readSeconds(first.text, speed) + 0.1);
      expect(out[2].t - out[1].t).toBeGreaterThanOrEqual(readSeconds(second.text, speed) - 1e-6);
      gaps[speed] = out[1].t - out[0].t;
    }
    // Reading time barely shrinks with game speed.
    expect(gaps[2]).toBeGreaterThanOrEqual(0.7 * gaps[1]);
  });

  it('never gives one speaker two bubbles at once', () => {
    const p = createPacer();
    const lines = [say('v1', 's1', 'one'), say('v2', 's1', 'two'), say('v3', 's2', 'hey', 'v1'), say('v4', 's1', 'three', 'v3')];
    p.schedule(lines);
    const out = run(p, 4 * WEEK_SECONDS).filter((x) => x.e.staffId === 's1');
    expect(out.length).toBe(3);
    for (let i = 1; i < out.length; i++) expect(out[i].t - out[i - 1].t).toBeGreaterThanOrEqual(readSeconds(out[i - 1].e.text) - 1e-6);
  });

  it('holds a conversation while the game is paused', () => {
    const p = createPacer();
    p.schedule([say('v1', 's1', 'first line'), say('v2', 's2', 'reply', 'v1')]);
    expect(run(p, 0.1).map((x) => x.e.id)).toEqual(['v1']);
    expect(run(p, 20, { running: false })).toEqual([]);
    expect(run(p, readSeconds('first line') + 0.2).map((x) => x.e.id)).toEqual(['v2']);
  });

  it('does not hold Yak chat for speakers', () => {
    const p = createPacer();
    p.schedule([say('v1', 's1', 'spoken'), chat('m1', 's1', 'posted'), chat('m2', 's1', 'posted again')]);
    expect(run(p, WEEK_SECONDS).map((x) => x.e.id)).toEqual(['v1', 'm1', 'm2']);
  });

  it('carries a waiting line into the next week once, then drops it if the speaker is still talking', () => {
    const p = createPacer();
    p.schedule([1, 2, 3, 4, 5].map((i) => say(`v${i}`, 's1', `line ${i}`)));
    run(p, 0.5);
    p.schedule([]);
    run(p, 0.5);
    const flushed = p.schedule([]);
    const gone = p.takeDropped();
    expect(flushed.length).toBe(0);
    expect(gone.map((e) => e.id)).toEqual(['v2', 'v3', 'v4', 'v5']);
    expect(p.queued).toBe(0);
    expect(p.takeDropped()).toEqual([]);
  });
});

it('hands tagged dialogue to the renderer while the weekly clock is held', () => {
  const p = createPacer();
  const lines = [
    { type: 'say', id: 'first', staffId: 'a', text: 'A line that takes time to read.', moment: 'reward' },
    { type: 'say', id: 'second', staffId: 'a', text: 'The important reply.', replyTo: 'first', moment: 'reward' },
  ];
  expect(p.schedule(lines)).toEqual(lines);
  expect(run(p, 20, { running: false })).toEqual([]);
  expect(p.queued).toBe(0);
  expect(p.takeDropped()).toEqual([]);
});

describe('fixed-step game loop', () => {
  // The loop as main.js runs it: a frame's real time goes through the frame clock, and every whole
  // logic step advances the pacer.
  function weeksIn(seconds, fps, speed = 1) {
    const p = createPacer(); const clock = createFrameClock();
    let weeks = 0;
    const frames = Math.round(seconds * fps);
    for (let f = 0; f < frames; f++) {
      const n = clock.advance(1 / fps);
      for (let i = 0; i < n; i++) if (p.step(clock.step, { speed, running: true })) weeks++;
    }
    return { weeks, gameT: p.gameT };
  }

  it('gives the same game time at any frame rate', () => {
    for (const speed of [1, 2, 4]) {
      const at = [2, 5, 15, 32, 60, 144].map((fps) => weeksIn(64, fps, speed));
      for (const r of at) {
        expect(r.weeks).toBe(at[0].weeks);
        expect(r.gameT).toBeCloseTo(64 * speed, 1);
      }
    }
    // 16 s at 1x is two weeks whether the machine draws 32 frames a second or 2.
    expect(weeksIn(16, 32).weeks).toBe(2);
    expect(weeksIn(16, 2).weeks).toBe(2);
  });

  it('runs the steps a slow frame is owed, and no more than the catch-up cap', () => {
    const c = createFrameClock();
    expect(c.advance(0.5)).toBe(32);
    expect(c.advance(MAX_CATCHUP * 10)).toBe(Math.floor(MAX_CATCHUP / LOGIC_STEP + 1e-9));
    expect(c.advance(600)).toBe(Math.floor(MAX_CATCHUP / LOGIC_STEP + 1e-9));
  });

  it('carries the remainder of a fast frame to the next one', () => {
    const c = createFrameClock();
    let steps = 0;
    for (let f = 0; f < 144; f++) steps += c.advance(1 / 144);
    expect(steps).toBe(64);
  });

  it('ignores negative and non-numeric time, and reset drops the pending remainder', () => {
    const c = createFrameClock();
    expect(c.advance(-5)).toBe(0);
    expect(c.advance(NaN)).toBe(0);
    expect(c.advance(undefined)).toBe(0);
    c.advance(LOGIC_STEP / 2);
    expect(c.pending).toBeGreaterThan(0);
    c.reset();
    expect(c.pending).toBe(0);
  });
});

// Runs the attention clock in one-second frames, answering each ask the moment it opens.
function drive(att, seconds, asks, opts = {}) {
  const opened = [];
  const expired = [];
  for (let i = 0; i < seconds; i++) {
    const r = att.tick(1, { asks: asks.slice(), ...opts });
    for (const id of r.expire) { expired.push([att.playSeconds, id]); asks.splice(asks.findIndex((a) => a.id === id), 1); }
    if (r.present) { opened.push([att.playSeconds, r.present]); asks.splice(asks.findIndex((a) => a.id === r.present), 1); }
  }
  return { opened, expired };
}
const ask = (id, priority = 'normal') => ({ id, priority });

describe('attention clock', () => {
  it('keeps asks at least 90 s apart and opens one at a time', () => {
    const att = createAttention({ watchWindow: 1e9 });
    const { opened } = drive(att, 400, [ask('a'), ask('b'), ask('c')], { expiry: false });
    expect(opened.map((o) => o[1])).toEqual(['a', 'b', 'c']);
    expect(opened[1][0] - opened[0][0]).toBeGreaterThanOrEqual(90);
    expect(opened[2][0] - opened[1][0]).toBeGreaterThanOrEqual(90);
  });

  it('does not open an ask while one is open or a modal is up', () => {
    expect(drive(createAttention(), 200, [ask('a')], { askOpen: true, expiry: false }).opened).toEqual([]);
    expect(drive(createAttention(), 200, [ask('a')], { modal: true, expiry: false }).opened).toEqual([]);
  });

  it('waits 45 s after a modal closes', () => {
    const att = createAttention();
    att.tick(1, { modal: true });
    const { opened } = drive(att, 100, [ask('a')]);
    expect(opened[0][0]).toBeGreaterThanOrEqual(46);
  });

  it('spends nothing while the game is not running', () => {
    const att = createAttention();
    drive(att, 500, [ask('a')], { running: false });
    expect(att.playSeconds).toBe(0);
  });

  it('opens an emergency first, but only after the quiet', () => {
    const att = createAttention();
    att.tick(1, { modal: true });
    att.tick(1, { modal: false });
    const { opened } = drive(att, 60, [ask('n'), ask('e', 'emergency')], { expiry: false });
    expect(opened[0][1]).toBe('e');
    expect(opened[0][0]).toBeGreaterThanOrEqual(46);
    expect(opened.length).toBe(1);
  });

  it('expires a non-emergency ask after 180 s of play and never an emergency', () => {
    const asks = [ask('n'), ask('e', 'emergency')];
    const { expired } = drive(createAttention(), 400, asks, { askOpen: true, decisionOpen: true });
    expect(expired).toEqual([[180, 'n']]);
    expect(asks.map((a) => a.id)).toEqual(['e']);
  });

  it('does not expire when expiry is off', () => {
    expect(drive(createAttention(), 400, [ask('n')], { askOpen: true, expiry: false }).expired).toEqual([]);
  });

  it('keeps a 180 s stretch with no ask in every 10 min', () => {
    const att = createAttention();
    const asks = Array.from({ length: 60 }, (_, i) => ask(`a${i}`));
    const { opened } = drive(att, 3000, asks, { expiry: false });
    const times = opened.map((o) => o[0]);
    for (let w = 0; w + 600 <= 3000; w += 600) {
      const edges = [w, ...times.filter((x) => x >= w && x <= w + 600), w + 600];
      let best = 0;
      for (let i = 1; i < edges.length; i++) best = Math.max(best, edges[i] - edges[i - 1]);
      expect(best).toBeGreaterThanOrEqual(180);
    }
  });

  it('does not treat the player\'s own menus as beats', () => {
    // A menu pauses the clock (running false) without a beat: no quiet follows it.
    const att = createAttention();
    att.tick(1, { running: true });
    for (let i = 0; i < 60; i++) att.tick(1, { running: false, modal: false });
    expect(drive(att, 5, [ask('a')], { expiry: false }).opened[0][0]).toBe(2);
  });

  it('lets only an open decision block an emergency', () => {
    const att = createAttention();
    const asks = [ask('e', 'emergency')];
    expect(drive(att, 60, asks.slice(), { askOpen: true, expiry: false }).opened.length).toBe(1);
    expect(drive(createAttention(), 60, [ask('e', 'emergency')], { askOpen: true, decisionOpen: true, expiry: false }).opened).toEqual([]);
    expect(drive(createAttention(), 60, [ask('n')], { askOpen: true, expiry: false }).opened).toEqual([]);
  });

  it('runs a staged moment\'s quiet from the end of its hold', () => {
    const att = createAttention();
    att.tick(1, { running: true });
    att.momentBegun();
    for (let i = 0; i < 25; i++) att.tick(1, { running: false, held: true });
    const end = att.playSeconds;
    const { opened } = drive(att, 60, [ask('a')], { expiry: false });
    expect(opened[0][0] - end).toBe(45);
  });

  it('runs the quiet from the moment\'s start when it holds nothing', () => {
    const att = createAttention();
    att.tick(1, { running: true });
    att.momentBegun();
    const { opened } = drive(att, 60, [ask('a')], { expiry: false });
    expect(opened[0][0] - 1).toBe(45);
  });

  it('expires a shown prompt or letter after 120 s of running play, and not before', () => {
    const att = createAttention(B.attention);
    const shown = [{ kind: 'prompt', id: 'cp1' }, { kind: 'letter', id: 'm1' }];
    const run = (s, opts) => { const got = []; for (let i = 0; i < s; i++) got.push(...att.tick(1, { shown, openExpiry: true, ...opts }).expireOpen.map((x) => [att.playSeconds, x.kind, x.id])); return got; };
    expect(run(119, {})).toEqual([]);
    expect(run(1, {})).toEqual([[120, 'prompt', 'cp1'], [120, 'letter', 'm1']]);
  });

  it('does not count paused time toward an open ask, and counts real seconds at 4x', () => {
    const att = createAttention(B.attention);
    const shown = [{ kind: 'prompt', id: 'cp1' }];
    for (let i = 0; i < 500; i++) expect(att.tick(1, { running: false, shown, openExpiry: true }).expireOpen).toEqual([]);
    let at = 0;
    for (let i = 1; i <= 200 && !at; i++) if (att.tick(1, { speed: 4, shown, openExpiry: true }).expireOpen.length) at = i;
    expect(at).toBe(120);
  });

  it('forgets a prompt that closed, so the next one starts its own 120 s', () => {
    const att = createAttention(B.attention);
    for (let i = 0; i < 100; i++) att.tick(1, { shown: [{ kind: 'prompt', id: 'a' }], openExpiry: true });
    att.tick(1, { shown: [], openExpiry: true });
    let got = [];
    for (let i = 0; i < 119; i++) got.push(...att.tick(1, { shown: [{ kind: 'prompt', id: 'a' }], openExpiry: true }).expireOpen);
    expect(got).toEqual([]);
  });

  it('gives an item already open after a reload or load its own fresh 120 s', () => {
    const att = createAttention(B.attention);
    const shown = [{ kind: 'letter', id: 'm1' }];
    for (let i = 0; i < 100; i++) att.tick(1, { shown, openExpiry: true });
    att.reset();
    const got = [];
    for (let i = 1; i <= 130; i++) if (att.tick(1, { shown, openExpiry: true }).expireOpen.length) got.push(i);
    expect(got[0]).toBe(120);
  });

  it('says how much running play a shown prompt has left', () => {
    const att = createAttention(B.attention);
    const shown = [{ kind: 'prompt', id: 'a' }];
    const left = () => att.openLeft('prompt', 'a');
    expect(left()).toBe(null);
    for (let i = 0; i < 20; i++) att.tick(1, { shown, openExpiry: true, speed: 4 });
    expect(left()).toBe(B.attention.openExpiry - 20);
    att.tick(1, { shown, openExpiry: true, speed: 0 });
    expect(left()).toBe(B.attention.openExpiry - 20);
    expect(att.openLeft('letter', 'a')).toBe(null);
    att.tick(1, { shown });
    expect(left()).toBe(null);
    att.tick(1, { shown: [], openExpiry: true });
    expect(left()).toBe(null);
    att.tick(1, { shown, openExpiry: true });
    att.reset();
    expect(left()).toBe(null);
  });

  it('does not expire open asks while the switch is off', () => {
    const att = createAttention();
    for (let i = 0; i < 300; i++) expect(att.tick(1, { shown: [{ kind: 'letter', id: 'm' }] }).expireOpen).toEqual([]);
  });

  it('uses gapFast above 1x for normal asks and leaves emergencies alone', () => {
    const cfg = { gap: 90, gapFast: 150, watchWindow: 1e9 };
    const at = (speed, priority) => drive(createAttention(cfg), 400,
      [ask('a', priority), ask('b', priority)], { speed, expiry: false }).opened.map((o) => o[0]);
    const slow = at(1, 'normal');
    expect(slow[1] - slow[0]).toBeGreaterThanOrEqual(90);
    expect(slow[1] - slow[0]).toBeLessThan(150);
    const fast = at(4, 'normal');
    expect(fast[1] - fast[0]).toBeGreaterThanOrEqual(150);
    expect(at(4, 'emergency').length).toBe(2);
  });

  it('spaces an emergency that follows another by its share of the fast gap at 1x, and all of it faster', () => {
    for (const [speed, share] of [[1, B.attention.emergencyGapShare], [2, 1]]) {
      const att = createAttention(B.attention);
      const { opened } = drive(att, 400, [ask('a', 'emergency'), ask('b', 'emergency'), ask('c', 'emergency')], { speed, expiry: false });
      const gap = share * B.attention.gapFast;
      expect(opened.map((o) => o[1])).toEqual(['a', 'b', 'c']);
      expect(opened[1][0] - opened[0][0]).toBe(gap);
      expect(opened[2][0] - opened[1][0]).toBe(gap);
    }
  });

  it('keeps a waiting emergency ahead of the other asks, and does not space it after a normal one', () => {
    const att = createAttention(B.attention);
    const asks = [ask('first', 'emergency')];
    drive(att, 1, asks, { expiry: false });
    asks.push(ask('n'), ask('second', 'emergency'));
    const { opened } = drive(att, 400, asks, { expiry: false });
    expect(opened.map((o) => o[1])).toEqual(['second', 'n']);
    const fresh = createAttention(B.attention);
    drive(fresh, 1, [ask('n')], { expiry: false });
    expect(drive(fresh, 5, [ask('e', 'emergency')], { expiry: false }).opened).toEqual([[2, 'e']]);
  });

  // Ticks a drought-watching clock a second at a time and returns the seconds it reported a drought.
  const reports = (att, seconds, { pending = false, queued = true, ...opts } = {}) => {
    const at = [];
    for (let i = 1; i <= seconds; i++) if (att.tick(1, { drought: { pending, queued }, ...opts }).drought) at.push(i);
    return at;
  };

  it('reports a drought after B.attention.drought seconds of running play with no ask', () => {
    const att = createAttention(B.attention);
    expect(reports(att, 300, { running: false })).toEqual([]);
    expect(reports(att, B.attention.drought)).toEqual([B.attention.drought]);
  });

  it('counts real seconds toward a drought at 4x', () => {
    expect(reports(createAttention(B.attention), B.attention.drought, { speed: 4 })).toEqual([B.attention.drought]);
  });

  it('reports no drought while one is pending, an ask waits, a decision is open or the rule is off', () => {
    const long = B.attention.drought + 60;
    expect(reports(createAttention(B.attention), long, { pending: true })).toEqual([]);
    expect(reports(createAttention(B.attention), long, { asks: [ask('a')], askOpen: true, expiry: false })).toEqual([]);
    expect(reports(createAttention(B.attention), long, { decisionOpen: true })).toEqual([]);
    const off = createAttention(B.attention);
    for (let i = 0; i < long; i++) expect(off.tick(1).drought).toBe(false);
  });

  it('starts the drought count again when an ask is presented', () => {
    const att = createAttention(B.attention);
    reports(att, 200);
    att.asked();
    expect(reports(att, B.attention.drought)).toEqual([B.attention.drought]);
  });

  it('starts it again when a decision opens with the ask queue off, and not with it on', () => {
    for (const [queued, first] of [[false, B.attention.drought], [true, B.attention.drought - 200]]) {
      const att = createAttention(B.attention);
      reports(att, 200, { queued });
      att.tick(1, { drought: { pending: false, queued }, running: false, decisionOpen: true, modal: true });
      expect(reports(att, B.attention.drought, { queued })[0], `queued ${queued}`).toBe(first);
    }
  });

  // Play with a launch card often enough that no watching stretch forms, then an ask arriving at
  // `at`, in the part of the window that is held clear. Returns the second it opened, or null.
  const openedAt = (at, { drought = { pending: true, queued: true }, beats = [60, 120, 230, 350, 400], lastAsked = null } = {}) => {
    const att = createAttention(B.attention);
    for (let i = 1; i <= B.attention.watchWindow + 100; i++) {
      if (beats.includes(i)) { att.tick(1, { drought, running: false, modal: true }); att.tick(1, { drought, running: false }); }
      if (i === lastAsked) att.asked();
      if (att.tick(1, { drought, asks: i >= at ? [ask('d')] : [], expiry: false }).present) return i;
    }
    return null;
  };

  it('opens an ask waiting after a drought where the window is held clear, once the quiet is over', () => {
    expect(openedAt(460)).toBe(460);
    const opened = openedAt(451, { beats: [60, 120, 230, 350, 450] });
    expect(opened).toBeGreaterThanOrEqual(450 + B.attention.quiet - 1);
    expect(opened).toBeLessThan(450 + B.attention.watchStretch - 1);
  });

  it('keeps the hold for an ask short of the drought line, and with the drought rule off', () => {
    const released = 400 + B.attention.watchStretch - 1;
    expect(openedAt(460, { lastAsked: 400 })).toBeGreaterThanOrEqual(released);
    expect(openedAt(460, { drought: null })).toBeGreaterThanOrEqual(released);
    // Arriving short of the line, it waits for the line and no longer.
    expect(openedAt(460, { lastAsked: 240 })).toBe(240 + B.attention.drought - 1);
  });

  it('starts the drought count over on reset', () => {
    const att = createAttention(B.attention);
    reports(att, 200);
    att.reset();
    expect(reports(att, B.attention.drought)).toEqual([B.attention.drought]);
  });

  it('keeps time for staged moments with no asks queued', () => {
    const att = createAttention();
    for (let round = 0; round < 3; round++) {
      expect(att.momentReady()).toBe(true);
      att.momentBegun();
      expect(att.momentReady()).toBe(false);
      drive(att, 301, [], { asks: [] });
    }
  });

  it('allows one staged moment per 5 min', () => {
    const att = createAttention();
    expect(att.momentReady()).toBe(true);
    att.momentBegun();
    drive(att, 200, []);
    expect(att.momentReady()).toBe(false);
    drive(att, 101, []);
    expect(att.momentReady()).toBe(true);
    expect(att.momentCap).toBe(25);
  });

  it('lets a moment ask for a shorter window, which never cuts one already running short', () => {
    const att = createAttention();
    att.momentBegun(60);
    drive(att, 59, []);
    expect(att.momentReady()).toBe(false);
    drive(att, 1, []);
    expect(att.momentReady()).toBe(true);
    att.momentBegun();
    drive(att, 10, []);
    att.momentBegun(60);
    drive(att, 200, []);
    expect(att.momentReady()).toBe(false);
    drive(att, 90, []);
    expect(att.momentReady()).toBe(true);
  });
});

describe('big questions at 2x and 4x', () => {
  const clock = (over = {}) => createAttention({ gap: 90, gapFast: 150, watchWindow: 1e9, needsAnswer: (a) => !!(a.big || a.must), opensEarly: (a) => !!a.big, ...over });
  const ask = (id, extra = {}) => ({ id, priority: 'normal', attackId: null, rush: false, ...extra });
  const big = (id) => ask(id, { big: true });
  const must = (id) => ask(id, { must: true });

  it('puts every question that must be answered ahead of everyday ones, oldest first at 1x', () => {
    expect(until(clock(), [ask('a'), must('p'), big('b')], { speed: 1 })).toEqual([1, 'p']);
    expect(until(clock(), [ask('a'), must('p')], { speed: 2 })).toEqual([1, 'p']);
    expect(until(clock(), [must('p'), big('b')], { speed: 2 })).toEqual([1, 'b']);
    expect(until(clock(), [must('p'), ask('e', { priority: 'emergency' })], { speed: 1 })).toEqual([1, 'e']);
  });

  it('holds one that may not open early to the full gap and any time owed', () => {
    const att = after(2);
    expect(until(att, [must('p')], { speed: 2 })).toEqual([150, 'p']);
    card(att);
    expect(until(att, [big('b')], { speed: 2 })).toEqual([90, 'b']);
    card(att);
    expect(until(att, [must('q')], { speed: 2 })).toEqual([210, 'q']);
  });

  it('puts a dated question ahead of older everyday ones, behind one that waits, and never early', () => {
    const dated = { isDated: (a) => !!a.dated };
    const d = ask('d', { dated: true });
    expect(until(clock(dated), [ask('a'), d], { speed: 1 })).toEqual([1, 'd']);
    expect(until(clock(dated), [d, must('p')], { speed: 1 })).toEqual([1, 'p']);
    expect(until(clock(dated), [d, ask('e', { priority: 'emergency' })], { speed: 1 })).toEqual([1, 'e']);
    const att = after(2, dated);
    expect(until(att, [ask('b'), d], { speed: 2 })).toEqual([150, 'd']);
  });
  const until = (att, asks, opts = {}, limit = 900) => {
    for (let i = 1; i <= limit; i++) {
      const { present } = att.tick(1, { asks, expiry: false, ...opts });
      if (present) return [i, present];
    }
    return null;
  };
  const card = (att) => { att.tick(1, { modal: true, running: false }); att.tick(0, { running: false }); };
  // One everyday ask presented and its card closed.
  const after = (speed, over) => {
    const att = clock(over);
    expect(until(att, [ask('a')], { speed })).toEqual([1, 'a']);
    card(att);
    return att;
  };

  it('puts a big one ahead of everyday ones, and behind an emergency', () => {
    expect(until(clock(), [ask('a'), big('b')], { speed: 2 })).toEqual([1, 'b']);
    expect(until(clock(), [big('b'), ask('e', { priority: 'emergency' })], { speed: 2 })).toEqual([1, 'e']);
  });

  it('opens it after the 1x gap, and makes the next everyday one wait as much longer', () => {
    for (const speed of [2, 4]) {
      const att = after(speed);
      expect(until(att, [big('b'), ask('n')], { speed })).toEqual([90, 'b']);
      card(att);
      // The 150 s fast gap and the 60 s the big one came early.
      expect(until(att, [ask('n')], { speed })).toEqual([210, 'n']);
      card(att);
      expect(until(att, [ask('m')], { speed })).toEqual([150, 'm']);
    }
  });

  it('adds up early big ones to the cap and no further', () => {
    const att = after(2);
    for (const id of ['b1', 'b2', 'b3']) {
      expect(until(att, [big(id)], { speed: 2 })).toEqual([90, id]);
      card(att);
    }
    expect(until(att, [ask('n')], { speed: 2 })).toEqual([300, 'n']);
  });

  it('skips the watching stretch a window keeps at its end', () => {
    const att = after(2, { watchWindow: 200, watchStretch: 180 });
    expect(until(att, [big('b')], { speed: 2 })).toEqual([90, 'b']);
  });

  it('still waits behind an open ask', () => {
    expect(until(clock(), [big('b')], { speed: 2, askOpen: true }, 300)).toBeNull();
  });

  it('opens nothing early and owes nothing at 1x', () => {
    const att = after(1);
    expect(until(att, [ask('n'), big('b')])).toEqual([90, 'b']);
    card(att);
    expect(until(att, [ask('n')])).toEqual([90, 'n']);
  });
});

describe('an order of the sim\'s own (rank, unseen, smallTurn)', () => {
  const small = (id) => ask(id, 'low');
  // A small question whose turn it is leads, then the ones with the lowest place.
  const rank = (a, due) => (a.priority === 'emergency' ? null : a.priority === 'low' ? (due ? 0.5 : 2) : a.place);
  const at = (id, place, extra = {}) => ({ ...ask(id), place, ...extra });
  const clock = (over = {}) => createAttention({ gap: 100, gapFast: 100, quiet: 0, panelBreath: 0, watchWindow: 1e9, rank, smallTurn: 900, ...over });
  const order = (att, asks, opts = {}) => drive(att, 1e3, asks, { expiry: false, ...opts }).opened.map((o) => o[1]);

  it('opens the lowest place first, the oldest within one, after any emergency', () => {
    expect(order(clock({ smallTurn: undefined }), [at('d', 1), small('s'), at('b', 0.6), at('c', 0.6), at('a', 0.4), ask('e', 'emergency')])).toEqual(['e', 'a', 'b', 'c', 'd', 's']);
  });

  it('keeps today\'s order where the sim has none', () => {
    const cfg = { needsAnswer: (a) => !!a.must, isDated: (a) => !!a.dated };
    const asks = () => [small('s'), ask('n'), { ...ask('d'), dated: true }, { ...ask('m'), must: true }];
    expect(order(clock({ ...cfg, rank: () => null }), asks())).toEqual(['m', 'd', 'n', 's']);
    expect(order(clock({ ...cfg, rank: undefined }), asks())).toEqual(['m', 'd', 'n', 's']);
  });

  it('still opens one that may open early ahead of all others above 1x', () => {
    const cfg = { needsAnswer: (a) => !!a.big, opensEarly: (a) => !!a.big };
    const asks = () => [at('a', 0.6), at('b', 1, { big: true })];
    expect(order(clock(cfg), asks(), { speed: 2 })).toEqual(['b', 'a']);
    expect(order(clock(cfg), asks())).toEqual(['a', 'b']);
  });

  it('gives a small one its turn once smallTurn has passed since the last, or since the start', () => {
    const att = clock({ gap: 300 });
    const asks = [small('s1'), small('s2'), ...Array.from({ length: 10 }, (_, i) => at(`n${i}`, 1))];
    const { opened } = drive(att, 2300, asks, { expiry: false });
    expect(opened.map((o) => o[1])).toEqual(['n0', 'n1', 'n2', 's1', 'n3', 'n4', 's2', 'n5']);
    att.reset();
    expect(drive(att, 1, [small('s3'), at('n', 1)], { expiry: false }).opened[0][1]).toBe('n');
  });

  it('lets a question nobody has seen wait, and drops the others as before', () => {
    const att = clock({ expiry: 180, unseen: (a) => a.id === 'new' });
    expect(drive(att, 400, [at('new', 1), at('old', 1)], { askOpen: true }).expired.map((x) => x[1])).toEqual(['old']);
  });
});

describe('emergencies spaced out, and what follows a card', () => {
  const clock = () => createAttention({ gap: 90, gapFast: 150, emergencyGapShare: 0.5, watchWindow: 1e9 });
  const sos = (id, extra = {}) => ({ id, priority: 'emergency', attackId: null, rush: false, ...extra });
  // Ticks a second at a time until an ask opens; the seconds it took and which.
  const until = (att, asks, opts = {}, limit = 600) => {
    for (let i = 1; i <= limit; i++) {
      const { present } = att.tick(1, { asks, expiry: false, ...opts });
      if (present) return [i, present];
    }
    return null;
  };
  // A card opens over the ask just presented, and the player closes it.
  const card = (att) => { att.tick(1, { modal: true, running: false }); att.tick(0, { running: false }); };
  const opened = (first, opts) => {
    const att = clock();
    expect(until(att, [first], opts)).toEqual([1, first.id]);
    card(att);
    return att;
  };

  it('spaces emergencies by its share of the fast gap at 1x and all of it at 2x and 4x', () => {
    for (const [speed, wait] of [[1, 75], [2, 150], [4, 150]]) {
      const att = opened(sos('a'), { speed });
      // The card's own second is not play.
      expect(until(att, [sos('b')], { speed })).toEqual([wait, 'b']);
    }
  });

  it('spaces emergencies from emergencyGap in place of the fast gap where one is set', () => {
    for (const [speed, wait] of [[1, 100], [2, 200]]) {
      const att = createAttention({ gap: 90, gapFast: 150, emergencyGap: 200, emergencyGapShare: 0.5, watchWindow: 1e9 });
      expect(until(att, [sos('a')], { speed })).toEqual([1, 'a']);
      card(att);
      expect(until(att, [sos('b')], { speed })).toEqual([wait, 'b']);
    }
  });

  describe('a question given its turn', () => {
    const turns = (a) => !!a.turn;
    const make = (over = {}) => createAttention({ gap: 60, gapFast: 100, emergencyGap: 150, emergencyGapShare: 0.5, watchWindow: 1e9, askTurn: turns, ...over });
    const q = (id) => ({ id, priority: 'normal', turn: true });
    // Opens 'a', then answers each ask as it opens: every ask's id with the seconds it took.
    const row = (att, waiting, speed) => {
      expect(until(att, [sos('a')], { speed })).toEqual([1, 'a']);
      card(att);
      let asks = waiting;
      const got = [];
      while (asks.length) {
        const [secs, id] = until(att, asks, { speed });
        got.push([secs, id]);
        asks = asks.filter((a) => a.id !== id);
        card(att);
      }
      return got;
    };
    const waiting = [sos('b'), sos('c'), q('q')];

    it('opens it ahead of waiting emergencies once the normal gap is over', () => {
      expect(row(make(), waiting, 1)).toEqual([[60, 'q'], [45, 'b'], [75, 'c']]);
      expect(row(make(), waiting, 2)).toEqual([[100, 'q'], [50, 'b'], [150, 'c']]);
    });

    it('leaves it behind them without askTurn, or while that is false', () => {
      for (const askTurn of [undefined, () => false]) {
        expect(row(make({ askTurn }), waiting, 1)).toEqual([[75, 'b'], [75, 'c'], [60, 'q']]);
        expect(row(make({ askTurn }), waiting, 2)).toEqual([[150, 'b'], [150, 'c'], [100, 'q']]);
      }
    });

    it('lets an emergency lead again until the gap after it is over', () => {
      expect(row(make(), [sos('b'), sos('c'), q('q'), q('r')], 1).map(([, id]) => id)).toEqual(['q', 'b', 'r', 'c']);
    });

    it('opens it ahead of a newer question with a higher place, with no emergency waiting', () => {
      const att = make({ rank: (a) => (a.turn ? 1 : 0.5) });
      expect(until(att, [sos('a')])).toEqual([1, 'a']);
      card(att);
      const n = { id: 'n', priority: 'normal' };
      expect(until(att, [q('q'), n])).toEqual([60, 'q']);
      card(att);
      expect(until(att, [n])).toEqual([60, 'n']);
    });

    it('opens it ahead of one that may open early above 1x', () => {
      const att = make({ needsAnswer: (a) => !!a.early, opensEarly: (a) => !!a.early });
      expect(until(att, [sos('a')], { speed: 2 })).toEqual([1, 'a']);
      card(att);
      expect(until(att, [q('q'), { id: 'm', priority: 'normal', early: true }], { speed: 2 })).toEqual([100, 'q']);
    });

    it('waits for the normal gap without the time owed to questions that opened early', () => {
      const att = make({ needsAnswer: (a) => !!a.early, opensEarly: (a) => !!a.early });
      const early = (id) => ({ id, priority: 'normal', early: true });
      // Two open early at 2x, 40 s each inside the gap, then another emergency.
      for (const x of [sos('a'), early('m'), early('n'), sos('e')]) {
        expect(until(att, [x], { speed: 2 })[1]).toBe(x.id);
        card(att);
      }
      expect(until(att, [sos('b'), sos('c'), q('q')], { speed: 2 })).toEqual([100, 'q']);
      card(att);
      // The next everyday question still owes it.
      expect(until(att, [{ id: 'z', priority: 'normal' }], { speed: 2 })).toEqual([180, 'z']);
    });

    it('keeps it behind a follow-up, a rush and a pressing question', () => {
      for (const [first, extra] of [[sos('f', { attackId: 'x' }), {}], [sos('f', { rush: true }), {}], [{ id: 'f', priority: 'normal', pressing: true }, {}]]) {
        const att = make();
        expect(until(att, [sos('a', { attackId: 'x', ...extra })])).toEqual([1, 'a']);
        card(att);
        expect(until(att, [q('q'), first])[1]).toBe('f');
      }
    });

    it('does not hold an emergency back while a letter is open', () => {
      const att = make();
      until(att, [sos('a')]);
      card(att);
      expect(until(att, [sos('b'), q('q')], { askOpen: true })).toEqual([75, 'b']);
    });
  });

  it('opens the second card of one attack 5 s after the first closes, past the gap and the quiet', () => {
    const att = opened(sos('a', { attackId: 'x' }), { speed: 2 });
    expect(until(att, [sos('b', { attackId: 'x', priority: 'normal' })], { speed: 2 })).toEqual([5, 'b']);
  });

  it('opens a rush ask 5 s after any card closes, ahead of everything waiting', () => {
    const att = opened(sos('a'));
    expect(until(att, [sos('b'), { id: 'n', priority: 'normal' }, sos('r', { rush: true, priority: 'normal' })])).toEqual([5, 'r']);
  });

  it('puts the same attack ahead of a rush ask, and the rush ask right after it', () => {
    const att = opened(sos('a', { attackId: 'x' }));
    const rest = [sos('r', { rush: true }), sos('same', { attackId: 'x' })];
    expect(until(att, rest)).toEqual([5, 'same']);
    card(att);
    expect(until(att, rest.slice(0, 1))).toEqual([5, 'r']);
  });

  it('lets a rescue card go before its own attack, which then follows it', () => {
    const att = opened(sos('a'));
    const rescue = sos('r', { rush: true, attackId: 'y' });
    const attack = sos('b', { attackId: 'y' });
    expect(until(att, [attack, rescue])).toEqual([5, 'r']);
    card(att);
    expect(until(att, [attack])).toEqual([5, 'b']);
  });

  it('counts the gap to the next ask from the second card of an attack', () => {
    const att = opened(sos('a', { attackId: 'x' }), { speed: 2 });
    until(att, [sos('b', { attackId: 'x' })], { speed: 2 });
    card(att);
    expect(until(att, [sos('c')], { speed: 2 })).toEqual([150, 'c']);
  });

  it('knows the last attack from the save after a load', () => {
    const att = clock();
    expect(until(att, [sos('b', { attackId: 'x', priority: 'normal' })], { savedAttack: 'x', askOpen: true })).toEqual([1, 'b']);
  });

  it('keeps a follow-up waiting while a card is up', () => {
    const att = opened(sos('a'));
    expect(until(att, [sos('r', { rush: true })], { modal: true }, 30)).toBeNull();
  });

  it('keeps a rescue card that comes due behind a panel until the breath after it closes', () => {
    for (const [priority, wait] of [['emergency', 3], ['normal', 5]]) {
      const att = opened(sos('a'));
      const rescue = [sos('r', { rush: true, priority })];
      expect(until(att, rescue, { panel: true }, 60)).toBeNull();
      expect(until(att, rescue)).toEqual([wait, 'r']);
    }
  });
});

// main.js passes speed 0 while the player has paused, with `running` still true under either interface.
describe('a question and a paused game', () => {
  const tick = (att, n, opts) => {
    const out = { opened: [], expired: [] };
    for (let i = 1; i <= n; i++) {
      const res = att.tick(1, opts);
      if (res.present) out.opened.push([i, res.present]);
      out.expired.push(...res.expire);
    }
    return out;
  };

  it('opens nothing while paused, an emergency included, and no wait runs', () => {
    for (const priority of ['normal', 'emergency']) {
      const att = createAttention();
      expect(tick(att, 400, { asks: [{ id: 'a', priority }], speed: 0 })).toEqual({ opened: [], expired: [] });
      expect(tick(att, 1, { asks: [{ id: 'a', priority }] }).opened).toEqual([[1, 'a']]);
    }
  });

  it('keeps what is left of the breath after a panel for when play resumes', () => {
    const att = createAttention();
    const asks = [{ id: 'a', priority: 'normal' }];
    tick(att, 1, { asks, panel: true });
    expect(tick(att, 2, { asks }).opened).toEqual([]);
    expect(tick(att, 60, { asks, speed: 0 }).opened).toEqual([]);
    expect(tick(att, 3, { asks }).opened).toEqual([[3, 'a']]);
  });

  it('keeps the quiet after a card for when play resumes', () => {
    const att = createAttention();
    const asks = [{ id: 'a', priority: 'normal' }];
    att.tick(1, { modal: true, running: false });
    expect(tick(att, 100, { asks, speed: 0 }).opened).toEqual([]);
    expect(tick(att, 45, { asks }).opened).toEqual([[45, 'a']]);
  });
});

describe('a question and an open panel', () => {
  const secs = (att, n, opts) => {
    const opened = [];
    const expired = [];
    for (let i = 1; i <= n; i++) {
      const out = att.tick(1, opts);
      if (out.present) opened.push([i, out.present]);
      expired.push(...out.expire);
    }
    return { opened, expired };
  };
  const emergency = [{ id: 'fire', priority: 'emergency' }];
  const normal = [{ id: 'a', priority: 'normal' }];

  // "Pause in menus" off: the clock runs while the panel is open.
  it('holds a question and its timer while a panel is open over a running clock', () => {
    const att = createAttention();
    const under = secs(att, 400, { asks: normal, panel: true });
    expect(under).toEqual({ opened: [], expired: [] });
    const after = secs(att, 10, { asks: normal });
    expect(after.opened).toEqual([[5, 'a']]);
  });

  it('starts the breath again when another panel opens', () => {
    const att = createAttention();
    secs(att, 10, { asks: normal, panel: true });
    expect(secs(att, 4, { asks: normal }).opened).toEqual([]);
    secs(att, 1, { asks: normal, panel: true });
    expect(secs(att, 10, { asks: normal }).opened).toEqual([[5, 'a']]);
  });

  it('counts the breath in real seconds at any speed, and only while the clock runs', () => {
    const att = createAttention();
    secs(att, 10, { asks: normal, panel: true });
    expect(secs(att, 60, { asks: normal, running: false }).opened).toEqual([]);
    expect(secs(att, 10, { asks: normal, speed: 4 }).opened[0]).toEqual([5, 'a']);
  });

  it('holds the timer through the breath, so a question cannot expire unseen', () => {
    const att = createAttention({ expiry: 2 });
    secs(att, 10, { asks: normal, panel: true });
    expect(secs(att, 4, { asks: normal })).toEqual({ opened: [], expired: [] });
  });

  it('treats the funding card as never having happened', () => {
    const s = createGame({ seed: 1, funding: 'ask' });
    dispatch(s, { type: 'startProject', kind: 'new', name: 'Ledgerly', category: s.market.unlockedCategories[0], angle: s.market.unlockedAngles[0], model: null, size: 'small' });
    expect(outsideClock(s.pendingDecision)).toBe(true);
    expect(outsideClock({ eventId: 'era_chatgbt' })).toBe(false);
    expect(outsideClock(null)).toBe(false);
    // An ask that was due before the card is due just the same after it: no quiet, gap or beat.
    const open = (card) => {
      const att = createAttention();
      secs(att, 30, { asks: normal, askOpen: true });
      expect(secs(att, card, { asks: [], running: false, aside: true })).toEqual({ opened: [], expired: [] });
      return secs(att, 200, { asks: normal }).opened[0];
    };
    expect(open(600)).toEqual(open(0));
    // A beat over the card is still a beat.
    const att = createAttention();
    secs(att, 30, { asks: normal, askOpen: true });
    secs(att, 10, { asks: normal, running: false, aside: true, modal: true });
    expect(secs(att, 200, { asks: normal }).opened[0]).not.toEqual(open(0));
  });

  // "Pause in menus" on: the panel stops the clock, and the question is due as it closes.
  it('takes a breath before a question that is due as the panel closes', () => {
    const att = createAttention();
    expect(secs(att, 60, { asks: normal, panel: true, running: false }).opened).toEqual([]);
    expect(secs(att, 10, { asks: normal }).opened).toEqual([[5, 'a']]);
  });

  it('makes an emergency wait the same way, with the setting on or off', () => {
    for (const running of [true, false]) {
      const att = createAttention();
      expect(secs(att, 60, { asks: emergency, panel: true, running }).opened).toEqual([]);
      expect(secs(att, 10, { asks: emergency }).opened[0]).toEqual([3, 'fire']);
    }
  });

  it('adds no wait when no panel was open', () => {
    expect(secs(createAttention(), 1, { asks: emergency }).opened).toEqual([[1, 'fire']]);
  });
});

describe('asks that need an answer', () => {
  const unexpiring = Object.keys(EVENTS).filter((id) => EVENTS[id].noExpire);
  const queued = (eventId) => {
    const state = createGame({ seed: 1 });
    queueDecision({ state, emit() {} }, eventId, null);
    return state;
  };
  // Runs the clock over the sim's queue as the page does, for `seconds` of play.
  const play = (clock, state, seconds, open) => {
    const seen = { present: [], expire: [] };
    for (let i = 0; i < seconds; i++) {
      const out = clock.tick(1, { asks: state.asks, ...open });
      seen.expire.push(...out.expire);
      for (const askId of out.expire) dispatch(state, { type: 'expireAsk', askId });
      if (out.present) { seen.present.push(out.present); break; }
    }
    return seen;
  };
  const clock = () => createAttention({ ...B.attention, needsAnswer, opensEarly });
  const busy = { askOpen: true, decisionOpen: true };

  it('covers the era choices, the offers and the mission tests', () => {
    expect(unexpiring).toEqual(expect.arrayContaining(['era_chatgbt', 'era_agents', 'vc_offer', 'acquisition_offer', 'mission_test_support', 'mission_test_demo', 'pre_cd_rom']));
  });

  it.each(unexpiring)('%s is still shown after waiting past expiry', (eventId) => {
    const state = queued(eventId);
    const id = state.asks[0].id;
    const c = clock();
    expect(play(c, state, B.attention.expiry * 2, busy).expire).toEqual([]);
    expect(play(c, state, 600).present).toEqual([id]);
  });

  it('a saved question that waited past expiry opens after a load', () => {
    const state = queued('era_chatgbt');
    play(clock(), state, B.attention.expiry * 2, busy);
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    saveGame(state, storage);
    const loaded = loadGame(storage).state;
    const [askId] = play(clock(), loaded, 600).present;
    expect(dispatch(loaded, { type: 'presentAsk', askId }).ok).toBe(true);
    expect(loaded.pendingDecision.eventId).toBe('era_chatgbt');
  });
});

describe('a company whose time has not started', () => {
  const drive = (pacer, seconds, opts) => {
    let weeks = 0;
    for (let i = 0; i < Math.round(seconds * 60); i++) if (pacer.step(1 / 60, { speed: 2, running: true, ...opts })) weeks++;
    return weeks;
  };

  it('adds nothing towards a week while its conversations carry on', () => {
    const pacer = createPacer();
    expect(drive(pacer, WEEK_SECONDS * 5, { waiting: true })).toBe(0);
    expect(pacer.acc).toBe(0);
    expect(pacer.liveT).toBeGreaterThan(WEEK_SECONDS * 4);
    expect(pacer.gameT).toBeGreaterThan(WEEK_SECONDS * 9);
  });

  it('starts week 1 from zero, however long it waited', () => {
    const pacer = createPacer();
    drive(pacer, WEEK_SECONDS * 7.7, { waiting: true });
    expect(drive(pacer, WEEK_SECONDS / 2 - 0.5)).toBe(0);
    expect(drive(pacer, 1)).toBe(1);
  });

  it('counts weeks as before when it is not said to wait', () => {
    const plain = createPacer(), said = createPacer();
    expect(drive(plain, WEEK_SECONDS * 3)).toBe(drive(said, WEEK_SECONDS * 3, { waiting: false }));
    expect(plain.acc).toBe(said.acc);
  });

  it('runs at 1x when new, and at the last speed when loaded', () => {
    expect(speedOnStart(4, { waiting: true, fresh: true })).toBe(1);
    expect(speedOnStart(0, { waiting: true, fresh: true })).toBe(1);
    expect(speedOnStart(4, { waiting: true, fresh: false })).toBe(4);
    expect(speedOnStart(0, { waiting: true, fresh: false })).toBe(1);
    for (const speed of [0, 1, 2, 4]) for (const fresh of [true, false]) expect(speedOnStart(speed, { waiting: false, fresh })).toBe(speed);
  });

  it('is still waiting after a save and load, and a game founded without the clock never waits', () => {
    const mem = new Map();
    const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
    saveGame(createGame({ seed: 5, clock: 'firstProduct' }), storage);
    expect(clockHeld(loadGame(storage).state)).toBe(true);
    expect(clockHeld(createGame({ seed: 5 }))).toBe(false);
  });
});

describe('questions and an incident scene', () => {
  const attack = { id: 'attack', priority: 'emergency', attackId: 7, rush: false };
  const unfixable = { id: 'unfixable', priority: 'emergency', attackId: 7, rush: true };
  const through = { on: true, filming: false };
  const full = { on: true, filming: true };
  const cardsOf = () => [{ ...unfixable }, { ...attack }];
  const off = { on: false, filming: false };

  it('opens nothing while the scene is on, and the wait is not counted', () => {
    const att = createAttention();
    const asks = [{ ...attack }, ask('n')];
    expect(drive(att, 20, asks, { scene: through }).opened).toEqual([]);
    expect(drive(createAttention({ sceneWait: 1000 }), 400, [ask('n')], { scene: through }).expired).toEqual([]);
  });

  it('opens the attack card as the scene ends, past the quiet, then the rush one 5 s after it closes', () => {
    const att = createAttention();
    att.tick(1, { modal: true });
    att.tick(1, { modal: false });
    const asks = cardsOf();
    drive(att, 10, asks, { scene: through });
    const before = att.playSeconds;
    expect(att.tick(1, { asks, scene: off }).present).toBe('attack');
    expect(att.playSeconds).toBe(before + 1);
    att.tick(1, { modal: true });
    att.tick(1, { modal: false });
    const { opened } = drive(att, 20, [{ ...unfixable }, ask('n')], { scene: off });
    expect(opened[0][1]).toBe('unfixable');
    expect(opened.length).toBe(1);
  });

  it('opens them after a full scene that held the clock', () => {
    const att = createAttention();
    const asks = cardsOf();
    drive(att, 20, asks, { scene: full, running: false, held: true });
    expect(att.tick(1, { asks, scene: off }).present).toBe('attack');
  });

  it('opens a lone rush card as the scene ends', () => {
    const att = createAttention();
    const asks = [{ ...unfixable }];
    drive(att, 10, asks, { scene: through });
    expect(att.tick(1, { asks, scene: off }).present).toBe('unfixable');
  });

  it('keeps the rush card first where there was no scene', () => {
    expect(createAttention().tick(10, { asks: cardsOf(), scene: off }).present).toBe('unfixable');
  });

  it('lets an earlier question go on waiting its turn behind the cards of the scene', () => {
    const att = createAttention();
    const asks = [ask('n')];
    att.tick(1, { asks, modal: true });
    asks.push(...cardsOf());
    drive(att, 5, asks, { scene: through });
    expect(att.tick(1, { asks, scene: off }).present).toBe('attack');
  });

  it('stops waiting for a scene that never ends and does not stop the clock', () => {
    const att = createAttention();
    const { opened } = drive(att, 60, cardsOf(), { scene: through });
    expect(opened[0]).toEqual([25, 'unfixable']);
  });

  it('waits as long as a scene that holds the clock runs', () => {
    expect(drive(createAttention(), 60, cardsOf(), { scene: full, running: false, held: true }).opened).toEqual([]);
  });
});

describe('the frame loop when a part throws', () => {
  // A page's loop in miniature: the game clock, drawing, interface and sound, each run by the guard.
  function page(parts = {}) {
    const reported = [], notes = [], queue = [];
    const guard = createFrameGuard({ report: (e) => reported.push(e.message), note: (t) => notes.push(t) });
    const clock = createFrameClock();
    const seen = { seconds: 0, drawing: 0, interface: 0, sound: 0 };
    let now = 0;
    startFrames((cb) => queue.push(cb), () => {
      guard.run('clocks', () => { seen.seconds += clock.advance(1 / 60) * LOGIC_STEP; });
      for (const part of ['drawing', 'interface', 'sound']) {
        guard.run(part, () => { parts[part]?.(); seen[part]++; });
      }
    });
    const run = (frames) => { for (let i = 0; i < frames; i++) queue.shift()((now += 1000 / 60)); };
    return { guard, run, seen, reported, notes };
  }
  const once = (message) => { let done = false; return () => { if (!done) { done = true; throw new Error(message); } }; };

  it('one throw in drawing, interface or sound costs that part one frame', () => {
    for (const part of ['drawing', 'interface', 'sound']) {
      const p = page({ [part]: once(`${part} broke`) });
      p.run(120);
      expect(p.seen.seconds).toBeGreaterThan(1.9);
      for (const other of ['drawing', 'interface', 'sound']) expect(p.seen[other]).toBe(other === part ? 119 : 120);
      expect(p.reported).toEqual([`${part} broke`]);
    }
  });

  it('asks for the next frame even when a throw escapes the frame', () => {
    const queue = [];
    let frames = 0;
    startFrames((cb) => queue.push(cb), () => { frames++; throw new Error('no guard'); });
    for (let i = 0; i < 3; i++) expect(() => queue.shift()(i)).toThrow('no guard');
    expect(frames).toBe(3);
    expect(queue).toHaveLength(1);
  });

  it('reports each kind of error once and counts the rest', () => {
    const p = page({ drawing: () => { throw new Error('every frame'); } });
    p.run(100);
    expect(p.reported).toEqual(['every frame']);
    expect(p.notes).toEqual(['[hitl] drawing: Error: every frame (10 times)', '[hitl] drawing: Error: every frame (100 times)']);
    expect(p.seen.interface).toBe(100);
  });

  it('errors that differ every time do not flood the console', () => {
    let n = 0;
    const p = page({ sound: () => { throw new Error(`voice ${n++}`); } });
    p.run(500);
    expect(p.reported.length).toBeLessThanOrEqual(21);
    expect(p.notes.length).toBeLessThanOrEqual(3);
  });

  it('counts how many times running a part has failed, and starts over when it gets through', () => {
    let broken = true;
    const p = page({ drawing: () => { if (broken) throw new Error('scene'); } });
    p.run(12);
    expect(p.guard.failedInARow('drawing')).toBe(12);
    broken = false;
    p.run(1);
    expect(p.guard.failedInARow('drawing')).toBe(0);
  });
});

describe('a week that throws halfway', () => {
  it('runs no further week until reset, and reports the error', () => {
    const state = createGame({ seed: 1 });
    const reported = [];
    const weeks = createWeekGuard({ report: (e) => reported.push(e.message) });
    const halfAWeek = () => { state.cash -= 100; throw new Error('halfway'); };
    const before = state.cash;
    expect(weeks.play(halfAWeek)).toBeNull();
    expect(weeks.failed).toBe(true);
    expect(weeks.play(halfAWeek)).toBeNull();
    expect(state.cash).toBe(before - 100);
    expect(reported).toEqual(['halfway']);
    weeks.reset();
    expect(weeks.play(() => ['a week'])).toEqual(['a week']);
  });
});

describe('the question a finished launch waits for', () => {
  const test = { id: 'q', priority: 'normal', rush: true, ref: { eventId: 'first_user_test' } };
  const other = { id: 'o', priority: 'normal', rush: true, ref: { eventId: 'other_event' } };
  const building = (progress) => ({ asks: [test], projects: [{ progress, pointsNeeded: 100, userTest: { fixed: null } }] });
  // Seconds of running play from the menu or card closing until an ask opens.
  const opensAfter = (state, shut, speed = 4) => {
    const att = createAttention(B.attention);
    att.tick(1, shut);
    // The frame that sees a card gone only marks the close.
    if (shut.modal) att.tick(1, { speed });
    for (let i = 1; i <= 20; i++) if (att.tick(1, { speed, asks: markPressing(state, [test]) }).present) return i;
    return null;
  };

  it('opens launchBreath after a menu or a card once the work is done', () => {
    expect(opensAfter(building(100), { panel: true })).toBe(B.attention.launchBreath);
    expect(opensAfter(building(100), { modal: true })).toBe(B.attention.launchBreath);
  });

  it('keeps the usual pauses while the work is not done', () => {
    expect(opensAfter(building(99), { panel: true })).toBe(B.attention.panelBreath);
    expect(opensAfter(building(99), { modal: true })).toBe(B.attention.followUpGap);
  });

  it('marks only that question', () => {
    expect(markPressing(building(100), [other, test]).map((a) => !!a.pressing)).toEqual([false, true]);
    expect(markPressing(building(99), [other, test]).map((a) => !!a.pressing)).toEqual([false, false]);
    expect(markPressing({ asks: [] }, [other])).toEqual([other]);
  });
});
