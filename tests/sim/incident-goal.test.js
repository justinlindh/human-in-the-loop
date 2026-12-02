import { describe, it, expect } from 'vitest';
import { makeCtx } from '../../src/sim/registry.js';
import { checkGoals } from '../../src/sim/goals.js';
import { landIncident, clearOutage } from '../../src/sim/incidents.js';
import { classicGame, addProduct } from './helpers.js';

const goalsOf = (events) => events.filter((e) => e.type === 'goal').map((e) => e.goalId);
const check = (s) => { const c = makeCtx(s); checkGoals(c); return goalsOf(c.events); };
const land = (s, opts) => { const c = makeCtx(s); landIncident(c, { model: null, ...opts }); return c.events; };
const withProduct = () => { const s = classicGame(); addProduct(s, { model: null, angle: 'web' }); return s; };

describe('issue #2166: "Survive an incident" needs an incident the player saw or handled', () => {
  it('an uncaught minor incident that only toasts does not pay it', () => {
    const s = withProduct();
    land(s, { kind: 'data_exfiltration', severity: 3, caught: false });
    expect(s.stats.incidents).toBe(1);
    expect(s.outage).toBeNull();
    expect(check(s)).not.toContain('first_incident');
  });

  it('a caught incident pays it: the team handled it', () => {
    const s = withProduct();
    land(s, { kind: 'data_exfiltration', severity: 2, caught: true });
    expect(check(s)).toContain('first_incident');
  });

  it('an outage pays it once it is fixed, not while it is down', () => {
    const s = withProduct();
    land(s, { kind: 'ransomware', severity: 3, caught: false });
    expect(s.outage).not.toBeNull();
    expect(check(s)).not.toContain('first_incident');
    clearOutage(makeCtx(s), '');
    expect(check(s)).toContain('first_incident');
  });

  it('a severe attack pays it: it came with a decision', () => {
    const s = withProduct();
    land(s, { kind: 'data_exfiltration', severity: 4, caught: false });
    expect(s.outage).toBeNull();
    expect(check(s)).toContain('first_incident');
  });
});
