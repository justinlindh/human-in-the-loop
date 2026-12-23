// @vitest-environment happy-dom
// Retiring and automation in every shape: what the interface shows and what each button sends.
// scripts/tools/panel-compare.mjs copies this into src/ui/ of each commit it compares, one run per
// base company (PART), so the imports are relative to there.
import { appendFileSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import '../sim/index.js';
import { B } from '../sim/balance.js';
import { runBot } from '../sim/bots.js';
import { createMockSim } from '../dev/mockSim.js';
import { MODELS } from '../data/models.js';
import { FUNDING } from '../data/funding.js';

// Interface modules load one by one, so a commit that moved or removed one is reported, not fatal.
const missing = [];
const load = (path) => import(/* @vite-ignore */ path).catch(() => { missing.push(path); return {}; });
const { PANELS = {} } = await load('./panels/index.js');
const { retireOptions, retireBanner, openRetire, projectedScore, ipoRows } = await load('./retire.js');
const { createGameOver } = await load('./gameover.js');
const A = await load('./panels/automation.js');

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));

it('dumps retiring and automation', () => {
  vi.useFakeTimers();
  const only = process.env.PART; // one base company per process
  writeFileSync(process.env.PROBE_OUT, '');
  const listening = [];
  for (const t of [window, document]) { const add = t.addEventListener.bind(t); t.addEventListener = (...a) => { listening.push([t, a]); add(...a); }; }
  // Each case goes straight to the file, and what it left behind is cleared, so nothing piles up.
  const out = new Proxy({}, { set(_, key, o) {
    queue.push([key, o]);
    while (queue.length > 1) flush();
    return true;
  } });
  const queue = [];
  const flush = () => {
    const [key, o] = queue.shift();
    appendFileSync(process.env.PROBE_OUT, `${JSON.stringify([key, o], (k, v) => (typeof v === 'function' ? 'fn' : v === undefined ? 'undef' : v))}\n`);
    vi.clearAllTimers(); document.body.replaceChildren();
    for (const [t, a] of listening.splice(0)) t.removeEventListener(...a);
  };
  const attempt = (f) => { try { return f() ?? null; } catch (e) { return `THREW ${e.message}`; } };
  const say = (el) => (el ? el.textContent + [...el.querySelectorAll('[title],[data-tip],button')].map((e) => `|${e.title ?? ''}${e.dataset.tip ?? ''}${e.disabled ? '(off)' : ''}`).join('') : null);
  const host = (s) => {
    const sent = [], modals = [];
    return { sent, modals, getState: () => s, act: (a) => { sent.push(a); return { ok: true }; }, sfx: () => {}, toast: () => {}, open: (...a) => { sent.push(['open', ...a]); }, openModal: (m) => { modals.push(m); return () => {}; }, growth: { hasUnseen: () => false, unseen: () => null, take: () => null }, build: null };
  };
  const press = (el) => { for (const b of el.querySelectorAll('button')) if (!b.disabled) b.click(); };

  const bases = { mock: createMockSim({ scenario: 'hq' }).state ?? createMockSim({ scenario: 'hq' }).getState() };
  for (const [bot, seed, founding, week] of [['balanced', 11, {}, 600], ['balanced', 5, { startEra: 'chatgbt', funding: 'family' }, 400], ['balanced', 3, { startEra: 'preinternet' }, 500]]) {
    runBot(bot, seed, week, { founding, onWeek: (s) => { if (s.week === week) bases[`${bot}-${seed}`] = structuredClone(s); } });
  }

  // The models with the least, a middling and the most guardrails: oversight depends on that number.
  const byGuard = Object.values(MODELS).sort((a, b) => a.guardrails - b.guardrails).map((m) => m.id);
  const models = [byGuard[0], byGuard[byGuard.length >> 1], byGuard.at(-1)];
  for (const [name, base] of Object.entries(bases)) {
    if (name !== only) continue;
    // Retiring: each of the four IPO needs met or not, every kind of offer, and what the ending makes of it.
    const offers = { none: [], open: [40, 'Megacorp'], unnamed: [40, null], lastWeek: [0, 'Megacorp'], expired: [-1, 'Megacorp'] };
    for (const need of ['all', 'mrr', 'brand', 'hq', 'year']) for (const [offer, [left, from]] of Object.entries(offers)) {
      const s = structuredClone(base);
      s.gameOver = null; s.pendingDecision = null;
      s.week = need === 'year' ? B.retireFromWeek - 1 : B.retireFromWeek + 5;
      s.brand = need === 'brand' ? B.ipoBrand - 1 : 90;
      s.officeStage = need === 'hq' ? 1 : 2;
      if (s.office && 'stage' in s.office) s.office.stage = s.officeStage;
      for (const p of s.products) p.mrr = need === 'mrr' ? 10 : B.ipoMrr;
      s.flags = { ...s.flags, acquisitionOfferUntil: left === undefined ? undefined : s.week + left, acquisitionOfferFrom: from ?? undefined };
      const o = out[`retire ${name} missing:${need} offer:${offer}`] = {};
      o.options = attempt(() => retireOptions(s));
      o.rows = attempt(() => ipoRows(s));
      o.banner = attempt(() => say(retireBanner(host(s), s)));
      o.projected = attempt(() => projectedScore(s));
      o.reports = attempt(() => { const c = host(s); const p = PANELS.reports.build(c); p.update?.(s, true); const t = say(p.el); p.destroy?.(); return t; });
      o.modal = attempt(() => { const c = host(s); openRetire(c); press(c.modals[0].body); return [c.modals[0].title, say(c.modals[0].body), c.sent]; });
    }
    for (const funding of Object.keys(FUNDING)) for (const diluted of [false, true]) for (const cut of [0, 0.1]) {
      const s = structuredClone(base);
      s.founding = { ...s.founding, funding }; s.flags = { ...s.flags, diluted, incubatorCut: cut || undefined };
      const o = out[`score ${name} ${funding} diluted:${diluted} cut:${cut}`] = { projected: attempt(() => projectedScore(s)) };
      o.modal = attempt(() => { const c = host(s); openRetire(c); return say(c.modals[0].body); });
      for (const [won, reason, retiredVia] of [[true, 'retired', 'ipo'], [true, 'retired', 'acquired'], [true, 'ipo'], [true, 'acquired'], [true, 'leader'], [true, 'anniversary'], [false, 'runway'], [false, 'collapse']]) {
        o[`${reason}${retiredVia ?? ''}`] = attempt(() => { const layer = document.createElement('div'); createGameOver({ layer, controls: {}, sfx: () => {}, act: () => ({ ok: true }) }).update({ ...s, gameOver: { won, reason, retiredVia, epilogue: ['One line.'] } }); return say(layer); });
      }
    }

    // Automation: one function at a time through every level and model, then all of them together.
    const fns = Object.keys(base.automation);
    for (const era of ['classic', 'chatgbt', 'agents']) for (const fn of [...fns, 'every']) for (const level of [0, 0.25, 0.5, 1]) for (const model of models) {
      const s = structuredClone(base);
      s.era = { ...s.era, id: era };
      s.unlocks = { ...s.unlocks, automation: 1 };
      for (const f of fns) s.automation[f] = { ...s.automation[f], model, level: fn === 'every' || f === fn ? level : 0 };
      const o = out[`auto ${name} ${era} ${fn} ${level} ${model}`] = {};
      const c = host(s);
      const p = PANELS.automation.build(c);
      document.body.append(p.el);
      p.update?.(s, true);
      o.text = say(p.el);
      const buttons = [...p.el.querySelectorAll('button')];
      o.presses = buttons.map((b2, i) => { const from = c.sent.length; const err = b2.disabled ? 'off' : attempt(() => { b2.click(); }); return [i, b2.textContent.slice(0, 30), err, c.sent.slice(from)]; });
      p.destroy?.();
      o.hours = attempt(() => fns.map((f) => A.fnOversight(s, f)));
      o.cost = attempt(() => fns.map((f) => A.fnCost(s, f)));
      o.who = attempt(() => A.overseerCandidates(s).map((x) => [x.p.id, x.on, x.hours]));
      o.each = attempt(() => s.staff.map((p) => A.overseerHours(s, p)));
    }
  }
  queue.push(['_missing', missing]);
  while (queue.length) flush();
}, 1500000);
