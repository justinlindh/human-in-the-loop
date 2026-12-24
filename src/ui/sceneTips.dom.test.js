// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createSceneTips } from './sceneTips.js';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.replaceChildren(); });

it('shows no hover tip once the person is pressed', () => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (fn) => { fn(); return 0; });
  const scene = document.createElement('canvas');
  scene.id = 'scene';
  document.body.append(scene);
  const tooltips = { showScene: vi.fn(), hide: vi.fn(), sceneBy: null };
  createSceneTips({ tooltips, getState: () => ({}), isBlocked: () => false, getRenderer: () => ({ pick: () => ({ kind: 'staff', id: 's1' }) }) });
  const pointer = (type) => scene.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'mouse' }));
  pointer('pointermove');
  vi.advanceTimersByTime(100);
  pointer('pointerdown');
  pointer('pointerup');
  pointer('pointermove');
  vi.advanceTimersByTime(1000);
  expect(tooltips.showScene).not.toHaveBeenCalled();
});
