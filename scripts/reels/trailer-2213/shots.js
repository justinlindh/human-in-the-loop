// The #2213 rough cuts' shots. Each is a capture item recorded through the real game, with the same
// two founders (their faces and names) put into its save.
//   node scripts/capture.js --manifest scripts/reels/trailer-2213/shots.js --size 1280x720 --fps 30 --only <ids>
import { CLEAN, CLEAR_EARLY, CLICK_STARTS, FOLLOW, ITEMS as CAPTURE, KEY, NO_LOOPS, PIN_PACING, PLAY } from '../../capture-manifest.js';
import { ITEMS as MEDIA } from '../../feature-media/manifest.js';

const PLAIN = `(() => { ${NO_LOOPS}; const st = document.createElement('style'); st.textContent = '#ui, #ui * { visibility: hidden !important; } .hitl-lbl, .hitl-leads { display: none !important; }'; document.head.append(st); })()`;

const FOUNDERS = [
  { name: 'Eva Williams', appearance: { skin: 1, hair: 5, hairColor: '#e8c170', shirt: '#2f3a4a', pants: '#4b5563', accessory: 'headphones', build: 1 } },
  { name: 'Pavel Kagame', appearance: { skin: 0, hair: 0, hairColor: '#1c1c24', shirt: '#ffb020', pants: '#3b3b46', accessory: 'glasses', build: 2 } },
];

// The two founders' looks and names, copied onto the loaded game's founders and reloaded.
// The game's own music and voices are off: the cut lays its own bed and narrator over the game's sounds.
const CAST = `dispatchEvent(new CustomEvent('hitl:audioSettings', { detail: { master: 1, muted: false, bus: { music: 0, voice: 0 } } })); await (async () => {
  const S = window.__HITL.state;
  if (!S?.staff?.some((p) => p.founder)) return;
  const { saveGame } = await import('/src/save/save.js');
  const cast = ${JSON.stringify(FOUNDERS)};
  S.staff.filter((p) => p.founder).forEach((p, i) => { if (cast[i]) Object.assign(p, cast[i]); });
  if (!saveGame(S, localStorage)) throw new Error('could not save the recast game');
  const r = window.__HITL.controls.continueGame(); if (!r.ok) throw new Error('refused ' + r.reason);
})()`;

// The moment caption's Skip button is interface, not story.
const FILM = `${CLEAN}; document.getElementById('clean-shot').textContent += ' #ui .mcap-skip { display: none !important; }'`;
const recast = (item) => ({ ...item, setup: `(async () => { ${item.setup ? `await ${item.setup};` : ''} ${PIN_PACING} ${CAST}; ${FILM}; })()` });
// The hire button names the candidate; the tab "Hire (5)" starts the same way.
const CLICK_HIRE = `[...document.querySelectorAll('button')].find((b) => b.getClientRects().length && /^Hire [^(]/.test(b.textContent.trim()))?.click()`;
const NO_CHIPS = `(() => { const st = document.createElement('style'); st.textContent = '.hitl-stat:not(.hitl-banner) { display: none !important; }'; document.head.append(st); })()`;
// A shot with no decision or incident card over it.
const noCard = (it) => ({ ...it, setup: `(async () => { await ${it.setup}; document.getElementById('clean-shot').textContent += ' #ui .modal.decision, #ui .hud-card, #ui .inccard { display: none !important; }'; })()` });
const from = (list, id) => { const it = list.find((i) => i.id === id); if (!it) throw new Error(`no item ${id}`); return it; };

const DESK = `() => { const who = window.__HITL.state.staff.find((p) => p.founder); let at = null; window.__hitlRender.scene.traverse((o) => { if (!at && o.userData.staffId === who.id) at = o.parent.getWorldPosition(new o.position.constructor()); }); if (at) window.__desk ??= at; return window.__desk ?? null; }`;
// The founder's desk in one era, framed the same way every time.
const desk = (id, era, seconds, mutate = '') => ({
  id, title: id, query: 'seed=1&speed=0&eras&time=day', warmup: 2, seconds,
  setup: `(async () => {
    ${PIN_PACING}
    const sim = await import('/src/sim/index.js'); const b = await import('/src/sim/bots.js'); const { saveGame } = await import('/src/save/save.js');
    const s = sim.createGame({ seed: 1, startEra: '${era}' });
    for (let n = 0; n < 8 && !s.gameOver; n++) { b.botDecide('balanced', s); b.botTurn('balanced', s); sim.tick(s); }
    b.botDecide('balanced', s); s.asks = []; s.pendingDecision = null;
    ${mutate}
    if (!saveGame(s, localStorage)) throw new Error('save');
    const r = window.__HITL.controls.continueGame(); if (!r.ok) throw new Error('refused ' + r.reason);
    ${CAST}; ${PLAIN};
  })()`,
  actions: [...CLEAR_EARLY, ...FOLLOW(DESK, 8, 0.2, seconds)],
});
const ALONE = 's.staff = [s.staff.find((p) => p.founder)];';

// The founder's desk in the HQ in the agents era: the plant where the garage had it (the desk that
// stood there comes out), everyone else gone.
const hq = (id, seconds, camera) => ({
  id, title: id, query: 'seed=1&speed=0&eras&time=day', warmup: 2, seconds, camera,
  setup: `(async () => {
    ${PIN_PACING}
    const sim = await import('/src/sim/index.js'); const b = await import('/src/sim/bots.js'); const { saveGame } = await import('/src/save/save.js');
    const run = (s, n) => { for (let i = 0; i < n && !s.gameOver; i++) { s.cash = Math.max(s.cash, 2e7); b.botDecide('balanced', s); b.botTurn('balanced', s); sim.tick(s); } };
    const s = sim.createGame({ seed: 1, startEra: 'agents' });
    run(s, 8);
    for (let i = 0; i < 700 && s.office.stage < 2 && !s.gameOver; i++) run(s, 1);
    run(s, 120);
    b.botDecide('balanced', s); s.cash = 1e9; s.asks = []; s.pendingDecision = null;
    const me = s.staff.find((p) => p.founder);
    s.staff = [me];
    sim.dispatch(s, { type: 'buyItem', itemId: 'office_robot' });
    const desk = s.office.placed.find((d) => d.id === me.deskId);
    const at = { x: desk.x, y: desk.y + 2 };
    s.office.placed = s.office.placed.filter((p) => !(p !== desk && p.x === at.x && p.y === at.y));
    s.office.placed.push({ id: 'trailer_plant', itemId: 'plant', level: 1, ...at, rot: 0 });
    if (!saveGame(s, localStorage)) throw new Error('save');
    const r = window.__HITL.controls.continueGame(); if (!r.ok) throw new Error('refused ' + r.reason);
    ${CAST}; ${PLAIN};
  })()`,
  actions: [...CLEAR_EARLY],
});

// A classic company played, with its cash kept up, until it has been in the big office for a while.
const BIG = PLAY({ weeks: 900, until: '(s.cash = Math.max(s.cash, 2e7), s.office.stage >= 2 && (window.__big ??= s.week) + 40 <= s.week)' });

const NO_STANDUP = `(() => { const R = window.__hitlRender; const h = R.handleEvents.bind(R); R.handleEvents = (ev, s) => h((ev ?? []).filter((e) => e.type !== 'standup'), s); })()`;
const FOUNDERS_IN = `for (const p of window.__HITL.state.staff) if (p.founder) p.remote = false;`;
// Whatever has been knocked to the floor: at this angle a pen lying behind someone reads as hanging in the air.
const NO_LITTER = `(() => { const g = window.__hitlRender.scene.getObjectByName('loose'); if (g) g.visible = false; })()`;

export const ITEMS = [
  hq('hq-desk', 7, [{ at: 0, target: { js: `(${DESK})()` }, zoom: 8 }, { at: 7, target: { js: `(${DESK})()` }, zoom: 8 }]),
  hq('hq-pull', 8, [{ at: 0, target: { js: `(${DESK})()` }, zoom: 8 }, { at: 1.5, target: { js: `(${DESK})()` }, zoom: 8 }, { at: 7, target: { js: `(${DESK})()` }, zoom: 1.3, ease: 'inOut' }]),
  ...['1-3-garage-opening', '5-1-first-launch', '5-5-burnout-resign', 'share-printer', 'trail-hire', 'trail-build'].map((id) => recast(from(CAPTURE, id))),
  ...['moment-user-test', 'site-loop-incident'].map((id) => ({ ...noCard(recast(from(MEDIA, id))), id: `${id}-clean` })),
  // Hiring while still in the garage, so the story's office only ever grows.
  { id: 'hire-garage', title: 'hire-garage', query: 'seed=1&speed=1&time=day', warmup: 2, seconds: 14,
    setup: `(async () => { await ${PLAY({ weeks: 200, until: "s.office.stage === 0 && s.week > 6 && s.candidates.length && s.staff.length < (sim.deskCapacity?.(s) ?? s.office.placed.filter((p) => p.itemId === 'desk').length)", after: 's.cash = Math.max(s.cash, 50000);' })}; ${CAST}; ${FILM}; })()`,
    actions: [...CLEAR_EARLY, { at: 1, js: KEY('t', 'KeyT') }, { at: 1.6, js: CLICK_STARTS('Hire') }, { at: 3.6, js: CLICK_HIRE }, { at: 4.6, js: KEY('Escape') }] },
  ...['moment-user-test', 'site-loop-launch', 'site-loop-incident', 'site-cheque', 'site-loop-automation', 'era-arrival', 'moment-desk-build', 'growth-late', 'moment-printer'].map((id) => recast(from(MEDIA, id))),
  noCard(recast(from(MEDIA, 'site-loop-move'))),
  { ...noCard(recast(from(MEDIA, 'site-loop-era'))), id: 'agents-arrive' },
  desk('d1990', 'preinternet', 8, ALONE),
  desk('d1990b', 'preinternet', 8),
  desk('d1999', 'dotcom', 8),
  desk('d2008', 'web2', 6),
  { id: 'million', title: 'million', query: 'seed=1&speed=1&time=day', warmup: 2, seconds: 12,
    setup: `(async () => { await ${PLAY({ weeks: 20 })}; ${CAST}; ${FILM}; const C = await import('/src/render/checks.js'); window.__stage = () => C.setupMillion(window.__hitlRender, window.__HITL.state); })()`,
    actions: [...CLEAR_EARLY, { at: 2, js: 'window.__stage()' }] },
  // The office's floating stat chips are dropped from the check shot; its banner stays.
  // The same two moments after the move, in the big office. A standup runs long there and one starting
  // cancels the walk to the check's spot, so that shot drops the standup event. The check goes to two
  // people who are in the office, so the founders come in for it: they're the faces the trailer follows.
  ...[['million-hq', 'setupMillion', 16, `${FILM}; ${NO_CHIPS}`, NO_STANDUP, FOUNDERS_IN],['goodbye-hq', 'setupGoodbye', 10, PLAIN]].map(([id, stage, seconds, hide, quiet, cast = '']) => ({
    id, title: id, query: 'seed=1&speed=1&time=day', warmup: 2, seconds,
    setup: `(async () => { await ${BIG}; ${CAST}; ${cast} ${hide}; const C = await import('/src/render/checks.js'); window.__stage = () => C.${stage}(window.__hitlRender, window.__HITL.state); })()`,
    actions: [...CLEAR_EARLY, ...(quiet ? [{ at: 0, js: quiet }] : []), { at: 2, js: 'window.__stage()' },
      ...(id === 'million-hq' ? Array.from({ length: seconds - 2 }, (_, i) => ({ at: i + 2, js: NO_LITTER })) : [])] })),
  { id: 'goodbye', title:'goodbye', query: 'seed=1&speed=1&time=day', warmup: 2, seconds: 10,
    setup: `(async () => { await ${PLAY({ weeks: 60 })}; ${CAST}; ${PLAIN}; const C = await import('/src/render/checks.js'); window.__stage = () => C.setupGoodbye(window.__hitlRender, window.__HITL.state); })()`,
    actions: [...CLEAR_EARLY, { at: 2, js: 'window.__stage()' }] },
];
