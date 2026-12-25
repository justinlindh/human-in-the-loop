// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createSceneTips, sceneTipText } from './sceneTips.js';

vi.mock('./moonshot.js', () => ({ moonshotStatus: (s) => s.lab ?? null }));

it('names the lab behind the curtain and what it has cost', () => {
  const lab = { name: 'Lantern', spent: 1300000, weekly: 50000, waiting: true, next: 'checkin' };
  expect(sceneTipText({ lab }, { kind: 'moonshot', id: 'c1' })).toBe('Project Lantern\n$1.3M spent, $50K a week\nWaiting for your answer');
  expect(sceneTipText({}, { kind: 'moonshot', id: 'c1' })).toBe('');
});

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
