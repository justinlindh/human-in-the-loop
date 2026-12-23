import { describe, it, expect } from 'vitest';
import { choiceEffects, createGame, jobSuggestions, officeGateReason, postOptions } from '../../src/sim/index.js';
import { ipoBlocker } from '../../src/sim/endgame.js';
import { EFFECT_LABEL } from '../../src/sim/office.js';
import { B } from '../../src/sim/balance.js';
import { EVENTS } from '../../src/data/events.js';
import { PROMPTS } from '../../src/data/prompts.js';
import { MAIL_TEMPLATES, REPLY_ALL } from '../../src/data/mail.js';
import { POSTS } from '../../src/data/posts.js';
import { RESEARCH } from '../../src/data/research.js';
import { PERIOD_COPY } from '../../src/data/period-content.js';
import { MODIFIER_KEYS } from '../../src/data/modifiers.js';
import { POLICIES } from '../../src/data/policies.js';
import { PATHS } from '../../src/data/paths.js';
import { ITEMS } from '../../src/data/items.js';
import { GOALS } from '../../src/data/goals.js';
import { ERAS } from '../../src/data/eras.js';
import { TRAITS } from '../../src/data/traits.js';
import { game, addStaff } from './helpers.js';

const OLD = /\bdebt\b|\bMRR\b|\bchurn|oversight|overseer|freshness/i;
// Outcomes, replies, jokes and stories keep their own words; these fields tell the player what something does.
const FIELDS = ['label', 'hint', 'desc', 'name', 'lockText', 'changes'];

describe('plain words for what the player manages (#2612)', () => {
  it('no label, hint or description uses the old words', () => {
    const texts = [];
    const walk = (x, key) => {
      if (typeof x === 'string') { if (FIELDS.includes(key)) texts.push(x); }
      else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) walk(v, Array.isArray(x) ? key : k);
    };
    for (const data of [EVENTS, PROMPTS, MAIL_TEMPLATES, POSTS, RESEARCH, PERIOD_COPY, MODIFIER_KEYS, POLICIES, PATHS, ITEMS, GOALS, ERAS, TRAITS]) walk(data);
    expect(texts.length).toBeGreaterThan(1000);
    expect(texts.filter((t) => OLD.test(t))).toEqual([]);
    expect(Object.values(EFFECT_LABEL).filter((t) => OLD.test(t))).toEqual([]);
  });

  it('no choice hint says "meaning": it says what people think of the choice', () => {
    const hints = [];
    const walk = (x) => {
      if (!x || typeof x !== 'object') return;
      if (typeof x.hint === 'string') hints.push(x.hint);
      Object.values(x).forEach(walk);
    };
    for (const data of [EVENTS, PROMPTS, MAIL_TEMPLATES, REPLY_ALL, POSTS, PERIOD_COPY]) walk(data);
    expect(hints.length).toBeGreaterThan(300);
    // The quick posts' hints as the picker shows them: the pizza one is built from the week's cost.
    for (const startEra of ['classic', 'preinternet', 'dotcom', 'web2']) hints.push(...postOptions(createGame({ seed: 1, startEra })).map((o) => o.hint));
    expect(hints.filter((t) => /meaning/i.test(t))).toEqual([]);
  });

  it('reasons name the monthly income they need', () => {
    const s = game(1);
    expect(officeGateReason(s, { gate: { mrr: 250000 } })).toBe('Needs $250,000 monthly income');
    s.week = B.retireFromWeek;
    expect(ipoBlocker(s)).toMatch(/^Needs \$[\d,]+ monthly income$/);
  });

  it('a choice that adds debt says the code gets messier', () => {
    const s = game(1);
    const id = 'agent_db_wipe';
    const ev = EVENTS[id];
    const i = ev.choices.findIndex((c) => c.effects.debt > 0);
    expect(ev.choices[i].hint).toMatch(/the code gets messier/);
    s.pendingDecision = { eventId: id, kind: ev.kind, subjectId: null, choices: ev.choices };
    expect(choiceEffects(s, s.pendingDecision)[i].find((p) => p.key === 'debt').label).toBe('Messy code');
  });

  it('the job is checking the work, and checking the agents once there are any', () => {
    const label = (era) => {
      const s = game(1);
      s.era.id = era;
      s.automation.support.level = 3;
      const p = addStaff(s, 'engineer', 'mid', { assignment: { type: 'idle', targetId: null } });
      return jobSuggestions(s, p.id).find((x) => x.assignment.type === 'oversight');
    };
    expect(label('chatgbt')).toMatchObject({ label: 'Checking the work', change: [{ label: 'Checking covered' }] });
    expect(label('agents')).toMatchObject({ label: 'Checking the agents', change: [{ label: 'Checking covered' }] });
  });
});
