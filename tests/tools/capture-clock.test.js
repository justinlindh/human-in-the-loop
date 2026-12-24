import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// capture.js runs on import, so its page clock is taken from the source, as the page receives it.
const source = readFileSync(new URL('../../scripts/capture.js', import.meta.url), 'utf8');
const shim = source.slice(source.indexOf('function shim('), source.indexOf('async function serve('));

function page(setup) {
  const log = [];
  const ctx = vm.createContext({ log, performance: {}, console: { error: (e) => log.push(`error: ${e.message}`) }, document: { getAnimations: () => [] } });
  ctx.window = ctx;
  vm.runInContext(`${shim}\nshim({ fps: 30, seed: 1 });`, ctx);
  vm.runInContext(setup, ctx);
  return () => { ctx.__capture.frame(); return log.splice(0); };
}

describe('the capture page clock', () => {
  it('does not run a frame callback cancelled earlier in the same frame', () => {
    const frame = page(`
      let second;
      requestAnimationFrame(() => { log.push('first'); cancelAnimationFrame(second); });
      second = requestAnimationFrame(() => log.push('second'));
      requestAnimationFrame(() => log.push('third'));
    `);
    expect(frame()).toEqual(['first', 'third']);
  });

  it('does not run a timeout cleared by an earlier one in the same frame', () => {
    const frame = page(`
      let later;
      setTimeout(() => { log.push('first'); clearTimeout(later); }, 0);
      later = setTimeout(() => log.push('later'), 0);
    `);
    expect(frame()).toEqual(['first']);
  });
});
