import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { drawFactory, factoryKey } from './factory-screen.js';

// Screen content drawn into a small pool of canvases and shared by every monitor that shows the
// same variant. Canvases redraw at 4 Hz. Screens are MeshBasicMaterial with the color pushed
// above 1 so bright glyph pixels cross the bloom threshold while the dark background does not.

const W = 256, H = 160;
const RATE = 0.25;
const FNS = ['engineering', 'support', 'sales', 'marketing', 'qa', 'ops'];
const FN_LABEL = { engineering: 'ENG', support: 'SUP', sales: 'SAL', marketing: 'MKT', qa: 'QA', ops: 'OPS' };
const CODE_COLORS = [P.screen_blue, P.screen_cyan, P.screen_green, P.screen_amber, P.screen_pink];

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w = W, h = H) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  // Screen and window quads come from glTF, whose V axis runs top-down, so the canvas is not flipped.
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return { c, ctx: c.getContext('2d'), tex };
}

function codeLines(seed, n) {
  const r = mulberry(seed);
  return Array.from({ length: n }, () => {
    const indent = Math.floor(r() * 4) * 12;
    const toks = [];
    let x = indent;
    const k = 1 + Math.floor(r() * 4);
    for (let i = 0; i < k; i++) {
      const w = 12 + Math.floor(r() * 46);
      toks.push({ x, w, c: CODE_COLORS[Math.floor(r() * CODE_COLORS.length)] });
      x += w + 8;
    }
    return toks;
  });
}

// The strip of work an agent's screen shows under its eyes, by function (FNS order): code, ticket rows, a
// climbing chart, a campaign's pictures, ticks, and running machines.
const AGENT_INK = [P.role_engineer, P.role_support, P.role_sales, P.role_marketer, P.role_designer, P.screen_cyan];
const AGENT_WORK = [
  (ctx, t) => { for (let i = 0; i < 4; i++) { const k = i + Math.floor(t * 2); ctx.fillStyle = CODE_COLORS[k % CODE_COLORS.length]; ctx.fillRect(16 + (k * 23) % 40, 98 + i * 15, 70 + (k * 37) % 110, 8); } },
  (ctx, t, ink) => { for (let i = 0; i < 3; i++) { const done = i < Math.floor(t) % 4; ctx.fillStyle = done ? ink : '#4a5270'; ctx.fillRect(16, 98 + i * 20, 14, 14); ctx.fillStyle = '#8b93b5'; ctx.fillRect(40, 101 + i * 20, 130 + ((i * 53) % 60), 8); } },
  (ctx, t, ink) => { for (let i = 0; i < 8; i++) { const h = 12 + i * 4 + Math.sin(t * 1.5 + i) * 6; ctx.fillStyle = ink; ctx.fillRect(18 + i * 28, 154 - h, 20, h); } },
  (ctx, t, ink) => { for (let i = 0; i < 3; i++) { ctx.fillStyle = (i + Math.floor(t)) % 3 ? '#4a5270' : ink; ctx.fillRect(16 + i * 78, 98, 68, 34); ctx.fillStyle = '#8b93b5'; ctx.fillRect(16 + i * 78, 138, 50, 8); } },
  (ctx, t, ink) => { for (let i = 0; i < 12; i++) { ctx.fillStyle = i < (t * 3) % 14 ? ink : '#4a5270'; ctx.fillRect(16 + (i % 6) * 39, 100 + Math.floor(i / 6) * 26, 30, 18); } },
  (ctx, t, ink) => { ctx.strokeStyle = ink; ctx.lineWidth = 6; ctx.beginPath(); for (let i = 0; i < 16; i++) { const y = 126 + ((i + Math.floor(t * 4)) % 8 === 0 ? -22 : (i + Math.floor(t * 4)) % 8 === 1 ? 18 : 0); if (i) ctx.lineTo(12 + i * 16, y); else ctx.moveTo(12, y); } ctx.stroke(); },
];

// Every function's face on one canvas, so all the agents' stations draw at once (agents.js): how many tiles
// across and down, in FNS order.
const AGENT_TILES = [2, 3];
function onTiles(v, draw) {
  const { ctx } = v;
  for (let seed = 0; seed < AGENT_INK.length; seed++) {
    ctx.save();
    ctx.translate((seed % AGENT_TILES[0]) * W, Math.floor(seed / AGENT_TILES[0]) * H);
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    draw({ ctx, seed, kind: 'agent' });
    ctx.restore();
  }
}

const DRAW = {
  // An agent's face: two eyes that look about and blink, over the work it does.
  agent(v, t) {
    const { ctx, seed } = v, ink = AGENT_INK[seed];
    ctx.fillStyle = P.screen_bg; ctx.fillRect(0, 0, W, H);
    const s = t + seed * 1.7, shut = s % 5 < 0.25, look = [0, 14, 0, -14, 0][Math.floor(s / 1.8) % 5];
    ctx.fillStyle = P.screen_cyan;
    for (const x of [82, 174]) { ctx.beginPath(); ctx.roundRect(x - 24 + look, shut ? 46 : 14, 48, shut ? 10 : 72, shut ? 5 : 22); ctx.fill(); }
    AGENT_WORK[seed](ctx, s, ink);
  },
  agents(v, t) { onTiles(v, (f) => (v.red ? DRAW.red(f, t) : DRAW.agent(f, t))); },
  code(v, t) {
    const { ctx } = v;
    ctx.fillStyle = P.screen_bg;
    ctx.fillRect(0, 0, W, H);
    const lh = 13;
    const off = (t * 18 + v.seed * 7) % (v.lines.length * lh);
    ctx.fillStyle = '#2b3147';
    ctx.fillRect(0, 0, 22, H);
    for (let i = 0; i < 14; i++) {
      const li = Math.floor(off / lh) + i;
      const y = i * lh - (off % lh) + 8;
      const line = v.lines[li % v.lines.length];
      ctx.fillStyle = '#4a5270';
      ctx.fillRect(6, y, 10, 5);
      for (const tk of line) {
        ctx.fillStyle = tk.c;
        ctx.fillRect(30 + tk.x, y, tk.w, 6);
      }
    }
    if (Math.floor(t * 2) % 2) {
      ctx.fillStyle = P.paper;
      ctx.fillRect(40 + (v.seed * 13) % 120, H - 20, 7, 11);
    }
  },
  ui(v, t) {
    const { ctx } = v;
    ctx.fillStyle = '#23283a';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#343b55';
    ctx.fillRect(0, 0, W, 18);
    ctx.fillRect(0, 18, 48, H);
    const accent = CODE_COLORS[v.seed % CODE_COLORS.length];
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === Math.floor(t / 2) % 3 ? accent : '#5a6384';
      ctx.fillRect(8, 30 + i * 18, 32, 8);
    }
    for (let i = 0; i < 4; i++) {
      const x = 60 + (i % 2) * 96, y = 28 + Math.floor(i / 2) * 64;
      ctx.fillStyle = '#2e3550';
      ctx.fillRect(x, y, 86, 56);
      ctx.fillStyle = i === 0 ? accent : '#8b93b5';
      ctx.fillRect(x + 8, y + 10, 40 + ((i * 17 + v.seed * 5) % 30), 7);
      ctx.fillStyle = '#6b7396';
      ctx.fillRect(x + 8, y + 24, 60, 5);
      ctx.fillRect(x + 8, y + 34, 48, 5);
    }
    const bx = 60 + ((t * 40) % 180);
    ctx.fillStyle = P.paper;
    ctx.fillRect(bx, H - 14, 6, 6);
  },
  chart(v, t) {
    const { ctx } = v;
    ctx.fillStyle = P.screen_bg;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#384062';
    ctx.lineWidth = 1;
    for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(12, i * 30); ctx.lineTo(W - 10, i * 30); ctx.stroke(); }
    const n = 24;
    ctx.strokeStyle = v.seed % 2 ? P.screen_green : P.screen_cyan;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const x = 14 + i * ((W - 28) / (n - 1));
      const y = H - 24 - (i / n) * 70 - Math.sin(i * 0.9 + t * 1.5 + v.seed) * 12;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const h = 14 + ((i * 29 + v.seed * 11 + Math.floor(t)) % 40);
      ctx.fillStyle = i % 2 ? P.screen_amber : P.screen_pink;
      ctx.fillRect(18 + i * 16, H - 8 - h * 0.5, 10, h * 0.5);
    }
  },
  game(v, t) {
    const { ctx } = v;
    ctx.fillStyle = '#1b1830';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = CODE_COLORS[i % CODE_COLORS.length];
      const x = ((i * 43 + t * 60) % (W + 20)) - 10;
      ctx.fillRect(x, 20 + (i % 4) * 14, 10, 8);
    }
    ctx.fillStyle = P.screen_amber;
    const px = W / 2 + Math.sin(t * 2) * 60;
    ctx.fillRect(px - 8, H - 30, 16, 10);
    ctx.fillStyle = P.paper;
    ctx.fillRect(px - 1, H - 40 - ((t * 120) % 90), 3, 8);
  },
  gray(v) {
    const { ctx } = v;
    ctx.fillStyle = '#2a2b31';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#4a4c55';
    for (let i = 0; i < 8; i++) ctx.fillRect(28, 16 + i * 16, 40 + ((i * 37) % 120), 6);
  },
  red(v, t) {
    const { ctx } = v;
    const on = Math.floor(t * 4) % 2 === 0;
    ctx.fillStyle = on ? '#4a1318' : '#2a0d12';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = P.alarm_red;
    ctx.fillRect(0, 0, W, 22);
    ctx.fillStyle = P.paper;
    ctx.font = '700 14px monospace';
    ctx.fillText('INCIDENT', 10, 16);
    ctx.fillStyle = on ? P.alarm_red : '#8a2a30';
    ctx.beginPath();
    ctx.moveTo(W / 2, 44); ctx.lineTo(W / 2 + 40, 116); ctx.lineTo(W / 2 - 40, 116);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#2a0d12';
    ctx.fillRect(W / 2 - 4, 66, 8, 28);
    ctx.fillRect(W / 2 - 4, 100, 8, 8);
  },
  // A staffer playing a game instead of working (factory-screen.js). A screen started with
  // startFactory plays a session from its start; any other loops the build.
  factory(v, t) {
    const e = t - (v.t0 ?? 0), opts = { stall: !!v.stall, loop: v.t0 == null, low: !!v.low };
    drawFactory(v.ctx, W, H, v.seed, e, opts);
    v.key = factoryKey(v.seed, e, opts);
  },
  off(v) {
    v.ctx.fillStyle = P.screen_off;
    v.ctx.fillRect(0, 0, W, H);
  },
};

// Office-wide screen takeovers (a staged decision's 'screens' prop): every monitor shows one of
// these instead of its own content for as long as the decision is open.
const SWAP_HZ = 1;           // skull and alarm swaps a second, when ransomware lands during an outage
const OVERLAY = {
  red: DRAW.red,
  // Ransomware: a grinning skull that bobs, and a wallet address that blinks.
  skull(v, t) {
    const { ctx } = v;
    ctx.fillStyle = '#12090c';
    ctx.fillRect(0, 0, W, H);
    const bob = Math.sin(t * 5 + v.seed) * 4;
    const cx = W / 2, cy = 62 + bob;
    // Screens are drawn brighter than their canvas (brightness); a mid grey lands as bone white.
    ctx.fillStyle = '#8a857c';
    ctx.beginPath(); ctx.arc(cx, cy, 30, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(cx - 18, cy + 18, 36, 18);
    ctx.fillStyle = '#12090c';
    for (const dx of [-12, 12]) { ctx.beginPath(); ctx.arc(cx + dx, cy - 2, 8, 0, Math.PI * 2); ctx.fill(); }
    ctx.beginPath(); ctx.moveTo(cx, cy + 8); ctx.lineTo(cx - 4, cy + 15); ctx.lineTo(cx + 4, cy + 15); ctx.fill();
    for (let i = -1; i <= 1; i++) ctx.fillRect(cx + i * 10 - 1, cy + 22, 2, 14);
    const on = Math.floor(t * 3) % 2 === 0;
    ctx.fillStyle = on ? P.alarm_red : '#8a2a30';
    ctx.font = '700 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('PAY 12 BTC TO', cx, 124);
    ctx.fillText('0xDEADBEEF...', cx, 142);
    ctx.textAlign = 'left';
  },
};

// NOC screens (shop item `noc`): dashboards while humans watch, scrolling agent logs while agents do, red
// during an alert. A misread (the agents called an alert routine) flashes an all-clear before the red.
const NOC_KINDS = ['uptime', 'map', 'graph', 'list', 'graph', 'uptime'];
export const MISREAD_GREEN = 1.4;   // seconds of false all-clear before the red lands
const MISREAD_S = 3.2;       // seconds the misread beat lasts
const AGENT_LINES = ['triage: routine', 'ack: looks fine', 'auto-close #', 'retry ok', 'noise, muting', 'false positive', 'self-healed', 'ok ok ok'];

function nocHeader(ctx, text, color) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, 20);
  ctx.fillStyle = P.screen_bg;
  ctx.font = '700 13px monospace';
  ctx.fillText(text, 8, 15);
}

const NOC_DRAW = {
  uptime(v, t) {
    const { ctx } = v;
    ctx.fillStyle = P.screen_bg; ctx.fillRect(0, 0, W, H);
    nocHeader(ctx, 'UPTIME', P.screen_green);
    for (let i = 0; i < 12; i++) {
      const x = 12 + (i % 4) * 60, y = 30 + Math.floor(i / 4) * 42;
      ctx.fillStyle = (i * 7 + v.seed + Math.floor(t / 3)) % 17 === 0 ? P.screen_amber : P.screen_green;
      ctx.fillRect(x, y, 48, 32);
    }
  },
  map(v, t) {
    const { ctx } = v;
    ctx.fillStyle = P.screen_bg; ctx.fillRect(0, 0, W, H);
    nocHeader(ctx, 'REGIONS', P.screen_cyan);
    ctx.fillStyle = '#2e3552';
    for (const [x, y, w, h] of [[20, 40, 70, 40], [30, 86, 40, 50], [110, 36, 60, 34], [120, 76, 30, 50], [180, 44, 60, 60]]) ctx.fillRect(x, y, w, h);
    for (let i = 0; i < 6; i++) {
      const a = t * 2 + i;
      ctx.fillStyle = P.screen_green;
      ctx.beginPath(); ctx.arc(40 + i * 36, 60 + (i % 3) * 22, 5 + Math.sin(a) * 2, 0, Math.PI * 2); ctx.fill();
    }
  },
  graph(v, t) {
    const { ctx } = v;
    ctx.fillStyle = P.screen_bg; ctx.fillRect(0, 0, W, H);
    nocHeader(ctx, 'LATENCY', P.screen_blue);
    ctx.strokeStyle = P.screen_green; ctx.lineWidth = 4;
    ctx.beginPath();
    for (let i = 0; i < 30; i++) {
      const x = 8 + i * 8.3, y = 110 - Math.sin(i * 0.7 + t * 2 + v.seed) * 10 - Math.sin(i * 0.23 + t) * 12;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  },
  list(v, t) {
    const { ctx } = v;
    ctx.fillStyle = P.screen_bg; ctx.fillRect(0, 0, W, H);
    nocHeader(ctx, 'SERVICES', P.screen_green);
    for (let i = 0; i < 7; i++) {
      const y = 30 + i * 18;
      ctx.fillStyle = '#6b7396'; ctx.fillRect(10, y, 90 + ((i * 31 + v.seed * 7) % 70), 8);
      ctx.fillStyle = P.screen_green; ctx.fillRect(W - 40, y - 2, 28, 12);
    }
    ctx.fillStyle = P.paper; ctx.fillRect(W - 44, 28 + (Math.floor(t * 2) % 7) * 18, 4, 12);
  },
  logs(v, t) {
    const { ctx } = v;
    ctx.fillStyle = '#16192a'; ctx.fillRect(0, 0, W, H);
    nocHeader(ctx, 'AGENTS', P.screen_pink);
    ctx.font = '700 12px monospace';
    const off = (t * 22 + v.seed * 13) % 16;
    for (let i = 0; i < 9; i++) {
      const y = 36 + i * 16 - off;
      if (y < 24) continue;
      const k = (i + Math.floor((t * 22 + v.seed * 13) / 16)) % AGENT_LINES.length;
      ctx.fillStyle = P.screen_cyan; ctx.fillRect(8, y - 9, 10, 10);
      ctx.fillStyle = '#b9c0dc'; ctx.fillText(AGENT_LINES[(k + v.seed) % AGENT_LINES.length], 24, y);
      ctx.fillStyle = P.screen_green; ctx.fillText('OK', W - 30, y);
    }
  },
  allclear(v, t) {
    const { ctx } = v;
    ctx.fillStyle = '#10311d'; ctx.fillRect(0, 0, W, H);
    nocHeader(ctx, 'ALL CLEAR', P.screen_green);
    ctx.strokeStyle = P.screen_green; ctx.lineWidth = 14; ctx.lineCap = 'round';
    const bob = Math.sin(t * 6) * 3;
    ctx.beginPath(); ctx.moveTo(W / 2 - 40, 92 + bob); ctx.lineTo(W / 2 - 10, 120 + bob); ctx.lineTo(W / 2 + 44, 50 + bob); ctx.stroke();
    ctx.lineCap = 'butt';
  },
};

function drawNocSign(v, days, alert, t) {
  const { ctx } = v;
  ctx.fillStyle = '#f3ecdc'; ctx.fillRect(0, 0, 256, 80);
  ctx.fillStyle = '#2b2f40';
  ctx.font = '700 15px sans-serif';
  ctx.fillText('DAYS SINCE LAST', 12, 26);
  ctx.fillText('INCIDENT', 12, 48);
  const n = alert ? 0 : days;
  ctx.fillStyle = alert ? (Math.floor(t * 3) % 2 ? '#c42a2a' : '#7a1c1c') : '#2f7a45';
  ctx.font = '800 44px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(String(Math.min(n, 9999)), 246, 58);
  ctx.textAlign = 'left';
}

export const SCREEN_VARIANTS = ['code', 'code', 'code', 'ui', 'chart', 'code', 'ui', 'chart'];

// low() -> Low quality: the game screen redraws only when its build moves on, not with every belt tick.
export function createScreens({ low = () => false } = {}) {
  const pool = new Map();
  // The takeover on every monitor ('red' | 'skull' | null): a screen made while one is up shows it
  // too (a decision card holds the office still, so no later redraw would come).
  let overlay = null;
  const mats = new Set();
  let brightness = 1.7;

  function variant(key) {
    let v = pool.get(key);
    if (v) return v;
    const [kind, seedStr] = key.split(':');
    const seed = Number(seedStr ?? 0);
    v = { kind, seed, ...(kind === 'agents' ? makeCanvas(W * AGENT_TILES[0], H * AGENT_TILES[1]) : makeCanvas()), lines: kind === 'code' ? codeLines(seed + 1, 40) : null };
    const static_ = kind === 'gray' || kind === 'off';
    v.static = static_;
    const mat = new THREE.MeshBasicMaterial({ map: v.tex, color: new THREE.Color().setScalar(kind === 'gray' || kind === 'off' ? 1 : brightness) });
    mat.name = `screen_${key}`;
    mat.userData.bright = !(kind === 'gray' || kind === 'off');
    mats.add(mat);
    v.mat = mat;
    if (overlay) takeover(v, 0); else DRAW[kind](v, 0);
    v.tex.needsUpdate = true;
    pool.set(key, v);
    return v;
  }

  // Material for a screen: kind is code | ui | chart | game | factory | gray | red | off; seed picks a variant.
  function material(kind, seed = 0) {
    // Red has variants too, so an outage under the ransomware skull can flicker out of step.
    const s = kind === 'gray' || kind === 'off' ? 0 : seed % 4;
    return variant(`${kind}:${s}`).mat;
  }

  // Starts a game session on the factory screen for `seed` (the one material('factory', seed)
  // gives): the build opens small and grows from now; stall plays a player who builds nothing.
  function startFactory(seed, { stall = false } = {}) {
    const v = variant(`factory:${seed % 4}`);
    v.t0 = t; v.stall = stall; v.low = low();
    if (!overlay) { DRAW.factory(v, t); v.tex.needsUpdate = true; }
    return v.mat;
  }

  // The face of an agent that does function `fn`'s work.
  const agentMaterial = (fn) => variant(`agent:${FNS.indexOf(fn)}`).mat;
  // All six faces, as tiles.
  const agentsMaterial = () => variant('agents:0').mat;
  // Those faces show the red alarm instead, as the desks do in an outage.
  function setAgentsRed(on) {
    const v = variant('agents:0');
    if (!!v.red === on) return;
    v.red = v.mat.userData.red = on;
    if (overlay) return;
    DRAW.agents(v, t);
    v.tex.needsUpdate = true;
  }

  // Desk screens cycle through a fixed variant list by desk index.
  function deskMaterial(i) {
    return material(SCREEN_VARIANTS[i % SCREEN_VARIANTS.length], i);
  }

  // Agent monitoring wall: one bar per function by automation level, red flash while alarmed.
  const wall = { ...makeCanvas(512, 288), levels: Object.fromEntries(FNS.map((f) => [f, 0])), alarm: 0 };
  const wallMat = new THREE.MeshBasicMaterial({ map: wall.tex, color: new THREE.Color().setScalar(brightness) });
  wallMat.userData.bright = true;
  mats.add(wallMat);
  function drawWall(t) {
    const { ctx } = wall;
    const alarm = wall.alarm > 0 && Math.floor(t * 4) % 2 === 0;
    ctx.fillStyle = alarm ? '#3c1016' : P.screen_bg;
    ctx.fillRect(0, 0, 512, 288);
    ctx.fillStyle = alarm ? P.alarm_red : '#2e3552';
    ctx.fillRect(0, 0, 512, 34);
    ctx.fillStyle = P.paper;
    ctx.font = '700 20px monospace';
    ctx.fillText(alarm ? 'ROGUE AGENT' : 'AGENTS', 14, 25);
    const active = FNS.reduce((a, f) => a + wall.levels[f], 0);
    ctx.fillStyle = alarm ? P.alarm_red : P.screen_green;
    ctx.fillText(`${Math.round(active * 100 / FNS.length)}%`, 430, 25);
    FNS.forEach((f, i) => {
      const y = 52 + i * 38;
      ctx.fillStyle = '#8b93b5';
      ctx.font = '700 16px monospace';
      ctx.fillText(FN_LABEL[f], 14, y + 16);
      ctx.fillStyle = '#262c44';
      ctx.fillRect(70, y, 420, 22);
      const lvl = wall.levels[f];
      const wob = lvl > 0 ? Math.sin(t * 5 + i) * 0.02 : 0;
      const w = Math.max(0, Math.min(1, lvl + wob)) * 420;
      ctx.fillStyle = alarm && i === Math.floor(t * 3) % FNS.length ? P.alarm_red : lvl > 0.7 ? P.screen_amber : P.screen_cyan;
      ctx.fillRect(70, y, w, 22);
      for (let k = 0; k < 5; k++) {
        const px = 70 + ((t * 90 * (0.5 + lvl) + k * 84 + i * 30) % 420);
        if (px < 70 + w) { ctx.fillStyle = P.paper; ctx.fillRect(px, y + 8, 6, 6); }
      }
    });
    wall.tex.needsUpdate = true;
  }
  drawWall(0);

  function setAutomation(automation) {
    for (const f of FNS) wall.levels[f] = automation?.[f]?.level ?? 0;
  }
  function alarm(seconds) { wall.alarm = Math.max(wall.alarm, seconds); }

  // Windows show a picture of the world outside (setWindowView), tinted by the era. Before there is
  // one, they show a plain sky.
  const sky = makeCanvas(4, 64);
  sky.tex.colorSpace = THREE.SRGBColorSpace;
  { const g = sky.ctx.createLinearGradient(0, 0, 0, 64); g.addColorStop(0, P.window_day); g.addColorStop(1, P.sky_day_bottom); sky.ctx.fillStyle = g; sky.ctx.fillRect(0, 0, 4, 64); }
  const winMat = new THREE.MeshBasicMaterial({ map: sky.tex });
  const WHITE = new THREE.Color(1, 1, 1), NIGHT_SKY = new THREE.Color(P.window_night);
  function setWindowView(texture) {
    const map = texture ?? sky.tex;
    if (winMat.map === map) return;
    winMat.map = map;
    lightWindows(lastDaylight);
  }
  function lightWindows(d) {
    if (winMat.map === sky.tex) winMat.color.copy(NIGHT_SKY).lerp(WHITE, d);
    else winMat.color.copy(WHITE).lerp(eraTint, 0.1 + 0.1 * d).multiplyScalar(THREE.MathUtils.lerp(1.35, 0.95, d));
    winMat.color.multiplyScalar(1 + swell * 0.9 * Math.sin(Math.min(1, (1 - swell) * 3) * Math.PI / 2 + 0.3));
  }

  // Era tint on the view, with a brief swell of window light when an era arrives.
  const ERA_TINT = { classic: '#f3c9a0', chatgbt: '#9fe0d0', agents: '#b8a8f0', consolidation: '#a9b0bb', plateau: '#f2b98a' };
  const eraTint = new THREE.Color(ERA_TINT.classic);
  const eraFrom = new THREE.Color(), eraTo = new THREE.Color(ERA_TINT.classic);
  let eraT = 1, swell = 0, lastDaylight = 1;
  function setEra(id, flourish = false) {
    eraFrom.copy(eraTint);
    eraTo.set(ERA_TINT[id] ?? ERA_TINT.classic);
    eraT = flourish ? 0 : 1;
    if (!flourish) eraTint.copy(eraTo);
    swell = flourish ? 1 : 0;
    wallMat.userData.eraGlow = id === 'agents' ? 1.35 : id === 'plateau' ? 0.75 : 1;
    wallMat.color.setScalar(brightness * wallMat.userData.eraGlow);
  }
  lightWindows(1);

  // The takeover drawn on one screen. Under the skull, an outage's red screens swap between the skull
  // and their INCIDENT alarm about once a second, each variant out of step with the others.
  function takeover(v, t) {
    if (v.kind === 'agents') { onTiles(v, (f) => OVERLAY[overlay](f, t)); return; }
    if (overlay === 'skull' && v.kind === 'red' && Math.floor(t * SWAP_HZ + v.seed * 0.5) % 2) DRAW.red(v, t);
    else OVERLAY[overlay](v, t);
  }
  // kind: 'red' | 'skull' | null. Every pooled screen redraws at once, including static ones.
  function setOverlay(kind) {
    const k = OVERLAY[kind] ? kind : null;
    if (k === overlay) return;
    overlay = k;
    for (const v of pool.values()) {
      if (overlay) takeover(v, t); else DRAW[v.kind](v, t);
      v.tex.needsUpdate = true;
    }
  }

  let acc = 0;
  let t = 0;

  // NOC: shared variants per slot kind, a sign canvas, and the look set from state (setNoc).
  const noc = { mode: 'humans', alert: false, days: 0, misread: 0, low: false, used: false };
  const nocPool = new Map();
  const nocSign = { ...makeCanvas(256, 80) };
  const nocSignMat = new THREE.MeshBasicMaterial({ map: nocSign.tex, color: new THREE.Color().setScalar(1.15) });
  let nocSignKey = '';
  function nocKind(v) {
    const m = noc.misread > 0 ? MISREAD_S - noc.misread : null;
    if (m !== null && m < MISREAD_GREEN) return 'allclear';
    if (noc.alert || m !== null) return 'red';
    if (v.off) return 'off';
    return noc.mode === 'agents' && v.slot !== 0 ? 'logs' : NOC_KINDS[v.slot % NOC_KINDS.length];
  }
  function drawNoc(v, t) {
    const k = nocKind(v);
    if (k === 'red') DRAW.red(v, t); else if (k === 'off') DRAW.off(v); else NOC_DRAW[k](v, t);
    v.tex.needsUpdate = true;
  }
  function drawSign(t) {
    const key = `${noc.alert ? `a${Math.floor(t * 3) % 2}` : noc.days}`;
    if (key === nocSignKey) return;
    nocSignKey = key;
    drawNocSign(nocSign, noc.days, noc.alert, t);
    nocSign.tex.needsUpdate = true;
  }
  // Material for a NOC screen by its mesh name: noc_wallN_screen, noc_deskN_screen or noc_sign_screen.
  // At Low, only every other wall screen past the first is lit.
  function nocMaterial(name) {
    noc.used = true;
    if (name.startsWith('noc_sign')) { drawSign(t); return nocSignMat; }
    const m = /^noc_(wall|desk)(\d+)/.exec(name);
    const slot = m ? Number(m[2]) + (m[1] === 'desk' ? 3 : 0) : 0;
    const key = `${slot % 6}:${noc.low && m?.[1] === 'wall' && slot > 0 && slot % 2 ? 'off' : 'on'}`;
    let v = nocPool.get(key);
    if (!v) {
      v = { ...makeCanvas(), seed: slot, slot: slot % 6, off: key.endsWith('off') };
      v.mat = new THREE.MeshBasicMaterial({ map: v.tex, color: new THREE.Color().setScalar(brightness) });
      v.mat.userData.bright = true;
      mats.add(v.mat);
      drawNoc(v, t);
      nocPool.set(key, v);
    }
    return v.mat;
  }
  function setNoc({ mode, alert, days }, low = false) {
    const changed = mode !== noc.mode || alert !== noc.alert;
    noc.mode = mode; noc.alert = alert; noc.days = days; noc.low = low;
    if (changed && noc.used) for (const v of nocPool.values()) drawNoc(v, t);
    if (noc.used) drawSign(t);
  }
  function nocMisread() { noc.misread = MISREAD_S; }
  function update(dt, env) {
    t += dt;
    if (eraT < 1 || swell > 0) {
      eraT = Math.min(1, eraT + dt / 2.5);
      eraTint.copy(eraFrom).lerp(eraTo, eraT);
      swell = Math.max(0, swell - dt / 3);
    }
    wall.alarm = Math.max(0, wall.alarm - dt);
    noc.misread = Math.max(0, noc.misread - dt);
    acc += dt;
    if (env) lastDaylight = env.daylight;
    lightWindows(lastDaylight);
    if (acc < RATE) return;
    acc = 0;
    for (const v of pool.values()) {
      if (overlay) takeover(v, t);
      else if (v.static || (v.kind.startsWith('agent') && low())) continue;
      else if (v.kind === 'factory' && (v.low = low()) && v.key === factoryKey(v.seed, t - (v.t0 ?? 0), { stall: !!v.stall, loop: v.t0 == null, low: true })) continue;
      else DRAW[v.kind](v, t);
      v.tex.needsUpdate = true;
    }
    drawWall(t);
    if (noc.used) { for (const v of nocPool.values()) drawNoc(v, t); drawSign(t); }
  }

  function setBrightness(b) {
    brightness = b;
    for (const m of mats) if (m.userData.bright) m.color.setScalar(b * (m.userData.eraGlow ?? 1));
  }

  return { material, agentMaterial, agentsMaterial, setAgentsRed, agentTiles: AGENT_TILES, startFactory, deskMaterial, wallMaterial: () => wallMat, windowMaterial: () => winMat, setWindowView,setAutomation, alarm, update, setBrightness, setEra, setOverlay, nocMaterial, setNoc, nocMisread, get nocAllClear() { return noc.misread > 0 && MISREAD_S - noc.misread < MISREAD_GREEN; }, get overlay() { return overlay; } };
}
