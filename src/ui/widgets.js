import { h, clear, setText, setWidth, toggleClass } from './dom.js';
import { roleColor, roleName, traitInfo, MOOD_INFO } from './content.js';
import { icon } from './icons.js';
import { confirmGate } from './confirm-gate.js';
import { characterLook } from '../render/look.js';
import { LOGO_COLORS } from './v2content.js';
import { inkOn } from './companyColor.js';


// Portraits come from the renderer's 3D characters when it offers them (renderer.portrait returns a
// cached URL, or null while queued); the drawn chibi is the fallback and the placeholder while queued.
let source = null;
const pending = new Set(); // { el, person, size, kind: 'el' | 'src' }
const live = new Set(); // { el, handle }
const faces = new Map(); // rendered still portraits of staff, swapped when the person's face changes
const MAX_FACES = 300;
const MAX_PENDING = 400;

export function setPortraitSource(getRenderer) {
  source = getRenderer;
  addEventListener('hitl:portraits', upgradePending);
  addEventListener('hitl:faceChange', onFaceChange);
  // Live canvases are disposed once their element leaves the page.
  setInterval(() => { for (const l of live) if (!l.el.isConnected) { l.handle.dispose?.(); live.delete(l); } }, 1000);
  // A light poll as well, in case a finished batch arrives without the event.
  setInterval(() => { if (pending.size) upgradePending(); }, 500);
}

// A person as the scene shows them right now: the renderer's current expression for a staff member rides
// along, so a portrait never disagrees with the character on screen. Anyone the scene doesn't have
// (candidates, archetypes) is drawn as given.
function faced(person, r) {
  let name = null;
  try { name = person?.id != null ? r?.face?.(person.id)?.name ?? null : null; } catch { name = null; }
  return name ? { ...person, expression: name } : person;
}

function rendered(person, size) {
  const r = source?.();
  if (!r?.portrait) return undefined;
  try { return r.portrait(faced(person, r), { size }) ?? null; } catch { return undefined; }
}

function watchFace(el, person, size) {
  if (person?.id == null) return;
  if (faces.size >= MAX_FACES) for (const k of faces.keys()) if (!k.isConnected) faces.delete(k);
  if (faces.size < MAX_FACES) faces.set(el, { el, person, size });
}

// Re-renders every visible portrait of the person whose face changed; one still queued swaps in on arrival.
function onFaceChange(ev) {
  const id = (ev.detail ?? ev).staffId;
  if (id == null) return;
  for (const [k, e] of faces) {
    if (!k.isConnected) { faces.delete(k); continue; }
    if (e.person.id !== id) continue;
    const url = rendered(e.person, e.size);
    if (url) e.el.src = url;
    else track({ el: e.el, person: e.person, size: e.size, kind: 'src' });
  }
  for (const l of [...live]) {
    if (!l.el.isConnected) continue;
    if (l.person.id === id) refreshLive(l);
  }
}

function imgFor(url, person, size) {
  const img = document.createElement('img');
  img.className = 'portrait';
  img.alt = '';
  img.src = url;
  img.style.width = img.style.height = `${size / 16}em`;
  img.style.background = tint(roleColor(person.role), 0.72);
  watchFace(img, person, size);
  return img;
}

function track(entry) {
  if (pending.size >= MAX_PENDING) for (const e of pending) if (!e.el.isConnected) pending.delete(e);
  if (pending.size < MAX_PENDING) pending.add(entry);
}

function upgradePending() {
  for (const e of pending) {
    if (!e.el.isConnected) { pending.delete(e); continue; }
    const url = rendered(e.person, e.size);
    if (!url) continue;
    pending.delete(e);
    if (e.kind === 'src') { e.el.src = url; watchFace(e.el, e.person, e.size); }
    else e.el.replaceWith(imgFor(url, e.person, e.size));
  }
}

// The small face for how someone is, named for a screen reader and a long press.
// `worn` is someone low on energy whose mood has not turned yet: the flat face, never the smile.
// The company's mark: its initial on the color picked at founding.
const companyColor = (state) => state?.founding?.logoColor ?? state?.logoColor ?? LOGO_COLORS[0];
export function companyMark(state) {
  const name = String(state?.companyName ?? '').trim();
  return h('span.comark', { text: ([...name][0] ?? '?').toUpperCase(), 'aria-label': name || 'Your company', role: 'img' });
}

// A card's title strip in the company's color, led by its mark.
export function companyHead(state, ...rest) {
  const color = companyColor(state);
  return h('div.mhead.cohead', { style: { '--co': color, '--co-ink': inkOn(color) } }, companyMark(state), ...rest);
}

export function moodFace(mood, size = 22, says = null) {
  const id = mood === 'worn' ? 'coasting' : MOOD_INFO[mood] ? mood : 'ok';
  const name = says ?? (mood === 'worn' ? 'Worn out' : MOOD_INFO[id].name);
  const el = icon(`mood.${id}`, { size, title: name });
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', name);
  return el;
}

// A portrait with that face on its corner, so it takes no room in the row.
export function withMood(face, mood, size = 18) {
  return h('span.hud-p-face', null, face, moodFace(mood, size));
}

// Head-and-shoulders portrait element for a person (staff, candidate, or founder archetype).
export function portrait(person, size = 48) {
  const url = rendered(person, size);
  if (url) return imgFor(url, person, size);
  const c = drawnPortrait(person, size);
  // Queued (null) or the renderer not ready yet (undefined): swap in the rendered one when it arrives.
  if (source) track({ el: c, person, size, kind: 'el' });
  return c;
}

// An animated portrait for the one person in focus; falls back to a still one.
export function portraitLive(person, size = 88) {
  const r = source?.();
  if (!r?.portraitLive) return portrait(person, size);
  try {
    const handle = r.portraitLive(faced(person, r), { size });
    const el = handle.el;
    el.classList.add('portrait');
    el.style.width = el.style.height = `${size / 16}em`;
    el.style.background = tint(roleColor(person.role), 0.72);
    live.add({ el, handle, person, size });
    return el;
  } catch {
    return portrait(person, size);
  }
}

// A live portrait shows the face it was built with, so a changed face gets a fresh canvas in its place.
function refreshLive(l) {
  // The old canvas is released first: Low quality allows one live portrait, and a second would come back static.
  l.handle.dispose?.();
  live.delete(l);
  l.el.replaceWith(portraitLive(l.person, l.size));
}

// Chibi head-and-shoulders portrait drawn from a staff member's appearance.
function drawnPortrait(person, size = 48) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement('canvas');
  c.width = c.height = Math.round(size * dpr);
  c.className = 'portrait';
  c.style.width = c.style.height = `${size / 16}em`;
  const g = c.getContext('2d');
  if (!g) return c;
  g.scale((size * dpr) / 64, (size * dpr) / 64);
  drawPortrait(g, person);
  return c;
}

const urlCache = new Map();

// An <img> avatar that swaps to the rendered portrait when it arrives.
export function portraitImg(person, size = 44, cls = 'av') {
  const img = document.createElement('img');
  img.className = cls;
  img.alt = '';
  const r = rendered(person, size);
  img.src = r || drawnURL(person, size);
  watchFace(img, person, size);
  if (!r && source) track({ el: img, person, size, kind: 'src' });
  return img;
}

function drawnURL(person, size) {
  const a = person.appearance ?? {};
  const key = `${person.id}|${person.mood}|${person.role}|${a.skin}|${a.hair}|${a.hairColor}|${a.shirt}|${a.pants}|${a.accessory}|${a.build}|${a.capBack}|${size}`;
  let url = urlCache.get(key);
  if (!url) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d');
    if (g) { g.scale(size / 64, size / 64); drawPortrait(g, person); }
    url = c.toDataURL();
    if (urlCache.size > 300) urlCache.clear();
    urlCache.set(key, url);
  }
  return url;
}

// A flat portrait of the office character: colours, hat, accessory and role garment all come from
// the renderer's characterLook, so the portrait matches the person walking around the office.
function drawPortrait(g, p) {
  const look = characterLook(p.appearance ?? {}, p.role);
  const a = { hair: look.hair, build: look.build, accessory: look.accessory };
  const role = look.roleColor ?? roleColor(p.role);
  const skin = look.skin;
  const hair = look.hairColor;
  const shirt = look.shirt;
  const ink = '#2a2630';
  const garment = look.garment;

  g.fillStyle = tint(role, 0.72);
  roundRect(g, 0, 0, 64, 64, 12);
  g.fill();

  g.lineWidth = 2.2;
  g.strokeStyle = ink;
  // A hood sits behind the head.
  if (garment === 'hood') {
    g.fillStyle = role;
    g.beginPath(); g.ellipse(32, 44, 21, 12, 0, Math.PI, 0); g.fill(); g.stroke();
  }
  // Shoulders: the role garment over the shirt, so the team reads at a glance.
  const sw = 24 + (a.build ?? 1) * 2;
  const shoulders = (fill) => { g.fillStyle = fill; g.beginPath(); g.ellipse(32, 66, sw, 17, 0, Math.PI, 0); g.fill(); g.stroke(); };
  if (garment === 'hood' || garment === 'hood_tucked') {
    // A hoodie: the shirt-coloured body with the role-coloured hood gathered at the neck.
    shoulders(shirt);
    g.fillStyle = role;
    g.beginPath(); roundRect(g, 17, 45, 30, 9, 4.5); g.fill(); g.stroke();
  } else if (garment === 'blazer' || garment === 'jacket') {
    shoulders(role);
    // The shirt shows in a V at the front; a blazer gets lapels.
    g.fillStyle = shirt;
    g.beginPath(); g.moveTo(26, 50); g.lineTo(32, 64); g.lineTo(38, 50); g.closePath(); g.fill(); g.stroke();
    if (garment === 'blazer') { g.beginPath(); g.moveTo(26, 50); g.lineTo(29, 58); g.moveTo(38, 50); g.lineTo(35, 58); g.stroke(); }
  } else if (garment === 'vest') {
    shoulders(shirt);
    g.fillStyle = '#f3ead8';
    for (const [x0, x1] of [[12, 28], [36, 52]]) { g.beginPath(); g.moveTo(x0, 64); g.lineTo(x0 + 3, 52); g.lineTo(x1 - 3, 50); g.lineTo(x1, 64); g.closePath(); g.fill(); g.stroke(); }
    g.strokeStyle = '#6c7589'; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(15, 58); g.lineTo(26, 58); g.moveTo(38, 58); g.lineTo(49, 58); g.stroke();
    g.strokeStyle = ink; g.lineWidth = 2.2;
  } else {
    shoulders(shirt);
    // Designers wear a scarf; anyone else a collar in the role colour.
    g.fillStyle = role;
    if (garment === 'scarf') { g.beginPath(); roundRect(g, 19, 47, 26, 7, 3.5); g.fill(); g.stroke(); g.beginPath(); roundRect(g, 34, 50, 6, 12, 3); g.fill(); g.stroke(); }
    else { g.beginPath(); g.moveTo(25, 50); g.lineTo(32, 57); g.lineTo(39, 50); g.closePath(); g.fill(); g.stroke(); }
  }

  const hx = 32, hy = 30, r = 17;
  const style = a.hair ?? 0;
  // Hair follows render's styles (blender/characters/chibi.py): 0 short crop, 1 bob, 2 long,
  // 3 ponytail, 4 spiky, 5 bun, 6 curly, 7 side swoop, 8 afro, 9 space buns, 10 mohawk, 11 buzz cut,
  // 12 pigtails. A hat replaces the hair, as in the office.
  const hat = a.accessory === 'beanie' || a.accessory === 'cap';
  const hairShape = (draw) => { g.fillStyle = hair; g.beginPath(); draw(); g.fill(); g.stroke(); };
  // Behind the head: long hair, a bob's sides, a ponytail's tail.
  if (!hat && style === 2) hairShape(() => roundRect(g, hx - r - 2, hy - 6, (r + 2) * 2, 28, 9));
  if (!hat && style === 1) hairShape(() => roundRect(g, hx - r - 3, hy - 4, (r + 3) * 2, 17, 7));
  if (!hat && style === 3) hairShape(() => { g.moveTo(hx + r - 2, hy - 8); g.quadraticCurveTo(hx + r + 10, hy + 2, hx + r + 3, hy + 16); g.quadraticCurveTo(hx + r - 3, hy + 6, hx + r - 6, hy - 2); g.closePath(); });
  if (!hat && style === 8) hairShape(() => g.ellipse(hx, hy - 7, r + 7, r + 3, 0, 0, Math.PI * 2));
  if (!hat && style === 12) for (const sx of [-1, 1]) hairShape(() => g.ellipse(hx + sx * (r + 2), hy + 7, 4.5, 8, sx * 0.25, 0, Math.PI * 2));
  // head
  g.fillStyle = skin;
  g.beginPath();
  g.arc(hx, hy, r, 0, Math.PI * 2);
  g.fill();
  g.stroke();

  // On top of the head.
  const cap = () => { g.moveTo(hx + r, hy - 1); g.arc(hx, hy - 1, r, 0, Math.PI, true); g.quadraticCurveTo(hx, hy - 9, hx + r, hy - 1); };
  if (!hat) {
    switch (style) {
      case 4: // spiky
        hairShape(() => {
          g.moveTo(hx - r, hy - 2);
          for (let i = 0; i <= 5; i++) g.lineTo(hx - r + (i * 2 * r) / 5, hy - r - (i % 2 ? 9 : 2));
          g.lineTo(hx + r, hy - 2);
          g.quadraticCurveTo(hx, hy - 12, hx - r, hy - 2);
        });
        break;
      case 5: // bun on top
        hairShape(() => g.arc(hx, hy - r - 3, 6, 0, Math.PI * 2));
        hairShape(cap);
        break;
      case 6: // curly
        hairShape(() => {
          for (let i = 0; i < 7; i++) {
            const ang = Math.PI + (i / 6) * Math.PI;
            g.moveTo(hx + Math.cos(ang) * r + 5, hy + Math.sin(ang) * r);
            g.arc(hx + Math.cos(ang) * r, hy + Math.sin(ang) * r - 1, 5, 0, Math.PI * 2);
          }
        });
        break;
      case 3: // ponytail: a cap and the tie at the back
        hairShape(cap);
        hairShape(() => g.arc(hx + r - 3, hy - 9, 3.5, 0, Math.PI * 2));
        break;
      case 7: // side swoop across the forehead
        hairShape(cap);
        hairShape(() => { g.moveTo(hx - r + 1, hy - 4); g.quadraticCurveTo(hx - 4, hy - 14, hx + 8, hy - 8); g.quadraticCurveTo(hx - 2, hy - 4, hx - r + 3, hy + 2); g.closePath(); });
        break;
      case 8: // afro: the dome's front edge over the forehead
        hairShape(() => { g.ellipse(hx, hy - 7, r + 7, r + 3, 0, Math.PI * 0.08, Math.PI * 0.92, true); g.quadraticCurveTo(hx, hy - 16, hx + (r + 7) * Math.cos(Math.PI * 0.08), hy - 7 + (r + 3) * Math.sin(Math.PI * 0.08)); });
        break;
      case 9: // space buns
        for (const sx of [-1, 1]) hairShape(() => g.arc(hx + sx * 8, hy - r - 2, 6, 0, Math.PI * 2));
        hairShape(cap);
        break;
      case 10: // mohawk: a ridge on a bare scalp
        hairShape(() => roundRect(g, hx - 3.5, hy - r - 7, 7, 16, 3.5));
        break;
      case 11: // buzz cut: a close cap with a high hairline
        hairShape(() => { g.arc(hx, hy, r, Math.PI * 1.04, Math.PI * 1.96); g.quadraticCurveTo(hx, hy - 17, hx - r * Math.cos(Math.PI * 0.04), hy - r * Math.sin(Math.PI * 0.04)); });
        break;
      case 0: // short crop with a little fringe
        hairShape(cap);
        hairShape(() => { g.moveTo(hx - 8, hy - 9); g.quadraticCurveTo(hx - 2, hy - 3, hx + 5, hy - 8); g.closePath(); });
        break;
      default: // bob and long: a full cap over the back hair
        hairShape(cap);
    }
  }

  // face
  const mood = p.mood ?? 'ok';
  g.fillStyle = ink;
  const eyeY = hy + 3;
  if (mood === 'burnout') {
    g.lineWidth = 2;
    for (const ex of [hx - 6, hx + 6]) {
      g.beginPath(); g.moveTo(ex - 2.5, eyeY - 2.5); g.lineTo(ex + 2.5, eyeY + 2.5); g.moveTo(ex + 2.5, eyeY - 2.5); g.lineTo(ex - 2.5, eyeY + 2.5); g.stroke();
    }
  } else if (mood === 'away') {
    g.lineWidth = 2;
    for (const ex of [hx - 6, hx + 6]) { g.beginPath(); g.arc(ex, eyeY, 2.6, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); }
  } else {
    for (const ex of [hx - 6, hx + 6]) { g.beginPath(); g.arc(ex, eyeY, 2.2, 0, Math.PI * 2); g.fill(); }
  }
  g.fillStyle = 'rgba(255,110,120,0.35)';
  g.beginPath(); g.arc(hx - 10, hy + 8, 3, 0, Math.PI * 2); g.arc(hx + 10, hy + 8, 3, 0, Math.PI * 2); g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 2;
  g.beginPath();
  if (mood === 'ok' || mood === 'away') g.arc(hx, hy + 8, 4.5, 0.15 * Math.PI, 0.85 * Math.PI);
  else if (mood === 'coasting') { g.moveTo(hx - 4, hy + 11); g.lineTo(hx + 4, hy + 11); }
  else g.arc(hx, hy + 14, 4.5, 1.15 * Math.PI, 1.85 * Math.PI);
  g.stroke();

  // accessories
  g.lineWidth = 2;
  switch (a.accessory) {
    case 'glasses':
      g.beginPath(); g.arc(hx - 6, eyeY, 4.8, 0, Math.PI * 2); g.moveTo(hx + 10.8, eyeY); g.arc(hx + 6, eyeY, 4.8, 0, Math.PI * 2);
      g.moveTo(hx - 1.2, eyeY); g.lineTo(hx + 1.2, eyeY); g.stroke();
      break;
    case 'headphones':
      g.strokeStyle = ink; g.lineWidth = 3;
      g.beginPath(); g.arc(hx, hy - 1, r + 2, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
      g.fillStyle = '#8a8f9c';
      for (const sx of [hx - r - 1, hx + r + 1]) { g.beginPath(); roundRect(g, sx - 4, hy - 4, 8, 12, 3); g.fill(); g.lineWidth = 2; g.stroke(); }
      break;
    case 'beanie':
      g.fillStyle = look.hatColor ?? '#e5484d';
      g.beginPath(); g.moveTo(hx + r + 1, hy - 4); g.arc(hx, hy - 4, r + 1, 0, Math.PI, true); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.arc(hx, hy - r - 5, 3.5, 0, Math.PI * 2); g.fill(); g.stroke();
      break;
    case 'cap':
      g.fillStyle = look.hatColor ?? role;
      g.beginPath(); g.moveTo(hx + r, hy - 5); g.arc(hx, hy - 5, r, 0, Math.PI, true); g.closePath(); g.fill(); g.stroke();
      // A backwards cap shows its brim behind the head.
      g.beginPath(); roundRect(g, look.capBack ? hx - r - 8 : hx - 2, hy - 8, r + 10, 5, 2.5); g.fill(); g.stroke();
      break;
    default: break;
  }
  // Support's headset: a band over the head, an ear cup, and a mic toward the mouth.
  if (garment === 'headset') {
    g.strokeStyle = ink; g.lineWidth = 3;
    g.beginPath(); g.arc(hx, hy - 1, r + 2, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.fillStyle = role; g.lineWidth = 2;
    g.beginPath(); roundRect(g, hx - r - 5, hy - 4, 8, 12, 3); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(hx - r + 1, hy + 6); g.quadraticCurveTo(hx - 10, hy + 15, hx - 3, hy + 13); g.stroke();
    g.beginPath(); g.arc(hx - 3, hy + 13, 2.2, 0, Math.PI * 2); g.fill(); g.stroke();
  }
}

function roundRect(g, x, y, w, hh, r) {
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + hh, r);
  g.arcTo(x + w, y + hh, x, y + hh, r);
  g.arcTo(x, y + hh, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function tint(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const mix = (c) => Math.round(c + (251 - c) * amt);
  const r = mix((n >> 16) & 255), gg = mix((n >> 8) & 255), b = mix(n & 255);
  return `rgb(${r},${gg},${b})`;
}

// A labelled bar that can be refreshed cheaply.
export function meter({ label, value = 0, max = 100, color, cls = '', showValue = true, fmt } = {}) {
  const fill = h('i', color ? { style: { background: color } } : null);
  const bar = h(`div.bar${cls ? `.${cls}` : ''}`, null, fill);
  const v = showValue ? h('span.num.mv') : null;
  const el = h('div.meter', null, label ? h('span.ml', { text: label }) : null, bar, v);
  const set = (val, col) => {
    setWidth(fill, max > 0 ? val / max : 0);
    if (v) setText(v, fmt ? fmt(val) : Math.round(val));
    if (col && fill.style.background !== col) fill.style.background = col;
  };
  set(value);
  return { el, set, fill, bar };
}

export function moodColor(p) {
  return (MOOD_INFO[p.mood] ?? MOOD_INFO.ok).color;
}

export function roleChip(role) {
  return h('span.pill.role', { style: { background: roleColor(role), color: '#fff' }, text: roleName(role) });
}

export function seniorityChip(s) {
  return h(`span.pill.sen.${s}`, { text: s === 'senior' ? 'Senior' : s === 'mid' ? 'Mid' : 'Junior' });
}

export function traitChips(ids = [], state) {
  return ids.map((id) => {
    const t = traitInfo(id, state);
    return h('span.pill.trait', { title: t.desc, text: t.name });
  });
}

// Whose idea a category and angle pair was, while it is still to be launched (state.comboIdeas).
export function ideaBy(state, key) {
  const idea = state.comboIdeas?.[key];
  return idea ? `${String(idea.name).split(' ')[0]}'s idea` : null;
}

export function stars(fit) {
  // fit in roughly [0.6, 1.5] maps onto 1 to 5 stars
  const n = Math.max(1, Math.min(5, Math.round(((fit - 0.6) / 0.9) * 4 + 1)));
  const el = h('span.stars', { title: `Fit ${fit.toFixed(2)}x` });
  for (let i = 0; i < 5; i++) el.append(h(i < n ? 'span.on' : 'span.off', null, icon('star')));
  return el;
}

// A block of UI that rebuilds only when its signature changes, and otherwise runs cheap binders.
// Rebuilds are deferred while the player is using a form control inside it.
export function liveView(sigFn, buildFn) {
  const el = h('div.live');
  let sig = null;
  let binds = [];
  function update(state, force) {
    const s = sigFn(state);
    const busy = el.contains(document.activeElement) && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
    if ((s !== sig && !busy) || force) {
      sig = s;
      binds = [];
      // A switch that was just pressed keeps the keyboard after the rebuild.
      const held = el.contains(document.activeElement) && document.activeElement.getAttribute('role') === 'switch' ? document.activeElement.getAttribute('aria-label') : null;
      clear(el);
      const out = buildFn(state, (fn) => binds.push(fn));
      if (out) el.append(...[].concat(out).filter(Boolean));
      if (held) [...el.querySelectorAll('[role="switch"]')].find((x) => x.getAttribute('aria-label') === held)?.focus({ preventScroll: true });
    }
    for (const b of binds) b(state);
  }
  return { el, update, invalidate: () => { sig = null; } };
}

// Two-step confirm: the first click arms, the second runs (see confirm-gate.js for how long it holds).
export function confirmButton(label, armedLabel, cls, onConfirm) {
  const b = h(`button.btn.${cls}`, { text: label });
  const gate = confirmGate({ outsideOf: b, onChange: (on) => setText(b, on ? armedLabel : label) });
  b.addEventListener('click', () => { if (gate.tap()) onConfirm(); });
  return b;
}

export function tabs(list, current, onPick) {
  const el = h('div.panel-tabs');
  const labels = list.map((t) => h('span', { text: t.label }));
  const btns = list.map((t, i) => h('button.tab', { onclick: () => onPick(t.id) }, t.icon ? icon(t.icon, { size: 16 }) : null, t.icon ? ' ' : null, labels[i]));
  el.append(...btns);
  const set = (id) => btns.forEach((b, i) => toggleClass(b, 'on', list[i].id === id));
  set(current);
  const setLabel = (id, text) => { const i = list.findIndex((t) => t.id === id); if (i >= 0) setText(labels[i], text); };
  const setHidden = (id, hide) => { const i = list.findIndex((t) => t.id === id); if (i >= 0) btns[i].style.display = hide ? 'none' : ''; };
  return { el, set, setLabel, setHidden };
}

export function sparkline(values, { w = 160, hgt = 36, color = '#34c38f', min = 0, max = 100 } = {}) {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = w * dpr; c.height = hgt * dpr;
  c.style.width = `${w / 16}em`; c.style.height = `${hgt / 16}em`;
  const g = c.getContext('2d');
  if (!g || values.length < 2) return c;
  g.scale(dpr, dpr);
  const x = (i) => 3 + (i / (values.length - 1)) * (w - 6);
  const y = (v) => hgt - 3 - ((Math.max(min, Math.min(max, v)) - min) / (max - min || 1)) * (hgt - 6);
  g.fillStyle = color + '33';
  g.beginPath(); g.moveTo(x(0), hgt);
  values.forEach((v, i) => g.lineTo(x(i), y(v)));
  g.lineTo(x(values.length - 1), hgt); g.closePath(); g.fill();
  g.strokeStyle = color; g.lineWidth = 2.2; g.lineJoin = 'round';
  g.beginPath();
  values.forEach((v, i) => (i ? g.lineTo(x(i), y(v)) : g.moveTo(x(i), y(v))));
  g.stroke();
  g.fillStyle = color;
  g.beginPath(); g.arc(x(values.length - 1), y(values[values.length - 1]), 3, 0, Math.PI * 2); g.fill();
  return c;
}
