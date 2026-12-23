import { B } from './balance.js';
import { ITEMS } from '../data/items.js';
import { RESEARCH } from '../data/research.js';
import { footprintCells, seatTile, desksOf, occupiedDesks } from './office.js';

const ADJACENCY_KEYS = new Set(Object.values(ITEMS).filter((it) => it.adjacency).map((it) => it.adjacency.key));

// The office robot pays nothing while it's broken.
const robotBroken = (state) => state.robot?.status === 'broken';
const robotWorking = (state) => (robotBroken(state) ? null : state.office.placed.find((p) => p.itemId === 'office_robot') ?? null);

const near = (cells, [x, y], radius) => cells.some(([cx, cy]) => Math.max(Math.abs(cx - x), Math.abs(cy - y)) <= radius);

// Every adjacency bonus in a layout: { sourceId, targetId, target: 'desk'|'item', key, value, paid }.
// A desk link pays only when the desk's id is in `occupied` (a Set of desk ids someone sits at). Distance is
// Chebyshev, from any tile of the source to the desk's seat tile, or to any tile of the other item.
export function adjacencyLinks(placed, occupied) {
  const links = [];
  const desks = desksOf(placed);
  for (const src of placed) {
    const adj = ITEMS[src.itemId]?.adjacency;
    if (!adj) continue;
    const cells = footprintCells(src.itemId, src.x, src.y, src.rot);
    if (adj.to) {
      for (const other of placed) {
        if (other === src || other.itemId !== adj.to) continue;
        const otherCells = footprintCells(other.itemId, other.x, other.y, other.rot);
        if (otherCells.some((c) => near(cells, c, adj.radius))) {
          links.push({ sourceId: src.id, targetId: other.id, target: 'item', key: adj.key, value: adj.value, paid: true });
        }
      }
    } else {
      for (const d of desks) {
        if (near(cells, seatTile(d), adj.radius)) {
          links.push({ sourceId: src.id, targetId: d.id, target: 'desk', key: adj.key, value: adj.value, paid: occupied.has(d.id) });
        }
      }
    }
  }
  return links;
}

// Adjacency for a key: paid desk links averaged over staff, plus item-to-item links.
// A working office robot at level 2 or more waters the plants, so Potted Plant links pay B.robot.plantBoost.
// The boombox's links pay only while the radio is on.
function adjacencyBonus(state, key) {
  let desk = 0;
  let item = 0;
  const robot = robotWorking(state);
  const watered = robot && robot.level >= 2 ? new Set(state.office.placed.filter((p) => p.itemId === 'plant').map((p) => p.id)) : null;
  const silent = state.radio?.on ? null : state.office.placed.find((p) => p.itemId === 'boombox')?.id;
  for (const l of adjacencyLinks(state.office.placed, occupiedDesks(state))) {
    if (l.key !== key || !l.paid || (silent && l.sourceId === silent)) continue;
    const value = watered?.has(l.sourceId) ? l.value * B.robot.plantBoost : l.value;
    if (l.target === 'desk') desk += value;
    else item += value;
  }
  return item + (state.staff.length ? desk / state.staff.length : 0);
}

// itemBonus depends only on the layout, item levels, who sits where, headcount and the radio; results are reused
// until any of those change. The check compares a flat snapshot of those fields value by value, which costs
// no allocation while nothing has changed (itemBonus runs once per person in several weekly systems).
// Kept per office, so a what-if copy of the company ({ ...state, ops }) shares its original's results.
const bonusCache = new WeakMap();
function sameLayout(state, snap) {
  const { placed } = state.office;
  const { staff } = state;
  if (snap.length !== 3 + placed.length * 5 + staff.length || snap[0] !== placed.length || snap[1] !== robotBroken(state) || snap[2] !== !!state.radio?.on) return false;
  let i = 3;
  for (const it of placed) {
    if (snap[i] !== it.id || snap[i + 1] !== it.level || snap[i + 2] !== it.x || snap[i + 3] !== it.y || snap[i + 4] !== it.rot) return false;
    i += 5;
  }
  for (const p of staff) if (snap[i++] !== (p.deskId ?? null)) return false;
  return true;
}
function layoutSnapshot(state) {
  const snap = [state.office.placed.length, robotBroken(state), !!state.radio?.on];
  for (const it of state.office.placed) snap.push(it.id, it.level, it.x, it.y, it.rot);
  for (const p of state.staff) snap.push(p.deskId ?? null);
  return snap;
}

// Placed items' effects for a key at their current levels, plus adjacency. The best copy of an item
// counts in full and a second copy at half. No stack of items moves a single effect by more than half.
export function itemBonus(state, key) {
  let entry = bonusCache.get(state.office);
  if (!entry || !sameLayout(state, entry.snap)) { entry = { snap: layoutSnapshot(state), values: new Map() }; bonusCache.set(state.office, entry); }
  if (!entry.values.has(key)) entry.values.set(key, computeItemBonus(state, key));
  return entry.values.get(key);
}

function computeItemBonus(state, key) {
  const byItem = {};
  const broken = robotBroken(state);
  for (const it of state.office.placed) if (!(broken && it.itemId === 'office_robot')) (byItem[it.itemId] ??= []).push(it.level);
  let total = 0;
  for (const [itemId, levels] of Object.entries(byItem)) {
    levels.sort((a, b) => b - a).slice(0, 2).forEach((level, i) => {
      total += (ITEMS[itemId]?.effects[level - 1]?.[key] ?? 0) * (i === 0 ? 1 : B.itemSecondCopy);
    });
  }
  if (ADJACENCY_KEYS.has(key)) total += adjacencyBonus(state, key);
  return Math.max(-B.itemBonusCap, Math.min(B.itemBonusCap, total));
}

// Sum of finished research effects for a key.
export function researchBonus(state, key) {
  let total = 0;
  for (const id of state.research.done) total += RESEARCH[id]?.effect[key] ?? 0;
  return total;
}

// Items plus research, for keys both can touch.
export const perk = (state, key) => itemBonus(state, key) + researchBonus(state, key);
