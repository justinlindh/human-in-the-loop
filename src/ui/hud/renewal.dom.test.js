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
  choices: [{ label: 'Agree' }, { label: 'Another one' }, { label: 'Not now' }],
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
    const c = card(s, offer(s));
    const all = c.text();
    expect(all).toContain('Renew Inboxer?');
    expect(all).toContain('+$105K');
    expect(all).toContain('44 weeks');
    expect(all).toContain('leaves Meetingly for this.');
    expect(all.indexOf('leaves Meetingly')).toBeLessThan(all.indexOf('Agree'));
    c.buttons()[0].click();
    expect(c.choose).toHaveBeenCalledWith(0);
  });

  it('says it waits when nobody is free', () => {
    const s = game();
    expect(card(s, offer(s, { crewIds: [], weeks: null, borrowed: null })).text()).toContain('Nobody is free. It starts as soon as somebody is.');
  });

  it('turns to the next product for "Another one", by key or press, and agrees to the one shown', () => {
    const s = game();
    const c = card(s, offer(s));
    expect(c.q.onKey({ key: '2' })).toBe(true);
    expect(c.choose).not.toHaveBeenCalled();
    expect(c.text()).toContain('Renew Deskbot?');
    c.buttons()[0].click();
    expect(c.choose).toHaveBeenCalledWith(1, { productId: 'pr2' });
    c.buttons()[1].click();
    expect(c.text()).toContain('Renew Inboxer?');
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
