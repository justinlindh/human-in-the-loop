import { describe, it, expect } from 'vitest';
import { forecastText, costText, worseText, gainText } from './personPage.js';

describe('the person page', () => {
  it('gives no forecast when the game has none, and never says they are safe', () => {
    expect(forecastText({ mood: 'ok' }, null)).toBe(null);
  });

  it('says about how long, and that rest alone will not mend lost meaning', () => {
    expect(forecastText({ mood: 'ok' }, { weeks: 3, why: 'tired' })).toBe('Burns out in about 3 weeks at this rate, and after that they may quit.');
    expect(forecastText({ mood: 'ok', strain: 95 }, null)).toMatch(/may quit/);
    expect(forecastText({ mood: 'ok' }, { weeks: 1, why: 'meaning' })).toMatch(/about 1 week at this rate, and after that they may quit\..*rest alone won't fix that/);
  });

  it('never says a founder may quit', () => {
    const founder = (mood, strain) => ({ mood, strain, founder: true });
    expect(forecastText(founder('burnout'), null)).toBe('Still working, at a fraction of their usual pace.');
    expect(forecastText(founder('ok'), { weeks: 3, why: 'tired' })).toBe('Burns out in about 3 weeks at this rate.');
    expect(forecastText(founder('ok', 95), null)).toBe('Running on empty. Keep this up and they burn out.');
  });

  it('says a burnt-out person is still working', () => {
    expect(forecastText({ mood: 'burnout' }, { weeks: 0, why: 'tired' })).toBe('Still working, at a fraction of their usual pace, and they may quit.');
  });

  it('does not speak of Meaning before the game brings it in', () => {
    const o = { kind: 'off', change: [{ label: 'Energy', from: 16, to: 56, unit: 'points' }, { label: 'Meaning', from: 91, to: 99, unit: 'points' }] };
    expect(gainText(o)).toContain('Meaning');
    expect(gainText(o, false)).not.toContain('Meaning');
    expect(forecastText({ mood: 'ok' }, { weeks: 2, why: 'meaning' }, false)).not.toMatch(/meaning/i);
  });

  it('says which project waits, and by how much', () => {
    const w = { label: 'Weeks left on Legalese', from: 5, to: 6, unit: 'count' };
    expect(worseText({ ...w, project: { id: 'j1', name: 'Legalese', stops: false } })).toBe('Legalese ships 1 week later');
    expect(worseText({ ...w, project: { id: 'j1', name: 'Legalese', stops: true } })).toBe('Nobody is left on Legalese');
  });

  it('puts a price and the time away on every option', () => {
    expect(costText({ cash: 0, weeksAway: 0, startsIn: 0 })).toBe('No cost, no time away');
    expect(costText({ cash: 5000, weeksAway: 2, startsIn: 1 })).toMatch(/\$5.*, 2 weeks away, starts in 1 week$/);
  });
});
