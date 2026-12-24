// @vitest-environment happy-dom
// What every panel says over a spread of game states. scripts/tools/panel-compare.mjs copies this into
// src/ui/ of each commit it compares, so the imports are relative to there.
import { writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import '../sim/index.js';
import { decisionVars } from '../sim/events.js';
import { createRng } from '../sim/rng.js';
import { createMockSim } from '../dev/mockSim.js';
import { runBot } from '../sim/bots.js';
import { advice as adviceFor } from '../sim/advisors.js';
import { oversightRequired as oversightNeeded, oversightProvided as oversightHave } from '../sim/automation.js';
import { UNLOCKS } from '../data/unlocks.js';

// Interface modules load one by one, so a commit that moved or removed one is reported, not fatal.
const missing = [];
const load = (path) => import(/* @vite-ignore */ path).catch(() => { missing.push(path); return {}; });
const { PANELS = {} } = await load('./panels/index.js');
const V = await load('./v2content.js');
const P = await load('./placement.js');
const C = await load('./content.js');
const { retireOptions, projectedScore, openRetire, ipoRows } = await load('./retire.js');
const { goalProgress } = await load('./goalProgress.js');
const { moveAvailable } = await load('./officePrompt.js');
const { createGameOver } = await load('./gameover.js');
const { createPostBar } = await load('./yakPosts.js');
const { overseerCandidates } = await load('./panels/automation.js');
// The screen around the panels, and the question card.
const { createNextUI } = await load('./next/index.js');
const { createLeftNeeds } = await load('./leftNeeds.js');
const { createQuestion } = await load('./next/question.js');
const { EVENTS = {} } = await load('../data/events.js');
const { decisionSize } = await load('../sim/sizes.js');

const visible = (el) => !el.closest('[hidden]');
const said = (root) => {
  const copy = root.cloneNode(true);
  copy.querySelectorAll('[hidden]').forEach((e) => e.remove());
  return copy.textContent + [...copy.querySelectorAll('[title],[aria-label],button')].map((e) => `|${e.title ?? ''}${e.getAttribute('aria-label') ?? ''}${e.disabled ? '(off)' : ''}`).join('');
};

// The new screen on a wide window: what it says with every row shown, then what each button sends.
function nextScreen(s) {
  const calls = [];
  const sends = (name) => (...a) => { calls.push([name, ...a]); return { ok: true }; };
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const size = [innerWidth, innerHeight];
  window.happyDOM.setViewport({ width: 1600, height: 900 });
  document.body.replaceChildren();
  const layer = document.body.appendChild(document.createElement('div'));
  try {
    const ui = { act: sends('act'), open: sends('open'), openMoney: sends('money'), openSettings: sends('settings'), setSpeed: sends('speed'), openNumbers: (body) => sends('numbers')(body?.textContent), openLaunch: sends('launch'), pickPeople: sends('pickPeople'), showIncident: sends('incident'), answerPrompt: sends('answer'), extraNeeds: () => [], leftNeeds: createLeftNeeds?.({ act: sends('leave'), live: () => s }) };
    const chatPanel = { el: document.createElement('div'), maximized: false, toggle: sends('chat.toggle'), setMax: sends('chat.max'), revealPrompt: sends('chat.reveal') };
    const next = createNextUI({ layer, getState: () => s, controls: { getSpeed: () => 1, getQuality: () => 'high' }, ui, chatPanel, choose: sends('choose') });
    next.update(s);
    layer.querySelector('.nx-more')?.click();
    now += 1000;
    next.update(s);
    const text = said(layer);
    const pressed = [...layer.querySelectorAll('button')].filter(visible).map((b) => {
      calls.length = 0;
      b.click();
      return [b.textContent, b.getAttribute('aria-label'), calls.slice()];
    });
    return { text, pressed };
  } finally {
    clock.mockRestore();
    window.happyDOM.setViewport({ width: size[0], height: size[1] });
    document.body.replaceChildren();
  }
}

// One event's question card: as it opens, then each choice previewed and pressed, with what pressing, Agree and
// Enter each send. The size, which picks the layout, is the one the game would give it.
function card(s, ev, sized) {
  const root = document.createElement('div');
  const chosen = [];
  const q = createQuestion({ root, choose: (i) => chosen.push(i), onPreview: () => {} });
  const subjectId = s.staff[0]?.id;
  const asked = { eventId: ev.id, subjectId, vars: decisionVars(s, createRng(1), subjectId) };
  const { size, agree } = decisionSize ? decisionSize(s, asked) : { size: ev.size, agree: ev.choices.map((c) => !!c.agree) };
  if (size === 'company') sized.company++;
  sized.cards++;
  const choices = ev.choices.map((c, i) => ({ label: c.label, hint: c.hint, available: true, agree: agree[i] }));
  const d = { ...asked, size, title: ev.title, text: ev.text, choices };
  q.update({ ...s, pendingDecision: d }, d);
  const opened = said(root);
  const sent = (press) => { chosen.length = 0; press(); return chosen.slice(); };
  const buttons = [...root.querySelectorAll('button.nx-choice')];
  const pressed = buttons.map((b, i) => {
    b.dispatchEvent(new Event('focus'));
    const tried = said(root.querySelector('.nx-have') ?? b);
    const click = sent(() => b.click());
    const after = said(root);
    const agreed = sent(() => root.querySelector('.nx-agree')?.click());
    const enter = sent(() => q.onKey?.({ key: 'Enter', target: root }));
    // The keyboard's way round: with this one picked, Tab to the next choice and press Enter there.
    const next = buttons[(i + 1) % buttons.length];
    next.dispatchEvent(new Event('focus'));
    const tabbed = sent(() => q.onKey?.({ key: 'Enter', target: next }));
    return [tried, after, click, agreed, enter, tabbed, said(root)];
  });
  return [opened, ...pressed];
}

vi.hoisted(() => vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({}) }))));

it('dumps what the interface shows', () => {
  vi.useFakeTimers();
  const out = {};
  const attempt = (f) => { try { return f() ?? null; } catch (e) { return `THREW ${e.message}`; } };
  const states = {};
  for (const m of ['garage', 'floor', 'hq', 'incident', 'night', 'ending']) states[`mock-${m}`] = createMockSim({ scenario: m }).state ?? createMockSim({ scenario: m }).getState?.();
  for (const [bot, seed, founding, weeks] of [
    ['balanced', 11, {}, [0, 1, 30, 110, 200, 300, 420, 600, 800]], ['squads', 4, { founders: ['hustler', 'seller'], funding: 'family' }, [60, 250, 500, 700]],
    ['sensible', 7, { startEra: 'agents', funding: 'preseed' }, [0, 90, 300, 600]], ['balanced', 3, { startEra: 'preinternet' }, [0, 60, 200, 500]],
    ['balanced', 5, { startEra: 'chatgbt', funding: 'family' }, [0, 100, 400]],
  ]) {
    const last = Math.max(...weeks);
    if (weeks.includes(0)) runBot(bot, seed, 0, { founding, setup: (s) => { states[`${bot}-${seed}-w0`] = structuredClone(s); } });
    const r = runBot(bot, seed, last, { founding, onWeek: (s) => { if (weeks.includes(s.week)) states[`${bot}-${seed}-w${s.week}`] = structuredClone(s); } });
    states[`${bot}-${seed}-end`] = structuredClone(r.state);
  }
  const sized = { cards: 0, company: 0 };
  for (const [name, s] of Object.entries(states)) {
    const o = out[name] = { week: s.week, stage: s.officeStage, expansion: s.office?.expansion };
    const ctx = { getState: () => s, act: () => ({ ok: true }), sfx: () => {}, toast: () => {}, open: () => {}, closeDrawer: () => {}, openModal: (m) => { o.modal = m.body.textContent; return () => {}; }, growth: { hasUnseen: () => false, unseen: () => null, take: () => null }, build: null };
    for (const id of Object.keys(PANELS)) o[`panel.${id}`] = attempt(() => {
      const p = PANELS[id].build(ctx); p.update?.(s, true);
      const t = p.el.textContent + [...p.el.querySelectorAll('[title],[data-tip],button')].map((e) => `|${e.title ?? ''}${e.dataset.tip ?? ''}${e.disabled ? '(off)' : ''}`).join('');
      p.destroy?.(); return t;
    });
    o.retire = attempt(() => retireOptions(s));
    o.ipoRows = attempt(() => ipoRows(s));
    o.projected = attempt(() => projectedScore(s));
    o.retireModal = attempt(() => { openRetire(ctx); return null; });
    o.advice = attempt(() => adviceFor(s));
    o.goals = attempt(() => V.GOALS.map((g) => [g.id, goalProgress(s, g), V.goalReward(g)]));
    o.move = attempt(() => moveAvailable(s)?.id);
    o.capacity = attempt(() => C.capacityOf(s));
    o.policies = attempt(() => C.POLICIES.map((p) => [p.id, C.policyUnlocked(s, p)]));
    o.meaning = attempt(() => V.meaningShown(s));
    o.oversight = attempt(() => [oversightNeeded(s), oversightHave(s), overseerCandidates(s).map((x) => [x.p.id, x.on, x.hours])]);
    o.incident = attempt(() => ['db_wipe', 'pricing_rewrite', 'mass_email', 'outage'].map((k) => V.incidentLabel(s, k)));
    o.before = attempt(() => V.ERAS.map((e) => V.beforeEra(s, e.id)));
    o.post = attempt(() => { const b = createPostBar({ layer: document.body, getState: () => s }); b.update(s); return b.bar.textContent + b.bar.style.display; });
    for (const itemId of ['desk', 'plant', 'server_rack', 'water_cooler', 'meeting_table', 'espresso', 'library', 'nonsense']) {
      o[`fit.${itemId}`] = attempt(() => [0, 1].map((rot) => P.firstFit(s, itemId, rot)));
      o[`place.${itemId}`] = attempt(() => { const r = []; for (let x = -1; x < 34; x += 3) for (let y = -1; y < 23; y += 2) r.push([P.checkPlace(s, { itemId, x, y, rot: (x + y) & 3 }), P.adjacencyPreview(s, { itemId, x, y, rot: 0 })]); return r; });
    }
    o.moves = attempt(() => (s.office.placed ?? []).slice(0, 12).map((p) => [P.checkPlace(s, { itemId: p.itemId, x: p.x + 1, y: p.y, rot: p.rot, moveId: p.id }), P.adjacencyPreview(s, { itemId: p.itemId, x: p.x, y: p.y, rot: p.rot, moveId: p.id }), P.rectOf(p), P.itemAt(s, p.x, p.y)?.id]));
    o.over = attempt(() => { const layer = document.createElement('div'); const g = { ...s, gameOver: s.gameOver ?? { won: true, reason: 'ipo', score: 5, epilogue: [] } }; createGameOver({ layer, controls: {}, sfx: () => {} }).update(g); return layer.textContent; });
    if (createNextUI) o.next = attempt(() => nextScreen(structuredClone(s)));
    if (createQuestion && (name === 'balanced-11-w30' || name === 'balanced-11-w200')) {
      for (const ev of Object.values(EVENTS).filter((e) => e.choices)) o[`card.${ev.id}`] = attempt(() => card(s, ev, sized));
    }
  }
  out.content = attempt(() => {
    const ids = V.ARCHETYPES.map((a) => a.id);
    return {
      ARCHETYPES: V.ARCHETYPES, FUNDING: V.FUNDING.map((f) => [f, V.fundingCash(f), V.fundingMult(f)]), GOALS: V.GOALS.map((g) => g.id), ERAS: V.ERAS, ERA: Object.keys(V.ERA), GOAL: Object.keys(V.GOAL),
      unlock: [...UNLOCKS.map((u) => u.key), ...C.POLICIES.map((p) => `policy.${p.id}`), 'squads', 'nonsense'].map((k) => [k, V.unlockInfo(k), V.unlockShort(k)]),
      warn: ids.flatMap((a) => ids.map((b) => [a, b, V.foundingWarning([a, b])])).concat([V.foundingWarning(['hustler']), V.foundingWarning([])]),
      blurb: V.ARCHETYPES.map(V.archetypeBlurb), CATALOG: V.CATALOG, desk: Object.keys(V.CATALOG).filter(V.isDesk), strain: V.STRAIN_WARN,
    };
  });
  out._missing = missing;
  if (sized.cards) out._notes = [`${sized.cards} question cards drawn, ${sized.company} of them as company questions`];
  writeFileSync(process.env.PROBE_OUT, JSON.stringify(out, (k, v) => (typeof v === 'function' ? 'fn' : v === undefined ? 'undef' : v), 1));
}, 600000);
