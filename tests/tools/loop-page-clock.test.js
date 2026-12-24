import { describe, expect, it } from 'vitest';
import vm from 'node:vm';
import { SHIM } from '../../blender/checks/loop-page.mjs';

// The virtual clock in a bare context, with `log` for what ran.
function page(setup) {
  const log = [];
  const ctx = vm.createContext({ log, performance: {}, reportError: (e) => log.push(`error: ${e.message}`) });
  ctx.window = ctx;
  vm.runInContext(SHIM, ctx);
  vm.runInContext(setup, ctx);
  return (frames) => { ctx.__frame(frames); return log.splice(0); };
}

describe('the loop page clock', () => {
  it('does not run a frame callback cancelled earlier in the same frame', () => {
    const frames = page(`
      let second;
      requestAnimationFrame(() => { log.push('first'); cancelAnimationFrame(second); });
      second = requestAnimationFrame(() => log.push('second'));
      requestAnimationFrame(() => log.push('third'));
    `);
    expect(frames(2)).toEqual(['first', 'third']);
  });

  it('does not run a timeout or interval cleared earlier in the same frame', () => {
    const frames = page(`
      let timeout, interval;
      setTimeout(() => { log.push('first'); clearTimeout(timeout); clearInterval(interval); }, 0);
      timeout = setTimeout(() => log.push('timeout'), 0);
      interval = setInterval(() => log.push('interval'), 1);
    `);
    expect(frames(3)).toEqual(['first']);
  });

  it('runs a callback asked for during a frame on the next one', () => {
    const frames = page(`requestAnimationFrame(() => { log.push('a'); requestAnimationFrame(() => log.push('b')); });`);
    expect(frames(1)).toEqual(['a']);
    expect(frames(1)).toEqual(['b']);
  });
});
