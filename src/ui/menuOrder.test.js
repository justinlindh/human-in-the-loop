import { describe, expect, it } from 'vitest';
import { MENU, menuOrder } from './menu.js';

const first = ['build', 'staff', 'office', 'reports'];

describe('Menu bar order', () => {
  it('appends each menu in the week it unlocks, after the ones already on the bar', () => {
    const unlocks = { marketing: 14, 'policy.pair': 9, ops: 40, automation: 60, 'policy.standups': 80 };
    const shown = (u) => menuOrder(u).slice(0, first.length + new Set(Object.keys(u).map((k) => (k.startsWith('policy.') ? 'policies' : k))).size);
    expect(shown({ 'policy.pair': 9 })).toEqual([...first, 'policies']);
    expect(shown({ 'policy.pair': 9, marketing: 14 })).toEqual([...first, 'policies', 'marketing']);
    expect(shown(unlocks)).toEqual([...first, 'policies', 'marketing', 'ops', 'automation']);
  });

  it('keeps the MENU order for unlocks that arrive together, and without unlocks', () => {
    expect(menuOrder({ marketing: 0, standups: 0, ops: 0, models: 0, automation: 0 })).toEqual(MENU.map((m) => m.id));
    expect(menuOrder(undefined)).toEqual(MENU.map((m) => m.id));
  });
});
