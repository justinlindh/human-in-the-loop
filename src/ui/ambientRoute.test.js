import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { gagDetail, incidentDetail, routeAmbient, shippedDetail, ambientDetail } from './ambient.js';

const fake = (claims = true) => {
  const sent = [];
  return { sent, send: (e) => { sent.push(ambientDetail(e)); return claims; }, sendDetail: (d) => { if (!d) return false; sent.push(d); return claims; } };
};
const state = { products: [{ id: 'p1', version: 3, score: 8.4 }, { id: 'p0', version: 1, score: 6 }] };

it('a toast goes to the world only when it has a topic', () => {
  const e = { type: 'toast', topic: 'progress', subjectId: 'p1', text: 'x' };
  const a = fake();
  expect(routeAmbient(a, e, state)).toBe(true);
  expect(a.sent).toEqual([ambientDetail(e)]);
  const b = fake();
  expect(routeAmbient(b, { type: 'toast', text: 'no topic' }, state)).toBe(false);
  expect(b.sent).toEqual([]);
});

it('an unclaimed event comes back false so the caller shows it the usual way', () => {
  expect(routeAmbient(fake(false), { type: 'toast', topic: 'mood', text: 'x' }, state)).toBe(false);
});

it('a gag sends its caption', () => {
  const e = { type: 'quietEvent', eventId: 'printer_jam', subjectId: null };
  const a = fake();
  routeAmbient(a, e, state);
  expect(a.sent).toEqual([gagDetail(e, state)]);
});

it('a quiet event whose prop has a line sends no short bubble; a choice without one still does', () => {
  const jam = (choice) => ({ type: 'quietEvent', eventId: 'printer_jam', subjectId: null, choice });
  const lined = fake();
  expect(routeAmbient(lined, jam(1), state)).toBe(false);
  expect(lined.sent).toEqual([]);
  const bare = fake();
  expect(routeAmbient(bare, jam(0), state)).toBe(true);
  expect(bare.sent).toEqual([gagDetail(jam(0), state)]);
});

it('only minor incidents and their all-clear leave the toast stack', () => {
  const minor = { type: 'incident', severity: 2, productId: 'p1', caught: false };
  const clear = { type: 'incidentResolved', severity: 2, productId: 'p1' };
  const major = { type: 'incident', severity: 4, productId: 'p1', caught: false };
  const a = fake();
  expect(routeAmbient(a, minor, state)).toBe(true);
  expect(routeAmbient(a, clear, state)).toBe(true);
  expect(a.sent).toEqual([incidentDetail(minor), incidentDetail(clear)]);
  expect(routeAmbient(fake(), major, state)).toBe(false);
});

it('a product update shows its shipped bubble; a first launch never does', () => {
  const a = fake();
  expect(routeAmbient(a, { type: 'launch', productId: 'p1' }, state, { prevScore: 9 })).toBe(true);
  expect(a.sent).toEqual([shippedDetail(state.products[0], 9)]);
  expect(routeAmbient(fake(), { type: 'launch', productId: 'p0' }, state)).toBe(false);
  expect(routeAmbient(fake(), { type: 'launch', productId: 'nope' }, state)).toBe(false);
});

it('the game routes its ambient news through routeAmbient, never by hand', () => {
  const src = readFileSync(new URL('./index.js', import.meta.url), 'utf8');
  expect(src).toContain('routeAmbient(');
  expect(src).not.toMatch(/ambient\.(send|sendDetail)\(/);
});
