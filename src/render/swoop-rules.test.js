import { describe, it, expect } from 'vitest';
import { createSwoopRules, SCENE_GAP_S, SWOOP_GAP_S } from './swoop-rules.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };

describe('which moments get a swoop', () => {
  it('plays the printer in full once in a game, then the ordinary zoom, also after a reload', () => {
    const store = memory(), r = createSwoopRules({ store });
    r.setGame(1);
    expect(r.want('printer_jam')).toBe('full');
    r.played('printer_jam');
    r.tick(SWOOP_GAP_S);
    expect(r.want('printer_jam')).toBe(null);
    const again = createSwoopRules({ store });
    again.setGame(1);
    expect(again.want('printer_jam')).toBe(null);
  });

  it('plays a short one the first time in a later game', () => {
    const store = memory(), r = createSwoopRules({ store });
    r.setGame(1);
    r.played('printer_jam');
    r.setGame(2);
    expect(r.want('printer_jam')).toBe('short');
    r.played('printer_jam');
    r.tick(SWOOP_GAP_S);
    expect(r.want('printer_jam')).toBe(null);
    r.setGame(3);
    expect(r.want('printer_jam')).toBe('short');
  });

  it('swoops at both office moves, in full in the first game and short in later ones', () => {
    const r = createSwoopRules({ store: memory() });
    r.setGame(1);
    for (let i = 0; i < 2; i++) { expect(r.want('office_move')).toBe('full'); r.played('office_move'); }
    r.setGame(2);
    for (let i = 0; i < 2; i++) { expect(r.want('office_move')).toBe('short'); r.played('office_move'); }
  });

  it('leaves ten minutes of play between swoops, which the office move ignores', () => {
    const r = createSwoopRules({ store: memory() });
    r.setGame(1);
    r.played('office_move');
    r.tick(SWOOP_GAP_S - 1);
    expect(r.want('printer_jam')).toBe(null);
    expect(r.want('office_move')).toBe('full');
    r.tick(1);
    expect(r.want('printer_jam')).toBe('full');
  });

  it('keeps a minute of play between a swoop and a training scene, either way round', () => {
    const r = createSwoopRules({ store: memory() });
    r.setGame(1);
    expect(r.sceneReady()).toBe(true);
    r.scenePlayed();
    expect(r.want('printer_jam')).toBe(null);
    expect(r.want('office_move')).toBe('full');
    r.tick(SCENE_GAP_S);
    expect(r.want('printer_jam')).toBe('full');
    r.played('printer_jam');
    expect(r.sceneReady()).toBe(false);
    r.tick(SCENE_GAP_S);
    expect(r.sceneReady()).toBe(true);
  });

  it('plays without storage, and with storage holding something else', () => {
    const broken = { getItem: () => '{oops', setItem: () => { throw new Error('full'); } };
    for (const store of [null, broken]) {
      const r = createSwoopRules({ store });
      r.setGame(1);
      expect(r.want('printer_jam')).toBe('full');
      expect(() => r.played('printer_jam')).not.toThrow();
    }
    expect(createSwoopRules({ store: null }).want('standup')).toBe(null);
  });
});
