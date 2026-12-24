// A small caption while the renderer stages a moment (the first user test, and others to come):
// one line near the bottom of the screen that fades in and out, never a modal. The renderer
// announces moments with window events: hitl:moment { phase: 'start' | 'end', id, key, caption? }.
// The text comes from the event, else from the sim's data (MOMENT_CAPTIONS by key), else a
// built-in line for the moments that exist today.
//
// Spotlights (the moments the clock holds for; renderer.spotlight(), hitl:spotlight) add a Skip
// button to the caption, which ends the moment and lets the clock run. At the top speed a
// spotlight is skipped as it starts, and its caption becomes a toast instead.
import { pAfter, pClear, pnow } from './pclock.js';
import { phoneLayout } from './media.js';
import { h, setText, toggleClass } from './dom.js';
import { icon } from './icons.js';
import { MOMENT_CAPTIONS } from '../data/moments.js';

const MAX_MS = 12000;   // a moment whose end never arrives still lets its caption go
const TOP_SPEED = 4;   // the fastest game speed: spotlights skip themselves

export const momentCaption = (key) => MOMENT_CAPTIONS[key] ?? '';

const FILMED = ['office_move', 'training', 'first_user_test', 'outage', 'goodbye'];
const RESULT_MS = 6000;       // the user test's result line, on screen
const RESULT_WAIT_MS = 10000; // and the longest it waits for the scene to reach its result
const BEAT_FRESH_MS = 2000;

export function createMomentCaptions(layer, { getRenderer = () => null, getSpeed = () => 1, toast = () => {}, sfx = () => {} } = {}) {
  const text = h('span.mcap-text');
  const skipBtn = h('button.btn.small.mcap-skip', { type: 'button', 'aria-label': 'Skip this moment', onclick: () => skip() }, 'Skip', icon('speed.fastest', { size: 14 }));
  const el = h('div.moment-cap', { role: 'status', 'aria-live': 'polite', dataset: { occludes: '' } }, text, skipBtn);
  layer.append(el);
  let cur = null, timer = 0;
  let spot = null;       // { kind, key } while a spotlight plays
  let autoSkipped = '';  // the key of the spotlight top speed already skipped

  const lineFor = (key, caption) => caption ?? momentCaption(key);
  // The result line takes the caption over while it is up; what a scene says meanwhile waits under it.
  let under = '', result = null, pending = null, resultTimer = 0, beatAt = -Infinity;
  const say = (line) => { under = line; if (!result) setText(text, line); };
  function show() {
    // The goodbye's line is part of its shot: it stays up through the camera swoop, with no Skip (any
    // press already ends the scene).
    const inShot = spot?.kind === 'goodbye';
    // With no Skip to hold it open, a shot's caption with no line would be an empty box.
    const showing = !!cur || !!result || (!!spot && (!inShot || !!text.textContent));
    // While it fades out it keeps its place at the foot of the shot.
    if (showing || inShot) toggleClass(el, 'in-shot', inShot);
    toggleClass(el, 'spot', !!spot && !inShot);
    toggleClass(el, 'bare', !!spot && !inShot && !cur && !text.textContent);
    el.classList.toggle('show', showing);
    // Placed last: the line and Skip decide how wide it is.
    if (el.classList.contains('show')) { place(); measure(); }
  }
  // How far up from the bottom the caption reaches, so a phone's toasts stack above the whole of it.
  let reach = '';
  function measure() {
    const up = `${layer.clientHeight - el.offsetTop}px`;
    if (up !== reach) layer.style.setProperty('--mcap-up', (reach = up));
  }
  function startResult() {
    pClear(resultTimer);
    result = pending;
    pending = null;
    setText(text, result);
    show();
    resultTimer = pAfter(RESULT_MS, clearResult);
  }
  function clearResult() {
    pClear(resultTimer);
    result = pending = null;
    setText(text, under);
    show();
  }
  // The scene and the answer can reach us in either order.
  function showResult(line) {
    clearResult();
    pending = line;
    if (pnow() - beatAt < BEAT_FRESH_MS) startResult();
    else resultTimer = pAfter(RESULT_WAIT_MS, startResult);
  }
  function skip() {
    if (!spot) return;
    sfx('click');
    getRenderer()?.endSpotlight?.();
  }

  // Just above the bottom menu bar, not the taller Yak column, so it stays off the office floor.
  // On phones the bottom row stacks and the stylesheet's position is kept.
  function place() {
    el.style.bottom = el.style.left = el.style.width = el.style.maxWidth = '';
    const menu = layer.querySelector('.bottom .menu');
    // The new screen has its own menu and places the caption from its stylesheet.
    if (!menu || phoneLayout() || layer.classList.contains('nxt')) return;
    const box = layer.getBoundingClientRect(), r = menu.getBoundingClientRect();
    el.style.bottom = `${Math.round(box.bottom - r.top + 14)}px`;
    // Where the centred line would run under Yak, as on an upright tablet, it centres in the room beside it.
    const yak = layer.querySelector('.bottom > .chat')?.getBoundingClientRect();
    if (!yak || yak.top >= r.top - 14) return;
    const edge = yak.right - box.left + 8, room = box.width - edge - 8;
    if (edge <= (box.width - el.offsetWidth) / 2 || room < 260) return;
    el.style.left = `${Math.round(edge + room / 2)}px`;
    el.style.width = 'max-content';
    el.style.maxWidth = `${Math.round(room)}px`;
  }

  function hide(id) {
    if (id && cur !== id) return;
    cur = null;
    pClear(timer);
    show();
  }

  addEventListener('hitl:moment', (e) => {
    const d = e.detail ?? {};
    if (d.phase === 'beat' && d.key === 'first_user_test' && d.beat === 'result') {
      beatAt = pnow();
      if (pending) startResult();
    }
    if (d.phase === 'beat' && spot?.kind === d.key && d.caption) {
      cur = d.id;
      say(d.caption); show();
      return;
    }
    if (d.phase === 'end') { hide(d.id); return; }
    if (d.phase !== 'start' || spot) return;
    const line = lineFor(d.key, d.caption);
    if (!line) return;
    cur = d.id ?? d.key;
    say(line);
    pClear(timer);
    timer = pAfter(MAX_MS, () => hide(cur));
    show();
  });

  function syncSpotlight() {
    const next = getRenderer()?.spotlight?.() ?? null;
    if (next?.key === spot?.key) return;
    // A shot's line fades out with its words.
    const keep = spot?.kind === 'goodbye';
    spot = next;
    if (spot) { say(spot.caption || momentCaption(spot.kind)); }
    else { cur = null; pClear(timer); if (!keep) say(''); }
    show();
  }
  addEventListener('hitl:spotlight', syncSpotlight);

  // At top speed, end every overlapping spotlight and keep each caption as a toast.
  function update() {
    syncSpotlight();
    if (el.classList.contains('show')) measure();
    for (let n = 0; spot && getSpeed() >= TOP_SPEED && n < 32; n++) {
      // The office move and a training return run their course while a camera swoop films them (it holds
      // the clock): they play at any speed.
      if (spot.key === autoSkipped || (FILMED.includes(spot.kind) && spot.holds)) break;
      autoSkipped = spot.key;
      const line = spot.caption || momentCaption(spot.kind);
      getRenderer()?.endSpotlight?.();
      syncSpotlight();
      if (line) toast(line, 'info');
    }
  }


  return { hide: () => { clearResult(); hide(); }, update, skip, result: showResult, get resultUp() { return !!result; }, get spotlight() { return spot; },get shown() { return el.classList.contains('show') ? text.textContent : null; } };
}
