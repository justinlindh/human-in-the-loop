import { describe, expect, it } from 'vitest';
import { splitUnlocks, pipToast, officePipText } from './unlockPips.js';

const item = (key, menuId = 'build', menuLabel = 'Build') => ({ key, menuId, menuLabel });

describe('unlock pips', () => {
  it('a small unlock gets a pip and one toast, a new system keeps its card', () => {
    const { card, pip } = splitUnlocks([item('paths', 'staff', 'Staff'), item('marketing', 'marketing', 'Marketing')], null);
    expect(card.map((i) => i.key)).toEqual(['marketing']);
    expect(pip.map((i) => i.key)).toEqual(['paths']);
    expect(pipToast(pip, () => 'Career paths').text).toBe("New: Career paths. It's in Staff.");
    expect(pipToast([{ key: 'x', menuId: null, menuLabel: null }], () => 'Thing').text).toBe('New: Thing.');
    expect(pipToast([item('a', 'policies', 'Policies')], () => 'New policy: Crunch Mode').text).toBe("New policy: Crunch Mode. It's in Policies.");
    expect(pipToast([item('a'), item('b')], () => '').text).toMatch(/^2 new things/);
    expect(pipToast([], () => '')).toBeNull();
  });
  it('the first Research, Ops and Standups keep their cards', () => {
    const out = splitUnlocks([item('research'), item('ops', 'ops', 'Ops'), item('standups', 'policies', 'Policies')], null);
    expect(out.card).toHaveLength(3);
    expect(out.pip).toEqual([]);
  });
  it('an era card keeps everything', () => {
    expect(splitUnlocks([item('paths', 'staff', 'Staff')], { eraId: 'chatgbt' })).toEqual({ card: [item('paths', 'staff', 'Staff')], pip: [] });
  });
  it('new office items get one toast naming them, or counting them', () => {
    expect(officePipText([])).toBeNull();
    expect(officePipText(['Trophy Case'])).toBe('New in the Office: Trophy Case. Look for the New pip.');
    expect(officePipText(['A', 'B', 'C', 'D'])).toBe('4 new things to place in the Office. Look for the New pip.');
  });
});
