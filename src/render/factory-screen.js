// Throughput, the game staff play on their monitor: an original top-down automation game. Miners
// feed dashed belts past pulsing machines into crates, dots ride the belts, and the header counts
// what comes out per minute. A session opens on a small line and builds one piece every GROW_S
// seconds, a cursor and a blinking outline over the next spot. A stalled player (burnout) builds
// nothing: after STALL_S the line backs up, the jammed belt blinks red and the count drops to 0.
// Shapes are few and chunky (an 8 x 4 grid of 32 px cells) so they read on a monitor a few dozen
// pixels wide.
//
// drawFactory(ctx, w, h, seed, e, opts) paints the frame e seconds into a session on a w x h
// canvas (laid out for 256 x 160). opts: { stall, loop, low }. loop replays the build forever (a
// screen with no session behind it); low leaves out the moving dots and belt dashes.
// factoryKey(seed, e, opts) changes only when a Low frame would look different.

import { PALETTE as P } from './palette.js';

export const GROW_S = 2;        // seconds per piece placed
export const START = 3;         // pieces already down when a session opens
export const STALL_S = 4;       // seconds a stalled line runs before it backs up
const HOLD_STEPS = 4;           // looping: steps the finished layout stays up before it starts over
const CELL = 32;
const TOP = 20;                 // the field starts under the header
const BUS = 1;                  // row of the main line
const LOW = 3;                  // row of the second line
const BELT_V = 24;              // pixels a second the belts move
const DASH = 14;                // belt dash spacing
const ITEM_GAP = 18;

const C = {
  bg: P.screen_bg, grid: '#2b3350', lane: '#56608a', dash: '#1b2030',
  head: '#141826', title: P.screen_cyan, count: P.screen_green, jam: P.alarm_red,
  ore: P.screen_amber, miner: P.screen_amber, sink: P.screen_green, cursor: '#ffffff', ghost: 'rgba(255,255,255,0.7)',
};
const MACHINES = [P.screen_blue, P.screen_pink, P.screen_cyan, P.screen_green];

// The build, one piece per step. Machines sit on one side of the main line or the other by seed.
function plan(seed) {
  const flip = seed % 2 ? -1 : 1;
  const side = (col, m, up) => ({ kind: 'machine', col, row: (up ? flip : -flip) > 0 ? BUS - 1 : BUS + 1, m: (m + seed) % MACHINES.length });
  const belt = (row, from, to) => ({ kind: 'belt', row, from, to });
  return [
    { kind: 'miner', col: 0, row: BUS },
    belt(BUS, 1, 2), belt(BUS, 3, 4),
    side(2, 0, true),
    belt(BUS, 5, 6),
    side(4, 1, false),
    { kind: 'sink', col: 7, row: BUS },
    side(6, 2, true),
    { kind: 'miner', col: 0, row: LOW },
    belt(LOW, 1, 3), belt(LOW, 4, 6),
    { kind: 'sink', col: 7, row: LOW },
  ];
}
const PLANS = new Map();
const planOf = (seed) => { let p = PLANS.get(seed); if (!p) PLANS.set(seed, p = plan(seed)); return p; };

// Session time as the build sees it: looping screens replay it from the start.
function clock(seed, e, loop) {
  if (!loop) return e;
  const span = (planOf(seed).length - START + HOLD_STEPS) * GROW_S;
  return (e + seed * 3.7) % span;
}

// Pieces built e seconds in (a stalled player never adds one).
export function factoryBuilt(seed, e, { stall = false, loop = false } = {}) {
  if (stall) return START;
  return Math.min(planOf(seed).length, START + Math.floor(clock(seed, e, loop) / GROW_S));
}

const jammed = (e, stall) => stall && e >= STALL_S;
const blinkOn = (e) => Math.floor(e * 2) % 2 === 0;

// The per-minute count: it climbs as the factory grows and drains to 0 once a stalled line jams.
export function factoryRate(seed, e, { stall = false, loop = false } = {}) {
  const g = stall ? START : Math.min(planOf(seed).length, START + clock(seed, e, loop) / GROW_S);
  // Upgrades keep it creeping up once the layout is done.
  const rate = Math.round(2.2 * g * g + 6 * g + (stall ? 0 : clock(seed, e, loop) * 1.5));
  if (!jammed(e, stall)) return rate;
  return Math.max(0, Math.round(rate * (1 - (e - STALL_S) / 2)));
}

export function factoryKey(seed, e, opts = {}) {
  const b = factoryBuilt(seed, e, opts);
  return jammed(e, opts.stall) ? `${b}j${blinkOn(e) ? 1 : 0}${factoryRate(seed, e, opts) > 0 ? 1 : 0}` : `${b}`;
}

function rect(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }
const cx = (col) => col * CELL, cy = (row) => TOP + row * CELL;

function ground(ctx, w, h) {
  rect(ctx, 0, 0, w, h, C.bg);
  ctx.fillStyle = C.grid;
  for (let x = 0; x < w; x += CELL) ctx.fillRect(x, TOP, 2, h - TOP);
  for (let y = TOP; y < h; y += CELL) ctx.fillRect(0, y, w, 2);
}

// A belt: a bright lane with dark dashes that move along it (still on Low and when jammed).
function belt(ctx, p, e, low, jam) {
  const x = cx(p.from), y = cy(p.row), len = (p.to - p.from + 1) * CELL;
  rect(ctx, x, y + 9, len, 14, jam && blinkOn(e) ? C.jam : C.lane);
  ctx.fillStyle = C.dash;
  const off = low || jam ? 0 : (e * BELT_V) % DASH;
  for (let k = x + off - DASH; k < x + len; k += DASH) if (k >= x && k + 6 <= x + len) ctx.fillRect(k, y + 14, 6, 4);
}

// A square that pulses: a solid block in the machine's colour round a dark well with a beating core.
function machine(ctx, p, e, still) {
  const c = p.kind === 'miner' ? C.miner : MACHINES[p.m];
  const x = cx(p.col), y = cy(p.row);
  rect(ctx, x + 3, y + 3, CELL - 6, CELL - 6, c);
  rect(ctx, x + 8, y + 8, CELL - 16, CELL - 16, C.bg);
  const k = still ? 0.5 : 0.5 + 0.5 * Math.sin(e * 5 + p.col * 1.3);
  const s = Math.round(4 + k * 8);
  rect(ctx, x + (CELL - s) / 2, y + (CELL - s) / 2, s, s, c);
}

function sink(ctx, p) {
  const x = cx(p.col), y = cy(p.row);
  rect(ctx, x + 5, y + 5, CELL - 10, CELL - 10, C.sink);
  rect(ctx, x + 5, y + 13, CELL - 10, 5, C.bg);
}

// Dots riding a line from column `from` to the end of `to`, coloured by the last machine passed.
function dots(ctx, row, from, to, e, colorAt, jam) {
  const x0 = cx(from), x1 = cx(to + 1) - 9, y = cy(row) + 12;
  if (jam) {
    // Backed up: dots packed nose to tail from the far end, more every second.
    const n = Math.min(Math.floor((x1 - x0) / 10), 3 + Math.floor((e - STALL_S) * 2));
    for (let k = 0; k < n; k++) { ctx.fillStyle = colorAt(Math.floor((x1 - k * 10) / CELL)); ctx.fillRect(x1 - k * 10, y, 8, 8); }
    return;
  }
  const off = (e * BELT_V) % ITEM_GAP;
  for (let x = x0 + off; x < x1; x += ITEM_GAP) {
    ctx.fillStyle = colorAt(Math.floor(x / CELL));
    ctx.fillRect(Math.round(x), y, 8, 8);
  }
}

function header(ctx, w, rate, jam, e) {
  rect(ctx, 0, 0, w, TOP - 2, C.head);
  ctx.font = '700 13px monospace';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = C.title;
  ctx.fillText('THROUGHPUT', 5, 14);
  const text = `${rate}/min`;
  ctx.fillStyle = jam && blinkOn(e) ? C.jam : C.count;
  ctx.fillText(text, w - 5 - ctx.measureText(text).width, 14);
}

export function drawFactory(ctx, w, h, seed, e, { stall = false, loop = false, low = false } = {}) {
  const steps = planOf(seed);
  const s = clock(seed, e, loop);
  const built = factoryBuilt(seed, e, { stall, loop });
  const jam = jammed(e, stall);
  const up = steps.slice(0, built);
  ground(ctx, w, h);
  const lineEnd = (row) => Math.max(...up.filter((p) => p.kind === 'belt' && p.row === row).map((p) => p.to), -1);
  const busEnd = lineEnd(BUS), lowEnd = lineEnd(LOW);
  for (const p of up) {
    if (p.kind === 'belt') belt(ctx, p, s, low, jam && p.row === BUS && p.to === busEnd);
    else if (p.kind === 'sink') sink(ctx, p);
    else machine(ctx, p, s, low || stall);
  }
  if (!low) {
    const made = up.filter((p) => p.kind === 'machine').sort((a, b) => a.col - b.col);
    const colorAt = (col) => { const past = made.filter((m) => col > m.col); return past.length ? MACHINES[past[past.length - 1].m] : C.ore; };
    if (busEnd >= 0) dots(ctx, BUS, 1, busEnd, s, colorAt, jam);
    if (lowEnd >= 0) dots(ctx, LOW, 1, lowEnd, s, () => C.ore, false);
  }
  header(ctx, w, factoryRate(seed, e, { stall, loop }), jam, e);
  // The cursor over the next spot, its outline blinking. A stalled player's hand never moves to it.
  const next = steps[built];
  if (!next || stall) return;
  const [x, y, bw, bh] = next.kind === 'belt'
    ? [cx(next.from), cy(next.row), (next.to - next.from + 1) * CELL, CELL]
    : [cx(next.col), cy(next.row), CELL, CELL];
  if (Math.floor(s * 3) % 2) { ctx.strokeStyle = C.ghost; ctx.lineWidth = 3; ctx.strokeRect(x + 2, y + 2, bw - 4, bh - 4); }
  const px = x + bw - 10, py = y + bh - 12;
  ctx.fillStyle = '#000a';
  ctx.beginPath(); ctx.moveTo(px + 2, py + 2); ctx.lineTo(px + 2, py + 20); ctx.lineTo(px + 15, py + 14); ctx.fill();
  ctx.fillStyle = C.cursor;
  ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py + 18); ctx.lineTo(px + 13, py + 12); ctx.fill();
}
