// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGameOver } from './gameover.js';
import { pReset, pTick } from './pclock.js';
import { createGame } from '../sim/state.js';

const ending = (phase, extra = {}) => window.dispatchEvent(new CustomEvent('hitl:ending', { detail: { phase, ...extra } }));

function setup() {
  const layer = document.createElement('div');
  const onHold = vi.fn();
  const sfx = vi.fn();
  const gameover = createGameOver({ layer, controls: {}, sfx, onHold });
  const state = createGame({ seed: 1 });
  state.gameOver = { won: false, reason: 'runway', score: 10, epilogue: [] };
  return { layer, gameover, state, onHold, sfx };
}

describe('the score screen and the filmed end of a run', () => {
  beforeEach(() => pReset());

  it('opens at once when nothing is filmed', () => {
    const { gameover, state } = setup();
    gameover.update(state);
    expect(gameover.open).toBe(true);
  });

  it('waits for the wide view, then a beat, with its sound', () => {
    const { layer, gameover, state, onHold, sfx } = setup();
    ending('start');
    expect(onHold).toHaveBeenCalled();
    gameover.update(state);
    expect(gameover.open).toBe(false);
    expect(layer.classList.contains('ended')).toBe(false);
    expect(sfx).not.toHaveBeenCalled();
    ending('wide', { skipped: false });
    gameover.update(state);
    expect(gameover.open).toBe(false);
    pTick(800);
    gameover.update(state);
    expect(gameover.open).toBe(true);
    expect(sfx).toHaveBeenCalledWith('gameover');
  });

  it('opens at once when the shot is skipped', () => {
    const { gameover, state } = setup();
    ending('start');
    ending('wide', { skipped: true });
    gameover.update(state);
    expect(gameover.open).toBe(true);
  });

  it('opens anyway when the wide view never comes', () => {
    const { gameover, state } = setup();
    ending('start');
    pTick(11999);
    gameover.update(state);
    expect(gameover.open).toBe(false);
    pTick(1);
    gameover.update(state);
    expect(gameover.open).toBe(true);
  });

  it('does not wait in a hidden tab', () => {
    const { gameover, state } = setup();
    ending('start');
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    gameover.update(state);
    expect(gameover.open).toBe(true);
  });

  it('forgets the wait when another game is on', () => {
    const { gameover, state } = setup();
    ending('start');
    gameover.update(createGame({ seed: 2 }));
    expect(gameover.holding).toBe(false);
    gameover.update(state);
    expect(gameover.open).toBe(true);
  });
});
