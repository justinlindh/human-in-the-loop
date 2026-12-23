import { describe, it, expect } from 'vitest';
import { runInNewContext } from 'node:vm';
import { SHIM } from '../../blender/checks/loop-page.mjs';

const load = () => {
  const reported = [];
  const window = {};
  runInNewContext(SHIM, { window, performance: {}, reportError: (e) => reported.push(e.message) });
  return { window, reported };
};

describe('loop page virtual time', () => {
  it('reports a throw from a frame or a timer as uncaught and runs the rest', () => {
    const { window, reported } = load();
    const ran = [];
    window.requestAnimationFrame(() => { throw new Error('frame threw'); });
    window.requestAnimationFrame(() => ran.push('frame'));
    window.setTimeout(() => { throw new Error('timer threw'); }, 0);
    window.__frame(1);
    expect(reported).toEqual(['timer threw', 'frame threw']);
    expect(ran).toEqual(['frame']);
  });
});
