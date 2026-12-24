// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createGame } from '../sim/state.js';
import { createSwoop } from '../render/swoop.js';
import { createBuildMode } from './buildmode.js';
import { createSceneTips } from './sceneTips.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterEach(() => { vi.useRealTimers(); document.body.replaceChildren(); });

// The shot is started after the interface has added its listeners, as in the game.
it('the press that ends a filmed shot opens nothing, by mouse or touch, and the next one does', () => {
  vi.useFakeTimers();
  const state = createGame({ seed: 11 });
  state.office.placed.push({ id: 'p1', itemId: 'plant', x: 3, y: 3, rot: 0, level: 1 });
  let hit = null;
  const ctx = { getState: () => state, open: vi.fn(), openModal: vi.fn(() => () => {}), sfx: vi.fn(), isBusy: () => false };
  const renderer = { pick: () => hit, pickPlaced: () => 'p1' };
  const layer = document.createElement('div');
  const scene = document.createElement('canvas');
  scene.id = 'scene';
  document.body.append(layer, scene);
  createBuildMode({ layer, ctx, controls: { renderer } });
  const tooltips = { showScene: vi.fn(), hide: vi.fn(), sceneBy: null };
  createSceneTips({ tooltips, getState: () => state, isBlocked: () => false, getRenderer: () => ({ pick: () => ({ kind: 'staff', id: 's1' }) }) });
  const pointer = (type, pointerType) => scene.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType, button: 0, clientX: 40, clientY: 40 }));
  const swoop = createSwoop({ rig: {} });

  for (const pointerType of ['mouse', 'touch']) {
    for (const target of [null, { kind: 'staff', id: 's1' }]) {
      hit = target;
      swoop.play('launch', [{ t: 0 }]);
      pointer('pointerdown', pointerType);
      vi.advanceTimersByTime(1000);
      pointer('pointerup', pointerType);
      vi.advanceTimersByTime(1000);
      expect(ctx.open).not.toHaveBeenCalled();
      expect(ctx.openModal).not.toHaveBeenCalled();
      expect(tooltips.showScene).not.toHaveBeenCalled();
      swoop.cancel();
    }
  }

  hit = { kind: 'staff', id: 's1' };
  pointer('pointerdown', 'mouse');
  pointer('pointerup', 'mouse');
  expect(ctx.open).toHaveBeenCalledWith('staff', { staffId: 's1' });
});
