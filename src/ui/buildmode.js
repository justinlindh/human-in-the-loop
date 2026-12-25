// Build mode: place, rotate, and move furniture on the office grid.
// The renderer draws the ghost (setBuildMode) and maps the cursor to a tile (pickTile); this module
// owns the bar, the cursor tip, keys, and every dispatch. Without those renderer hooks the bar still
// works through "Place for me".
import { multiTouch } from './touches.js';
import { touchUI } from './media.js';
import { h, setText, toggleClass, fmtMoney } from './dom.js';
import { icon } from './icons.js';
import { CATALOG, isDesk } from './v2content.js';
import { checkPlace, adjacencyPreview, firstFit, footprint, itemAt, placedOf, rectOf, ownsAll } from './placement.js';
import { effectWords } from './panels/office.js';
import { failingHours } from '../sim/office.js';
import { confirmButton } from './widgets.js';
import { standsFor } from './ambition/model.js';
import { stageArt } from './ambition/copy.js';
import './ambition/ambition.css';

const CLICK_PX = 6;

export function createBuildMode({ layer, ctx, controls }) {
  const R = () => controls.renderer ?? controls.getRenderer?.() ?? null;
  let mode = null; // { itemId, rot, moveId }
  let hover = null; // { x, y }
  let lastSig = '';

  const nameEl = h('b.bname');
  const priceEl = h('span.pill.num');
  const sizeEl = h('span.pill.num');
  const statusEl = h('div.bstatus');
  // On touch these act on the first press: no long-press tip to swallow a slow tap.
  const rotBtn = h('button.btn', { title: touchUI() ? null : 'Rotate (R)', onclick: () => rotate() }, icon('refresh'), ' Rotate', h('span.key', { text: ' R' }));
  const autoBtn = h('button.btn.blue.bauto', { title: 'Put it in the first spot that fits', 'aria-label': 'Place for me', onclick: () => autoPlace() }, icon('dice'), h('span.blabel', { text: ' Place for me' }));
  const doneBtn = h('button.btn.go', { title: touchUI() ? null : 'Done (Esc)', onclick: () => exit() }, icon('check'), ' Done');
  // Touch: places the item where the ghost is aimed (a tap on the ghost does the same).
  const placeBtn = h('button.btn.go.bplace', { onclick: () => { if (mode && hover) place(hover.x, hover.y); } }, icon('check'), ' Place');
  placeBtn.style.display = 'none';
  const icoEl = h('span.iico');
  const bar = h('div.buildbar', null,
    icoEl,
    h('div.binfo', null, h('div.row', null, nameEl, priceEl, sizeEl), statusEl),
    h('span.spacer'), rotBtn, placeBtn, autoBtn, doneBtn);
  const tip = h('div.buildtip');
  bar.style.display = 'none';
  tip.style.display = 'none';
  layer.append(bar, tip);

  function syncRenderer() {
    const r = R();
    if (!r?.setBuildMode) return;
    if (!mode) { r.setBuildMode(null); return; }
    const m = mode;
    r.setBuildMode({
      itemId: m.itemId, rot: m.rot, moveId: m.moveId,
      validate: (x, y, rot = m.rot) => checkPlace(ctx.getState(), { itemId: m.itemId, x, y, rot, moveId: m.moveId }),
    });
  }

  // onPlaced runs after the first successful placement, then build mode closes; onCancel runs if it
  // closes with nothing placed. label replaces the item name in the bar.
  function enter(itemId, { moveId = null, rot = 0, label = null, onPlaced = null, onCancel = null } = {}) {
    if (!CATALOG[itemId]) return;
    if (mode) exit();
    ctx.close();
    ctx.modal?.close();
    ctx.unmaxYak?.();
    mode = { itemId, rot, moveId, onPlaced, onCancel };
    hover = null;
    lastSig = '';
    const it = CATALOG[itemId];
    const piece = it.kind === 'ambition' ? standsFor(ctx.getState()) : null;
    icoEl.replaceChildren(piece ? pieceImg(piece) : icon(`item.${itemId}`, { size: 48 }));
    setText(nameEl, label ?? (moveId ? `Moving: ${it.name}` : it.name));
    priceEl.style.display = moveId ? 'none' : '';
    setText(priceEl, fmtMoney(it.costs?.[0] ?? 0));
    autoBtn.style.display = moveId ? 'none' : '';
    bar.style.display = '';
    layer.classList.add('building');
    syncRenderer();
    refresh();
    ctx.sfx('open');
    ctx.rotateHint?.();
  }

  function exit() {
    if (!mode) return false;
    const cancel = mode.onCancel;
    mode = null;
    hover = null;
    ctx.rotateHintHide?.();
    bar.style.display = 'none';
    tip.style.display = 'none';
    layer.classList.remove('building');
    highlight(null);
    syncRenderer();
    ctx.sfx('close');
    cancel?.();
    return true;
  }

  function rotate() {
    if (!mode) return;
    mode.rot = (mode.rot + 1) % 4;
    syncRenderer();
    refresh();
    ctx.sfx('click');
    // A touch aim keeps its tile; the corner shifts with the new footprint once the ghost updates.
    if (hover && !mouseAim) requestAnimationFrame(() => requestAnimationFrame(() => followTarget()));
  }
  let mouseAim = !touchUI();
  function followTarget() {
    const t = R()?.buildTarget;
    if (mode && t && Number.isFinite(t.x) && (t.x !== hover?.x || t.y !== hover?.y)) { hover = { x: t.x, y: t.y }; refresh(); }
  }

  function place(x, y) {
    const m = mode;
    const action = m.moveId ? { type: 'moveItem', id: m.moveId, x, y, rot: m.rot } : { type: 'placeItem', itemId: m.itemId, x, y, rot: m.rot };
    const res = ctx.act(action);
    if (!res.ok) return;
    ctx.sfx(m.moveId ? 'move' : 'coin');
    if (m.onPlaced) { m.onCancel = null; exit(); m.onPlaced(res); }
    // Build mode stays on for another copy, unless there is no other copy to buy.
    else if (m.moveId || ownsAll(ctx.getState(), m.itemId)) exit();
    else { lastSig = ''; syncRenderer(); refresh(); }
  }

  function autoPlace() {
    if (!mode) return;
    const spot = firstFit(ctx.getState(), mode.itemId);
    if (!spot) {
      const why = checkPlace(ctx.getState(), { itemId: mode.itemId, x: 0, y: 0, rot: mode.rot }).reason;
      ctx.toast(why === 'Not enough cash' ? why : 'No room for that here', 'warn');
      ctx.sfx('error');
      return;
    }
    mode.rot = spot.rot;
    place(spot.x, spot.y);
  }

  function statusFor(s) {
    const m = mode;
    const f = footprint(m.itemId, m.rot);
    setText(sizeEl, `${f.w}x${f.h}`);
    if (!hover) {
      const r = R();
      return { ok: null, text: r?.pickTile ? (touchUI() ? 'Tap the floor to aim. Drag the item to move it, then tap it or Place.' : 'Point at the floor to place it. R rotates, Esc finishes.') : 'Use "Place for me" to drop it in the first spot that fits.' };
    }
    const chk = checkPlace(s, { itemId: m.itemId, x: hover.x, y: hover.y, rot: m.rot, moveId: m.moveId });
    if (!chk.ok) return { ok: false, text: chk.reason ?? 'Cannot place here' };
    const prev = adjacencyPreview(s, { itemId: m.itemId, x: hover.x, y: hover.y, rot: m.rot, moveId: m.moveId });
    const warn = playHintText(R()?.playHint?.({ itemId: m.itemId, x: hover.x, y: hover.y, rot: m.rot, level: m.level, moveId: m.moveId }));
    return { ok: true, warn, text: warn ?? (adjacencyWords(prev) || (touchUI() ? 'Tap it or Place to put it down' : 'Click to place')), ids: prev.gives?.ids ?? [] };
  }

  // The renderer's play hint (a foosball table that would have no clear long side) as a line of words.
  function playHintText(hint) {
    if (!hint) return null;
    return hint.self ? 'Needs room on both long sides' : 'Blocks a foosball table';
  }

  // Warm plates under the things the item would boost, when the renderer offers them.
  let litSig = '';
  function highlight(ids) {
    const sig = ids?.length ? ids.join() : '';
    if (sig === litSig) return;
    litSig = sig;
    R()?.highlightItems?.(sig ? ids : null);
  }

  // The tile the ghost is anchored at. The renderer centers big footprints on the cursor, so its
  // buildTarget is the placement corner; pickTile is the fallback.
  function anchorAt(clientX, clientY) {
    const r = R();
    const t = r?.buildTarget;
    if (t && Number.isFinite(t.x)) return { x: t.x, y: t.y };
    return r?.pickTile?.(clientX, clientY) ?? null;
  }

  function refresh() {
    if (!mode) return;
    const s = ctx.getState();
    const st = statusFor(s);
    setText(statusEl, st.text);
    toggleClass(statusEl, 'bad', st.ok === false);
    toggleClass(statusEl, 'good', st.ok === true && !st.warn);
    toggleClass(statusEl, 'warn', !!st.warn);
    setText(tip, st.text);
    toggleClass(tip, 'bad', st.ok === false);
    toggleClass(tip, 'warn', !!st.warn);
    tip.style.display = hover ? '' : 'none';
    placeBtn.style.display = !mouseAim && hover ? '' : 'none';
    // Dim and inert while the aimed spot is blocked; the status line says why.
    placeBtn.disabled = st.ok === false;
    toggleClass(bar, 'aimed', !mouseAim && !!hover);
    highlight(st.ok ? st.ids : null);
  }

  // Pointer: a press and release that barely moved is a click; anything more is the camera pan.
  let down = null;
  let pendingMove = null;
  const scene = () => document.getElementById('scene');
  const onScene = (e) => e.target === scene();

  const GHOST_MS = 500;
  let ghostUntil = 0;
  // A press that ends a filmed shot does nothing else. The shot's guard shares this target and was added
  // later, so it cannot keep the press from here: its mark is read once the press is over.
  addEventListener('pointerdown', (e) => { if (onScene(e) && e.button === 0) down = { x: e.clientX, y: e.clientY, press: e, filmed: layer.classList.contains('swooping') }; }, true);
  addEventListener('pointerup', (e) => {
    const d = down?.filmed || down?.press.defaultPrevented ? null : down;
    down = null;
    // A touch drag may have carried the ghost: pick up where it landed.
    if (mode && d && e.pointerType !== 'mouse') requestAnimationFrame(() => followTarget());
    // A pinch (two fingers) is never a tap, even if a finger lifts where it landed.
    if (!d || !onScene(e) || multiTouch() || Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_PX) return;
    if (mode) {
      mouseAim = e.pointerType === 'mouse';
      const r = R();
      // Touch has no hover: a tap aims the ghost (reason, adjacency), and a tap on the aimed ghost places it.
      if (e.pointerType !== 'mouse' && r?.aimBuild) {
        const tile = r.pickTile?.(e.clientX, e.clientY);
        if (!tile) return;
        const f = footprint(mode.itemId, mode.rot);
        if (hover && tile.x >= hover.x && tile.x < hover.x + f.w && tile.y >= hover.y && tile.y < hover.y + f.h) { place(hover.x, hover.y); return; }
        const aimed = r.aimBuild(e.clientX, e.clientY);
        if (!aimed) return;
        hover = aimed;
        tipAt(e.clientX, e.clientY);
        refresh();
        return;
      }
      const at = anchorAt(e.clientX, e.clientY);
      if (!at) return;
      if (e.pointerType !== 'mouse' && (at.x !== hover?.x || at.y !== hover?.y)) {
        hover = at;
        tip.style.left = `${e.clientX - layer.getBoundingClientRect().left + 16}px`;
        tip.style.top = `${e.clientY - layer.getBoundingClientRect().top + 18}px`;
        refresh();
        return;
      }
      place(at.x, at.y);
    } else if (!ctx.sceneTips?.eatTap?.()) {
      // The screen puts its drawer away first, so what the press opens stays open.
      // An earlier touch's swallowed click must not take the close with it.
      ghostUntil = 0;
      ctx.closeDrawer?.();
      // A tap opens its card on release; the click the browser sends after it would land on that card.
      if (e.pointerType !== 'mouse') ghostUntil = performance.now() + GHOST_MS;
      inspect(e.clientX, e.clientY);
    }
  }, true);
  addEventListener('click', (e) => {
    if (performance.now() > ghostUntil) return;
    ghostUntil = 0;
    if (onScene(e)) return;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  function tipAt(x, y) {
    tip.style.left = `${x - layer.getBoundingClientRect().left + 16}px`;
    tip.style.top = `${y - layer.getBoundingClientRect().top + 18}px`;
  }
  addEventListener('pointermove', (e) => {
    if (!mode) return;
    if (e.pointerType === 'mouse') mouseAim = true;
    // A touch drag only aims while it carries the ghost; any other drag pans and leaves the aim.
    else if (!R()?.buildGrabbing) return;
    tipAt(e.clientX, e.clientY);
    if (pendingMove) { pendingMove = e; return; }
    pendingMove = e;
    requestAnimationFrame(() => {
      const ev = pendingMove;
      pendingMove = null;
      if (!mode) return;
      const tile = onScene(ev) ? anchorAt(ev.clientX, ev.clientY) : null;
      if ((tile?.x ?? -1) !== (hover?.x ?? -1) || (tile?.y ?? -1) !== (hover?.y ?? -1)) { hover = tile; refresh(); }
    });
  });

  // Clicking a placed item outside build mode opens its card: move, upgrade, sell.
  function inspect(clientX, clientY) {
    if (layer.classList.contains('title-mode') || ctx.firstPerson?.active) return;
    const r = R();
    // A person under the cursor: tell the audio engine (a voice bark) and open them in Staff.
    const hit = r?.pick?.(clientX, clientY);
    if (hit?.kind === 'staff' && hit.id) {
      window.dispatchEvent(new CustomEvent('hitl:characterClick', { detail: { staffId: hit.id } }));
      if (!ctx.isBusy?.() || ctx.currentMenu?.() === 'staff') ctx.open('staff', { staffId: hit.id });
      return;
    }
    if (ctx.isBusy?.()) return;
    let id = r?.pickPlaced?.(clientX, clientY) ?? null;
    if (!id) {
      const tile = r?.pickTile?.(clientX, clientY);
      id = tile ? itemAt(ctx.getState(), tile.x, tile.y)?.id ?? null : null;
    }
    if (id) openItemCard(id);
  }

  const pieceImg = (piece) => h('img.amb-pieceimg', { src: stageArt(piece.id, piece.stage), alt: '' });

  // The ambition's piece: what it stands for, and moving it. It is never bought, upgraded or sold.
  function openPieceCard(p, it) {
    const piece = standsFor(ctx.getState());
    let close = null;
    const body = h('div.col.itemcard', null,
      h('div.row', null, piece ? h('span.iico', null, pieceImg(piece)) : null,
        h('div', null, piece?.name ? h('b', { text: piece.name }) : null, h('div.small.muted', { text: piece?.line ?? '' }))),
      h('div.row', null,
        h('button.btn', { onclick: () => { close?.(); enter(p.itemId, { moveId: p.id, rot: p.rot ?? 0 }); } }, icon('migrate'), ' Move')));
    close = ctx.openModal({ title: it.name, iconName: 'menu.office', body, cls: 'small' });
  }

  function openItemCard(id) {
    const s = ctx.getState();
    const p = placedOf(s).find((q) => q.id === id);
    const it = p && CATALOG[p.itemId];
    if (!it) return;
    if (it.kind === 'ambition') { openPieceCard(p, it); return; }
    const lvl = p.level ?? 1;
    const nextCost = it.costs?.[lvl] ?? null;
    const spent = (it.costs ?? []).slice(0, lvl).reduce((a, b) => a + b, 0);
    let close = null;
    const up = nextCost == null ? null : h('button.btn.blue', {
      disabled: s.cash < nextCost, title: s.cash < nextCost ? 'Not enough cash' : '',
      onclick: () => { if (ctx.act({ type: 'upgradeItem', id }).ok) { ctx.sfx('coin'); close?.(); openItemCard(id); } },
    }, icon('update'), ` Upgrade ${fmtMoney(nextCost)}`);
    const adj = it.adjacency ? adjacencyPreview(s, { itemId: p.itemId, x: p.x, y: p.y, rot: p.rot, moveId: p.id }) : null;
    const r = rectOf(p);
    const playHint = R()?.playHint?.({ placedId: id }) ?? null;
    const body = h('div.col.itemcard', null,
      h('div.row', null, h('span.iico', null, icon(`item.${p.itemId}`, { size: 64 })),
        h('div.small.muted', { text: it.desc ?? '' })),
      it.costs?.length > 1 ? h('div.row', null, h('span.lvpips', { title: `Level ${lvl} of ${it.costs.length}` }, ...it.costs.map((_, i) => h(`i${i < lvl ? '.on' : ''}`))), h('b.small', { text: `Level ${lvl}` })) : null,
      it.effects?.[lvl - 1] && Object.keys(it.effects[lvl - 1]).length ? h('div.small', { text: `Now: ${effectWords(it.effects[lvl - 1])}` }) : null,
      nextCost != null && it.effects?.[lvl] ? h('div.small.muted', { text: `Next: ${effectWords(it.effects[lvl])}` }) : null,
      adj?.gives ? h('div.small', { text: adjacencyWords(adj) }) : null,
      playHint ? h('div.small.warn-t', { text: playHintText(playHint) }) : null,
      isDesk(p.itemId) ? h('div.small.muted', { text: 'One person works here.' }) : null,
      h('div.small.muted', { text: `Takes ${r.w}x${r.h} tiles.` }),
      h('div.row.wrap', null,
        h('button.btn', { onclick: () => { close?.(); enter(p.itemId, { moveId: id, rot: p.rot ?? 0 }); } }, icon('migrate'), ' Move'),
        up,
        h('span.spacer'),
        confirmButton(`Sell ${fmtMoney(Math.floor(spent / 2))}`, 'Sell? Click again', 'bad', () => { if (ctx.act({ type: 'sellItem', id }).ok) { ctx.sfx('coin'); close?.(); } })));
    close = ctx.openModal({ title: it.name, iconName: 'menu.office', body, cls: 'small' });
  }

  return {
    get on() { return !!mode; },
    enter,
    exit,
    openItemCard,
    // Keys while building: R rotates, Esc finishes. Returns true when handled.
    onKey(e) {
      if (!mode) return false;
      if (e.key === 'Escape') { exit(); e.preventDefault(); return true; }
      if (e.key === 'r' || e.key === 'R') { rotate(); e.preventDefault(); return true; }
      return false;
    },
    update(s) {
      if (!mode) return;
      if (s.gameOver) { exit(); return; }
      const sig = `${s.cash >= (CATALOG[mode.itemId]?.costs?.[0] ?? 0)}|${placedOf(s).length}|${s.office?.stage}`;
      if (sig !== lastSig) { lastSig = sig; refresh(); }
    },
  };
}

const ADJ_LABEL = { novelty: 'new ideas', staminaRecovery: 'energy recovery', meaningRecovery: 'meaning recovery', knowledgeGain: 'learning speed', knowledgeShare: 'experience from the group\'s expert' };

// "Boosts 2 desks: +3% new ideas" or, for a desk, "This desk gets +3% meaning recovery from a Plant".
export function adjacencyWords(prev) {
  if (prev.texts?.length) return prev.texts.join('. ');
  const parts = [];
  if (prev.gives) {
    const g = prev.gives;
    const val = `+${Math.round(g.value * 100)}%`;
    const label = ADJ_LABEL[g.key] ?? g.key;
    const gain = g.key === 'uptimeFloor' ? failingHours(g.value).replace(/^A/, 'a') : `${val} ${label}`;
    const empty = g.empty ? ` (${g.empty} empty until someone sits there)` : '';
    if (g.key === 'knowledgeShare') {
      parts.push(g.count
        ? `${g.count} ${g.to}${g.count === 1 ? ' in reach gets' : 's in reach get'} a little experience from the group's expert each week, when 2 or more people are there${empty}`
        : `No ${g.to}s within ${g.radius} tiles yet (each would get a little experience from the group's expert weekly)`);
    } else {
      parts.push(g.count
        ? `Boosts ${g.count} ${g.to}${g.count === 1 ? '' : 's'} nearby: ${gain}${empty}`
        : `No ${g.to}s within ${g.radius} tiles yet (${gain} each)`);
    }
  }
  if (prev.receives?.length) {
    const byKey = new Map();
    for (const r of prev.receives) byKey.set(r.key, (byKey.get(r.key) ?? 0) + r.value);
    // The game counts one cooler crowd per person, so a second cooler in reach adds nothing to say.
    const share = byKey.get('knowledgeShare');
    byKey.delete('knowledgeShare');
    const floor = byKey.get('uptimeFloor');
    byKey.delete('uptimeFloor');
    if (byKey.size) parts.push(`This desk gets ${[...byKey].map(([k, v]) => `+${Math.round(v * 100)}% ${ADJ_LABEL[k] ?? k}`).join(', ')}`);
    if (floor !== undefined) parts.push(failingHours(floor));
    if (share !== undefined) parts.push('This desk gets a little experience from the group\'s expert each week, with 2 or more people nearby');
  }
  return parts.join('. ');
}
