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

// The big office in the agents era with its automation dials at `dial`, and all but `gone` of the team.
const agents = (id, seconds, { dial, gone }, camera, actions) => ({
  id, title: id, query: 'seed=1&speed=0&eras&time=day', warmup: 2, seconds, camera,
  setup: `(async () => {
    ${PIN_PACING}
    const sim = await import('/src/sim/index.js'); const b = await import('/src/sim/bots.js'); const { saveGame } = await import('/src/save/save.js');
    const run = (s, n) => { for (let i = 0; i < n && !s.gameOver; i++) { s.cash = Math.max(s.cash, 2e7); b.botDecide('balanced', s); b.botTurn('balanced', s); sim.tick(s); } };
    const s = sim.createGame({ seed: 1, startEra: 'agents' });
    run(s, 8);
    for (let i = 0; i < 700 && s.office.stage < 2 && !s.gameOver; i++) run(s, 1);
    run(s, 120);
    b.botDecide('balanced', s); s.cash = 1e9; s.asks = []; s.pendingDecision = null; s.outage = null;
    const others = s.staff.filter((p) => !p.founder);
    s.staff = [...s.staff.filter((p) => p.founder), ...others.slice(0, Math.max(0, others.length - ${gone}))];
    if (${gone} >= others.length) s.staff = [s.staff[0]];
    for (const fn of Object.keys(s.automation)) sim.dispatch(s, { type: 'setAutomation', fn, level: ${dial} });
    if (!saveGame(s, localStorage)) throw new Error('save');
    const r = window.__HITL.controls.continueGame(); if (!r.ok) throw new Error('refused ' + r.reason);
    ${CAST}; ${PLAIN}; ${FOUNDERS_IN}
  })()`,
  actions: [...CLEAR_EARLY, { at: 0, js: NO_CHIPS }, ...actions],
});
const DIALS_UP = `(() => { for (const fn of Object.keys(window.__HITL.state.automation)) window.__HITL.dispatch({ type: 'setAutomation', fn, level: 1 }); })()`;
// Where the standing bots are: all of them, or the one nearest their middle.
const BOTS = (one) => `(() => {
  const g = window.__hitlRender.scene.getObjectByName('agents'), desks = new Set(window.__HITL.state.office.placed.map((p) => p.id));
  const bots = window.__hitlRender.agents.units.filter((u) => u.x !== undefined && u.k > 0.9 && !desks.has(u.id));
  if (!bots.length) return window.__bot ?? null;
  const mx = bots.reduce((a, u) => a + u.x, 0) / bots.length, mz = bots.reduce((a, u) => a + u.z, 0) / bots.length;
  const near = bots.reduce((a, u) => (Math.hypot(u.x - mx, u.z - mz) < Math.hypot(a.x - mx, a.z - mz) ? u : a));
  if (${one}) console.log('bot ' + near.id + ' of ' + bots.length);
  return window.__bot = g.localToWorld(new g.position.constructor(${one} ? near.x : mx, 0, ${one} ? near.z : mz));
})()`;
// The company goes down, which turns every agent's screen red.
const OUTAGE = `window.__HITL.state.outage = { productId: window.__HITL.state.products[0].id, kind: 'outage', severity: 3, weeks: 0 }`;

// A classic company played, with its cash kept up, until it has been in the big office for a while.
const BIG = PLAY({ weeks: 900, until: '(s.cash = Math.max(s.cash, 2e7), s.office.stage >= 2 && (window.__big ??= s.week) + 40 <= s.week)' });

const NO_STANDUP = `(() => { const R = window.__hitlRender; const h = R.handleEvents.bind(R); R.handleEvents = (ev, s) => h((ev ?? []).filter((e) => e.type !== 'standup'), s); })()`;
const FOUNDERS_IN = `for (const p of window.__HITL.state.staff) if (p.founder) p.remote = false;`;
// Whatever has been knocked to the floor: at this angle a pen lying behind someone reads as hanging in the air.
const NO_LITTER = `(() => { const g = window.__hitlRender.scene.getObjectByName('loose'); if (g) g.visible = false; })()`;

// The printer's lead-in to the smash: three failed tries, each set through the game's own printer
// props on the save share-printer films. A shiver is a few pixels at this size, so the take exaggerates
// it.
const SHAKE = (seconds) => `(() => {
  const o = window.__hitlRender.props.current().find((e) => e.prop.startsWith('printer'))?.obj;
  if (!o) throw new Error('capture: no printer to shake');
  const tick = o.userData.tick, rz = o.rotation.z, x = o.position.x;
  let t = 0;
  o.userData.tick = (dt) => {
    tick?.(dt);
    t += dt;
    const k = t < ${seconds} ? Math.sin((t / ${seconds}) * Math.PI) : 0;
    o.rotation.z = rz + k * Math.sin(t * 55) * 0.09;
    o.position.x = x + k * Math.sin(t * 80) * 0.025;
  };
})()`;
// The first failure ends with the job half out, crooked, and the light dead.
const DIE = (after) => `(() => {
  const o = window.__hitlRender.props.current().find((e) => e.prop === 'printer')?.obj;
  let sheet, light;
  o.traverse((m) => {
    if (Math.abs(m.position.y - 0.305) < 0.001) sheet = m;
    if (m.material?.emissive && Math.abs(m.position.y - 0.405) < 0.001) light = m;
  });
  if (!sheet || !light) throw new Error('capture: the printer has no sheet or light');
  const tick = o.userData.tick;
  let t = 0;
  o.userData.tick = (dt) => {
    t += dt;
    if (t < ${after}) return tick?.(dt);
    sheet.visible = true;
    sheet.rotation.y = 0.45;
    light.material.emissiveIntensity = 0;
  };
})()`;
// The renderer's own record of each person, noted as it is made, so a take can stand someone by the
// printer and set their face.
const KEEP_PEOPLE = `(() => { window.__recs = new Map(); const set = Map.prototype.set; Map.prototype.set = function (k, v) { if (v?.char?.express && v.staff && this !== window.__recs) set.call(window.__recs, k, v); return set.call(this, k, v); }; })()`;
const PRINTER = `window.__hitlRender.props.current().find((e) => e.prop.startsWith('printer')).obj`;
// The nth founder stands beside the printer, turned to the camera.
const STAND = (nth) => `(() => {
  const o = window.__spot ? { position: window.__spot, rotation: { y: window.__spotYaw } } : ${PRINTER};
  const r = window.__recs.get(window.__HITL.state.staff.filter((p) => p.founder)[${nth}].id), y = o.rotation.y;
  if (r.temp?.moment) return;
  const front = [Math.sin(y), Math.cos(y)], side = [Math.cos(y), -Math.sin(y)];
  const x = o.position.x + front[0] * 0.15 - side[0] * 0.62, z = o.position.z + front[1] * 0.15 - side[1] * 0.62;
  r.pos.set(x, 0, z); r.path = []; r.temp = { anim: 'idle', t: 1e6, keepPos: true };
  r.yaw = Math.atan2(o.position.x + front[0] * 2.4 - x, o.position.z + front[1] * 2.4 - z);
  window.__who = r;
})()`;
// The game refreshes faces from moods, so its own calls are ignored once the take sets one.
const FACE = (name) => `(() => { const c = window.__who.char; (window.__express ??= c.express); c.express = () => {}; window.__express('${name}', { hold: 60 }); })()`;
const ANGRY = `window.__hitlRender.handleEvents([{ type: 'bubble', staffId: window.__who.id, tone: 'bad', text: 'again' }], window.__HITL.state)`;
// The flight camera, low in front of the printer, easing in over the take.
const CLOSE = (seconds, near, far) => `(() => {
  const o = ${PRINTER}, y = o.rotation.y, p = o.position;
  const front = [Math.sin(y), Math.cos(y)], side = [Math.cos(y), -Math.sin(y)];
  const at = (d) => [p.x + front[0] * d - side[0] * 0.25, 1.35 + d * 0.12, p.z + front[1] * d - side[1] * 0.25];
  const look = [p.x - side[0] * 0.28, 0.55, p.z - side[1] * 0.28];
  window.__hitlRender.fly({ keys: [{ t: 0, pos: at(${far}), look, fov: 34 }, { t: ${seconds}, pos: at(${near}), look, fov: 34 }] });
})()`;
// The jam as an office prop: the open decision would freeze the office, poses and faces with it.
const JAM = `window.__HITL.state.office.props.push({ id: 'trailer_jam', prop: 'printer_jammed', x: 1, y: 1, since: window.__HITL.state.week })`;
const LIVE = 'window.__HITL.state.pendingDecision = null';
// The jammed sheet catches the light and blooms into a white patch at this range: the printer is
// drawn a little darker.
const DIM = `${PRINTER}.traverse((m) => { const c = m.isMesh && m.geometry.attributes.color; if (!c || m.userData.dimmed) return; const g = m.geometry.clone(), d = g.attributes.color; for (let i = 0; i < d.count; i++) d.setXYZ(i, d.getX(i) * 0.7, d.getY(i) * 0.7, d.getZ(i) * 0.7); m.geometry = g; m.userData.dimmed = true; })`;
// The smash's save, held on the printer: one of three failed tries, each its own take.
const printerTry = (id, time, actions) => {
  const base = noCard(recast(from(CAPTURE, 'share-printer')));
  return { ...base, id, title: id, query: `${base.query}&time=${time}`, seconds: 8, screenshots: [4, 6], camera: undefined,
    setup: `(async () => { ${KEEP_PEOPLE}; await ${base.setup}; ${FOUNDERS_IN} })()`,
    actions: [...CLEAR_EARLY, { at: 0, js: NO_CHIPS }, { at: 2.6, js: LIVE }, ...actions] };
};
const printerTries = () => [
  // It prints, shivers, and the sheet stops half out.
  printerTry('printer-try1', 'day', [
    { at: 2.95, js: STAND(0) }, { at: 2.95, js: CLOSE(4, 2.0, 2.3) }, { at: 2.95, js: FACE('questioning') },
    // The idle printer starts a job 11 s into its life; this skips it there.
    { at: 3.0, js: `${PRINTER}.userData.tick(11)` }, { at: 3.05, js: SHAKE(1.2) }, { at: 3.05, js: DIE(1.2) },
  ]),
  // Another night, someone else: the red light and PC LOAD LETTER.
  printerTry('printer-try2', 'night', [
    { at: 2.95, js: STAND(1) }, { at: 2.95, js: CLOSE(4, 1.9, 2.2) },
    { at: 3.6, js: JAM }, { at: 3.7, js: DIM }, { at: 3.7, js: SHAKE(0.6) },
    // Held where they stand: a new jam would draw them over to it, across the display.
    ...[3.65, 3.7, 3.8, 4.0, 4.3, 4.8, 5.4].map((at) => ({ at, js: STAND(1) })),
    { at: 4.0, js: FACE('worried') }, { at: 5.2, js: FACE('eyeroll') },
  ]),
  // The first one again: the big shake, and patience gone.
  printerTry('printer-try3', 'day', [
    { at: 2.7, js: JAM }, { at: 2.95, js: DIM }, { at: 2.95, js: STAND(0) }, { at: 2.95, js: CLOSE(4.5, 1.8, 2.3) }, { at: 3.0, js: FACE('questioning') },
    { at: 3.2, js: SHAKE(1.8) }, { at: 4.4, js: ANGRY }, { at: 4.45, js: FACE('gritted') }, { at: 5.6, js: SHAKE(1.0) },
  ]),
];

// The smash with the game's own moment camera, which drops to the floor and looks up at the bat.
const printerSmash = () => {
  const base = noCard(recast(from(CAPTURE, 'share-printer')));
  return { ...base, id: 'printer-smash', title: 'printer-smash', camera: undefined, screenshots: [25, 30],
    setup: `(async () => { ${KEEP_PEOPLE}; await ${base.setup}; ${FOUNDERS_IN} })()`,
    // A founder is held beside where the printer stood while the team is picked and carries it off.
    actions: [...CLEAR_EARLY, { at: 0, js: `${NO_CHIPS}; ${NO_CAPTION}` }, { at: 6.5, js: `window.__spot = ${PRINTER}.position.clone(), window.__spotYaw = ${PRINTER}.rotation.y` }, { at: 7, js: KEY('1', 'Digit1') },
      ...Array.from({ length: 36 }, (_, i) => ({ at: 7.2 + i * 0.2, js: STAND(0) }))] };
};
// The narrator tells the story, so the game's line about the moment stays off the picture.
const NO_CAPTION = `(() => { const st = document.createElement('style'); st.textContent = '#ui .moment-cap { display: none !important; }'; document.head.append(st); })()`;
// A shot without the game's alarm and outage sounds, for a narrator's mix that brings its own.
const noAlarm = (it) => ({ ...it, setup: `(async () => { await ${it.setup}; const { CUES } = await import('/src/audio/manifest.js'); delete CUES['sfx.outage']; delete CUES['sfx.incident']; })()` });

export const ITEMS = [
  ...printerTries(),
  printerSmash(),
  hq('hq-desk', 7, [{ at: 0, target: { js: `(${DESK})()` }, zoom: 8 }, { at: 7, target: { js: `(${DESK})()` }, zoom: 8 }]),
  hq('hq-pull', 8, [{ at: 0, target: { js: `(${DESK})()` }, zoom: 8 }, { at: 1.5, target: { js: `(${DESK})()` }, zoom: 8 }, { at: 7, target: { js: `(${DESK})()` }, zoom: 1.3, ease: 'inOut' }]),
  ...['1-3-garage-opening', '5-1-first-launch', '5-5-burnout-resign', 'share-printer', 'trail-hire', 'trail-build'].map((id) => recast(from(CAPTURE, id))),
  { ...noCard(recast(from(MEDIA, 'moment-user-test'))), id: 'moment-user-test-clean' },
  noAlarm({ ...noCard(recast(from(MEDIA, 'site-loop-incident'))), id: 'site-loop-incident-clean' }),
  // Hiring while still in the garage, so the story's office only ever grows.
  { id: 'hire-garage', title: 'hire-garage', query: 'seed=1&speed=1&time=day', warmup: 2, seconds: 14,
    setup: `(async () => { await ${PLAY({ weeks: 200, until: "s.office.stage === 0 && s.week > 6 && s.candidates.length && s.staff.length < (sim.deskCapacity?.(s) ?? s.office.placed.filter((p) => p.itemId === 'desk').length)", after: 's.cash = Math.max(s.cash, 50000);' })}; ${CAST}; ${FILM}; })()`,
    actions: [...CLEAR_EARLY, { at: 1, js: KEY('t', 'KeyT') }, { at: 1.6, js: CLICK_STARTS('Hire') }, { at: 3.6, js: CLICK_HIRE }, { at: 4.6, js: KEY('Escape') }] },
  ...['moment-user-test', 'site-loop-launch', 'site-loop-incident', 'site-cheque', 'site-loop-automation', 'era-arrival', 'moment-desk-build', 'growth-late', 'moment-printer'].map((id) => recast(from(MEDIA, id))),
  noCard(recast(from(MEDIA, 'site-loop-move'))),
  // "Then hire something cheaper": a few have gone, the agents take their desks and then the floor, and
  // the camera closes on one of them.
  agents('agents-arrive', 8, { dial: 0, gone: 4 },
    [{ at: 0, target: { js: BOTS(false) }, zoom: 1.3 }, { at: 3, target: { js: BOTS(false) }, zoom: 1.3 }, { at: 6.5, target: { js: BOTS(true) }, zoom: 10, ease: 'inOut' }],
    [{ at: 0.4, js: DIALS_UP }]),
  // "Very efficient": the founder, alone among the agents' desks, and then the outage.
  noAlarm(agents('agents-alone', 9, { dial: 1, gone: 999 },
    [{ at: 0, target: { js: `(${DESK})()` }, zoom: 8 }, { at: 3, target: { js: `(${DESK})()` }, zoom: 5, ease: 'inOut' }, { at: 4.5, target: { js: `(${DESK})()` }, zoom: 5 }, { at: 8, target: { js: `(${DESK})()` }, zoom: 2.2, ease: 'inOut' }],
    [{ at: 3.4, js: OUTAGE }])),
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
