import { describe, expect, it } from 'vitest';
import { REACT, faceTriggers, replyAllHold, sleepyBubble } from './face-triggers.js';
import { EXPRESSIONS } from './face.js';
import { REPLY_ALL } from './ambient.js';
import { MISREAD_GREEN } from './screens.js';
import { EMOTES } from './emotes.js';

const state = {
  week: 40,
  staff: [{ id: 's1', founder: true }, { id: 's2', founder: true }, { id: 's3' }, { id: 's4' }],
  products: [{ id: 'p1', ownerId: 's3' }],
  pendingDecision: null,
  outage: null,
  gameOver: null,
};
const one = (e, s = state, events = [e]) => faceTriggers(e, s, events);

describe('reaction faces', () => {
  it('names only faces and emotes that exist', () => {
    for (const [k, f] of Object.entries(REACT)) {
      expect(EXPRESSIONS[f.name], k).toBeTruthy();
      if (f.emote) expect(EMOTES, k).toContain(f.emote);
      if (f.awayEmote) expect(EMOTES, k).toContain(f.awayEmote);
      if (f.then) expect(REACT[f.then], k).toBeTruthy();
    }
  });

  it('times the storm and the misread beat to what they pair with', () => {
    expect(REACT.replyall.hold).toBeCloseTo(replyAllHold(REPLY_ALL), 6);
    expect(REACT.misread.hold).toBe(MISREAD_GREEN);
    // A bad bubble's face never outlasts its 3 s emote.
    expect(REACT.badBubble.hold).toBeLessThanOrEqual(3);
    expect(REACT.sleepyBubble.hold).toBeLessThanOrEqual(3);
  });

  it('puts each trigger on the right people', () => {
    expect(one({ type: 'toast', topic: 'back', subjectId: 's3' })).toEqual([{ who: { ids: ['s3'] }, key: 'back' }]);
    expect(one({ type: 'toast', topic: 'shared', subjectId: 's4' })).toEqual([{ who: { ids: ['s4'] }, key: 'shared' }]);
    expect(one({ type: 'toast', topic: 'rival' })).toEqual([{ who: { ids: ['s1', 's2'] }, key: 'rival' }]);
    expect(one({ type: 'toast', topic: 'mood', subjectId: 's3' })).toEqual([]);
    expect(one({ type: 'goal', goalId: 'g' })).toEqual([{ who: { ids: ['s1', 's2'] }, key: 'goal' }]);
    expect(one({ type: 'levelUp', staffId: 's4' })[0].key).toBe('levelUp');
    expect(one({ type: 'promoted', staffId: 's4' })[0].key).toBe('promoted');
    expect(one({ type: 'traitEarned', staffId: 's4' })[0].key).toBe('promoted');
    expect(one({ type: 'robot', kind: 'fixed', fixerId: 's4' })).toEqual([{ who: { ids: ['s4'] }, key: 'fixed' }]);
    expect(one({ type: 'robot', kind: 'breakdown' })).toEqual([]);
    expect(one({ type: 'interviewReveal', staffId: 's4' })[0].key).toBe('reveal');
    expect(one({ type: 'aiHireExposed', staffId: 's4' })[0].key).toBe('exposedAi');
  });

  it('gives a major incident to its product owner, and leaves caught and misread ones to staging', () => {
    expect(one({ type: 'incident', productId: 'p1', severity: 2 })).toEqual([{ who: { ids: ['s3'] }, key: 'incident' }]);
    expect(one({ type: 'incident', productId: 'p1', severity: 4 })).toEqual([]);
    expect(one({ type: 'incident', productId: 'p1', severity: 2, caught: true })).toEqual([]);
    expect(one({ type: 'incident', productId: 'p1', severity: 2, misread: true })).toEqual([]);
    // A product nobody owns: no face.
    expect(one({ type: 'incident', productId: 'p9', severity: 1 })).toEqual([{ who: { ids: [] }, key: 'incident' }]);
  });

  it('worries the subject of a decision, or the founders, and panics an emergency owner', () => {
    const asked = { ...state, pendingDecision: { eventId: 'x', subjectId: 's4' } };
    expect(one({ type: 'decision' }, asked)).toEqual([{ who: { ids: ['s4'] }, key: 'decision' }]);
    const noSubject = { ...state, pendingDecision: { eventId: 'x', subjectId: null } };
    expect(one({ type: 'decision' }, noSubject)).toEqual([{ who: { ids: ['s1', 's2'] }, key: 'decision' }]);
    const e = { type: 'decision' }, ask = { type: 'askPresented', kind: 'decision', priority: 'emergency' };
    const outage = { ...asked, outage: { productId: 'p1' } };
    expect(faceTriggers(e, outage, [e, ask])).toEqual([{ who: { ids: ['s3'] }, key: 'emergency' }]);
    expect(faceTriggers(e, asked, [e, ask])).toEqual([{ who: { ids: ['s4'] }, key: 'emergency' }]);
    expect(faceTriggers(e, state, [e])).toEqual([]);
  });

  it('turns bystanders to someone leaving by their reason', () => {
    expect(one({ type: 'resign', staffId: 's3', reason: 'moved_on' })).toEqual([{ who: { bystandersOf: 's3' }, key: 'movedOn' }]);
    expect(one({ type: 'resign', staffId: 's3', reason: 'poached' })[0].key).toBe('poached');
    expect(one({ type: 'resign', staffId: 's3', reason: 'exposed' })[0].key).toBe('exposedSeen');
    expect(REACT.exposedSeen.then).toBe('exposedAfter');
    expect(one({ type: 'resign', staffId: 's3', reason: 'burnout' })).toEqual([{ who: { bystandersOf: 's3' }, key: 'burntOut' }]);
    expect([REACT.burntOut.name, REACT[REACT.burntOut.then].name]).toEqual(['worried', 'sad']);
    // Firing has its own staged bystanders; retiring shows none.
    expect(one({ type: 'resign', staffId: 's3', reason: 'fired', fired: true })).toEqual([]);
    expect(one({ type: 'resign', staffId: 's3', reason: 'retired' })).toEqual([]);
  });

  it('moves the whole office for an era, an upgrade, an all-clear and the end', () => {
    expect(one({ type: 'era', eraId: 'chatgbt' })).toEqual([{ who: 'office', key: 'era' }]);
    expect(one({ type: 'era', eraId: 'agents' })).toEqual([{ who: 'office', key: 'eraAgents' }]);
    expect(one({ type: 'officeUpgrade', stage: 2 })).toEqual([{ who: 'office', key: 'upgrade' }]);
    expect(one({ type: 'incidentResolved', responderIds: ['s3'] })).toEqual([{ who: 'office', key: 'resolved' }]);
    expect(one({ type: 'gameOver' }, { ...state, gameOver: { won: true } })).toEqual([{ who: 'office', key: 'won' }]);
    expect(one({ type: 'gameOver' }, { ...state, gameOver: { won: false } })).toEqual([{ who: 'office', key: 'lost' }]);
  });

  it('reads a sleepy bad bubble as tired and any other as frustrated', () => {
    expect(one({ type: 'bubble', staffId: 's3', tone: 'bad', text: 'zzz' })[0].key).toBe('sleepyBubble');
    expect(one({ type: 'bubble', staffId: 's3', tone: 'bad', text: 'ugh, meetings' })[0].key).toBe('badBubble');
    expect(one({ type: 'bubble', staffId: 's3', tone: 'good', text: 'nice' })).toEqual([]);
    expect(sleepyBubble(undefined)).toBe(false);
  });
});
