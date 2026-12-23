// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGameOver } from './gameover.js';
import { createSwoopFade } from './swoop.js';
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

describe('the score screen in two parts', () => {
  it('tells how it ended first, then the score, with New Game on both', () => {
    const layer = document.createElement('div');
    const gameover = createGameOver({ layer, controls: {}, sfx: () => {}, parts: () => true });
    const state = createGame({ seed: 1 });
    state.gameOver = { won: false, reason: 'runway', score: 10, epilogue: ['It ended.'] };
    gameover.update(state);
    const card = layer.querySelector('.go-card');
    const names = () => [...card.querySelectorAll('.go-foot button')].map((b) => b.textContent.replace(/[^A-Za-z ]/g, '').trim());
    expect(card.dataset.part).toBe('story');
    expect(names()).toEqual(['See the score', 'New Game']);
    card.querySelector('.go-turn').click();
    expect(card.dataset.part).toBe('score');
    expect(names()).toEqual(['What happened next', 'New Game']);
  });
});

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

  it('keeps the interface away from the end of the shot until the score is up', () => {
    const { layer, gameover, state } = setup();
    const fade = createSwoopFade(layer, () => gameover.open && !gameover.veiled, () => gameover.veiled);
    const swoop = (active) => window.dispatchEvent(new CustomEvent('hitl:swoop', { detail: { active, kind: 'ending' } }));
    ending('start');
    fade.hide();
    swoop(false);
    ending('wide', { skipped: false });
    gameover.update(state);
    fade.update();
    expect(layer.classList.contains('swooping')).toBe(true);
    pTick(800);
    gameover.update(state);
    fade.update();
    expect(gameover.open).toBe(true);
    // The score is only starting to fade in: nothing behind it may show yet.
    expect(layer.classList.contains('swooping')).toBe(true);
    pTick(400);
    fade.update();
    expect(layer.classList.contains('swooping')).toBe(false);
    expect(layer.classList.contains('swoop-back')).toBe(true);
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
