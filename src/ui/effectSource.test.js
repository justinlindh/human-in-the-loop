import { describe, it, expect } from 'vitest';
import { groupEffects } from './effects.js';
import { EVENTS } from '../data/events.js';
import { game } from '../../tests/sim/helpers.js';

const withMods = (mods) => {
  const s = game(1);
  s.modifiers = mods.map((m, i) => ({ id: `m${i}`, key: 'output', value: 0.05, untilWeek: s.week + 6, ...m }));
  return s;
};

describe('Active effects name the event they came from', () => {
  it('carries the event title for a modifier whose source is an event id', () => {
    const [id, ev] = Object.entries(EVENTS).find(([, e]) => e.title && !/[{}]/.test(e.title));
    const rows = groupEffects(withMods([{ label: 'Pressure', source: id }]));
    expect(rows).toHaveLength(1);
    expect(rows[0].from).toBe(ev.title);
  });

  it('has no source line for sources that are not events', () => {
    const rows = groupEffects(withMods([{ label: 'The glow of a mug', source: 'incentives' }, { label: 'Untagged' }]));
    expect(rows.map((r) => r.from)).toEqual([null, null]);
  });

  it('never shows a raw placeholder, whatever the event', () => {
    for (const rival of [{ name: 'Rivalco', founderName: 'Pat Founder' }, null]) {
      for (const id of Object.keys(EVENTS)) {
        const s = withMods([{ label: 'X', source: id }]);
        s.rival = rival;
        const [row] = groupEffects(s);
        expect(row.from ?? '').not.toMatch(/[{}]/);
      }
    }
  });

  it('fills the rival from state when the title names one', () => {
    const [id] = Object.entries(EVENTS).find(([, e]) => /^[^{]*\{rival\}[^{]*$/.test(e.title ?? '')) ?? [];
    if (!id) return;
    const s = withMods([{ label: 'X', source: id }]);
    s.rival = { name: 'Rivalco', founderName: 'Pat' };
    expect(groupEffects(s)[0].from).toContain('Rivalco');
  });

  it('keeps the same label from two events as two rows', () => {
    const [a, b] = Object.keys(EVENTS);
    const rows = groupEffects(withMods([{ label: 'Same', source: a }, { label: 'Same', source: b }]));
    expect(rows).toHaveLength(2);
  });
});
