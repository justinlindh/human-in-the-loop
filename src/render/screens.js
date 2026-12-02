import * as THREE from 'three';
import { PALETTE as P } from './palette.js';
import { drawFactory, factoryKey } from './factory-screen.js';
import { COL } from './surroundings.js';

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

const DRAW = {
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
    v = { kind, seed, ...makeCanvas(), lines: kind === 'code' ? codeLines(seed + 1, 40) : null };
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

  // Windows: the view outside at this stage, blended by daylight. The garage looks onto the suburban
  // street (houses in the street's own colours, a fence and lawn, a tree and a streetlight); the
  // Office Floor and HQ look onto the city skyline, with HQ's campus treetops in front. Lit windows
  // appear at night. Low leaves out the tree, the streetlight and the treetops, as the street does.
  const win = makeCanvas(128, 128);
  win.tex.colorSpace = THREE.SRGBColorSpace;
  const winMat = new THREE.MeshBasicMaterial({ map: win.tex, color: new THREE.Color(1, 1, 1) });
  const sky = (d) => [new THREE.Color(P.window_night).lerp(new THREE.Color(P.window_day), d), new THREE.Color(P.sky_night_bottom).lerp(new THREE.Color('#f6e7cf'), d)];
  const skyline = (() => {
    const r = mulberry(99);
    const b = [];
    let x = -4;
    while (x < 132) { const w = 10 + r() * 18; b.push({ x, w, h: 30 + r() * 60, lit: Array.from({ length: 24 }, () => r() < 0.35) }); x += w + 2; }
    return b;
  })();
  // The street seen from the garage: [x, width, wall top, ridge top] on the 128 px canvas, the far
  // house first (hazed toward the sky), each with which of its two windows are lit at night.
  const SUBURB = [[34, 34, 64, 46, true], [-10, 52, 60, 34], [48, 42, 66, 42], [90, 50, 58, 32]].map(([x, w, wall, ridge, far], i) => ({ x, w, wall, ridge, far: !!far, house: COL.house[i % 3], roof: COL.roof[(i + 1) % 3], lit: [i % 2 === 0, i !== 2] }));
  const GROUND = 112;
  const hex = (c) => `#${c.getHexString(THREE.SRGBColorSpace)}`;
  const NIGHT = new THREE.Color('#1a2040');
  // A street colour at daylight d: toward the night blue by `k` in the dark, deep enough that lit
  // windows and the streetlight are the bright points at night.
  const shade = (c, d, k = 0.93) => hex(new THREE.Color(c).lerp(NIGHT, (1 - d) * k));
  let winKey = '', view = 'suburb', street = null;
  function blob(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  // The era's data centre lot behind the houses, standing in for the far house: the plot's
  // "coming soon" board, the steel frame under a crane, the finished shed, or the overgrown one.
  function drawDatacentre(ctx, d, bottom, full) {
    const haze = (c, k = 0.15) => hex(new THREE.Color(shade(c, d)).lerp(bottom, k));
    const rect = (c, x, y, w, h) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
    const light = (c, x, y, w, h) => {
      if (d < 0.6 && full) {
        const glow = ctx.createRadialGradient(x + w / 2, y + h / 2, 0, x + w / 2, y + h / 2, 6 + w / 2);
        glow.addColorStop(0, `${c}aa`);
        glow.addColorStop(1, `${c}00`);
        rect(glow, x - 6, y - 6, w + 12, h + 12);
      }
      rect(d < 0.6 ? c : haze(c, 0.2), x, y, w, h);
    };
    if (street === 'era_datacentre_plot') {
      rect(haze(P.wood_honey), 30, 92, 52, 20);
      rect(haze(P.wall_cream), 64, 80, 16, 12);
      rect(haze(P.metal_dark), 40, 30, 2, 82);
      rect(haze(P.metal_dark), 62, 30, 2, 82);
      rect(haze(P.paper_sheet, 0.2), 36, 20, 32, 14);
      rect(haze(P.ink, 0.2), 40, 23, 24, 2);
      rect(haze(P.fabric_teal, 0.2), 43, 28, 18, 2);
      rect(haze(P.fabric_teal, 0.2), 35, 34, 34, 3);
      return;
    }
    if (street === 'era_datacentre_build') {
      rect(haze(P.wall_cream), 31, 48, 15, 64);
      for (const x of [30, 47, 64, 80]) rect(haze(P.fabric_terracotta), x, 46, 2, 66);
      for (const y of [46, 78]) rect(haze(P.fabric_terracotta), 30, y, 52, 2);
      // The crane's mast stands in the gap between the near houses, its jib reaching right.
      rect(haze(P.fabric_mustard), 43, 19, 4, 93);
      for (let y = 24; y < 108; y += 8) rect(haze(P.ink, 0.4), 43, y, 4, 1);
      rect(haze(P.fabric_mustard), 34, 17, 68, 3);
      rect(haze(P.slab_edge), 30, 15, 8, 6);
      rect(haze(P.wall_cream), 47, 20, 5, 4);
      rect(haze(P.ink, 0.4), 92, 20, 1, 24);
      rect(haze(P.fabric_terracotta), 86, 44, 13, 3);
      light(P.led_red, 99, 14, 3, 3);
      light(P.led_red, 43, 15, 4, 3);
      return;
    }
    const overgrown = street === 'era_datacentre_overgrown';
    rect(haze(overgrown ? P.wall_sage : P.wall_cream), 30, 30, 52, 82);
    rect(haze(P.metal_dark), 29, 28, 54, 3);
    for (let x = 42; x < 80; x += 5) rect(haze(overgrown ? P.leaf_dark : P.metal_soft), x, 34, 2, 78);
    if (overgrown) {
      for (const [x, y, r] of [[34, 52, 7], [36, 42, 5], [76, 48, 6], [73, 58, 5]]) { ctx.fillStyle = haze(P.leaf, 0.25); blob(ctx, x, y, r); }
      for (const x of [38, 70]) { rect(haze(P.wood_honey), x - 5, 24, 10, 4); ctx.fillStyle = haze(P.leaf, 0.25); blob(ctx, x, 22, 5); }
      return;
    }
    for (const x of [33, 48, 63]) rect(haze(P.metal_soft), x, 22, 12, 6);
    rect(haze(P.fabric_teal), 32, 38, 9, 4);
    light(P.led_green, 44, 33, 34, 2);
  }
  function drawSuburb(ctx, d, bottom, full) {
    if (street) drawDatacentre(ctx, d, bottom, full);
    for (const h of SUBURB) {
      if (h.far && street) continue;
      const haze = (c) => h.far ? hex(new THREE.Color(shade(c, d)).lerp(bottom, 0.45)) : shade(c, d);
      ctx.fillStyle = haze(h.house);
      ctx.fillRect(h.x, h.wall, h.w, GROUND - h.wall);
      // The hip roof from the front: a trapezoid with eaves past the walls.
      ctx.fillStyle = haze(h.roof);
      ctx.beginPath();
      ctx.moveTo(h.x - 3, h.wall + 1); ctx.lineTo(h.x + h.w + 3, h.wall + 1); ctx.lineTo(h.x + h.w * 0.7, h.ridge); ctx.lineTo(h.x + h.w * 0.3, h.ridge);
      ctx.fill();
      if (h.far) continue;
      const wy = h.wall + 9;
      h.lit.forEach((on, i) => {
        ctx.fillStyle = on && d < 0.5 ? P.city_lit : shade('#9fb3c4', d);
        ctx.fillRect(h.x + h.w * (i ? 0.68 : 0.12), wy, 11, 11);
      });
      ctx.fillStyle = shade(P.wood_dark, d);
      ctx.fillRect(h.x + h.w * 0.43, GROUND - 22, 9, 22);
    }
    ctx.fillStyle = shade(COL.grass, d);
    ctx.fillRect(0, GROUND, 128, 128 - GROUND);
    if (full) {
      ctx.fillStyle = shade(P.wood_dark, d);
      ctx.fillRect(84, 84, 5, GROUND - 84);
      for (const [x, y, r, c] of [[86, 70, 17, P.leaf_dark], [72, 80, 12, P.leaf], [101, 79, 12, P.leaf_dark], [87, 53, 12, P.leaf]]) { ctx.fillStyle = shade(c, d, 0.85); blob(ctx, x, y, r); }
      // A streetlight, glowing at night.
      ctx.fillStyle = shade(P.metal_dark, d, 0.4);
      ctx.fillRect(14, 38, 3, 86);
      ctx.fillRect(14, 38, 13, 3);
      if (d < 0.75) {
        const glow = ctx.createRadialGradient(25, 44, 1, 25, 44, 22);
        glow.addColorStop(0, `rgba(255,207,150,${0.85 * (1 - d)})`);
        glow.addColorStop(1, 'rgba(255,207,150,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(3, 22, 44, 44);
      }
      ctx.fillStyle = d < 0.5 ? P.lamp_warm : shade(P.metal_dark, d, 0.4);
      ctx.fillRect(21, 41, 9, 4);
    }
    // The picket fence along the lot, in front of the street.
    ctx.fillStyle = shade(COL.fence, d, 0.82);
    for (let x = 2; x < 128; x += 8) ctx.fillRect(x, 110, 3, 14);
    ctx.fillRect(0, 115, 128, 2);
  }
  function drawSkyline(ctx, d, full) {
    const bld = new THREE.Color('#1a2040').lerp(new THREE.Color('#b9c6cf'), d);
    for (const b of skyline) {
      ctx.fillStyle = hex(bld);
      ctx.fillRect(b.x, 128 - b.h, b.w, b.h);
      if (d < 0.5) {
        ctx.fillStyle = P.city_lit;
        let k = 0;
        for (let yy = 128 - b.h + 6; yy < 124; yy += 9) {
          for (let xx = b.x + 3; xx < b.x + b.w - 4; xx += 6) {
            if (b.lit[k++ % b.lit.length]) ctx.fillRect(xx, yy, 3, 4);
          }
        }
      }
    }
    // HQ's campus trees in front of the skyline.
    if (view === 'campus' && full) for (let x = -4, i = 0; x < 136; x += 15, i++) { ctx.fillStyle = shade(i % 2 ? P.leaf : P.leaf_dark, d, 0.75); blob(ctx, x, 124 - (i % 3) * 3, 11); }
  }
  function drawWindows(daylight) {
    const q = Math.round(daylight * 8), full = !low();
    const key = `${q}|${view}|${street}|${full}`;
    if (key === winKey) return;
    winKey = key;
    const d = q / 8;
    const { ctx } = win;
    const [top, bottom] = sky(d);
    top.lerp(eraTint, 0.22 * d + 0.08);
    bottom.lerp(eraTint, 0.3 * d + 0.1);
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, hex(top));
    g.addColorStop(1, hex(bottom));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    if (view === 'suburb') drawSuburb(ctx, d, bottom, full);
    else drawSkyline(ctx, d, full);
    // Glass sheen
    ctx.fillStyle = `rgba(255,255,255,${0.08 + d * 0.1})`;
    ctx.beginPath();
    ctx.moveTo(20, 0); ctx.lineTo(50, 0); ctx.lineTo(0, 60); ctx.lineTo(0, 30);
    ctx.fill();
    win.tex.needsUpdate = true;
    winMat.color.setScalar(THREE.MathUtils.lerp(1.35, 1.0, d) + swell * 0.9 * Math.sin(Math.min(1, (1 - swell) * 3) * Math.PI / 2 + 0.3));
  }

  // Era tint on the skyline, with a brief swell of window light when an era arrives.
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
    winKey = '';
  }
  // The window view for an office stage: the suburban street from the garage, the city above it.
  function setStage(stage) {
    view = stage === 0 ? 'suburb' : stage === 2 ? 'campus' : 'city';
    drawWindows(lastDaylight);
  }
  // The data centre model on the era's street (a plot, a build or a finished shed), or null.
  function setStreet(model) {
    street = model ?? null;
    drawWindows(lastDaylight);
  }
  drawWindows(1);

  // The takeover drawn on one screen. Under the skull, an outage's red screens swap between the skull
  // and their INCIDENT alarm about once a second, each variant out of step with the others.
  function takeover(v, t) {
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
      winKey = '';
    }
    wall.alarm = Math.max(0, wall.alarm - dt);
    noc.misread = Math.max(0, noc.misread - dt);
    acc += dt;
    if (env) lastDaylight = env.daylight;
    drawWindows(lastDaylight);
    if (acc < RATE) return;
    acc = 0;
    for (const v of pool.values()) {
      if (overlay) takeover(v, t);
      else if (v.static) continue;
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

  return { material, startFactory, deskMaterial, wallMaterial: () => wallMat, windowMaterial: () => winMat, setStage, setStreet, setAutomation, alarm, update, setBrightness, setEra, setOverlay, nocMaterial, setNoc, nocMisread, get nocAllClear() { return noc.misread > 0 && MISREAD_S - noc.misread < MISREAD_GREEN; }, get overlay() { return overlay; } };
}
