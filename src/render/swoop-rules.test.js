import { describe, it, expect } from 'vitest';
import { createSwoopRules, SWOOP_GAP_S } from './swoop-rules.js';

const game = (id = 1) => { const r = createSwoopRules(); r.setGame(id); return r; };

describe('which moments get a swoop', () => {
  it('films the printer and the first launch once in a game, and again in the next', () => {
    const r = game();
    for (const kind of ['printer_jam', 'launch']) {
      r.tick(SWOOP_GAP_S);
      expect(r.want(kind)).toBe(true);
      r.played(kind);
      r.tick(SWOOP_GAP_S);
      expect(r.want(kind)).toBe(false);
    }
    r.setGame(2);
    for (const kind of ['printer_jam', 'launch']) expect(r.want(kind)).toBe(true);
  });

  it('films every office move', () => {
    const r = game();
    for (let i = 0; i < 2; i++) { expect(r.want('office_move')).toBe(true); r.played('office_move'); }
  });

  it('leaves ten minutes of play between swoops, which the office move and the first launch ignore', () => {
    const r = game();
    r.played('office_move');
    r.tick(SWOOP_GAP_S - 1);
    expect(r.want('printer_jam')).toBe(false);
    expect(r.want('office_move')).toBe(true);
    expect(r.want('launch')).toBe(true);
    r.tick(1);
    expect(r.want('printer_jam')).toBe(true);
  });

  it('films nothing it has no rule for', () => {
    expect(game().want('standup')).toBe(false);
  });
});
