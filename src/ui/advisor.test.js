import { describe, it, expect, vi } from 'vitest';
import { advice } from '../sim/advisors.js';
import { panelModel } from './advisor.js';

vi.mock('../sim/advisors.js', async (load) => ({ ...(await load()), advice: vi.fn() }));

const line = (key, since) => ({ key, advisor: 'cfo', severity: 2, tier: 2, since, text: key });

describe('advisor panel', () => {
  it('shows one notice with no Earlier list when there is only one', () => {
    advice.mockReturnValue([line('runway', 3)]);
    const m = panelModel({ week: 10 });
    expect(m.main.key).toBe('runway');
    expect(m.earlier).toEqual([]);
  });

  it('leads with the most recent notice and lists the rest as Earlier', () => {
    advice.mockReturnValue([line('old', 2), line('new', 9), line('mid', 5)]);
    const m = panelModel({ week: 10 });
    expect(m.main.key).toBe('new');
    expect(m.earlier.map((x) => x.key)).toEqual(['mid', 'old']);
    expect(panelModel({ week: 10 }, 'old').main.key).toBe('old');
  });

  it('falls back to the all-clear line, alone', () => {
    advice.mockReturnValue([{ key: 'fine', advisor: 'tech', severity: 1, text: 'No fires.' }]);
    const m = panelModel({ week: 10 });
    expect(m.main.key).toBe('fine');
    expect(m.earlier).toEqual([]);
  });
});
