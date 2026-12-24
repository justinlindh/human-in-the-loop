import * as THREE from 'three';
import { GROWTH } from './growth-tune.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { PALETTE as P } from './palette.js';
import { readSeconds } from './reading.js';

// Pooled floating labels in the CSS2D layer: rising "+N Stat" bubbles and speech bubbles.
// At most MAX live at once; when full, the oldest is recycled.
const MAX = 40;
const TONE = {
  features: P.tone_features, polish: P.tone_polish, reliability: P.tone_reliability, novelty: P.tone_novelty,
  good: P.tone_good, bad: P.tone_bad, info: P.role_engineer, warn: P.role_marketer,
};

// The look is the interface kit's (docs/design/ui/kit/KIT-RULES.md): flat paper, since a ledge would
// say press; no yellow, which means your turn (a party's banner is the trophy's gold); red only for a
// note that something is wrong. The rim does the work where Low drops the shadow (hitl-flat, on the labels layer).
const WORDS = "'Baloo 2', Fredoka, sans-serif";
let styled = false;
function injectStyle() {
  if (styled) return;
  styled = true;
  const css = document.createElement('style');
  css.textContent = `
  .hitl-lbl { position: absolute; pointer-events: none; white-space: nowrap; will-change: transform, opacity;
    font: 700 15px/1.3 ${WORDS}; color: ${P.say_ink}; }
  .hitl-lbl .in { display: inline-block; transform-origin: 50% 100%; box-sizing: border-box; background: ${P.say_paper};
    border: 1.5px solid ${P.say_rim}; box-shadow: 0 2px 7px rgba(43,42,51,.34); }
  .hitl-flat .hitl-lbl .in { box-shadow: none; border-width: 2px; }
  ${Object.entries(TONE).map(([tone, color]) => `.hitl-tone-${tone} { --tone: ${color}; }`).join('\n  ')}
  .hitl-stat .in, .hitl-flat .hitl-stat .in { padding: 1px 11px 0 7px; border: 2.5px solid var(--tone, ${P.say_rim}); border-radius: 999px;
    background: color-mix(in srgb, var(--tone) 24%, ${P.say_paper}); }
  .hitl-stat .in::before { content: ''; display: inline-block; width: 12px; height: 12px; margin-right: 6px;
    vertical-align: -1px; border-radius: 50%; background: var(--tone); }
  .hitl-stat.hitl-note .in::before, .hitl-banner .in::before, .hitl-growth .in::before { content: none; }
  .hitl-stat.hitl-growth .in { padding: 2px 11px 1px; background: ${P.say_paper}; border: 1.5px solid ${P.say_rim}; }
  .hitl-say .in { max-width: min(230px, 45vw); white-space: normal; padding: 5px 12px 4px; border-radius: 14px;
    font: 600 14px/1.25 ${WORDS}; position: relative; }
  .hitl-say .in::after { content: ''; position: absolute; left: calc(50% + var(--tail, 0px)); bottom: -7px; width: 11px; height: 11px;
    margin-left: -6.5px; background: inherit; border: solid ${P.say_rim}; border-width: 0 1.5px 1.5px 0;
    border-bottom-right-radius: 3px; transform: rotate(45deg); }
  .hitl-leads { position: absolute; inset: 0; z-index: 0; pointer-events: none; }
  .hitl-leads i { position: absolute; width: 3px; margin-left: -1.5px; transform-origin: 50% 0; background: ${P.say_paper}; border-radius: 2px;
    box-shadow: 0 0 0 1px ${P.say_rim}; }
  .hitl-leads i::after { content: ''; position: absolute; left: 50%; bottom: -4px; width: 7px; height: 7px;
    margin-left: -3.5px; border-radius: 50%; background: ${P.say_paper}; box-shadow: 0 0 0 1px ${P.say_rim}; }
  .hitl-stat.hitl-note .in { background: ${P.sign_green}; color: ${P.sign_ink}; border-color: ${P.sign_edge}; }
  .hitl-stat.hitl-banner .in { background: ${P.cheer_gold}; border-color: ${P.cheer_edge}; font: 700 clamp(17px, 5vw, 25px)/1.2 ${WORDS}; padding: 8px 22px 5px; border-width: 3px; border-radius: 14px;
    display: block; max-width: min(86vw, 560px); white-space: normal; text-align: center; }
  .hitl-sign .in, .hitl-flat .hitl-sign .in { --face: ${P.say_paper}; --edge: ${P.say_rim}; display: block; pointer-events: auto; cursor: pointer; white-space: normal; text-align: center;
    max-width: min(86vw, 520px); padding: 8px 20px 7px; border: 3px solid var(--edge); border-radius: 14px; background: var(--face);
    box-shadow: 0 5px 0 var(--edge), 0 9px 12px rgba(43,42,51,.3); }
  .hitl-flat .hitl-sign .in { box-shadow: 0 5px 0 var(--edge); }
  .hitl-lbl.hitl-sign.flat .in { pointer-events: none; box-shadow: none; }
  .hitl-sign .in:hover { filter: brightness(1.04); }
  .hitl-sign .in:active { box-shadow: 0 1px 0 var(--edge); }
  .hitl-lbl.hitl-sign.mood-good .in { --face: ${P.cheer_gold}; --edge: ${P.cheer_edge}; }
  .hitl-lbl.hitl-sign.mood-poor .in { --face: color-mix(in srgb, ${P.fabric_slate} 38%, ${P.say_paper}); --edge: ${P.fabric_slate}; }
  .hitl-sign b { display: block; font: 700 clamp(18px, 5vw, 25px)/1.2 ${WORDS}; }
  .hitl-sign span.why { display: block; font: 600 clamp(14px, 4vw, 17px)/1.25 ${WORDS}; }
  .hitl-sign.update b { font-size: clamp(17px, 4.6vw, 20px); }
  .hitl-sign.update span.why { font-size: clamp(14px, 3.8vw, 15px); }
  .hitl-note .in { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
  .hitl-note .in img { width: 18px; height: 18px; flex: none; }
  .hitl-say.hitl-think .in { font-style: italic; border-radius: 20px; }
  .hitl-say.hitl-think .in::after { transform: none; width: 9px; height: 9px; bottom: -12px; margin-left: -10px;
    box-sizing: border-box; border-width: 1.5px; border-radius: 50%; }
  .hitl-say.hitl-think .in::before { content: ''; position: absolute; left: calc(50% + var(--tail, 0px)); bottom: -20px; width: 6px; height: 6px;
    margin-left: -16px; box-sizing: border-box; border-radius: 50%; background: inherit; border: 1.5px solid ${P.say_rim}; }
  .hitl-say.hitl-note .in { padding: 4px 11px 3px 7px; }
  .hitl-say.hitl-bot .in { background: ${P.bot_paper}; border-radius: 6px; }
  .hitl-say.hitl-note.icon-only .in { padding: 4px; }
  .hitl-say.hitl-note.tone-bad .in, .hitl-say.hitl-note.tone-bad .in::after { background: ${P.say_wrong}; color: ${P.sign_ink}; border-color: ${P.say_wrong_edge}; }
  .hitl-say.hitl-note.tone-bad .in { font-weight: 700; }
  .hitl-say.hitl-note.tone-bad .in img { box-sizing: border-box; width: 20px; height: 20px; padding: 2px; border-radius: 50%; background: ${P.say_paper}; }
  .hitl-say.hitl-note.tone-good .in { color: ${P.say_good}; }
  .hitl-stat.hitl-note .in { padding: 4px 14px 3px 8px; border-width: 2px; border-radius: 10px; }
  .hitl-stat.hitl-note.icon-only .in { padding: 3px; }
  `;
  document.head.appendChild(css);
}

const GAP = 6;
const TAIL_IN = 20;   // how far in from a bubble's side its tail stays
const TAIL = 9;                 // the speech bubble's pointer below its box
const LEAD_MIN = 10;            // lifted further than this (px), a bubble draws its leader line
// Where a wide label may sit around the place it hangs over (px), how long it stays before it may move again,
// and how many px of moving it is worth to clear one thing covered whole, or to leave a gap beside things.
const REACH = 408, STEP = 24, PICK_S = 0.25, COVER_PX = 2000, GAP_PX = 60;
const SPOTS = [];
for (let x = -REACH; x <= REACH; x += STEP) for (let y = -REACH; y <= REACH; y += STEP) if (Math.hypot(x, y) <= REACH) SPOTS.push({ x, y });

export function createLabels(parent) {
  injectStyle();
  const pool = [];
  const live = [];
  // Sizes are measured once per label, so any measured in the stand-in font are measured again.
  Promise.all(['600 14px', '700 15px'].map((f) => document.fonts?.load(`${f} 'Baloo 2'`))).then(() => { for (const l of live) l.w = null; }, () => {});

  function acquire() {
    let l = pool.pop();
    if (!l && live.length >= MAX) {
      l = live.shift();
      l.obj.removeFromParent();
    }
    if (!l) {
      const el = document.createElement('div');
      const inner = document.createElement('span');
      inner.className = 'in';
      el.appendChild(inner);
      const obj = new CSS2DObject(el);
      l = { el, inner, obj, t: 0, life: 1, kind: '', follow: null, jit: new THREE.Vector3(), rise: 0, dx: 0, dy: 0 };
    }
    l.growthOwner = null;
    l.inner.onclick = null;
    l.inner.removeAttribute?.('role');
    l.retiring = l.over = l.wide = l.sign = false;
    l.dx = l.dy = 0;
    l.px = 0; l.hideK = 1; l.pop = 0;
    l.off = null; l.out = false;
    return l;
  }

  function release(l) {
    l.obj.removeFromParent();
    l.follow = null;
    pool.push(l);
  }

  // Rising stat bubble over a world position (or an Object3D to follow). Per person, a same-stat
  // bubble within MERGE_S folds into the live one ("+6 Polish" + "+8 Polish" = "+14 Polish"), and
  // at most PER_PERSON show at once; extras are dropped, not queued.
  const MERGE_S = 1.0;
  const PER_PERSON = 2;
  const NUM = /^([+-]?)(\d+)\s*(.*)$/;
  function stat(text, tone, follow, offsetY = 1.25) {
    const mine = live.filter((o) => o.kind === 'stat' && o.follow === follow && o.t < o.life - 0.5);
    const m = NUM.exec(text);
    const same = m && mine.find((o) => o.tone === tone && o.t < MERGE_S && o.num && o.num.label === m[3] && o.num.sign === m[1]);
    if (same) {
      same.num.n += Number(m[2]);
      same.inner.textContent = `${same.num.sign || '+'}${same.num.n} ${same.num.label}`;
      same.w = null;
      same.t = Math.min(same.t, 0.12);
      return same;
    }
    if (mine.length >= PER_PERSON) return null;
    const l = acquire();
    l.tone = tone;
    l.num = m ? { sign: m[1], n: Number(m[2]), label: m[3] } : null;
    l.kind = 'stat';
    l.el.className = `hitl-lbl hitl-stat hitl-tone-${tone in TONE ? tone : 'info'}`;
    l.inner.textContent = text;
    l.w = null;
    l.t = 0; l.life = 1.7; l.rise = 0.5; l.follow = follow; l.offsetY = offsetY;
    // Spread bubbles that land near each other at the same moment: stack them and nudge sideways.
    anchor(follow, l.jit.set(0, 0, 0));
    const near = live.filter((o) => o.kind === 'stat' && o.t < 0.9 && anchor(o.follow, tmp2).distanceTo(l.jit) < 1.2).length;
    l.offsetY += near * 0.26;
    l.jit.set(((near % 3) - 1) * 0.28, 0, -((near % 3) - 1) * 0.28);
    parent.add(l.obj);
    live.push(l);
    place(l);
    return l;
  }

  // A banner over a group for a few seconds (what a company party is celebrating): it holds long enough
  // to read, and moves only to stay off faces and other labels (layoutWide). off: a flat mesh it must not
  // cover; where the window leaves no room beside that, the banner goes.
  function banner(text, follow, seconds = readSeconds(text) + 4, offsetY = 2.2, { off = null } = {}) {
    const l = acquire();
    l.off = off;
    l.tone = null; l.num = null;
    l.kind = 'stat';
    l.el.className = 'hitl-lbl hitl-stat hitl-banner';
    l.inner.textContent = text;
    l.w = null;
    l.t = 0; l.life = seconds; l.rise = 0.12; l.follow = follow; l.offsetY = offsetY;
    l.wide = true; l.spot = null;
    l.jit.set(0, 0, 0);
    parent.add(l.obj);
    live.push(l);
    place(l);
    return l;
  }

  // A launch's sign: what it scored and why. Raised when it can be pressed (onPress), flat otherwise.
  // It keeps to the window, off faces, panels and other labels, like a banner (layoutWide).
  function sign({ title, reason, mood, kind, follow, seconds, offsetY, onPress }) {
    const l = acquire();
    l.tone = null; l.num = null;
    l.kind = 'stat'; l.sign = l.wide = true; l.spot = null;
    l.el.className = `hitl-lbl hitl-sign mood-${mood}${kind === 'update' ? ' update' : ''}${onPress ? '' : ' flat'}`;
    const [top, why] = ['b', 'span'].map((tag) => document.createElement(tag));
    top.textContent = title; why.textContent = reason; why.className = 'why';
    l.inner.textContent = '';
    l.inner.append(top, why);
    if (onPress) {
      l.inner.setAttribute?.('role', 'button');
      l.inner.onclick = (e) => { e.stopPropagation?.(); onPress(); };
    }
    l.w = null;
    l.t = 0; l.life = seconds; l.rise = 0.12; l.follow = follow; l.offsetY = offsetY;
    l.jit.set(0, 0, 0);
    parent.add(l.obj);
    live.push(l);
    place(l);
    return l;
  }

  // Speech bubble for its reading time (or `seconds`); replaces any bubble already on the same person.
  // thought: a thought bubble (italic, a trail of dots for its tail) instead of speech.
  // over: a line about a thing: its tail's tip rests offsetY above the thing's top at any zoom, so the bubble
  // never covers what it points at, and the line is written to fit, so it is never cut short.
  function say(text, follow, seconds = readSeconds(text), offsetY = 1.45, { moment = false, thought = false, bot = false, over = false } = {}) {
    for (const o of live) if (o.kind === 'say' && o.follow === follow) o.t = o.life;
    const l = acquire();
    l.kind = 'say';
    l.moment = moment;
    l.speechText = text;
    l.el.className = `hitl-lbl hitl-say${thought ? ' hitl-think' : ''}${bot ? ' hitl-bot' : ''}`;
    l.over = over;
    l.inner.textContent = !over && text.length > 70 ? `${text.slice(0, 67)}...` : text;
    l.w = null;
    l.t = 0; l.life = seconds; l.rise = 0; l.follow = follow; l.offsetY = offsetY;
    l.hold = null; l.holdT = 0; l.fresh = true; l.fadeT = null; l.fadeTo = null;
    l.jit.set(0, 0, 0);
    parent.add(l.obj);
    live.push(l);
    place(l);
    return l;
  }

  // Status news as a small bubble with an icon: over a person it lays out as speech (it stacks with
  // and counts against speech bubbles); `float` makes it a slow-rising label over a place instead.
  // `iconOnly` drops the text.
  // On a narrow window (a phone) a new note shows alone: it fades the ordinary bubbles already up,
  // so a stack never climbs into the HUD.
  const NARROW_W = 700, NARROW_BUBBLES = 1;
  function note(text, iconSrc, tone, follow, seconds, { float = false, iconOnly = false, offsetY, icon = '' } = {}) {
    if (!float) for (const o of live) if (o.kind === 'say' && o.follow === follow) o.t = o.life;
    if (!float && typeof innerWidth === 'number' && innerWidth < NARROW_W) {
      const others = live.filter((o) => o.kind === 'say' && !o.moment && o.t < o.life - 0.35).sort((a, b) => b.t - a.t);
      for (const o of others.slice(0, Math.max(0, others.length - (NARROW_BUBBLES - 1)))) { o.t = o.life - 0.35; o.retiring = true; }
    }
    const l = acquire();
    l.kind = float ? 'stat' : 'say';
    l.moment = false; l.tone = tone; l.num = null;
    l.speechText = text;
    l.el.className = `hitl-lbl ${float ? 'hitl-stat' : 'hitl-say'} hitl-note tone-${tone ?? 'info'}${icon ? ` icon-${icon}` : ''}${iconOnly ? ' icon-only' : ''}`;
    l.inner.textContent = '';
    if (iconSrc) {
      const img = document.createElement('img');
      img.src = iconSrc; img.alt = '';
      l.inner.appendChild(img);
    }
    if (!iconOnly || !iconSrc) l.inner.appendChild(document.createTextNode(text));
    l.w = null;
    l.t = 0; l.life = seconds; l.rise = float ? 0.25 : 0; l.follow = follow; l.offsetY = offsetY ?? (float ? 3 : 1.45);
    l.hold = null; l.holdT = 0; l.fresh = true; l.fadeT = null; l.fadeTo = null;
    l.wide = float; l.spot = null;
    l.jit.set(0, 0, 0);
    parent.add(l.obj);
    live.push(l);
    place(l);
    return l;
  }

  // Growth shares the stat layout, but cannot recycle an existing bubble to make room.
  function growth(text, icons, follow, seconds) {
    if (live.length >= MAX) return null;
    const l = acquire();
    l.growthOwner = {};
    l.kind = 'stat'; l.num = null; l.tone = 'growth';
    l.el.className = 'hitl-lbl hitl-stat hitl-growth';
    l.inner.textContent = text;
    for (const key of icons) {
      const img = document.createElement('img');
      img.src = `${import.meta.env.BASE_URL}icons/glyphs/${key}.svg`;
      img.alt = key; img.width = img.height = GROWTH.iconPixels;
      img.style.verticalAlign = 'middle'; img.style.marginLeft = `${GROWTH.iconGap}px`;
      l.inner.appendChild(img);
    }
    l.w = null; l.t = 0; l.life = seconds; l.rise = GROWTH.rise;
    l.follow = follow; l.offsetY = GROWTH.labelY; l.jit.set(0, 0, 0);
    parent.add(l.obj); live.push(l); place(l);
    return l;
  }

  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  function anchor(follow, out) {
    if (follow?.isObject3D) follow.getWorldPosition(out);
    else if (follow) out.set(follow.x, 0, follow.z);
    return out;
  }
  const overBox = new THREE.Box3();
  function place(l) {
    anchor(l.follow, tmp);
    // Over the middle of the thing's top as it is drawn now (a prop pops up from nothing), or over the point
    // it names for itself (userData.noteAt, for smoke, which never holds still).
    if (l.over && l.follow?.isObject3D) {
      const at = l.follow.userData.noteAt;
      if (at) l.follow.localToWorld(tmp.copy(at));
      else if (!overBox.setFromObject(l.follow).isEmpty()) overBox.getCenter(tmp).y = overBox.max.y;
    }
    l.obj.position.set(tmp.x + l.jit.x, tmp.y + l.offsetY + l.rise * Math.min(1, l.t / l.life) * 1.2, tmp.z + l.jit.z);
  }

  function update(dt, momentDt = dt) {
    for (let i = live.length - 1; i >= 0; i--) {
      const l = live[i];
      l.t += l.kind === 'say' && l.moment ? momentDt : dt;
      if (l.t >= l.life) { live.splice(i, 1); release(l); continue; }
      place(l);
      // Pop in with squash and stretch (0 to 1.15 to 1 over 0.2 s), fade out at the end.
      const p = Math.min(1, l.t / 0.2);
      const s = p < 0.7 ? (p / 0.7) * 1.15 : 1.15 - ((p - 0.7) / 0.3) * 0.15;
      const sy = s * (p < 0.5 ? 1.1 : 1), sx = s * (p < 0.5 ? 0.92 : 1);
      l.pop = Math.min(1, sx);
      l.inner.style.transform = `translate(${l.dx.toFixed(1)}px, ${l.dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      const fade = l.kind === 'stat' ? 0.5 : 0.35;
      l.el.style.opacity = String(Math.min(1, (l.life - l.t) / fade));
    }
  }

  // Screen-space pass, run after the CSS2D render: speech bubbles draw over stat labels, bubbles
  // that overlap stack upward (the older one keeps its place), and stat labels slide sideways off
  // any bubble. Positions are projected like the CSS2D renderer does and sizes are measured only
  // when a label's text changes, so a frame does no layout reads. Offsets live on the inner span
  // and ease toward their targets, so nothing jumps.

  const hits = (a, b) => a.left < b.right + GAP && a.right > b.left - GAP && a.top < b.bottom + GAP && a.bottom > b.top - GAP;
  const proj = new THREE.Vector3();
  function rectOf(l, camera, w, h) {
    proj.setFromMatrixPosition(l.obj.matrixWorld).project(camera);
    const x = (proj.x * 0.5 + 0.5) * w, y = (-proj.y * 0.5 + 0.5) * h;
    return { left: x - l.w / 2, right: x + l.w / 2, top: y - l.h / 2, bottom: y + l.h / 2 };
  }
  // Faces and emotes a speech bubble must not cover: every other person's head (its projected
  // outline) and any emote above it. People are the 'character' roots beside the speaker; each
  // one's baked head mesh (userData.part 'head') is looked up once and kept.
  const partsOf = new WeakMap(); // root -> { head, sphere, emote }
  const tmpV = new THREE.Vector3(), tmpU = new THREE.Vector3();
  function parts(root) {
    let pr = partsOf.get(root);
    if (!pr) {
      let head = null;
      root.traverse((o) => { if (!head && o.isMesh && o.userData.part === 'head') head = o; });
      if (head?.geometry && !head.geometry.boundingSphere) head.geometry.computeBoundingSphere();
      pr = { head, sphere: head?.geometry?.boundingSphere ?? null };
      partsOf.set(root, pr);
    }
    return pr;
  }
  // A world point and a world radius as a screen rect.
  function screenCircle(center, radius, camera, w, h) {
    tmpU.copy(center).project(camera);
    if (tmpU.z > 1) return null;
    const x = (tmpU.x * 0.5 + 0.5) * w, y = (-tmpU.y * 0.5 + 0.5) * h;
    tmpV.copy(center); tmpV.y += radius; tmpV.project(camera);
    const r = Math.abs((-tmpV.y * 0.5 + 0.5) * h - y);
    return { left: x - r, right: x + r, top: y - r, bottom: y + r };
  }
  // Every person in the scene, re-found a couple of times a second (people sit, visit and move
  // between groups, so the speaker's siblings are not enough).
  // People change (hires, arrivals, a loaded game): a speaker missing from the list, or a change
  // in how many children the groups people live in have, means look again now.
  let people = [], peopleSet = new Set(), homes = [], homeSig = -1, peopleT = Infinity;
  const sigOf = () => { let n = 0; for (const g of homes) n += g.children.length; return n; };
  function findPeople(speakers, dt) {
    peopleT += dt;
    if (people.length && peopleT < 0.5 && sigOf() === homeSig && speakers.every((r) => peopleSet.has(r))) return people;
    peopleT = 0;
    // From the labels' own layer: a speaker who has just left is no longer in the scene to climb from.
    let top = parent;
    while (top?.parent) top = top.parent;
    people = [];
    top?.traverse((o) => { if (o.name === 'character') people.push(o); });
    peopleSet = new Set(people);
    homes = [...new Set(people.map((p) => p.parent).filter(Boolean))];
    homeSig = sigOf();
    return people;
  }
  const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };
  function obstacles(speakers, camera, w, h, dt) {
    const out = [];
    for (const root of findPeople(speakers, dt)) {
      if (!shown(root)) continue;
      const pr = parts(root);
      if (pr.head && pr.sphere) {
        pr.head.getWorldPosition(tmpV);
        const c = pr.head.localToWorld(tmpV.copy(pr.sphere.center));
        const scale = pr.head.getWorldScale(tmpU).x;
        const r = screenCircle(c.clone(), pr.sphere.radius * scale, camera, w, h);
        if (r) out.push({ ...r, root, face: true });
      }
      // The emote sprite is attached to the root only while one shows.
      let e = null;
      for (const c of root.children) if (c.isSprite && c.visible) { e = c; break; }
      if (e) {
        e.getWorldPosition(tmpV);
        const sz = e.getWorldScale(tmpU).y;
        // The sprite hangs from 10% up its height (center.y 0.1), so it covers from just below its
        // position to 90% of its size above.
        const mid = tmpV.clone(); mid.y += sz * (0.5 - e.center.y);
        const r = screenCircle(mid, sz / 2, camera, w, h);
        if (r) out.push({ ...r, root, emote: true });
      }
    }
    return out;
  }
  // How much of the smaller of two rects the other covers (0..1).
  const coverage = (a, b) => {
    const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    if (ix <= 0 || iy <= 0) return 0;
    return (ix * iy) / Math.min((a.right - a.left) * (a.bottom - a.top), (b.right - b.left) * (b.bottom - b.top));
  };
  // A bubble clears a face or an emote once it covers more than this of it, so grazing a head as
  // people walk does not make it hop.
  const CLEAR_OVER = 0.08;
  const SETTLE = 0.5;
  const FADE = 0.09;
  const FAR = 120;         // px: a longer move that would cross the crowd fades instead
  // Where a speech bubble goes when heads are in its way: every SIDE_STEP px aside is tried, up to ASIDE px
  // further than its tail reaches back over the speaker. For each of those it should stand SLOPE px higher, so
  // its line points down at them. Costs, in px of rising: SIDE_COST for a px aside, FLAT_COST for a px short of
  // that slope, MOVE_COST for a px from where it stands, OUT_PX under a panel or off the top of the window.
  // BETTER_PX is what a move must win, looked for every LOOK_S seconds.
  const LOOK_S = 0.1, SIDE_STEP = 10, ASIDE = 120, SLOPE = 0.6, FLAT_COST = 1.5, SIDE_COST = 0.6, MOVE_COST = 0.5, OUT_PX = 2000, BETTER_PX = 24;

  // Leader lines for lifted bubbles, in a layer under every label so they never cross text.
  let leadLayer = null;
  const leads = [];
  function drawLeads(segs, overlay) {
    if (!leadLayer && overlay) {
      leadLayer = document.createElement('div');
      leadLayer.className = 'hitl-leads';
      overlay.prepend(leadLayer);
    }
    if (!leadLayer) return;
    while (leads.length < segs.length) { const i = document.createElement('i'); leadLayer.appendChild(i); leads.push(i); }
    leads.forEach((i, n) => {
      const g = segs[n];
      if (!g) { if (i.style.display !== 'none') i.style.display = 'none'; return; }
      i.style.display = '';
      i.style.left = `${g.x1.toFixed(1)}px`;
      i.style.top = `${g.y1.toFixed(1)}px`;
      i.style.height = `${Math.hypot(g.x2 - g.x1, g.y2 - g.y1).toFixed(1)}px`;
      i.style.transform = `rotate(${Math.atan2(g.x1 - g.x2, g.y2 - g.y1).toFixed(3)}rad)`;
      i.style.opacity = g.o.toFixed(2);
    });
  }

  // UI panels that sit over the scene (the HUD's cards) mark themselves with a data-occludes
  // attribute. Their rectangles, relative to the labels overlay, are re-read a couple of times a
  // second; a speech bubble under one slides clear of it toward its speaker, or hides when its
  // speaker is under the panel or off screen too.
  let occluders = [];
  let occT = Infinity;
  function readOccluders(overlay) {
    const base = overlay?.getBoundingClientRect?.();
    if (!base || typeof document === 'undefined') { occluders = []; return; }
    occluders = [...document.querySelectorAll('[data-occludes]')].map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ left: r.left - base.left, right: r.right - base.left, top: r.top - base.top, bottom: r.bottom - base.top }));
  }
  // Flat meshes in the scene with words to read (a screen shown large): bubbles keep off them as they do
  // off a panel. Returns what ends it.
  const kept = new Set();
  function keepOff(mesh) { kept.add(mesh); return () => kept.delete(mesh); }
  function meshRect(mesh, camera, w, h) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox, out = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) {
      mesh.localToWorld(tmpV.set(x, y, 0)).project(camera);
      const sx = (tmpV.x * 0.5 + 0.5) * w, sy = (-tmpV.y * 0.5 + 0.5) * h;
      out.left = Math.min(out.left, sx); out.right = Math.max(out.right, sx);
      out.top = Math.min(out.top, sy); out.bottom = Math.max(out.bottom, sy);
    }
    return out;
  }
  const inRect = (x, y, r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  // The shift that keeps a box inside the window's sides (none for a box wider than the window).
  const onScreenDx = (box, dx, w) => {
    if (box.right - box.left > w - 2 * GAP) return dx;
    if (box.right + dx > w - GAP) return w - GAP - box.right;
    if (box.left + dx < GAP) return GAP - box.left;
    return dx;
  };
  function clearOfPanels(l, box, anchor, panels, w, h, k) {
    const off = anchor.x < 0 || anchor.y < 0 || anchor.x > w || anchor.y > h;
    // Inside the window's sides first, then off any panel; a bubble that can't be both hides.
    let dx = off ? 0 : onScreenDx(box, 0, w), hidden = false;
    const at = () => ({ left: box.left + dx, right: box.right + dx, top: box.top, bottom: box.bottom });
    for (let pass = 0; pass < 3; pass++) {
      const o = panels.find((r) => hits(at(), r));
      if (!o) break;
      if (off || inRect(anchor.x, anchor.y, o)) { hidden = true; break; }
      dx += anchor.x < (o.left + o.right) / 2 ? o.left - GAP - at().right : o.right + GAP - at().left;
    }
    if (!hidden && !off) {
      const a = at();
      if (panels.some((r) => hits(a, r)) || onScreenDx(a, 0, w) !== 0) hidden = true;
    }
    l.px = (l.px ?? 0) + (dx - (l.px ?? 0)) * k;
    l.hideK = (l.hideK ?? 1) + ((hidden ? 0 : 1) - (l.hideK ?? 1)) * k;
  }

  // A wide label (a party's banner, company news) hangs over a place, so it may sit anywhere near it. It keeps
  // its spot until that covers a face, an emote, a bubble, a panel or another wide label, then takes the
  // nearest clear one; with none in reach, the one that covers least. `others` grows with each label placed.
  // Right after a game loads nobody is in the scene yet: a spot chosen then is chosen again, at once, when
  // the first faces are.
  function layoutWide(wide, others, camera, w, h, dt, k) {
    const faces = others.some((q) => q.face);
    for (const l of wide) {
      if (!l.w) continue;
      const off = l.off && meshRect(l.off, camera, w, h), taken = off ? [...others, off] : others;
      const rest = rectOf(l, camera, w, h);
      const box = (d) => {
        const at = { left: rest.left + d.x, right: rest.right + d.x, top: rest.top + d.y, bottom: rest.bottom + d.y };
        const dx = onScreenDx(at, 0, w);
        return { ...at, left: at.left + dx, right: at.right + dx, dx: d.x + dx, dy: d.y };
      };
      const covered = (at) => taken.reduce((sum, q) => { const c = coverage(at, q); return c > CLEAR_OVER ? sum + c : sum; }, 0);
      const first = !l.spot || (faces && !l.sawFaces);
      l.sawFaces = faces || (!!l.spot && l.sawFaces);
      l.spot ??= { x: 0, y: 0 };
      l.pickT = (l.pickT ?? 0) + dt;
      let at = box(l.spot);
      const above = l.sign && at.top < GAP;   // a sign that stands off the top of the window comes down into it
      if ((first || l.pickT > PICK_S) && (above || covered(at) > 0)) {
        l.pickT = 0;
        let best = Infinity;
        for (const s of SPOTS) {
          const b = box(s);
          if ((s.y || above) && (b.top < GAP || b.bottom > h - GAP)) continue;
          const bare = taken.some((q) => hits(b, q)) ? covered(b) * COVER_PX + GAP_PX : 0;
          const cost = bare + Math.hypot(s.x, s.y) + (first ? 0 : Math.hypot(s.x - l.spot.x, s.y - l.spot.y));
          if (cost < best) { best = cost; at = b; l.next = s; }
        }
        l.spot = l.next;
        if (off && coverage(at, off) > CLEAR_OVER) l.out = true;   // for good, so it doesn't come and go
      }
      l.dx += (at.dx - l.dx) * (first ? 1 : k);
      l.dy += (at.dy - l.dy) * (first ? 1 : k);
      if (l.out) {
        l.hideK = first ? 0 : l.hideK * (1 - k);
        l.el.style.opacity = String(Number(l.el.style.opacity || 1) * l.hideK);
      } else others.push(at);
    }
  }

  // Only growth moves to make room: the speech and ordinary-stat admission and positions stay theirs.
  function layoutGrowth(camera, w, h) {
    const badges = live.filter(l => l.growthOwner);
    if (!badges.length) return;
    for (const l of live) if (!l.w) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
    const occupied = live.filter(l => !l.growthOwner).map(l => {
      const r = rectOf(l, camera, w, h);
      return { left: r.left + l.dx, right: r.right + l.dx, top: r.top + l.dy, bottom: r.bottom + l.dy + (l.kind === 'say' ? TAIL : 0) };
    });
    occupied.push(...obstacles(badges.map(l => l.follow), camera, w, h, 0));
    for (const l of badges) {
      const r = rectOf(l, camera, w, h);
      let dy = l.dy;
      for (let pass = 0; pass < MAX; pass++) {
        const box = { ...r, top: r.top + dy, bottom: r.bottom + dy };
        const hit = occupied.find(p => hits(box, p));
        if (!hit) break;
        dy = Math.min(dy, hit.top - GAP - r.bottom);
      }
      l.dx = 0; l.dy = dy;
      l.inner.style.transform = l.inner.style.transform.replace(/^translate\([^)]*\)/, `translate(0px, ${dy.toFixed(1)}px)`);
      occupied.push({ ...r, top: r.top + dy, bottom: r.bottom + dy });
    }
  }

  function layout(dt, camera, w, h, overlay) {
    occT += dt;
    if (occT > 0.5) { occT = 0; readOccluders(overlay); }
    const segs = [];
    const says = [];
    const stats = [];
    const wide = [];
    for (const l of live) {
      if (l.el.style.display === 'none') continue;
      // A bubble retired to make room fades where it is and no longer takes a place in the stack.
      if (l.kind === 'say') { if (!l.retiring) says.push(l); }
      else if (l.kind === 'stat') (l.wide ? wide : stats).push(l);
    }
    const k = 1 - Math.exp(-dt * 14);
    // A sign can be pressed, so it picks its place first and nothing is drawn over it.
    wide.sort((a, b) => Number(b.sign) - Number(a.sign));
    for (const l of wide) {
      if (!l.w) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
      if (l.sign) l.el.style.zIndex = String(Number(l.el.style.zIndex || 0) + 2000);
    }
    const panels = [...occluders, ...[...kept].filter(shown).map((m) => meshRect(m, camera, w, h))];
    if (!says.length) {
      if (wide.length) layoutWide(wide, [...panels,...obstacles([], camera, w, h, dt)], camera, w, h, dt, k);
      for (const l of stats) {
        if (!l.w) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
        l.dx += (onScreenDx(rectOf(l, camera, w, h), 0, w) - l.dx) * k;
      }
      layoutGrowth(camera, w, h);
      drawLeads(segs, overlay);
      return;
    }
    for (const l of [...says, ...stats]) if (!l.w) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; } // 0 until the element is in the page
    says.sort((a, b) => b.t - a.t);
    const placed = [];
    const faces = obstacles(says.map((l) => l.follow).filter(Boolean), camera, w, h, dt);
    for (const l of says) {
      l.el.style.zIndex = String(Number(l.el.style.zIndex || 0) + 1000);
      const box = rectOf(l, camera, w, h);
      box.bottom += TAIL;
      const anchor = { x: (box.left + box.right) / 2, y: box.bottom + TAIL };
      const off = anchor.x < 0 || anchor.y < 0 || anchor.x > w || anchor.y > h;
      const moved = (x, y) => ({ left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y });
      const blocked = (x, y) => {
        const at = moved(x, y);
        return placed.some((q) => hits(at, q)) || faces.some((q) => (q.face || q.root !== l.follow) && coverage(at, q) > CLEAR_OVER);
      };
      const rest = l.over ? -(l.h / 2 + TAIL) : 0;   // where the bubble sits with nothing in its way
      const side = Math.max(0, (l.w || 0) / 2 - TAIL_IN);   // aside this far, its tail can still stand over the speaker (no width in the studio engine)
      const slope = (x) => Math.max(0, Math.abs(x) - side) * SLOPE;
      // The lowest clear spot at or above `from` with the bubble `x` aside: each pass jumps above the
      // highest thing the bubble still overlaps.
      const liftFrom = (x, from) => {
        let d = from;
        for (let pass = 0; pass < 12; pass++) {
          const at = moved(x, d);
          let top = Infinity;
          for (const q of placed) if (hits(at, q) && q.top < top) top = q.top;
          for (const q of faces) if ((q.face || q.root !== l.follow) && q.top < top && coverage(at, q) > CLEAR_OVER) top = q.top;
          if (top === Infinity) break;
          d = Math.min(d, top - GAP - box.bottom);
        }
        return d;
      };
      const inWindow = (x) => (off ? x : onScreenDx(box, x, w));
      const home = inWindow(0);
      const costOf = (x, y) => {
        const at = moved(x, y);
        return rest - y + Math.abs(x - home) * SIDE_COST + Math.max(0, slope(x) - (rest - y)) * FLAT_COST + (!off && (at.top < 0 || panels.some((r) => hits(at, r))) ? OUT_PX : 0);
      };
      // The nearest clear spot; `from`, the spot it leaves, makes a near one worth more.
      const nearest = (from) => {
        let best = null;
        for (let n = 0; n <= 2 * Math.floor((side + ASIDE) / SIDE_STEP); n++) {
          const x = inWindow((n % 2 ? 1 : -1) * Math.ceil(n / 2) * SIDE_STEP);
          const toll = from ? Math.abs(x - from.x) * MOVE_COST : 0;
          if (best && Math.abs(x - home) * SIDE_COST + toll >= best.sum) continue;
          for (const lift of slope(x) ? [slope(x), 0] : [0]) {
            const y = liftFrom(x, rest - lift), cost = costOf(x, y), sum = cost + toll + (from ? Math.abs(y - from.y) * MOVE_COST : 0);
            if (!best || sum < best.sum) best = { x, y, cost, sum };
          }
        }
        return best;
      };
      // A blocked bubble moves at once. Otherwise it stays, and goes to a better spot only after that has
      // stayed clearly better for SETTLE seconds, so a crowd shifting around it doesn't make it hop.
      if (l.hold) l.hold.x = inWindow(l.hold.x);
      if (!l.hold || blocked(l.hold.x, l.hold.y)) { l.hold = nearest(l.hold); l.holdT = l.lookT = 0; }
      else if ((l.hold.x !== home || l.hold.y !== rest) && (l.lookT += dt) >= LOOK_S) {
        const to = nearest(null), gain = costOf(l.hold.x, l.hold.y) - to.cost;
        l.holdT = gain > (to.x === home && to.y === rest ? 0.5 : BETTER_PX) ? l.holdT + l.lookT : 0;
        l.lookT = 0;
        if (l.holdT > SETTLE) { l.hold = to; l.holdT = 0; }
      }
      const { x: sx, y: dy } = l.hold;
      // A new bubble appears where it will stay; later moves ease there. A long move whose way
      // crosses a face or another bubble fades out, jumps, and fades back in (FADE seconds each way)
      // instead of sweeping across the crowd.
      if (l.fresh) { l.sx = sx; l.dy = dy; l.fresh = false; l.fadeT = null; }
      else if (l.fadeT != null) {
        l.fadeT += dt;
        if (l.fadeT >= FADE && l.fadeTo) { l.sx = sx; l.dy = dy; l.fadeTo = false; }
        if (l.fadeT >= FADE * 2) l.fadeT = null;
      } else {
        const nx = l.sx + (sx - l.sx) * k, ny = l.dy + (dy - l.dy) * k;
        if (Math.hypot(sx - l.sx, dy - l.dy) > FAR && blocked(nx, ny)) { l.fadeT = 0; l.fadeTo = true; } else { l.sx = nx; l.dy = ny; }
      }
      if (l.fadeT != null) {
        const f = l.fadeT < FADE ? 1 - l.fadeT / FADE : (l.fadeT - FADE) / FADE;
        l.el.style.opacity = String(Number(l.el.style.opacity || 1) * Math.max(0, Math.min(1, f)));
      }
      clearOfPanels(l, moved(sx, dy), anchor, panels, w, h, k);
      placed.push(moved(sx + l.px, dy));
      l.dx = l.sx + l.px;
      if (l.hideK < 0.999) l.el.style.opacity = String(Number(l.el.style.opacity || 1) * l.hideK);
      // A bubble that slid aside keeps its tail over its speaker, as near as its corner allows.
      const tail = Math.round(Math.max(-side, Math.min(side, -l.dx)));
      if (tail !== (l.tail ?? 0)) { l.tail = tail; l.inner.style.setProperty?.('--tail', `${tail}px`); }   // the studio engine's elements have no setProperty
      // From the lifted tail tip down to where the tail would point: the speaker. It shows only as much as its
      // bubble does: a bubble raised in a paused game has no size until the game runs on.
      const o = Number(l.el.style.opacity || 1) * l.pop;
      const tip = l.dx + tail;   // how far the tail stands beside the speaker
      if (Math.hypot(rest - l.dy, tip) > LEAD_MIN && o > 0 && box.bottom + l.dy > 0) segs.push({ x1: anchor.x + tip, y1: box.bottom + l.dy - 5, x2: anchor.x, y2: box.bottom + rest, o });
    }
    layoutWide(wide, [...panels, ...faces, ...placed], camera, w, h, dt, k);
    for (const l of stats) {
      const r = rectOf(l, camera, w, h);
      let dx = 0;
      for (let pass = 0; pass < 4; pass++) {
        const at = { left: r.left + dx, right: r.right + dx, top: r.top, bottom: r.bottom };
        const p = placed.find((q) => hits(at, q));
        if (!p) break;
        const mid = (at.left + at.right) / 2;
        dx += mid < (p.left + p.right) / 2 ? p.left - GAP * 2 - at.right : p.right + GAP * 2 - at.left;
      }
      l.dx += (onScreenDx(r, dx, w) - l.dx) * k;
    }
    layoutGrowth(camera, w, h);
    drawLeads(segs, overlay);
  }

  function clearFor(follow) {
    for (const l of live) if (l.follow === follow) l.t = l.life;
  }
  function clearSpeech(follow, text) {
    for (const l of live) if (l.kind === 'say' && !l.moment && l.follow === follow && l.speechText === text) l.t = l.life;
  }

  const speechCount = () => live.filter((l) => l.kind === 'say').length;
  const speaking = (follow) => live.some((l) => l.kind === 'say' && l.follow === follow && l.t < l.life - 0.3);
  // A bubble over `follow` still within its reading hold, to its last frame: what a note must wait
  // for, since a note replaces the bubble over the same person (speaking() lets chatter follow on in
  // the last 0.3 s).
  const lineUp = (follow) => live.some((l) => l.kind === 'say' && l.follow === follow && !l.retiring && l.t < l.life);
  return { stat, banner, sign, say, note, growth, update, layout, keepOff, clearFor, clearSpeech, speechCount, speaking, lineUp, get count() { return live.length; } };
}
