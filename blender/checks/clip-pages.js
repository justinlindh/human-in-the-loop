// The clip check's page functions, run by blender/checks/clip.mjs in a browser page and by
// scripts/studio/clip.mjs on the studio engine. Each one is sent as source (Playwright serializes it; the
// engine evaluates the same text with its imports read from the repo), so none may use anything from
// this module's scope: everything it needs comes from window or a dynamic import by site path.

// Installed in each page: measures also count triangles crossing furniture (blender/checks/clip-exact.js),
// which a vertex count misses on a thin slab. The module and its trees are made on the tool stream so
// the game's random stream is untouched. Raycasts (the inside tests) go through per-mesh trees.
export const installExact = async () => {
  const C = await import('/src/render/checks.js');
  const tool = window.__tool(() => Math.random), game = Math.random;
  Math.random = tool;
  let X;
  try { X = await import('/blender/checks/clip-exact.js'); } finally { Math.random = game; }
  C.useExactCross((...a) => window.__tool(() => X.crossFraction(...a)));
  await window.__fastRaycast();
};

// The eras whose offices the seated checks also run in, and the mock each is played in.
export const ERA_SEATS = [['preinternet', 'floor'], ['dotcom', 'floor'], ['web2', 'floor'], ['agents', 'floor']];

// The floor office: `runs` names the one group this page plays (each group gets a fresh page).
export const mainPage = async (runs) => {
  const R = window.__hitlRender, S = window.__HITL.state;
  // The ownership trace, for the failure detail (the worst actor's last trace lines).
  if (R.trace) R.trace.on = true;
  const C = await import('/src/render/checks.js');
  const moods = ['ok', 'coasting', 'burnout', 'tired'];
  S.staff.forEach((p, i) => { const m = moods[i % 4]; if (m === 'tired') { p.mood = 'ok'; p.strain = 90; } else { p.mood = m; p.strain = 0; } p.assignment = { type: 'project', targetId: null }; });
  S.office.placed.push(
    { id: 'k_couch', itemId: 'couch', level: 1, x: 1, y: 9, rot: 0 }, { id: 'k_bean', itemId: 'nap_pod', level: 1, x: 3, y: 9, rot: 0 },
    { id: 'k_pod', itemId: 'nap_pod', level: 2, x: 4, y: 9, rot: 0 }, { id: 'k_arc', itemId: 'arcade', level: 2, x: 11, y: 10, rot: 0 },
    { id: 'k_lib', itemId: 'library', level: 2, x: 12, y: 8, rot: 3 });
  // Everyone walks to their seat and settles, with no perk visits starting, so every desk is
  // checked; the clock only moves with these steps.
  R.perks.hold = true;
  for (let i = 0; i < 120; i++) { window.__tick(1000 / 30); R.sync(S); R.advance(1 / 30); }
  // Then until every person with a desk sits at it (someone may be on a water break), so the
  // desk checks always cover every desk.
  const away = () => R.office.current.desks.filter((d) => {
    const who = S.staff.find((p) => R.perks.peek(p.id)?.seat === d.id);
    if (!who) return false;
    let root = null; R.scene.traverse((o) => { if (o.userData.staffId === who.id) root = o.parent; });
    return !root || Math.hypot(root.position.x - d.seat.x, root.position.z - d.seat.z) > 0.2;
  });
  for (let i = 0; i < 900 && away().length; i++) { window.__tick(1000 / 30); R.sync(S); R.advance(1 / 30); }
  const unseated = away().map((d) => d.id);
  const a = runs.seats ? await C.runClipChecks(R, S) : { results: [] };
  const b = !runs.perks ? { results: [] } : await C.runPerkChecks(R, S, [
    { id: 'k_couch', label: 'couch:sit' }, { id: 'k_couch', nap: true, label: 'couch:nap' }, { id: 'k_bean', soft: true, label: 'beanbag:sprawl' }, { id: 'k_pod', label: 'napPod:lie' },
    { id: 'k_arc', label: 'arcade:stool' }, { id: 'k_lib', slot: 1, label: 'library:armchair' }]);
  if (runs.perks) {
    S.office.placed = S.office.placed.filter((p) => !['k_couch', 'k_bean', 'k_pod'].includes(p.id));
    b.results.push(...await C.runBedChecks(R, S));
  }
  const seatCheck = { name: 'desks:all-seated', pass: unseated.length === 0, unseated };
  await (await import('/src/render/rig.js')).loadRig();
  const dance = [];
  if (runs.tired) dance.push(...await C.runTiredChecks(R, S));
  if (runs.dance) for (const g of ['motivational_polka', 'corporate_synthwave', 'aggressive_bossa_nova', 'sad_lofi']) dance.push(await C.runDanceCheck(R, S, g));
  const pet = runs.pets ? await C.runPetChecks(R, S) : [];
  const robot = runs.robot ? await C.runRobotChecks(R, S) : [];
  const w = runs.walk ? await C.runWalkChecks(R, S) : [];
  w.push(...pet, ...robot);
  if (runs.props) w.push(...await C.runPropChecks(R, S));
  if (runs.y2k) w.push(...await C.runY2kChecks(R, S));
  // Counters and wall items, each on free tiles with a clear row in front (the perk items above go first).
  S.office.placed = S.office.placed.filter((p) => !p.id.startsWith('k_'));
  for (let i = 0; i < 60; i++) { R.sync(S); R.advance(1 / 30); }
  const pairs = runs.pairs ? await C.runPairCheck(R, S, 'floor') : null;
  R.perks.hold = true;
  const { footprint } = await import('/src/render/layout.js');
  const L = R.office.current.L;
  const used = new Set();
  const mark = (p) => { const f = footprint(p.itemId, p.rot); for (let x = 0; x < f.w; x++) for (let y = 0; y < f.h; y++) used.add(`${p.x + x},${p.y + y}`); };
  S.office.placed.forEach(mark);
  for (const [x, y] of L.blocked) used.add(`${x},${y}`);
  const free = (x, y, fw, fh) => { for (let i = -1; i <= fw; i++) for (let j = 0; j <= fh; j++) if (used.has(`${x + i},${y + j}`)) return false; return x > 0 && y + fh < L.grid.h - 1 && x + fw < L.grid.w; };
  const USE = [['espresso', 1], ['espresso', 2], ['espresso', 3], ['water_cooler', 1], ['plant_wall', 1], ['plant_wall', 3], ['bookshelf', 1]];
  const useIds = [];
  USE.forEach(([itemId, level], n) => {
    const f = footprint(itemId, 0);
    for (let y = 0; y < L.grid.h - 2; y++) for (let x = 1; x < L.grid.w - f.w; x++) {
      if (useIds.length > n || !free(x, y, f.w, f.h)) continue;
      const p = { id: `use${n}`, itemId, level, x, y, rot: 0 };
      S.office.placed.push(p); mark(p); for (let i = 0; i < f.w; i++) used.add(`${x + i},${y + f.h}`);
      useIds.push(p.id);
    }
  });
  for (let i = 0; i < 10; i++) { R.sync(S); R.advance(1 / 30); }
  const u = runs.use ? await C.runUseChecks(R, S, useIds) : [];
  if (runs.dance) dance.push(await C.runDanceLengthCheck(R, S));
  const party = runs.party ? await C.runPartyCheck(R, S) : null;
  const dim = runs.dim ? await C.runDimCheck(R, S) : null;
  const sky = runs.sky ? await C.runSkyCheck() : null;
  return [runs.seats ? seatCheck : null, ...a.results, ...b.results, ...dance, ...w, ...u, party, dim, sky, pairs].filter(Boolean);
};

// The garage: two founders still get a game of foosball in now and then.
export const garagePage = async () => {
  const R = window.__hitlRender, S = window.__HITL.state;
  const C = await import('/src/render/checks.js');
  for (let i = 0; i < 120; i++) { window.__tick(1000 / 30); R.sync(S); R.advance(1 / 30); }
  return [await C.runPairCheck(R, S, 'garage')];
};

export const celebrationsPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runCelebrationChecks(window.__hitlRender, window.__HITL.state);
};

export const respondPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runRespondChecks(window.__hitlRender, window.__HITL.state);
};

export const trainingPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runTrainingChecks(window.__hitlRender, window.__HITL.state);
};

export const bigTrainingPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runGroupChecks(window.__hitlRender, window.__HITL.state);
};

export const launchPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runLaunchChecks(window.__hitlRender, window.__HITL.state);
};

export const millionPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runMillionChecks(window.__hitlRender, window.__HITL.state);
};

// id: what the company is for, whose closing scene plays.
export const ambitionPage = async ({ id } = {}) => {
  const C = await import('/src/render/checks.js');
  return C.runAmbitionChecks(window.__hitlRender, window.__HITL.state, { id });
};

export const treePage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runTreeChecks(window.__hitlRender, window.__HITL.state);
};

// add: furniture put in the office first, [[itemId, x, y]]; brush: how much of a person the cart may touch, in
// metres, where a cramped office leaves them no room to go round it; brushes: the same for one case only,
// { 'music-3-1': metres }; starts: check what may happen while a
// scene is still looking for its cart's place too.
export const cartPage = async ({ add = [], brush, brushes, pops, starts = false } = {}) => {
  const C = await import('/src/render/checks.js'), S = window.__HITL.state, R = window.__hitlRender;
  const more = add.map(([itemId, x, y], i) => ({ id: `cart${i}`, itemId, level: 1, x, y, rot: 0 }));
  S.office.placed.push(...more);
  return [...await C.runCartChecks(R, S, { brush, brushes, pops }), ...(starts ? await C.runCartStartChecks(R, S, { add: more }) : [])];
};

export const growthScenePage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runGrowthSceneChecks(window.__hitlRender, window.__HITL.state);
};

export const goodbyePage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runGoodbyeChecks(window.__hitlRender, window.__HITL.state);
};

export const fridgePage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runFridgeChecks(window.__hitlRender, window.__HITL.state);
};

// The offices somebody is old enough in the company to leave.
export const GOODBYES = ['floor', 'hq'];

export const leftBehindPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runLeftBehindChecks(window.__hitlRender, window.__HITL.state);
};

// The kinds of desk something may be left on: today's, the oldest era's crowded one, and the agents'.
export const LEFT_ON = [['floor', null], ['preinternet', 'preinternet'], ['agents', 'agents']];

export const firstAlarmPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runFirstAlarmChecks(window.__hitlRender, window.__HITL.state);
};

// The offices the first of the worst incidents is seen in, one of each size.
export const ALARMS = ['garage', 'floor', 'hq'];

export const endingPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runEndingChecks(window.__hitlRender, window.__HITL.state);
};

// The offices a run is seen to end in, one of each size.
export const ENDINGS = ['garage', 'floor', 'hq'];

export const y2kClockPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runY2kClockChecks(window.__hitlRender, window.__HITL.state);
};

export const cutawayPage = async () => {
  const C = await import('/src/render/checks.js');
  return C.runCutawayChecks(window.__hitlRender, window.__HITL.state);
};

// The offices launches are also filmed in: the garages people start in, with a box monitor and with a
// laptop, and a floor of box monitors.
export const LAUNCH_ERAS = [['garage-preinternet', 'garage', 'preinternet'], ['garage-dotcom', 'garage', 'dotcom'], ['garage-web2', 'garage', 'web2'], ['floor-dotcom', 'floor', 'dotcom']];

// The offices the cut-away walls are checked in: each stage, and one with an early era's wall pieces.
export const CUTAWAYS = [['garage', 'garage'], ['floor', 'floor'], ['hq', 'hq'], ['dotcom', 'floor', 'dotcom']];

// Planted control: a slab far thinner than the vertex spacing through a head. The vertex count of
// the old measure reads nothing; the exact measure must flag it. The slab goes in the tallest band of
// the head's middle half that holds no sampled vertex, thin enough to fit it, so the control holds
// however the head and hair are built.
export const controlPage = async () => {
  const R = window.__hitlRender, S = window.__HITL.state;
  const C = await import('/src/render/checks.js');
  const T = R.THREE;
  for (let i = 0; i < 30; i++) { window.__tick(1000 / 30); R.sync(S); R.advance(1 / 30); }
  let root = null, head = null;
  R.scene.traverse((o) => { if (!root && o.userData.staffId === S.staff[0].id) root = o.parent; });
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (!head && o.isMesh && o.userData.part === 'head') head = o; });
  const box = new T.Box3().setFromObject(head);
  const c = box.getCenter(new T.Vector3());
  const pts = C.probe.vertices(root, 8);
  const quarter = (box.max.y - box.min.y) / 4, lo = box.min.y + quarter, hi = box.max.y - quarter;
  const ys = [lo, ...pts.map((p) => p.y).filter((y) => y > lo && y < hi).sort((a, b) => a - b), hi];
  const band = ys.slice(1).map((y, i) => [ys[i], y]).reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  const slab = window.__tool(() => new T.Mesh(new T.BoxGeometry(2, Math.min(0.004, (band[1] - band[0]) / 2), 2), new T.MeshBasicMaterial()));
  slab.position.set(c.x, (band[0] + band[1]) / 2, c.z);
  R.scene.add(slab); slab.updateMatrixWorld(true);
  const old = C.probe.insideCount(pts, [slab]) / pts.length;
  const now = C.probe.bodyInside(root, [slab]);
  R.scene.remove(slab);
  return [{ name: 'control:head-through-slab', pass: old === 0 && now > 0.01, vertexShare: +old.toFixed(4), exactShare: +now.toFixed(4) }];
};

// A group's cases under its page's name prefix (`era:dotcom:` ...), so two scenes' cases never share a name.
export const prefixed = (own, results) => (own.prefix ? results.map((r) => ({ ...r, name: `${own.prefix}${r.name}` })) : results);

// The groups that open their own scene: the mock, whether --rig applies (the garage plays with the rig
// asked for; the floor pages here always play without it), and the page function. Every other group
// runs mainPage on a fresh floor-office page.
export const OWN_PAGES = {
  garage: { mock: 'garage', rig: true, fn: garagePage },
  celebrations: { mock: 'floor', rig: false, fn: celebrationsPage },
  respond: { mock: 'floor', rig: false, fn: respondPage },
  training: { mock: 'floor', rig: true, fn: trainingPage },
  big_training: { mock: 'floor', rig: true, fn: bigTrainingPage },
  'big_training-hq': { mock: 'hq', rig: false, fn: bigTrainingPage, prefix: 'hq:' },
  fridge: { mock: 'floor', rig: true, fn: fridgePage },
  launch: { mock: 'floor', rig: true, fn: launchPage },
  million: { mock: 'floor', rig: true, fn: millionPage },
  'million-hq': { mock: 'hq', rig: false, fn: millionPage, prefix: 'hq:' },
  ambition: { mock: 'floor', rig: true, fn: ambitionPage },
  'ambition-hq': { mock: 'hq', rig: false, fn: ambitionPage, prefix: 'hq:' },
  'ambition-heart': { mock: 'floor', rig: true, fn: ambitionPage, arg: { id: 'craft' } },
  'ambition-heart-hq': { mock: 'hq', rig: false, fn: ambitionPage, arg: { id: 'craft' }, prefix: 'hq:' },
  'ambition-light': { mock: 'floor', rig: true, fn: ambitionPage, arg: { id: 'trust' } },
  'ambition-light-hq': { mock: 'hq', rig: false, fn: ambitionPage, arg: { id: 'trust' }, prefix: 'hq:' },
  'ambition-tree': { mock: 'floor', rig: true, fn: treePage, prefix: 'tree:' },
  'ambition-tree-hq': { mock: 'hq', rig: false, fn: treePage, prefix: 'tree-hq:' },
  'cart-garage': { mock: 'garage', rig: false, fn: cartPage, prefix: 'garage:' },
  cart: { mock: 'floor', rig: false, fn: cartPage },
  'cart-hq': { mock: 'hq', rig: false, fn: cartPage, prefix: 'hq:' },
  'cart-table': { mock: 'floor', rig: false, fn: cartPage, arg: { add: [['meeting_table', 6, 8]] }, prefix: 'table:' },
  'cart-plants': { mock: 'garage', rig: false, fn: cartPage, arg: { add: [['plant', 5, 4], ['plant', 6, 5], ['plant', 6, 2], ['plant', 1, 4]] }, prefix: 'plants:' },
  'cart-doorway': { mock: 'garage', rig: false, fn: cartPage, arg: { add: [['plant', 4, 5], ['plant', 3, 5]], brush: 0.11 }, prefix: 'doorway:' },
  // People get in past these, one tile wide and round a corner, and so do the speakers, but not the waffle cart.
  'cart-shut': { mock: 'floor', rig: false, fn: cartPage, arg: { pops: ['party'], add: [['foosball', 6, 10], ['foosball', 6, 9], ['foosball', 6, 11], ['foosball', 8, 11], ['desk', 8, 9], ['desk', 10, 10], ['desk', 11, 10], ['desk', 6, 7], ['desk', 5, 10], ['desk', 4, 9], ['desk', 4, 7], ['desk', 11, 8]] }, prefix: 'shut:' },
  // The same at HQ, where the search goes over a far larger floor. In the one case with a limit of its own, an
  // onlooker crosses the cart's way in the narrow part, and how close they pass depends on where everyone was before.
  'cart-shut-hq': { mock: 'hq', rig: false, fn: cartPage, arg: { pops: ['party'], brushes: { 'music-3-1': 0.13 }, starts: true, add: [['meeting_table', 13, 12], ['foosball', 9, 15], ['foosball', 11, 15], ['foosball', 9, 14], ['foosball', 9, 12], ['desk', 11, 13], ['desk', 10, 11]] }, prefix: 'hq-shut:' },
  growth_scene: { mock: 'floor', rig: true, fn: growthScenePage },
  'growth_scene-hq': { mock: 'hq', rig: false, fn: growthScenePage, prefix: 'hq:' },
  'growth_scene-dotcom': { mock: 'floor', rig: false, era: 'dotcom', fn: growthScenePage, prefix: 'dotcom:' },
  ...Object.fromEntries(LAUNCH_ERAS.map(([id, mock, era]) => [`launch-${id}`, { mock, rig: false, era, fn: launchPage, prefix: `${id}:` }])),
  ...Object.fromEntries(GOODBYES.map((mock) => [`goodbye-${mock}`, { mock, rig: true, fn: goodbyePage, prefix: `${mock}:` }])),
  ...Object.fromEntries(LEFT_ON.map(([id, era]) => [`left_behind-${id}`, { mock: 'floor', rig: true, era, fn: leftBehindPage, prefix: `${id}:` }])),
  ...Object.fromEntries(ALARMS.map((mock) => [`first_alarm-${mock}`, { mock, rig: true, fn: firstAlarmPage, prefix: `${mock}:` }])),
  ...Object.fromEntries(ENDINGS.map((mock) => [`ending-${mock}`, { mock, rig: true, fn: endingPage, prefix: `${mock}:` }])),
  y2k_clock: { mock: 'floor', rig: true, era: 'dotcom', fn: y2kClockPage, prefix: 'dotcom:' },
  control: { mock: 'floor', rig: false, fn: controlPage },
  ...Object.fromEntries(CUTAWAYS.map(([id, mock, era]) => [`cutaway-${id}`, { mock, rig: false, era, fn: cutawayPage, prefix: `${id}:` }])),
  // The seated poses and head bounds in a founded era's office (its desks, chairs and clothes), as
  // `era:<id>:desk:...`, then the tired round at the same desks. The scene is a mock played with that
  // era's art on.
  ...Object.fromEntries(ERA_SEATS.map(([era, mock]) => [`era-${era}`, { mock, rig: false, era, fn: mainPage, arg: { seats: true, tired: true }, prefix: `era:${era}:` }])),
};
