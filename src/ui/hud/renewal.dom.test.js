// @vitest-environment happy-dom
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createGame } from '../../sim/index.js';
import { createQuestion } from './question.js';
import { renewalSection } from './renewal.js';
import { stalledProject } from '../panels/common.js';
import { B } from '../../sim/balance.js';

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));
afterAll(() => vi.unstubAllGlobals());
afterEach(() => document.body.replaceChildren());

function game() {
  const s = createGame({ seed: 11 });
  s.products = [{ id: 'pr1', name: 'Inboxer' }, { id: 'pr2', name: 'Deskbot' }];
  s.projects = [{ id: 'j1', kind: 'new', name: 'Meetingly', productId: null }];
  return s;
}
const offer = (s, over = {}) => ({
  eventId: 'renewal_offer', title: 'Renewal', text: '', subjectId: 'pr1',
  renewal: {
    productId: 'pr1', gain: 105000, weeks: 44, crewIds: [s.staff[0].id], borrowed: { staffId: s.staff[0].id, projectId: 'j1' },
    others: [{ productId: 'pr2', gain: 20000, weeks: null, crewIds: [], borrowed: null }], ...over,
  },
  choices: [{ label: 'Agree' }, { label: 'Only some' }, { label: 'Not now' }],
});
function card(s, d) {
  const choose = vi.fn();
  const q = createQuestion({ root: document.body, choose, onPreview: () => {} });
  q.update(s, d);
  return { q, choose, text: () => document.querySelector('.hud-card').textContent, buttons: () => [...document.querySelectorAll('.hud-choice')] };
}

describe('the renewal suggestion', () => {
  it('says what it earns, how long it takes and who leaves what, before Agree', () => {
    const s = game();
    const c = card(s, offer(s, { others: [] }));
    const all = c.text();
    expect(all).toContain('Renewal');
    expect(all).toContain('+$105K');
    expect(all).toContain('44 weeks');
    expect(all).toContain('leaves Meetingly for this.');
    expect(all.indexOf('leaves Meetingly')).toBeLessThan(all.indexOf('Agree'));
    c.buttons()[0].click();
    expect(c.choose).toHaveBeenCalledWith(0);
  });

  it('says it waits when nobody is free', () => {
    const s = game();
    expect(card(s, offer(s, { crewIds: [], weeks: null, borrowed: null, others: [] })).text()).toContain('Nobody is free. It starts as soon as somebody is.');
  });

  it('offers one product alone with two answers and no tick', () => {
    const s = game();
    const c = card(s, offer(s, { others: [] }));
    expect(c.buttons()).toHaveLength(2);
    expect(document.querySelector('.hud-tick')).toBeNull();
    c.buttons()[1].click();
    expect(c.choose).toHaveBeenCalledWith(2);
  });

  it('ticks every product due, totals them, and agrees to them all at once', () => {
    const s = game();
    const c = card(s, offer(s, { others: [{ productId: 'pr2', gain: 20000, weeks: 10, crewIds: [s.staff[0].id], borrowed: null }] }));
    expect(c.buttons()[2].textContent).toContain('Agree');
    expect(c.text()).toContain('+$105K a month');
    // No sum of the incomes: they never run all at once.
    expect(c.text()).not.toContain('+$125K');
    expect(c.text()).toContain('54 weeks');
    expect(c.buttons().map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'true', null, null]);
    expect(c.q.onKey({ key: '3' })).toBe(true);
    expect(c.choose).toHaveBeenCalledWith(0);
  });

  it('unticks a row by key or press, and names what stays ticked', () => {
    const s = game();
    const c = card(s, offer(s));
    expect(c.q.onKey({ key: '1' })).toBe(true);
    expect(c.choose).not.toHaveBeenCalled();
    expect(c.buttons()[0].getAttribute('aria-pressed')).toBe('false');
    expect(c.text()).not.toContain('leaves Meetingly');
    expect(c.buttons()[2].textContent).toContain('Only some');
    c.buttons()[2].click();
    expect(c.choose).toHaveBeenCalledWith(1, { productIds: ['pr2'] });
  });

  it('cannot agree to nothing, and gives no total of weeks it does not know', () => {
    const s = game();
    const c = card(s, offer(s));
    expect(c.text()).toContain('Some of it starts when somebody is free.');
    c.buttons()[0].click();
    c.buttons()[1].click();
    expect(c.text()).toContain('Nothing is ticked.');
    expect(c.buttons()[2].disabled).toBe(true);
    c.buttons()[2].click();
    expect(c.choose).not.toHaveBeenCalled();
    c.buttons()[3].click();
    expect(c.choose).toHaveBeenCalledWith(2);
  });
});

describe('a new version that would score lower', () => {
  it('shows both scores, why, and what each choice costs', () => {
    const s = game();
    const c = card(s, {
      eventId: 'renewal_release', title: 'x', text: '', subjectId: 'pr2',
      release: { projectId: 'j9', score: 8.6, was: 9, reason: 'Too little reliability' },
      choices: [{ label: 'Keep working on it', available: false, reason: 'Nobody works on it' }, { label: 'Release it anyway' }, { label: 'Drop it' }],
    });
    expect(c.text()).toContain('This would score 8.6 instead of 9.0');
    expect(c.text()).toContain('Too little reliability');
    expect(c.text()).toContain('Nobody works on it');
    c.buttons()[2].click();
    expect(c.choose).toHaveBeenCalledWith(2);
  });
});

it('owes nothing for an update nobody is on while the office staffs it by itself', () => {
  const s = game();
  s.projects = [{ id: 'j2', kind: 'update', name: 'Inboxer v2', productId: 'pr1' }];
  expect(stalledProject(s, s.projects[0])).toBe(true);
  const was = B.pace;
  B.pace = { ...B.pace, enabled: true };
  expect(stalledProject(s, s.projects[0])).toBe(false);
  B.pace = was;
});

it('adds nothing to a product page while the calmer pace is off', () => {
  const s = game();
  s.projects = [];
  expect(renewalSection(s, s.products[0])).toBe(null);
});
