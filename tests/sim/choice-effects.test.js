import { describe, it, expect } from 'vitest';
import { B } from '../../src/sim/balance.js';
import { choiceEffects, createGame, scoreRun } from '../../src/sim/index.js';
import { makeCandidate } from '../../src/sim/staff.js';
import { PLAIN, MEASURED, SILENT } from '../../src/sim/choice-effects.js';
import { applyEffects } from '../../src/sim/effects.js';
import { equityKept } from '../../src/sim/endgame.js';
import { choiceBlocker, decisionVars, ransomFor } from '../../src/sim/events.js';
import { assertFinite, runBot } from '../../src/sim/bots.js';
import { EVENTS } from '../../src/data/events.js';
import { PROMPTS } from '../../src/data/prompts.js';
import { MAIL_TEMPLATES } from '../../src/data/mail.js';
import { MODIFIER_KEYS } from '../../src/data/modifiers.js';
import { game, addStaff, addDesks, addProduct, pinPacing, dispatch, makeCtx } from './helpers.js';

pinPacing({ quietEvents: false });

function company() {
  const s = game(1);
  s.week = 60;
  s.cash = 900000;
  s.brand = 50;
  s.comprehensionDebt = 30;
  addDesks(s, 6);
  const senior = addStaff(s, 'engineer', 'senior', { remote: false, hiredWeek: 0 });
  const junior = addStaff(s, 'engineer', 'junior', { remote: false, hiredWeek: 0 });
  for (const p of s.staff) Object.assign(p, { meaning: 50, strain: 50 });
  const product = addProduct(s, { name: 'Ledgerly', customers: 1000, mrr: 6000, hype: 40, health: 60 });
  return { s, senior, junior, product };
}
const card = (id, subjectId = null, vars = null) => ({ eventId: id, subjectId, vars });
const shown = (s, id, label, subjectId = null, vars = null) => {
  const i = EVENTS[id].choices.findIndex((c) => c.label === label);
  expect(i, label).toBeGreaterThanOrEqual(0);
  return choiceEffects(s, card(id, subjectId, vars))[i];
};
const find = (parts, key) => parts.find((p) => p.key === key);
const subjectOf = (ev, { senior, junior, product }) => (/roduct/.test(ev.subject ?? '') ? product.id : /unior/.test(ev.subject ?? '') ? junior.id : ev.subject ? senior.id : null);

describe('choiceEffects', () => {
  it('gives one entry per choice, in order, with every field set and finite, and changes nothing', () => {
    const c = company();
    const before = JSON.stringify(c.s);
    for (const ev of Object.values(EVENTS)) {
      if (!ev.choices || ev.id.startsWith('ai_interview')) continue;
      const all = choiceEffects(c.s, card(ev.id, subjectOf(ev, c)));
      expect(all, ev.id).toHaveLength(ev.choices.length);
      assertFinite(all, ev.id);
      for (const parts of all) {
        expect(parts.filter((p) => p.key === 'surprise').length, ev.id).toBeLessThanOrEqual(1);
        for (const p of parts) {
          expect(Object.keys(p).sort(), ev.id).toEqual(['amount', 'direction', 'good', 'inWeeks', 'key', 'label', 'unit', 'vague', 'weeks', 'who', 'whoIds'].sort());
          expect(p.label, ev.id).toBeTruthy();
          expect(['company', 'people', 'product'], ev.id).toContain(p.who);
          if (p.who === 'company') expect(p.whoIds, ev.id).toEqual([]); else expect(p.whoIds.length, `${ev.id} ${p.key}`).toBeGreaterThan(0);
          if (p.vague) expect(p.amount, ev.id).toBeNull();
          if (p.amount) expect(p.direction, ev.id).toBe(p.amount > 0 ? 'up' : 'down');
          if (p.amount === 0) expect([p.direction !== null, p.good], `${ev.id} ${p.key}`).toEqual([true, null]);
        }
      }
    }
    expect(JSON.stringify(c.s)).toBe(before);
  });

  it('knows every effect key a choice, reply or letter uses, so a new one cannot go unshown', () => {
    const known = new Set([...PLAIN, ...Object.keys(MEASURED), ...SILENT]);
    const missing = new Set();
    const walk = (fx) => {
      if (!fx) return;
      for (const k of Object.keys(fx)) if (!known.has(k)) missing.add(k);
      for (const n of [fx.cond?.then, fx.cond?.else, fx.gamble?.effects, fx.gamble?.else, ...(fx.later ?? []).map((l) => l.effects)]) walk(n);
      for (const m of [fx.modifier].flat().filter(Boolean)) if (!MODIFIER_KEYS[m.key]) missing.add(m.key);
    };
    for (const ev of Object.values(EVENTS)) for (const c of ev.choices ?? []) walk(c.effects);
    for (const t of [...PROMPTS, ...MAIL_TEMPLATES]) for (const o of t.options) { walk(o.effects); walk(o.productEffects); }
    expect([...missing]).toEqual([]);
  });

  // Every number the parts report, read off a state: company meters by key, people and products by key and id.
  // A product's health is told in words alone, so it isn't here.
  const read = (s) => {
    const out = { cash: s.cash, brand: s.brand, debt: s.comprehensionDebt, ik: s.institutionalKnowledge, fame: s.fame ?? 0, purpose: s.purpose.value };
    for (const p of s.staff) Object.assign(out, { [`meaning ${p.id}`]: p.meaning, [`strain ${p.id}`]: -(p.strain ?? 0), [`xp ${p.id}`]: p.xp });
    for (const p of s.products) Object.assign(out, { [`hype ${p.id}`]: p.hype, [`polish ${p.id}`]: p.stats.polish });
    return out;
  };
  const KEY = { teamMeaning: 'meaning', teamStrain: 'strain' };

  it.each([0, 3, 50, 97, 100])('shows what each available choice really moves, with every meter at %i', (fill) => {
    const wrong = [];
    let checked = 0;
    for (const ev of Object.values(EVENTS)) {
      if (!ev.choices || ev.id.startsWith('ai_interview')) continue;
      ev.choices.forEach((choice, i) => {
        const c = company();
        const { s } = c;
        Object.assign(s, { brand: fill, comprehensionDebt: fill, institutionalKnowledge: fill, fame: fill, purpose: { mission: 'craft', value: fill, tests: [], ...s.purpose } });
        s.purpose.value = fill;
        for (const p of s.staff) Object.assign(p, { meaning: fill, strain: fill });
        Object.assign(c.product, { hype: fill, health: fill, legacyCompatible: true });
        const subjectId = subjectOf(ev, c);
        if (choice.grant || choice.effects?.mission || choiceBlocker(s, choice, subjectId)) return;
        const vars = decisionVars(s, s.rng, subjectId);
        const parts = choiceEffects(s, card(ev.id, subjectId, vars))[i];
        if (parts.some((p) => p.key === 'surprise' && !p.inWeeks)) return;
        const was = read(s);
        applyEffects(makeCtx(s), choice.effects, subjectId, ev.id, vars);
        const now = read(s);
        const told = {};
        // A learning speed that lasts some weeks shares its key with xp, and moves nothing at once.
        for (const p of parts.filter((x) => !x.inWeeks && x.amount !== null && !(x.key === 'xp' && x.unit === 'pct'))) {
          for (const id of p.whoIds.length ? p.whoIds : [null]) {
            const k = [KEY[p.key] ?? p.key, id].filter(Boolean).join(' ');
            told[k] = (told[k] ?? 0) + p.amount;
          }
        }
        for (const k of Object.keys(was)) {
          if (now[k] === undefined) continue;
          checked++;
          if (Math.abs((told[k] ?? 0) - (now[k] - was[k])) > 0.51) wrong.push([ev.id, choice.label, k, told[k] ?? 0, now[k] - was[k]]);
        }
      });
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(1000);
  });
});

describe('what each part says', () => {
  it('lists everyone a team effect touches, each paying the full amount', () => {
    const { s, senior } = company();
    s.pendingDecision = null;
    const e = shown(s, 'four_day_week_review', 'Back to five days');
    expect(e).toEqual([{ key: 'teamMeaning', label: 'Meaning', amount: -4, unit: 'points', direction: 'down', vague: false,
      who: 'people', whoIds: s.staff.map((p) => p.id), weeks: null, inWeeks: 0, good: false }]);
    expect(find(shown(s, 'senior_grumble', 'Give them a hard problem', senior.id), 'meaning')).toMatchObject({ amount: 6, who: 'people', whoIds: [senior.id], good: true });
  });

  it('a tiring reply is Energy down, and a reply can touch a person and a product', () => {
    const { s, senior, product } = company();
    const t = PROMPTS.find((p) => p.options.some((o) => o.productEffects && o.effects.strain > 0));
    const i = t.options.findIndex((o) => o.productEffects && o.effects.strain > 0);
    const prompt = { id: 'cp1', kind: t.id, options: t.options, resolved: null };
    s.chatPrompts = [prompt];
    s.flags.promptCtx = { cp1: { kind: t.id, posterId: senior.id, productId: product.id } };
    const e = choiceEffects(s, prompt)[i];
    expect(find(e, 'strain')).toMatchObject({ label: 'Energy', amount: -t.options[i].effects.strain, direction: 'down', good: false, whoIds: [senior.id] });
    expect(find(e, 'health')).toMatchObject({ who: 'product', whoIds: [product.id], good: true });
    expect(choiceEffects(s, { ...prompt, resolved: { choice: 0 } })).toEqual([]);
  });

  it('a letter shows its replies, a raise with its weekly cost', () => {
    const { s, senior } = company();
    const t = MAIL_TEMPLATES.find((x) => x.options.some((o) => o.effects.salaryPct));
    const mail = { id: 'm1', kind: t.id, options: t.options, resolved: null };
    s.mail = [mail];
    s.flags.mailCtx = { m1: { kind: t.id, staffId: senior.id } };
    const e = choiceEffects(s, mail)[t.options.findIndex((o) => o.effects.salaryPct)];
    expect(find(e, 'salary')).toMatchObject({ amount: B.mail.poachRaisePct, unit: 'pct', whoIds: [senior.id], good: true });
    expect(find(e, 'payroll')).toMatchObject({ unit: 'cashPerWeek', who: 'company', good: false });
    expect(find(e, 'payroll').amount).toBeGreaterThan(0);
  });

  it('a temporary effect carries its length and whether it helps', () => {
    const { s, senior } = company();
    const e = shown(s, 'four_day_week', 'Run an 8-week trial', senior.id);
    expect(find(e, 'output')).toMatchObject({ label: 'Work speed', amount: -10, unit: 'pct', weeks: 8, good: false, who: 'people' });
    expect(find(e, 'meaningRecovery')).toMatchObject({ amount: 50, weeks: 8, good: true });
    expect(find(e, 'followUp')).toMatchObject({ inWeeks: 8, amount: null, vague: false });
    expect(e.some((p) => p.vague)).toBe(false);
  });

  it('a nearly full meter gains only its room, and a full or empty one shows 0 and which way it would have gone', () => {
    const { s, senior } = company();
    const up = Object.values(EVENTS).flatMap((ev) => (ev.choices ?? []).map((c) => [ev.id, c])).find(([, c]) => c.effects?.brand === 2 && !c.effects.gamble);
    const down = Object.values(EVENTS).flatMap((ev) => (ev.choices ?? []).map((c) => [ev.id, c])).find(([, c]) => c.effects?.brand === -3 && !c.effects.gamble && !c.effects.customersPct);
    const at = ([id, c], n) => { s.brand = n; return find(shown(s, id, c.label, senior.id), 'brand'); };
    expect(at(up, 99)).toMatchObject({ amount: 1, direction: 'up', good: true });
    expect(at(up, 100)).toMatchObject({ amount: 0, unit: 'points', direction: 'up', good: null, vague: false });
    expect(at(down, 1)).toMatchObject({ amount: -1, direction: 'down', good: false });
    expect(at(down, 0)).toMatchObject({ amount: 0, direction: 'down', good: null });
  });

  it('a team effect splits by what each person really gains', () => {
    const { s, senior, junior } = company();
    senior.meaning = 2;
    junior.meaning = 0;
    const parts = shown(s, 'four_day_week_review', 'Back to five days');
    expect(parts.map((p) => [p.key, p.amount, p.direction, p.whoIds.length])).toEqual([
      ['teamMeaning', -4, 'down', s.staff.length - 2], ['teamMeaning', -2, 'down', 1], ['teamMeaning', 0, 'down', 1]]);
    expect(parts[1].whoIds).toEqual([senior.id]);
    expect(parts[2].whoIds).toEqual([junior.id]);
  });

  it('a meter moved in code says so when it is already full', () => {
    const { s } = company();
    s.fame = 100;
    expect(find(shown(s, 'last_bet', 'Start a foundation'), 'fame')).toMatchObject({ amount: 0, direction: 'up', good: null });
  });

  it('shows the polish a fix buys, and the bigger batch a CD release buys', () => {
    const { s, product } = company();
    product.legacyCompatible = true;
    expect(find(shown(s, 'web2_grey_png', 'Patch the image loader', product.id), 'polish')).toMatchObject({ label: 'Polish', amount: 3, unit: 'points', who: 'product', whoIds: [product.id], good: true });
    const old = createGame({ seed: 1, startEra: 'preinternet' });
    old.week = 400;
    old.cash = 900000;
    expect(find(shown(old, 'pre_cd_rom', 'Master a CD release'), 'batch')).toMatchObject({ amount: B.preinternet.cdCapacity * 100, unit: 'pct', good: true });
  });

  it('giving away equity shows as its own part, and matches what the final score loses', () => {
    for (const [id, label, pct] of [['vc_offer', 'Take the money', -20], ['incubator_house', 'Move in', -10]]) {
      const { s } = company();
      expect(find(shown(s, id, label), 'score'), id).toMatchObject({ label: 'Final score', amount: pct, unit: 'pct', direction: 'down', good: false, who: 'company' });
      const cash = s.cash;
      const was = scoreRun(s).score;
      applyEffects(makeCtx(s), EVENTS[id].choices.find((c) => c.label === label).effects, null, id);
      s.cash = cash;
      expect(scoreRun(s).score / was).toBeCloseTo(1 + pct / 100, 1);
      expect(equityKept(s)).toBeCloseTo(1 + pct / 100, 10);
      // Equity already given away for the same reason costs nothing more.
      if (id === 'vc_offer') expect(find(shown(s, id, label), 'score')).toBeUndefined();
    }
    const { s } = company();
    expect(find(shown(s, 'incubator_house', 'Counter at five percent'), 'score')).toMatchObject({ amount: null, vague: true, direction: 'down', good: false });
  });

  it('prices what this company would pay now', () => {
    const { s, product } = company();
    const ev = EVENTS.ransomware;
    const i = ev.choices.findIndex((c) => c.effects.ransom);
    expect(find(choiceEffects(s, card('ransomware', product.id, { ransom: 12000 }))[i], 'cash').amount).toBe(-12000);
    expect(find(choiceEffects(s, card('ransomware', product.id))[i], 'cash').amount).toBe(-ransomFor(s));
  });
});

describe('what stays hidden (designer\'s rule on #2248)', () => {
  it('a gamble shows its certain cost, then a part with no size, and never the odds or outcomes', () => {
    const { s } = company();
    const e = shown(s, 'rebrand', 'Go bold');
    expect(find(e, 'cash')).toMatchObject({ amount: -20000, inWeeks: 0 });
    expect(find(e, 'surprise')).toMatchObject({ vague: true, amount: null, direction: null, inWeeks: 6 });
    expect(find(e, 'brand')).toBeUndefined();
    expect(JSON.stringify(e)).not.toContain('0.6');
  });

  it('delayed cash and repairs give the number and the week', () => {
    const { s } = company();
    expect(shown(s, 'bridge_loan', 'Take a bridge loan').filter((p) => p.key === 'cash').map((p) => [p.amount, p.inWeeks])).toEqual([[60000, 0], [-72000, 26]]);
    expect(find(shown(s, 'cloud_bill', 'Spend a sprint optimizing'), 'cash')).toMatchObject({ amount: 8000, inWeeks: 8, vague: false });
    expect(find(shown(s, 'outage_unfixable', 'Hire an emergency contractor'), 'clearOutage')).toMatchObject({ inWeeks: 2, good: true });
  });

  it('delayed meaning, brand, hype and customers give the direction and the week only, good or bad', () => {
    const { s, senior } = company();
    const push = shown(s, 'founder_burnout', 'Push through', senior.id);
    expect(find(push, 'meaning')).toMatchObject({ amount: null, unit: null, vague: true, direction: 'down', inWeeks: 8, good: false });
    expect(JSON.stringify(push)).not.toContain('20');
    expect(shown(s, 'no_show', 'Check in kindly', senior.id).find((p) => p.key === 'meaning' && p.inWeeks === 3)).toMatchObject({ vague: true, direction: 'up', good: true });
  });

  it('a delayed line of chat sends nothing', () => {
    const { s, senior } = company();
    const chatOnly = Object.values(EVENTS).flatMap((ev) => (ev.choices ?? []).map((c, i) => [ev.id, i, c.effects?.later]))
      .filter(([, , later]) => later?.every((l) => Object.keys(l.effects).join() === 'chat'));
    expect(chatOnly.length).toBeGreaterThan(0);
    for (const [id, i] of chatOnly) expect(choiceEffects(s, card(id, senior.id))[i].filter((p) => p.inWeeks > 0), id).toEqual([]);
  });

  it('a follow-up says only when it comes back, and one that may not come says nothing', () => {
    const { s, senior } = company();
    expect(find(shown(s, 'no_show', 'Say nothing', senior.id), 'followUp')).toBeUndefined();
    for (const id of Object.keys(EVENTS)) for (const [i, c] of (EVENTS[id].choices ?? []).entries()) {
      if (!c.effects?.followUp || c.effects.followUp.maybe) continue;
      expect(find(choiceEffects(s, card(id, senior.id))[i], 'followUp'), id).toMatchObject({ label: 'Comes back', inWeeks: c.effects.followUp.inWeeks });
    }
  });

  it('a condition is worked out for this company', () => {
    const { s } = company();
    const ev = Object.values(EVENTS).find((e) => e.choices?.some((c) => c.effects?.cond?.test === 'blameless'));
    if (ev) {
      const i = ev.choices.findIndex((c) => c.effects?.cond?.test === 'blameless');
      const read = () => { s.policies.blameless = !s.policies.blameless; return JSON.stringify(choiceEffects(s, card(ev.id))[i]); };
      expect(read()).not.toBe(read());
    }
  });

  it('a gamble that could cost cash or customers says so, with no amount', () => {
    const { s, senior } = company();
    let checked = 0;
    for (const ev of Object.values(EVENTS)) for (const [i, c] of (ev.choices ?? []).entries()) {
      const outcomes = [c.effects?.gamble?.effects, c.effects?.gamble?.else].filter(Boolean);
      const risks = [['cash', outcomes.some((o) => o.cash < 0)], ['customers', outcomes.some((o) => o.customersPct < 0)]].filter(([, on]) => on);
      if (!risks.length) continue;
      const parts = choiceEffects(s, card(ev.id, senior.id))[i];
      for (const [key] of risks) expect(parts, `${ev.id}: ${c.label}`).toContainEqual(expect.objectContaining({ key, amount: null, vague: true, direction: 'down', good: false }));
      expect(find(parts, 'surprise')).toBeTruthy();
      checked++;
    }
    expect(checked).toBeGreaterThan(2);
  });

  it('the same goes for a cost set in code, a lost product and a lost person', () => {
    const { s, senior, product } = company();
    const risk = (key) => expect.objectContaining({ key, amount: null, vague: true, direction: 'down', good: false });
    expect(shown(s, 'agent_invoice', 'Dispute it')).toContainEqual(risk('cash'));
    addProduct(s, { name: 'Second', customers: 10, mrr: 10, score: 2 });
    EVENTS.__test_risk = { id: '__test_risk', choices: [{ label: 'Roll', effects: { gamble: { p: 0.5, effects: { pivot: true }, else: { resign: true } } } }] };
    try {
      const parts = shown(s, '__test_risk', 'Roll', senior.id);
      expect(parts).toContainEqual(risk('closes'));
      expect(find(parts, 'closes').whoIds).not.toContain(product.id);
      expect(parts).toContainEqual(risk('resign'));
      expect(parts.map((p) => p.key).sort()).toEqual(['closes', 'resign', 'surprise']);
    } finally { delete EVENTS.__test_risk; }
  });

  it('someone leaving shows who goes and the tech debt they leave behind', () => {
    const { s, senior } = company();
    const e = shown(s, 'poached_by_bigco', 'Wish them well', senior.id);
    expect(find(e, 'resign')).toMatchObject({ who: 'people', whoIds: [senior.id], good: false });
    expect(find(e, 'debt')).toMatchObject({ direction: 'up', good: false });
  });
});

describe('what the player has not been told', () => {
  const read = (s) => JSON.stringify(choiceEffects(s, s.pendingDecision));

  it('an interview shows the same parts whether the candidate is an AI or a person', () => {
    const enabled = B.aiInterviews.enabled;
    B.aiInterviews.enabled = true;
    try {
      const { s } = company();
      s.policies.ai_interviews = true;
      s.pendingDecision = null;
      s.candidates = [makeCandidate(s, 'engineer', 'mid')];
      expect(dispatch(s, { type: 'watchInterview', candidateId: s.candidates[0].id })).toMatchObject({ ok: true });
      expect(s.pendingDecision.eventId).toBe('ai_interview_watch');
      s.flags.aiWatch.ai = true;
      const ai = read(s);
      s.flags.aiWatch.ai = false;
      expect(read(s)).toBe(ai);
      const [hire, reject] = choiceEffects(s, s.pendingDecision);
      expect(hire.map((p) => [p.key, p.vague, p.inWeeks])).toEqual([['cash', false, 0], ['staff', false, 0],
        ['cash', true, B.aiInterviews.exposeWeeks[0]], ['resign', true, B.aiInterviews.exposeWeeks[0]], ['surprise', true, 0]]);
      expect(hire[3].whoIds).toEqual([s.candidates[0].id]);
      expect(reject.map((p) => p.key)).toEqual(['surprise']);
    } finally { B.aiInterviews.enabled = enabled; }
  });

  it('no choice gives away the next roll: the parts are the same for any random state', () => {
    const differ = [];
    for (const ev of Object.values(EVENTS)) {
      if (!ev.choices || ev.id === 'ai_interview_watch') continue;
      const c = company();
      c.s.flags.moonshot = { name: 'Halo', active: true, since: 0, weekly: 5000, checkins: 1, outcome: null };
      const source = card(ev.id, subjectOf(ev, c));
      const all = [1, 77, 123456, 4000000000].map((n) => { c.s.rng.s = n; return JSON.stringify(choiceEffects(c.s, source)); });
      if (new Set(all).size > 1) differ.push(ev.id);
    }
    expect(differ).toEqual([]);
  });
});

describe('choiceEffects in play', () => {
  it('shows nothing for hiring a candidate who has already gone, and still reads the other choice', () => {
    const s = company().s;
    s.policies.ai_interviews = true;
    const c = makeCandidate(s, 'engineer', 'mid');
    s.candidates = [c];
    expect(dispatch(s, { type: 'watchInterview', candidateId: c.id }).ok).toBe(true);
    const hire = EVENTS.ai_interview_watch.choices.findIndex((x) => x.effects.aiInterview === 'hire');
    expect(choiceEffects(s, s.pendingDecision)[hire].length).toBeGreaterThan(0);
    s.candidates = [];
    const gone = choiceEffects(s, s.pendingDecision);
    expect(gone).toHaveLength(EVENTS.ai_interview_watch.choices.length);
    expect(gone[hire]).toEqual([]);
    assertFinite(gone);
  });

  it('reads every card, reply and letter a long run opens, and leaves the run unchanged', () => {
    const seen = { card: 0, prompt: 0, mail: 0 };
    const read = (s) => {
      if (s.pendingDecision) { seen.card++; assertFinite(choiceEffects(s, s.pendingDecision)); }
      for (const p of s.chatPrompts ?? []) if (!p.resolved) { seen.prompt++; expect(choiceEffects(s, p)).toHaveLength(p.options.length); }
      for (const m of s.mail ?? []) if (!m.resolved && m.options.length) { seen.mail++; expect(choiceEffects(s, m), m.kind).toHaveLength(m.options.length); }
    };
    const plain = runBot('balanced', 5, 400);
    // A bot opens a question and answers it between two weeks, so it is read as it opens.
    let live;
    const watched = runBot('balanced', 5, 400, {
      setup: (s) => { live = s; }, onEvents: (events) => { if (events.some((e) => e.type === 'askPresented')) read(live); },
    });
    expect(JSON.stringify(watched.state)).toBe(JSON.stringify(plain.state));
    expect(seen.card + seen.prompt + seen.mail).toBeGreaterThan(20);
  });
});
