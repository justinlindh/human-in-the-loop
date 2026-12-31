import { describe, it, expect } from 'vitest';
import { createSwoopRules, BIG_SOONER, SCENE_GAP_S, SWOOP_GAP_S } from './swoop-rules.js';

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

  it('films people back from a big training soon after a later launch, but not after the first', () => {
    const r = game();
    r.played('launch_again');
    r.tick(BIG_SOONER.launch_again);
    expect(r.want('training')).toBe(false);
    expect(r.want('training', BIG_SOONER)).toBe(true);
    r.played('launch');
    r.tick(BIG_SOONER.launch_again);
    expect(r.why('training', BIG_SOONER)).toBe('soon after launch');
  });

  it('films every office move', () => {
    const r = game();
    for (let i = 0; i < 2; i++) { expect(r.want('office_move')).toBe(true); r.played('office_move'); }
  });

  it('leaves ten minutes of play between swoops, which the office move and the first launch ignore', () => {
    const r = game();
    r.played('office_move');
    r.tick(SWOOP_GAP_S - 1);
    expect(r.want('goodbye')).toBe(false);
    expect(r.want('office_move')).toBe(true);
    expect(r.want('launch')).toBe(true);
    r.tick(1);
    expect(r.want('goodbye')).toBe(true);
  });

  it('films the printer a minute after any other shot, and starts the ten minutes for the others', () => {
    for (const first of ['y2k', 'office_move', 'launch', 'launch_again', 'goodbye', 'first_alarm', 'ambition', 'training', 'growth_scene']) {
      const r = game();
      r.played(first);
      r.tick(SCENE_GAP_S - 1);
      expect(r.why('printer_jam')).toBe(`soon after ${first}`);
      r.tick(1);
      expect(r.why('printer_jam')).toBe(null);
    }
    const r = game();
    r.played('printer_jam');
    r.tick(SWOOP_GAP_S - 1);
    expect(r.why('goodbye')).toBe('soon after printer_jam');
  });

  it('films the printer in the middle of its own scene, and never within a minute of another one', () => {
    const r = game();
    r.scene('coffee_machine_broke');
    r.tick(SCENE_GAP_S - 1);
    r.scene('printer_jam');
    expect(r.why('printer_jam')).toBe('soon after a scene');
    r.tick(1);
    r.scene('printer_jam');
    expect(r.why('printer_jam')).toBe(null);
    // Its own scene holds back the others, filmed or not.
    expect(r.why('first_alarm')).toBe('soon after a scene');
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
    expect(r.want('goodbye')).toBe(true);
    r.played('goodbye');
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

  it('films one goodbye in a game, never close behind another swoop, a training scene or a staged scene', () => {
    const r = game();
    r.scene();   // an incident nobody staged
    expect(r.want('goodbye')).toBe(true);
    for (const [first, wait] of [[() => r.played('printer_jam'), SWOOP_GAP_S], [() => r.played('training'), SCENE_GAP_S], [() => r.scene('standup'), SCENE_GAP_S]]) {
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

  it('says what keeps a shot from playing, and nothing when it may', () => {
    const r = game();
    expect(r.why('goodbye')).toBe(null);
    r.played('launch');
    r.tick(SWOOP_GAP_S - 1);
    r.played('training');
    expect(r.why('goodbye')).toBe('soon after launch');
    expect(r.why('launch')).toBe('had it');
    r.tick(1);
    expect(r.why('goodbye')).toBe('soon after training');
    r.scene('standup');
    expect(r.why('goodbye')).toBe('soon after a scene');
  });

  it('films one worst incident in a game, a minute after any other shot', () => {
    const r = game();
    r.scene();   // the incident itself
    expect(r.want('first_alarm')).toBe(true);
    for (const first of ['y2k', 'office_move', 'printer_jam', 'launch', 'launch_again', 'goodbye', 'ambition', 'training', 'growth_scene']) {
      r.played(first);
      r.tick(SCENE_GAP_S - 1);
      expect(r.want('first_alarm')).toBe(false);
      r.tick(1);
      expect(r.want('first_alarm')).toBe(true);
    }
    r.played('first_alarm');
    expect(r.want('training')).toBe(false);
    r.tick(SWOOP_GAP_S);
    expect(r.want('first_alarm')).toBe(false);
  });

  it('films no worst incident within a minute of a staged scene, and lets smaller incidents pass', () => {
    const r = game();
    r.tick(10);
    for (let i = 0; i < 5; i++) { r.scene('standup'); r.tick(1); }   // a staged scene, for as long as it lasts
    r.tick(SCENE_GAP_S - 2);
    r.scene();
    expect(r.why('first_alarm')).toBe('soon after a scene');
    r.tick(1);
    r.scene();
    expect(r.why('first_alarm')).toBe(null);
    // A later launch waits for either.
    expect(r.why('launch_again')).toBe('soon after a scene');
    r.setGame(2);
    r.scene('standup');
    expect(r.why('launch_again')).toBe('soon after a scene');
    r.setGame(3);
    expect(r.why('first_alarm')).toBe(null);
  });

  it('films nothing it has no rule for', () => {
    expect(game().want('standup')).toBe(false);
  });
});
