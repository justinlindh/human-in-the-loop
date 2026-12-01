import { describe, it, expect } from 'vitest';
import { runCases } from '../../blender/checks/loop-run.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// A case that logs a line after `ms` and returns `bad`.
const after = (ms, bad, line = bad ? 'LOOP FAIL x' : 'LOOP ok x') => async (log) => { await wait(ms); log(line); return bad; };
const run = async (cases, opts = {}) => {
  const lines = [];
  const failed = await runCases(cases, { jobs: 4, start: async (w) => w, print: (l) => lines.push(l), ...opts });
  return { failed, lines };
};

describe('loop check case runner', () => {
  it('keeps every failure when cases finish side by side', async () => {
    // The slow passing cases end last, after the failing ones have been counted.
    const { failed } = await run([after(40, 0), after(5, 1), after(10, 1), after(30, 0)]);
    expect(failed).toBe(2);
  });

  it('counts a case that prints LOOP FAIL, whatever it returns, and one that throws', async () => {
    const { failed, lines } = await run([after(1, 0, 'LOOP FAIL printed'), async () => { throw new Error('boom'); }, after(1, 0)]);
    expect(failed).toBe(2);
    expect(lines).toEqual(['LOOP FAIL printed', 'LOOP FAIL check 2: boom', 'LOOP ok x']);
  });

  it('counts a failed case once, however many failures it reports', async () => {
    const { failed } = await run([async (log) => { log('LOOP FAIL one'); log('LOOP FAIL two'); return 2; }]);
    expect(failed).toBe(1);
  });

  it('prints in the cases\' order, starting them in the order given', async () => {
    const began = [];
    const named = (name, ms) => async (log) => { began.push(name); await wait(ms); log(name); };
    const { lines } = await run([named('a', 20), named('b', 1), named('c', 1)], { jobs: 1, order: [2, 0, 1] });
    expect(began).toEqual(['c', 'a', 'b']);
    expect(lines).toEqual(['a', 'b', 'c']);
  });
});
