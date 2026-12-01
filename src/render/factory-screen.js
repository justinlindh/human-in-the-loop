// The game staff play on their monitor: an original top-down automation game. A drill on an ore
// patch feeds a belt to machines and a crate, with a resource bar on top and a hotbar below. The
// layout builds itself one step at a time (a cursor and a ghost outline over the next piece), holds
// complete for a few steps, then starts again.
//
// drawFactory(ctx, w, h, seed, t) paints one frame on a w x h canvas (laid out for 256 x 160);
// factoryStep(seed, t) is the build step shown at time t, so a caller can redraw only when it moves.

export const GROW_S = 1.6;       // seconds per build step
const HOLD_STEPS = 4;           // steps the finished layout stays up before it starts over
const CELL = 16;
const TOP = 16;                 // the field starts under the resource bar
const BUS = 3;                  // row of the main belt
const LOW = 6;                  // row of the second belt
const BELT_V = 22;              // pixels a second an item travels
const ITEM_GAP = 8;

const C = {
  ground: '#3f5f4c', grid: '#38563f', speck: '#4d6f58',
  ore: '#7a5a3e', oreBit: '#e0a15a',
  belt: '#383d4a', beltEdge: '#565d70', chevron: '#d9c26a',
  drill: '#8d96ad', drillTop: '#c9d0e0',
  crate: '#a87b4f', crateBand: '#6f4f31',
  hud: '#1c2230', hudText: '#e8ecf4', slot: '#2a3142', slotEdge: '#46506a', pick: '#f4f1e8',
  cursor: '#ffffff', ghost: 'rgba(255,255,255,0.55)',
  plate: '#7fd0e6', gear: '#e6c15a', chip: '#7fe0a0',
};
// Machines: what each makes (its item colour) and its casing.
const MACHINES = [
  { body: '#e7b45a', out: C.gear },
  { body: '#6fb8d4', out: C.plate },
  { body: '#e58fa8', out: C.chip },
  { body: '#9b8fe0', out: C.gear },
];

// The build: each step adds one piece. Machines sit beside the main belt, above or below by seed.
function plan(seed) {
  const flip = seed % 2 ? -1 : 1;
  const up = (col, m) => ({ kind: 'machine', col, row: flip > 0 ? BUS - 2 : BUS + 1, m });
  const down = (col, m) => ({ kind: 'machine', col, row: flip > 0 ? BUS + 1 : BUS - 2, m });
  return [
    { kind: 'drill', col: 1, row: BUS - 1 },
    ...[3, 5, 7, 9, 11, 13].map((c) => ({ kind: 'belt', row: BUS, from: c, to: c + 1 })),
    { kind: 'crate', col: 15, row: BUS },
    up(4, 0),
    down(8, 1),
    up(11, 2 + (seed % 2)),
    ...[[6, 8], [9, 11], [12, 14]].map(([a, b]) => ({ kind: 'belt', row: LOW, from: a, to: b })),
    { kind: 'crate', col: 15, row: LOW },
  ];
}
const PLANS = new Map();
const planOf = (seed) => { let p = PLANS.get(seed); if (!p) PLANS.set(seed, p = plan(seed)); return p; };

// The step shown at time t: 1 .. steps (a step count of pieces built); seeds start out of step.
export function factoryStep(seed, t) {
  const n = planOf(seed).length;
  return (Math.floor(t / GROW_S + seed * 5) % (n + HOLD_STEPS)) + 1;
}

function rect(ctx, x, y, w, h, c) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); }
const cx = (col) => col * CELL, cy = (row) => TOP + row * CELL;

function ground(ctx, w, h, seed) {
  rect(ctx, 0, 0, w, h, C.ground);
  ctx.fillStyle = C.grid;
  for (let x = 0; x < w; x += CELL) ctx.fillRect(x, TOP, 1, h - TOP);
  for (let y = TOP; y < h; y += CELL) ctx.fillRect(0, y, w, 1);
  ctx.fillStyle = C.speck;
  for (let i = 0; i < 24; i++) ctx.fillRect((i * 53 + seed * 31) % w, TOP + ((i * 37 + seed * 17) % (h - TOP)), 2, 2);
  // The ore patch the drill sits on.
  rect(ctx, cx(0), cy(BUS - 2), CELL * 3, CELL * 4, C.ore);
  ctx.fillStyle = C.oreBit;
  for (let i = 0; i < 14; i++) ctx.fillRect(cx(0) + 3 + ((i * 11) % 42), cy(BUS - 2) + 3 + ((i * 23) % 58), 3, 3);
}

function belt(ctx, row, from, to, t) {
  const x = cx(from), y = cy(row), len = (to - from + 1) * CELL;
  rect(ctx, x, y + 2, len, CELL - 4, C.belt);
  rect(ctx, x, y + 2, len, 2, C.beltEdge);
  rect(ctx, x, y + CELL - 4, len, 2, C.beltEdge);
  ctx.fillStyle = C.chevron;
  const off = (t * BELT_V) % 8;
  for (let k = x + off - 8; k < x + len; k += 8) if (k >= x) ctx.fillRect(k, y + 7, 2, 2);
}

// Items on a belt: they flow from `start` toward `end` (columns), coloured by the stretch they're on.
function items(ctx, row, start, end, t, colorAt) {
  const x0 = cx(start), x1 = cx(end + 1);
  const off = (t * BELT_V) % ITEM_GAP;
  for (let x = x0 + off; x < x1 - 4; x += ITEM_GAP) {
    ctx.fillStyle = colorAt(Math.floor(x / CELL));
    ctx.fillRect(x, cy(row) + 5, 5, 5);
  }
}

function machine(ctx, p, t, seed) {
  const m = MACHINES[p.m];
  const x = cx(p.col), y = cy(p.row);
  rect(ctx, x + 1, y + 1, CELL * 2 - 2, CELL * 2 - 2, '#2a2f3a');
  rect(ctx, x + 2, y + 2, CELL * 2 - 4, CELL * 2 - 4, m.body);
  rect(ctx, x + 6, y + 8, 20, 12, '#262b36');
  const k = ((t + p.col * 0.37 + seed) % 1.2) / 1.2;
  rect(ctx, x + 7, y + 15, Math.round(18 * k), 4, m.out);
  // A gear that turns: four teeth round a hub.
  const a = t * 4 + p.col;
  ctx.fillStyle = '#fff6';
  for (let i = 0; i < 4; i++) ctx.fillRect(x + 16 + Math.round(Math.cos(a + i * Math.PI / 2) * 4) - 1, y + 13 + Math.round(Math.sin(a + i * Math.PI / 2) * 4) - 1 - 3, 2, 2);
  // The arm between the machine and the belt swings to and fro.
  const toBus = p.row < BUS ? 1 : -1;
  const ay = toBus > 0 ? y + CELL * 2 : y;
  const swing = Math.sin(t * 5 + p.col) * 4;
  ctx.fillStyle = '#d6dbe6';
  ctx.fillRect(x + 15 + swing, ay - (toBus > 0 ? 2 : 0), 2, 4);
  if (Math.floor(t * 2 + p.col) % 2) rect(ctx, x + 26, y + 4, 3, 3, '#ff6b6b');
}

function drill(ctx, p, t) {
  const x = cx(p.col), y = cy(p.row);
  rect(ctx, x + 1, y + 1, CELL * 2 - 2, CELL * 2 - 2, '#2a2f3a');
  rect(ctx, x + 2, y + 2, CELL * 2 - 4, CELL * 2 - 4, C.drill);
  rect(ctx, x + 8, y + 8, 16, 16, C.drillTop);
  const a = t * 6;
  ctx.fillStyle = '#4b5266';
  for (let i = 0; i < 3; i++) ctx.fillRect(x + 15 + Math.round(Math.cos(a + i * 2.1) * 5) - 1, y + 15 + Math.round(Math.sin(a + i * 2.1) * 5) - 1, 3, 3);
}

function crate(ctx, p) {
  const x = cx(p.col), y = cy(p.row);
  rect(ctx, x + 1, y + 1, CELL - 2, CELL - 2, C.crate);
  rect(ctx, x + 1, y + 6, CELL - 2, 3, C.crateBand);
}

function draw(ctx, p, t, seed) {
  if (p.kind === 'belt') belt(ctx, p.row, p.from, p.to, t);
  else if (p.kind === 'machine') machine(ctx, p, t, seed);
  else if (p.kind === 'drill') drill(ctx, p, t);
  else if (p.kind === 'crate') crate(ctx, p);
}

// Where a piece sits on screen (its cell box), for the cursor and the ghost outline.
function box(p) {
  if (p.kind === 'belt') return [cx(p.from), cy(p.row), (p.to - p.from + 1) * CELL, CELL];
  const n = p.kind === 'crate' ? 1 : 2;
  return [cx(p.col), cy(p.row), CELL * n, CELL * n];
}

function hud(ctx, w, h, seed, t, built) {
  rect(ctx, 0, 0, w, 14, C.hud);
  ctx.font = '700 9px monospace';
  const counts = [C.oreBit, C.plate, C.gear, C.chip];
  counts.forEach((c, i) => {
    const x = 4 + i * 50;
    rect(ctx, x, 3, 8, 8, c);
    ctx.fillStyle = C.hudText;
    ctx.fillText(String(Math.floor((t + seed * 13) * (6 - i) * Math.min(1, built / (3 + i * 3)))).padStart(4, '0'), x + 11, 11);
  });
  // A research bar that fills as the factory grows.
  rect(ctx, w - 50, 4, 46, 6, C.slot);
  rect(ctx, w - 50, 4, Math.round(46 * built / planOf(seed).length), 6, C.chip);
  // Hotbar: eight slots with the build pieces, the one in use picked out.
  const n = 8, s = 15, x0 = Math.round((w - n * (s + 2)) / 2), y = h - s - 3;
  const pick = (built + 1) % n;
  const icons = [C.chevron, C.drillTop, MACHINES[0].body, MACHINES[1].body, MACHINES[2].body, C.crate, C.oreBit, C.plate];
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (s + 2);
    rect(ctx, x, y, s, s, i === pick ? C.pick : C.slotEdge);
    rect(ctx, x + 1, y + 1, s - 2, s - 2, C.slot);
    rect(ctx, x + 4, y + 4, s - 8, s - 8, icons[i]);
  }
}

export function drawFactory(ctx, w, h, seed, t) {
  const steps = planOf(seed);
  const built = Math.min(steps.length, factoryStep(seed, t));
  ground(ctx, w, h, seed);
  for (let i = 0; i < built; i++) draw(ctx, steps[i], t, seed);
  // Ore runs from the drill once the belt reaches it; machines turn it into their own item past them.
  const bus = steps.slice(0, built).filter((p) => p.kind === 'belt' && p.row === BUS);
  if (built >= 2 && bus.length) {
    const end = Math.max(...bus.map((p) => p.to));
    const made = steps.slice(0, built).filter((p) => p.kind === 'machine').sort((a, b) => a.col - b.col);
    items(ctx, BUS, 3, end, t, (col) => {
      const past = made.filter((m) => col >= m.col + 2);
      return past.length ? MACHINES[past[past.length - 1].m].out : C.oreBit;
    });
  }
  const low = steps.slice(0, built).filter((p) => p.kind === 'belt' && p.row === LOW);
  if (low.length) items(ctx, LOW, 6, Math.max(...low.map((p) => p.to)), t, () => C.plate);
  hud(ctx, w, h, seed, t, built);
  // The cursor over the next piece to place, with its ghost outline blinking.
  const next = steps[built];
  if (next) {
    const [x, y, bw, bh] = box(next);
    if (Math.floor(t * 3) % 2) { ctx.strokeStyle = C.ghost; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, bw - 2, bh - 2); }
    const px = x + bw - 4, py = y + bh - 4;
    ctx.fillStyle = '#000a';
    ctx.beginPath(); ctx.moveTo(px + 1, py + 1); ctx.lineTo(px + 1, py + 13); ctx.lineTo(px + 10, py + 9); ctx.fill();
    ctx.fillStyle = C.cursor;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py + 12); ctx.lineTo(px + 9, py + 8); ctx.fill();
  }
}
