// Runs the scene sweep's samplers (blender/checks/sample.js) in Node on the studio engine instead of in a
// browser: the game's render code steps under the engine's platform, and sample.js sees the same
// `window.__hitlRender`, `__HITL`, `__advance` and `__step` a page gives it. The checks that read the page's
// DOM (screen, tooltip) and the crops (canvas) are browser-only and are not run here.
import { registerHooks } from 'node:module';
import { createRuntime } from './runtime.mjs';
import { resolveState } from './state.mjs';

const ROOT = new URL('../../', import.meta.url);

// sample.js imports the game by absolute path ('/src/sim/props.js'), as a page does.
let mapped = false;
function mapAbsolutePaths() {
  if (mapped) return;
  mapped = true;
  registerHooks({
    resolve(specifier, context, next) {
      if (/^\/(src|blender)\//.test(specifier)) return next(new URL(specifier.slice(1), ROOT).href, context);
      return next(specifier, context);
    },
  });
}

// A mesh pair as the engine reads it: touching or not, and the depth at the check's own tolerance
// (`depthAtTol`, the rule the sweep's pairDepths applies), at the middle of the two meshes' shared box.
async function engineMeasure() {
  const THREE = await import('three');
  const { meshContact, depthAtTol } = await import('./geometry.mjs');
  return (a, b, tol) => {
    const c = meshContact(a, b);
    if (!c.intersects) return null;
    const box = (m) => m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
    return [{ depth: depthAtTol(c, tol), at: box(a).intersect(box(b)).getCenter(new THREE.Vector3()) }];
  };
}

// One scene: the runtime, and the globals a page would hold.
async function open({ state, mock, era, quality, packs }) {
  mapped || mapAbsolutePaths();
  globalThis.__sweepMeasure ??= await engineMeasure();
  const rt = await createRuntime({ state, mock, era, quality, packs });
  const { R, S } = rt;
  // There is nothing to draw on: a render refreshes the scene and skips the draw.
  const render = R.render.bind(R);
  R.render = (dt, options) => render(dt, { ...options, draw: false });
  const step = (n) => { rt.stepTo(rt.frame + n); };
  // As the page's __advance: the world moves without the render pass (no labels, no camera).
  const advance = (n) => { for (let i = 0; i < n; i++) { rt.clock.tick(); R.sync(S); R.advance(1 / 30); R.scene.updateMatrixWorld(); } };
  const game = { state: S };
  Object.assign(globalThis, {
    __sweepNoDom: true,
    __hitlRender: R,
    __HITL: game,
    __advance: advance,
    __step: step,
  });
  // Moments announce themselves as window events for the page's listeners; nobody listens here.
  globalThis.dispatchEvent ??= () => true;
  // Removing a label from the scene asks its element's document for the window's Element class.
  if (globalThis.document) globalThis.document.defaultView ??= globalThis;
  return { rt, R, S, game };
}

// What main.js's route does with events: chat goes through the game's Yak pacer and reaches the renderer as the
// pacer releases it, a step at a time (`yakStep`, called per stepped frame by sample.js); everything else at once.
// `direct` marks the player's own actions, whose chat shows at once.
async function feedEvents(R, S, game) {
  const { createYakPacer } = await import('../../src/yak-pacing.js');
  const yak = createYakPacer();
  let gameT = 0;
  // Status news the game's interface sends to the world instead of a toast (src/ui/index.js, through ui's own
  // routeAmbient): the renderer draws it over its subject, and those bubbles hold back standup turns, so the
  // engine sends it as the page does, after the renderer has the events. A checkout from before routeAmbient
  // sends none.
  const amb = await import('../../src/ui/ambient.js').catch(() => null);
  const { pacingOn = () => false } = await import('../../src/ui/pacing.js').catch(() => ({}));
  const ambient = amb?.routeAmbient ? amb.createAmbient() : null;
  // The interface remembers each product's score at its last launch, for an update's "shipped" bubble.
  const launchScores = new Map();
  const toWorld = (e) => {
    let prevScore;
    if (e.type === 'launch') {
      const p = S.products?.find((x) => x.id === e.productId);
      prevScore = launchScores.get(e.productId);
      if (p) launchScores.set(e.productId, p.score);
    }
    amb.routeAmbient(ambient, e, S, { quiet: pacingOn('quietToasts'), oneLaunchCard: pacingOn('oneLaunchCard'), prevScore });
  };
  const present = (events) => {
    if (!events?.length) return;
    R.handleEvents(events, S);
    if (ambient) for (const e of events) toWorld(e);
  };
  game.emit = (events, direct = false) => {
    if (!events?.length) return;
    const urgentIds = new Set((S.chatPrompts ?? []).filter((p) => !p.resolved).map((p) => p.chatId));
    if (direct) for (const e of events) if (e.type === 'chat') urgentIds.add(e.id);
    present(yak.enqueue(events, { urgentIds, state: S, gameTime: gameT }));
    present(events.filter((e) => e.type !== 'chat'));
  };
  game.yakStep = (dt) => { gameT += dt; present(yak.step(dt, true, { gameTime: gameT, state: S })); };
}

// `mock` and `era` name the scene when the report's name for it differs (`floor@dotcom`).
export async function hostMock({ name, mock, era, quality, ...options }) {
  const { sampleMock } = await import('../../blender/checks/sample.js');
  await open({ mock: mock ?? name, era, quality, packs: options.packs });
  return sampleMock({ name, ...options, crops: 0 });
}

// A saved state (an indexed moment's snapshot, or a find.js match): played as sampleLoaded plays a page
// that loaded it, the open decision answered with its choice.
// An index snapshot plays on with the pacing switches the index was built with.
export async function hostLoaded(o) {
  // A checkout from before the pin has no withIndexPacing; its index was built unpinned too.
  const { withIndexPacing = (fn) => fn() } = await import('../events/play.js');
  return withIndexPacing(() => hostLoadedPinned(o));
}

async function hostLoadedPinned({ file, ...options }) {
  const { sampleLoaded } = await import('../../blender/checks/sample.js');
  const { dispatch } = await import('../../src/sim/index.js');
  const state = await resolveState({ snapshot: file });
  const { R, S, game } = await open({ state, packs: options.packs });
  await feedEvents(R, S, game);
  game.dispatch = (action) => { const res = dispatch(S, action); game.emit(res.events, true); return res; };
  return sampleLoaded({ ...options, crops: 0 });
}

// A seed plays from week 0 with the index's pacing switches, so its decisions open on the tick that raises them.
export async function hostSeed(o) {
  const { withIndexPacing = (fn) => fn() } = await import('../events/play.js');
  return withIndexPacing(() => hostSeedPinned(o));
}

async function hostSeedPinned({ seed, ...options }) {
  const { sampleSeed } = await import('../../blender/checks/sample.js');
  const { tick } = await import('../../src/sim/index.js');
  const state = await resolveState({ seed, week: 0 });
  const { R, S, game } = await open({ state, packs: options.packs });
  await feedEvents(R, S, game);
  game.tickN = (n) => { for (let i = 0; i < n; i++) game.emit(tick(S)); };
  // The sampler reports its week on the console for a browser run's time limit; here it is noise.
  const log = console.log;
  console.log = (...a) => { if (!/^sweep-progress /.test(a[0])) log(...a); };
  try { return await sampleSeed({ seed, ...options, crops: 0 }); } finally { console.log = log; }
}
