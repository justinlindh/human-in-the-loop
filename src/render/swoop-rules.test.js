import { describe, it, expect } from 'vitest';
import { createSwoopRules, SCENE_GAP_S, SWOOP_GAP_S } from './swoop-rules.js';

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

  it('keeps a minute of play between a swoop and a training scene, either way round', () => {
    const r = game();
    expect(r.want('training')).toBe(true);
    r.played('training');
    expect(r.want('printer_jam')).toBe(false);
    expect(r.want('office_move')).toBe(true);
    expect(r.want('launch')).toBe(true);
    r.tick(SCENE_GAP_S);
    expect(r.want('printer_jam')).toBe(true);
    for (const kind of ['printer_jam', 'office_move', 'launch', 'launch_again']) {
      r.played(kind);
      r.tick(SCENE_GAP_S - 1);
      expect(r.want('training')).toBe(false);
      r.tick(1);
      expect(r.want('training')).toBe(true);
    }
  });

  it('keeps a minute of play between a career path or a legend and every other full scene', () => {
    for (const kind of ['printer_jam', 'office_move', 'launch', 'launch_again', 'training', 'growth_scene']) {
      const r = game();
      r.played(kind);
      r.tick(SCENE_GAP_S - 1);
      expect(r.want('growth_scene')).toBe(false);
      r.tick(1);
      expect(r.want('growth_scene')).toBe(true);
    }
    for (const kind of ['printer_jam', 'training']) {
      const r = game();
      r.played('growth_scene');
      r.tick(SCENE_GAP_S - 1);
      expect(r.want(kind)).toBe(false);
      r.tick(1);
      expect(r.want(kind)).toBe(true);
    }
  });

  it('starts no ten minute wait with a training scene', () => {
    const r = game();
    r.played('training');
    r.tick(SCENE_GAP_S);
    expect(r.want('printer_jam')).toBe(true);
  });

  it('films a later launch five minutes after the last one filmed, outside the limit between swoops', () => {
    const r = game();
    for (const kind of ['launch', 'launch_again']) {
      r.played(kind);
      r.tick(299);
      expect(r.want('launch_again')).toBe(false);
      r.tick(1);
      expect(r.want('launch_again')).toBe(true);
    }
    r.setGame(2);
    r.played('launch_again');
    expect(r.want('printer_jam')).toBe(true);
    r.played('printer_jam');
    r.tick(300);
    expect(r.want('launch_again')).toBe(true);
  });

  it('films no later launch within a minute of a big scene', () => {
    const r = game();
    r.scene();
    r.tick(59);
    expect(r.want('launch_again')).toBe(false);
    expect(r.want('launch')).toBe(true);
    r.tick(1);
    expect(r.want('launch_again')).toBe(true);
  });

  it('films one goodbye in a game, never close behind another swoop, a training scene or a big scene', () => {
    const r = game();
    expect(r.want('goodbye')).toBe(true);
    for (const [first, wait] of [[() => r.played('printer_jam'), SWOOP_GAP_S], [() => r.played('training'), SCENE_GAP_S], [() => r.scene(), SCENE_GAP_S]]) {
      first();
      r.tick(wait - 1);
      expect(r.want('goodbye')).toBe(false);
      r.tick(1);
      expect(r.want('goodbye')).toBe(true);
    }
    r.played('goodbye');
    expect(r.want('training')).toBe(false);
    r.tick(SWOOP_GAP_S);
    expect(r.want('goodbye')).toBe(false);
    r.setGame(2);
    expect(r.want('goodbye')).toBe(true);
  });

  it('films one worst incident in a game, never close behind another swoop or a training scene', () => {
    const r = game();
    r.scene();   // the incident itself
    expect(r.want('first_alarm')).toBe(true);
    for (const [first, wait] of [['launch', SWOOP_GAP_S], ['training', SCENE_GAP_S], ['growth_scene', SCENE_GAP_S]]) {
      r.played(first);
      r.tick(wait - 1);
      expect(r.want('first_alarm')).toBe(false);
      r.tick(1);
      expect(r.want('first_alarm')).toBe(true);
    }
    r.played('first_alarm');
    expect(r.want('training')).toBe(false);
    r.tick(SWOOP_GAP_S);
    expect(r.want('first_alarm')).toBe(false);
  });

  it('films nothing it has no rule for', () => {
    expect(game().want('standup')).toBe(false);
  });
});
