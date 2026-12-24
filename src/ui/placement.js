// Placement helpers for build mode: footprints, the sim's validity check, and adjacency previews.
import { CATALOG } from './v2content.js';
import { placementCheck, adjacencyPreview as simPreview, suggestPlacement, purchaseProblem } from '../sim/office.js';

export const placedOf = (s) => s.office?.placed ?? [];
export const stageOf = (s) => s.office?.stage ?? s.officeStage ?? 0;

export function footprint(itemId, rot = 0) {
  const f = CATALOG[itemId]?.footprint ?? { w: 1, h: 1 };
  return rot % 2 ? { w: f.h, h: f.w } : { w: f.w, h: f.h };
}

export function rectOf(p) {
  const f = footprint(p.itemId, p.rot ?? 0);
  return { x: p.x, y: p.y, w: f.w, h: f.h };
}

export function itemAt(s, x, y) {
  return placedOf(s).find((p) => { const r = rectOf(p); return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h; }) ?? null;
}

// A share off what Crunch Mode costs in tiredness, said as a sentence.
export const crunchWords = (v) => `Crunch Mode tires people ${Math.abs(v + 1 / 3) < 0.01 ? 'a third' : `${Math.round(-v * 100)}%`} less`;

// Whether the company already has every copy of an item it may own.
export const ownsAll = (s, itemId) => /^You already have/.test(purchaseProblem(s, itemId) ?? '');

// { ok, reason } for putting itemId at (x, y, rot). moveId: the placed item being moved (ignored for overlap, free of charge).
export const checkPlace = (s, { itemId, x, y, rot = 0, moveId = null }) => placementCheck(s, { itemId, x, y, rot, id: moveId });

// Which placed things an item at (x, y, rot) would boost, and which boosts a new desk there would receive.
// { gives: { key, value, count, empty, to, ids, radius } | null, receives: [{ itemId, key, value }], texts }.
// texts holds the sim's words for the real payout, or nothing when there is none.
export function adjacencyPreview(s, { itemId, x, y, rot = 0, moveId = null }) {
  const { links, effects } = simPreview(s, { itemId, x, y, rot, id: moveId });
  const text = effects.map((e) => (e.key === 'crunchStrain' ? crunchWords(e.delta) : e.text)).join('; ');
  return { ...fromLinks(s, itemId, links, moveId ?? 'preview'), texts: text ? [text] : [] };
}

// The sim's suggested spot { x, y, rot } for a new item, or null when it can't be placed anywhere.
export function firstFit(s, itemId) {
  const spot = suggestPlacement(s, itemId);
  return spot && checkPlace(s, { itemId, ...spot }).ok ? spot : null;
}

function fromLinks(s, itemId, links, candId) {
  const byId = new Map(placedOf(s).map((p) => [p.id, p]));
  const adj = CATALOG[itemId]?.adjacency;
  const out = { gives: null, receives: [] };
  const given = links.filter((l) => l.sourceId === candId);
  if (adj || given.length) {
    const ids = [...new Set(given.map((l) => l.targetId))];
    const first = given[0];
    const toItem = first?.target === 'item' ? byId.get(first.targetId)?.itemId : adj?.to;
    out.gives = {
      key: first?.key ?? adj?.key, value: first?.value ?? adj?.value, count: ids.length,
      empty: new Set(given.filter((l) => l.paid === false).map((l) => l.targetId)).size,
      to: toItem ? CATALOG[toItem]?.name ?? toItem : 'desk', ids, radius: adj?.radius ?? 1,
    };
  }
  for (const l of links) {
    if (l.targetId !== candId) continue;
    out.receives.push({ itemId: byId.get(l.sourceId)?.itemId ?? null, key: l.key, value: l.value });
  }
  return out;
}
