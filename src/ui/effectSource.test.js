import { describe, it, expect } from 'vitest';
import { groupEffects } from './hud.js';
import { EVENTS } from '../data/events.js';
import { game } from '../../tests/sim/helpers.js';

const withMods = (mods) => {
  const s = game(1);
  s.modifiers = mods.map((m, i) => ({ id: `m${i}`, key: 'output', value: 0.05, untilWeek: s.week + 6, ...m }));
  return s;
};

describe('Active effects name the event they came from', () => {
  it('carries the event title for a modifier whose source is an event id', () => {
    const [id, ev] = Object.entries(EVENTS).find(([, e]) => e.title);
    const rows = groupEffects(withMods([{ label: 'Pressure', source: id }]));
    expect(rows).toHaveLength(1);
    expect(rows[0].from).toBe(ev.title);
  });

  it('has no source line for sources that are not events', () => {
    const rows = groupEffects(withMods([{ label: 'The glow of a mug', source: 'incentives' }, { label: 'Untagged' }]));
    expect(rows.map((r) => r.from)).toEqual([null, null]);
  });

  it('keeps the same label from two events as two rows', () => {
    const [a, b] = Object.keys(EVENTS);
    const rows = groupEffects(withMods([{ label: 'Same', source: a }, { label: 'Same', source: b }]));
    expect(rows).toHaveLength(2);
  });
});
