import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { dispatch, ambitionStatus, placementCheck } from '../../src/sim/index.js';
import { makeCtx } from '../../src/sim/registry.js';
import { ambitionSystem } from '../../src/sim/ambition.js';
import { setMission } from '../../src/sim/purpose.js';
import { footprintCells, pathsClear, layoutOf, seatTile, desksOf, upgradeProblem } from '../../src/sim/office.js';
import { itemBonus } from '../../src/sim/bonus.js';
import { B } from '../../src/sim/balance.js';
import { ITEMS } from '../../src/data/items.js';
import { OFFICE_STAGES } from '../../src/data/office.js';
import { classicGame, addProduct, expectFail, passOfficeGates } from './helpers.js';

beforeEach(() => { B.ambition.enabled = true; });
afterEach(() => { B.ambition.enabled = false; });

const PIECE = 'ambition_piece';
const pieces = (s) => s.office.placed.filter((p) => p.itemId === PIECE);
const put = (s, itemId, x, y, rot = 0) => { const p = { id: `t${s.office.placed.length}`, itemId, level: 1, x, y, rot }; s.office.placed.push(p); return p; };

// A company on this office stage whose next week brings it the first step of "customers trust".
function ready(stage = 0, placed = []) {
  const s = classicGame();
  s.week = 400;
  s.era = { id: 'agents', since: 0 };
  s.cash = 1e8;
  addProduct(s, { model: null, angle: 'web', customers: 60000, mrr: 1_300_000 });
  s.goals.mrr_1m = { done: true, week: 400 };
  s.officeStage = stage;
  s.office = { ...s.office, stage, placed: [] };
  for (const [itemId, x, y, rot] of placed) put(s, itemId, x, y, rot);
  setMission(s, 'trust');
  s.products[0].customers = 200000;
  return s;
}
function week(s) {
  s.week++;
  const ctx = makeCtx(s);
  ambitionSystem(ctx);
  return ctx.events;
}
// Every free 2 by 2 spot filled with plants, but for the tiles left open.
function fill(s, open = []) {
  const { w, h } = OFFICE_STAGES[s.officeStage].grid;
  const keep = new Set(open.map(String));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!keep.has(String([x, y])) && placementCheck(s, { itemId: 'plant', x, y }).ok) put(s, 'plant', x, y);
  }
}

describe('the office piece of what the company is for', () => {
  it('stands from the first step on, once, before the step is told', () => {
    const s = ready();
    expect(pieces(s)).toEqual([]);
    expect(ambitionStatus(s).noRoom).toBe(false);
    const cash = s.cash;
    let seen = null;
    s.week++;
    const ctx = makeCtx(s);
    const { emit } = ctx;
    ctx.emit = (e) => { if (e.type === 'ambitionStep') seen = pieces(s).length; emit(e); };
    ambitionSystem(ctx);
    expect(seen).toBe(1);
    expect(pieces(s)).toEqual([{ id: expect.any(String), itemId: PIECE, level: 1, x: 0, y: 0, rot: 0 }]);
    expect(s.cash - cash).toBe(s.ambition.steps[1].paid);
    expect(ambitionStatus(s).noRoom).toBe(false);
    for (let i = 0; i < 60; i++) week(s);
    expect(s.ambition.stage).toBeGreaterThan(1);
    expect(pieces(s)).toHaveLength(1);
  });

  it('takes the spot nearest the back corner that can be seen and walked up to', () => {
    // A plant beside each nearer spot covers one of the tiles in front of it.
    const s = ready(1, [['plant', 2, 1], ['plant', 4, 1]]);
    week(s);
    const [p] = pieces(s);
    const taken = new Set(s.office.placed.flatMap((o) => footprintCells(o.itemId, o.x, o.y, o.rot)).map(String));
    for (const t of [[p.x + 2, p.y], [p.x + 2, p.y + 1], [p.x, p.y + 2], [p.x + 1, p.y + 2]]) expect(taken.has(String(t)), String(t)).toBe(false);
    expect([p.x, p.y]).toEqual([0, 2]);
  });

  it('takes the nearest free spot when none can be walked up to', () => {
    const s = ready();
    fill(s, [[2, 0], [3, 0], [2, 1], [3, 1], [4, 5], [4, 4]]);
    week(s);
    expect(pieces(s)).toMatchObject([{ x: 2, y: 0 }]);
  });

  it('keeps the door clear and every desk within reach', () => {
    const s = ready(0, [['desk', 0, 0, 0], ['desk', 1, 0, 0], ['desk', 4, 2, 0]]);
    week(s);
    expect(pieces(s)).toHaveLength(1);
    expect(pathsClear(layoutOf(s), s.office.placed)).toBe(true);
    const { door } = OFFICE_STAGES[0];
    const cells = pieces(s).flatMap((p) => footprintCells(PIECE, p.x, p.y, p.rot)).map(String);
    expect(cells).not.toContain(String([door.x, door.y]));
    for (const d of desksOf(s.office.placed)) expect(cells).not.toContain(String(seatTile(d)));
  });

  it('can be moved for free, and nothing else', () => {
    const s = ready();
    expectFail(expect, dispatch, s, { type: 'placeItem', itemId: PIECE, x: 0, y: 0, rot: 0 }, 'Not available');
    week(s);
    const [p] = pieces(s);
    // The first action after so good a week also pays the goals it met.
    dispatch(s, { type: 'moveItem', id: p.id, x: 4, y: 3, rot: 0 });
    const cash = s.cash;
    expect(dispatch(s, { type: 'moveItem', id: p.id, x: 5, y: 3, rot: 1 }).ok).toBe(true);
    expect(pieces(s)).toMatchObject([{ id: p.id, x: 5, y: 3, rot: 1 }]);
    expect(upgradeProblem(s, pieces(s)[0])).toBe('Nothing to upgrade');
    expectFail(expect, dispatch, s, { type: 'upgradeItem', id: p.id }, 'Nothing to upgrade');
    expectFail(expect, dispatch, s, { type: 'sellItem', id: p.id }, 'This one stays');
    expect(s.cash).toBe(cash);
    week(s);
    expect(pieces(s)).toMatchObject([{ x: 5, y: 3 }]);
  });

  it('changes no bonus', () => {
    const s = ready();
    const keys = [...new Set(Object.values(ITEMS).flatMap((i) => [...i.effects.flatMap((e) => Object.keys(e)), i.adjacency?.key]).filter(Boolean))];
    const before = keys.map((k) => itemBonus(s, k));
    week(s);
    expect(pieces(s)).toHaveLength(1);
    expect(keys.map((k) => itemBonus(s, k))).toEqual(before);
  });

  it('waits while there is no room, and comes as soon as something is sold or moved', () => {
    for (const how of ['sell', 'move', 'week']) {
      const s = ready();
      fill(s, [[6, 0], [6, 1], [7, 0], [7, 1]]);
      // The one plant that leaves a 2 by 2 spot when it goes.
      const last = put(s, 'plant', 7, 1);
      expect(week(s).map((e) => e.type)).toContain('ambitionStep');
      expect(pieces(s)).toEqual([]);
      expect(ambitionStatus(s).noRoom).toBe(true);
      expect(ambitionStatus(s, 'craft').noRoom).toBe(false);
      week(s);
      expect(pieces(s)).toEqual([]);
      if (how === 'sell') expect(dispatch(s, { type: 'sellItem', id: last.id }).ok).toBe(true);
      else if (how === 'move') {
        s.office.placed = s.office.placed.filter((p) => !(p.x === 4 && p.y === 5));
        expect(dispatch(s, { type: 'moveItem', id: last.id, x: 4, y: 5, rot: 0 }).ok).toBe(true);
      } else {
        s.office.placed = s.office.placed.filter((p) => p !== last);
        week(s);
      }
      expect(pieces(s), how).toMatchObject([{ x: 6, y: 0 }]);
      expect(ambitionStatus(s).noRoom).toBe(false);
    }
  });

  it('is placed anew after an office move, once the rest stands, and stays put in an expansion', () => {
    const s = ready();
    week(s);
    const [before] = pieces(s);
    dispatch(s, { type: 'moveItem', id: before.id, x: 6, y: 4, rot: 0 });
    put(s, 'couch', 0, 0);
    const cash = s.cash;
    passOfficeGates(s);
    expect(dispatch(s, { type: 'upgradeOffice' }).ok).toBe(true);
    expect(pieces(s)).toHaveLength(1);
    expect(pieces(s)[0].id).toBe(before.id);
    expect(s.office.placed.some((p) => p.itemId === 'couch')).toBe(true);
    expect(pathsClear(layoutOf(s), s.office.placed)).toBe(true);
    expect(cash - s.cash).toBeGreaterThan(0);
    const again = ready(2);
    week(again);
    dispatch(again, { type: 'moveItem', id: pieces(again)[0].id, x: 9, y: 9, rot: 0 });
    while (again.staff.length < 40) again.staff.push({ ...again.staff[0], id: `x${again.staff.length}`, deskId: null });
    expect(dispatch(again, { type: 'upgradeOffice' }).ok).toBe(true);
    expect(again.office.expansion).toBe(1);
    expect(pieces(again)).toMatchObject([{ x: 9, y: 9 }]);
  });

  it('goes with a change of mind, and comes back with the next first step', () => {
    const s = ready();
    week(s);
    s.ambition.freeChange = true;
    expect(dispatch(s, { type: 'changeAmbition', id: 'growth' }).ok).toBe(true);
    expect(pieces(s)).toEqual([]);
    expect(ambitionStatus(s).noRoom).toBe(false);
    week(s);
    expect(pieces(s)).toEqual([]);
    for (const a of Object.values(s.automation)) a.level = 1;
    week(s);
    expect(s.ambition.stage).toBe(1);
    expect(pieces(s)).toHaveLength(1);
  });

  it('is an item no list of things to buy has', () => {
    expect(ITEMS[PIECE]).toMatchObject({ kind: 'ambition', costs: [0], effects: [{}], adjacency: null, footprint: { w: 2, h: 2 }, onlyEras: [], unique: true });
  });
});
