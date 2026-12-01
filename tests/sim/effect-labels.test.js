import { describe, it, expect } from 'vitest';
import { ITEMS } from '../../src/data/items.js';
import { ITEM_EFFECT_LABELS } from '../../src/data/effects-map.js';
import { EFFECT_LABEL, adjacencyPreview, seatTile, desksOf } from '../../src/sim/office.js';
import { B } from '../../src/sim/balance.js';
import { game, addStaff, addDesks } from './helpers.js';

// Every key an item can carry: its level effects and its adjacency bonus.
const itemKeys = () => {
  const keys = new Set();
  for (const it of Object.values(ITEMS)) {
    for (const e of it.effects ?? []) for (const k of Object.keys(e)) keys.add(k);
    if (it.adjacency) keys.add(it.adjacency.key);
  }
  return [...keys].sort();
};
const RAW_KEY = /\b[a-z]+[A-Z][A-Za-z]*\b/;

describe('issue #2025: item effect keys never reach the player raw', () => {
  it('every item effect and adjacency key has a placement preview label', () => {
    expect(itemKeys().filter((k) => !EFFECT_LABEL[k])).toEqual([]);
  });

  it('every item effect and adjacency key has an effects report label', () => {
    expect(itemKeys().filter((k) => !ITEM_EFFECT_LABELS[k])).toEqual([]);
  });

  it('labels are words, not keys', () => {
    for (const map of [EFFECT_LABEL, ITEM_EFFECT_LABELS]) {
      for (const [k, v] of Object.entries(map)) expect(v, k).not.toMatch(RAW_KEY);
    }
  });

  it('no item placed next to a row of seated desks previews a raw key', () => {
    const s = game(1);
    s.staff = [];
    s.office.placed = s.office.placed.filter((p) => p.itemId !== 'desk');
    addDesks(s, 3);
    for (let i = 0; i < 3; i++) addStaff(s, 'engineer', 'mid', { remote: false });
    const [x, y] = seatTile(desksOf(s.office.placed)[0]);
    for (const itemId of Object.keys(ITEMS)) {
      for (const [dx, dy] of [[0, 1], [0, 2], [1, 1], [-1, 1]]) {
        const p = adjacencyPreview(s, { itemId, x: x + dx, y: y + dy, rot: 0 });
        expect(p.text, itemId).not.toMatch(RAW_KEY);
        for (const l of p.links) expect(l.text, itemId).not.toMatch(RAW_KEY);
      }
    }
  });
});

describe('issue #2025: the water cooler preview says what the cooler does', () => {
  function office(n) {
    const s = game(1);
    s.staff = [];
    s.office.placed = s.office.placed.filter((p) => p.itemId !== 'desk');
    addDesks(s, 3);
    for (let i = 0; i < n; i++) addStaff(s, 'engineer', 'mid', { remote: false });
    const [x, y] = seatTile(desksOf(s.office.placed)[0]);
    return { s, at: { itemId: 'water_cooler', x, y: y + 1, rot: 0 } };
  }
  const share = () => `${Math.round(B.cooler.share * 100)}%`;

  it('with two or more people in reach: the weekly share of the gap, the same words as the item card', () => {
    const { s, at } = office(3);
    const p = adjacencyPreview(s, at);
    expect(p.text).toBe(`Weekly: closes ${share()} of the gap to the group's expert for 3 people nearby`);
    expect(p.effects).toEqual([expect.objectContaining({ key: 'knowledgeShare', delta: B.cooler.share })]);
  });

  it('with one person in reach: says it needs two', () => {
    const { s, at } = office(1);
    expect(adjacencyPreview(s, at).text)
      .toBe(`Weekly: closes ${share()} of the gap to the group's expert once 2+ people sit within ${B.cooler.radius} tiles (1 nearby, 2 empty desks)`);
  });

  it('per-desk links say the weekly share too, not a percent bonus', () => {
    const { s, at } = office(3);
    const links = adjacencyPreview(s, at).links;
    expect(links.length).toBeGreaterThan(0);
    for (const l of links) expect(l.text).toBe(`closes ${share()} of the gap to the group's expert each week`);
  });
});

describe('issue #2025: a desk placed by a water cooler', () => {
  it('says it joins the crowd, with no percent bonus', () => {
    const s = game(1);
    s.staff = [];
    s.office.placed = s.office.placed.filter((p) => p.itemId !== 'desk');
    addDesks(s, 1);
    addStaff(s, 'engineer', 'mid', { remote: false });
    const [x, y] = seatTile(desksOf(s.office.placed)[0]);
    s.office.placed.push({ id: 'wc1', itemId: 'water_cooler', level: 1, x, y: y + 1, rot: 0 });
    const p = adjacencyPreview(s, { itemId: 'desk', x: x + 2, y, rot: 0 });
    expect(p.links.some((l) => l.key === 'knowledgeShare')).toBe(true);
    expect(p.text).toContain(`Water cooler in reach: closes ${Math.round(B.cooler.share * 100)}% of the gap to the group's expert each week`);
    expect(p.text).not.toMatch(/knowledgeShare|shared know-how/);
  });
});
