// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/state.js';
import { careerPaths } from '../../sim/index.js';
import { openPathPicker } from './staff.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => { document.body.replaceChildren(); });

describe('career path picker', () => {
  it('offers only the paths the era knows', () => {
    const s = createGame({ seed: 11 });
    s.era = { id: 'pc', since: 0 };
    const p = s.staff[0];
    p.role = 'engineer';
    let body = null;
    openPathPicker({ getState: () => s, act: vi.fn(), sfx: vi.fn(), openModal: (m) => { body = m.body; return () => {}; } }, p.id);
    const names = [...body.querySelectorAll('.pname')].map((x) => x.textContent.replace(/^[^A-Za-z]+/, ''));
    expect(names).toEqual(careerPaths(s, 'engineer').map((x) => x.name));
    expect(names).not.toContain('AI Wrangler');
  });
});
