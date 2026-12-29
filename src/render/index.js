import * as THREE from 'three';
import { spotDebug } from './spots.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { createSceneGraph } from './scene.js';
import { createCameraRig } from './camera.js';
import { createGoTo } from './go-to.js';
import { createLighting, createBackdrop } from './lighting.js';
import { createReflections } from './reflections.js';
import { loadSurfaces } from './surfaces.js';
import { loadEmotes } from './emotes.js';
import { createPost } from './post.js';
import { sizeCanvas } from './canvas-size.js';
import { SHADOW_RADIUS, setSoftShadows } from './soft-shadow.js';
import { checkLightSkip } from './light-skip.js';
import { createFly } from './fly.js';
import { createSwoops } from './swoops.js';
import { createMoveWave } from './move-wave.js';
import { createFirstPerson } from './firstperson.js';
import { setRingsShown, setFaceMorphs } from './character.js';
import { buildKitBoard, buildPropLineup, buildItemLineup, buildCharLineup, buildCharTurnaround, buildWardrobeLineup, buildIconBoard, buildFaceBoard, buildCastBoard, buildCrowdBoard } from './debug.js';
import { setGlowScale, mat } from './materials.js';
import { ambitionModels, pieceOf } from './ambition.js';
import { loadModels, hasModel, useLightKit, ERA_MODELS, BOOMBOX_MODELS } from './models.js';
import { setRigEnabled } from './rig.js';
import { createScreens } from './screens.js';
import { createOffice, kindOf } from './office.js';
import { createProps } from './props.js';
import { createSurroundings, groundY } from './surroundings.js';
import { eraArtActive, eraArtWanted, syncEraArt, throwbackActive } from './era-art.js';
import { wardrobeEra } from './wardrobe.js';
import { isSoftwareRenderer } from '../quality.js';
import { createProbe } from './probe.js';
import { createLabels } from './labels.js';
import { createFx } from './fx.js';
import { createAssembly, KITS } from './assemble.js';
import { createLoops } from './loops.js';
import { createLoose } from './loose.js';
import { createStaffSync } from './sync.js';
import { createHeldEvents } from './held-events.js';
import { setTrailing } from './trail.js';
import { reseed, reset as resetRand } from './rand.js';
import { createBuild } from './build.js';
import { createPortraits } from './portraits.js';
import { createInterviewFeeds } from './interview-feed.js';
import { advisorPerson } from './advisors.js';
import { createRival } from './rival.js';
import { createCompanySign } from './company-sign.js';
import { inCompanyColor } from './company-color.js';
import { createAgents } from './agents.js';
import { nocLook, paintNoc } from './noc.js';

const STAGE_ZOOM = [1, 1.05, 1.25];
const PIECE_METRE_PX = 52;    // "Show me": how big a metre is at least, in CSS px, so a phone shows the piece big enough to read

const WILT_WEEKS = 16;
const RECOVER_WEEKS = 6;
// The red screen takeover (bridge loan) also washes the room red through the alarm light, pulsing
// slowly, and reddens the screen's edges (the alarm vignette), so it reads in a wide shot where the
// monitors themselves are a few pixels. edge: the vignette's opacity per unit of wash.
const RED_WASH = { k: 0.55, pulse: 0.2, hz: 0.6, edge: 1.1 };
// How much of an incident's red the fill loses at night, when the fill lights the street far more than
// the lamplit office: the red light over the people carries it.
const NIGHT_CALM = 0.85;
function lockdownLevel(state) {
  const L = state.lockdown;
  if (!L) return { dim: 0, wilt: 0 };
  const w = state.week ?? 0;
  if (w < L.until) return { dim: 1, wilt: Math.min(1, Math.max(0, (w - L.since) / WILT_WEEKS)) };
  const peak = Math.min(1, Math.max(0, (L.until - L.since) / WILT_WEEKS));
  return { dim: 0, wilt: peak * Math.max(0, 1 - (w - L.until) / RECOVER_WEEKS) };
}

// Wilting tints the shared leaf materials toward dry brown (every plant uses them).
const LEAVES = ['leaf', 'leaf_dark', 'leaf_light'];
const WILT_TO = new THREE.Color('#a08a5a');
let wiltSeen = -1;
const leafBase = new Map();
function setWilt(k) {
  if (Math.abs(k - wiltSeen) < 0.01) return;
  wiltSeen = k;
  for (const n of LEAVES) {
    const m = mat(n);
    if (!leafBase.has(n)) leafBase.set(n, m.color.clone());
    m.color.copy(leafBase.get(n)).lerp(WILT_TO, 0.7 * k);
  }
}

const DEBUG_VIEWS = {
  kit: { '1': buildKitBoard },
  props: { '1': buildPropLineup },
  items: { '1': buildItemLineup },
  chars: { '1': buildCharLineup, '2': buildCharTurnaround, '3': buildWardrobeLineup, '4': buildWardrobeLineup, '5': buildFaceBoard, '6': buildCastBoard, '7': buildCrowdBoard },
  icons: { objects: (g) => buildIconBoard(g, labelsElRef) },
};

let labelsElRef = null;

const SEAT_Y = 0.42;         // metres: how high a desk chair's seat is
const BLOOM = 0.55;         // the bloom pass's strength (post.js)
const FLY_BLOOM = 0.3;       // its strength while the flying camera is on
const FLY_NEAR = 1.5;        // metres from the flying camera within which a person is warned about

export function createRenderer({ canvas, labelsEl, quality = 'high' }) {
  resetRand();
  labelsElRef = labelsEl;
  let q = ['low', 'medium', 'high'].includes(quality) ? quality : 'high';
  useLightKit(q === 'low');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;   // leaves palette colours as they are, and only rolls off the brightest
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Counters cover every pass of a frame (shadows, AO, main, post), reset once per frame.
  renderer.info.autoReset = false;
  checkLightSkip(renderer);
  const perf = { calls: 0, triangles: 0, ms: 0, frames: 0 };

  const labels = new CSS2DRenderer();
  labels.domElement.style.position = 'absolute';
  labels.domElement.style.inset = '0';
  labels.domElement.style.pointerEvents = 'none';
  labelsEl?.appendChild(labels.domElement);

  const { scene, office: debugRoot } = createSceneGraph();
  const rig = createCameraRig(canvas);
  const goTo = createGoTo(rig, (id) => staff?.positionOf(id));
  const lighting = createLighting(scene, { shadowSize: q === 'low' ? 1024 : 2048 });
  const reflections = createReflections(renderer, scene, lighting.env);
  reflections.setQuality(q);
  lighting.setQuality(q);
  const backdrop = createBackdrop();
  scene.background = backdrop.texture;
  lighting.env.listeners.add(backdrop.update);
  const screens = createScreens({ low: () => q === 'low' });

  const params = new URLSearchParams(location.search);
  // Authored clips for the poses the rig covers are the default look; Low quality (and ?rig=0) keeps
  // the lighter procedural poses. ?rig=1 forces the rig on at any quality.
  const rigParam = params.get('rig');
  const rigWanted = () => (rigParam === '1' ? true : rigParam === '0' ? false : q !== 'low');
  const rigLoaded = setRigEnabled(rigWanted());
  let debugBuild = null;
  for (const [k, views] of Object.entries(DEBUG_VIEWS)) if (views[params.get(k)]) debugBuild = views[params.get(k)];

  let office = null;
  let noc = null, nocT = 0;
  let props = null;
  let surroundings = null;
  let probeImpl = null;
  const charOf = (x) => staff?.charOf(x) ?? staff?.moments?.extras?.().find((e) => e.id === x)?.char ?? null;
  // A staged prop by its state id, or by its kind ('pizza_boxes') when one of that kind stands.
  const propOf = (x) => props?.objectOf?.(x) ?? props?.current?.().find((p) => p.prop === x)?.obj ?? null;
  const probeFor = () => (probeImpl ??= createProbe({ scene, camera: rig.camera, office, charOf, stagingOf: (x) => staff?.moments?.staging?.(x) }));
  let staff = null;
  let build = null;
  let rival = null;
  let companySign = null;
  let agents = null;
  const labelLayer = new THREE.Group();
  labelLayer.name = 'labels';
  scene.add(labelLayer);
  const floating = createLabels(labelLayer);
  // Nothing is thrown about for anyone who asked for less motion.
  const lessMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const plain = () => q === 'low' || !!lessMotion?.matches;
  // Nothing jumps off desks that are not up yet.
  const loose = createLoose({ parent: scene, getOffice: () => office, ground: groundY, low: plain, bare: () => moveWave.on });
  setTrailing(() => !plain());
  const fx = createFx({ scene, overlayEl: labelsEl, loose });
  const assembly = createAssembly({ parent: () => office.floorGroup, puff: fx.puff });
  const loops = createLoops({ parent: scene, exposure: renderer.toneMappingExposure });
  const standingAt = (id) => (staff?.charOf(id)?.root.visible ? staff.positionOf(id) : null);
  let ready = false;
  let currentWardrobe = null;
  let employer = null;
  const portraits = createPortraits({ ready: () => ready, lowQuality: () => q === 'low', wardrobe: () => currentWardrobe, dressed: (person) => inCompanyColor(person, employer) });
  const feeds = createInterviewFeeds({ ready: () => ready, lowQuality: () => q === 'low', wardrobe: () => currentWardrobe });
  let firstStage = true;
  if (debugBuild) {
    const b = debugBuild(debugRoot);
    // The view builds when its models load; ready follows a tick later, once it has built.
    Promise.all([loadModels(), loadSurfaces(), loadEmotes(), rigLoaded]).then(() => Promise.resolve()).then(() => { ready = true; });
    rig.setBounds(b);
    lighting.fitShadow(b);
    lighting.setInteriorLights([{ x: -2, y: 2.4, z: -2 }, { x: 2, y: 2.4, z: 2 }]);
  } else {
    office = createOffice({ parent: scene, screens, lighting, low: () => q === 'low', onLanded: announceLanded });
    props = createProps(office, screens, { upAndGone: (id, deskId) => staff?.upAndGone(id, deskId) ?? true });
    surroundings = createSurroundings({ parent: scene, low: () => q === 'low', lighting });
    agents = createAgents({
      office, parent: scene, screens, low: () => q === 'low', view: () => rig.yawStep, people: () => [...(staff?.walkers() ?? []), ...(fp.walkingAt ? [fp.walkingAt] : [])],
      puff: (x, z) => fx.puff(x, z, 0.45), glance: (x, z) => staff?.glanceAt(x, z), passing: (x, z, h) => swoops.passing(x, z, h),
    });
    staff = createStaffSync({ office, parent: scene, labels: floating, fx, loose, rig, agentScreen: (id) => agents.deskScreen(id), caricature: (p) => portraits.caricature(p), setDim: (k) => { partyDim = k; }, setAccent: (...a) => lighting.setAccent(...a), setPictureLight: (a, b, i) => lighting.setPictureLight(a, b, i), setBeam: (...a) => lighting.setBeam(...a), compile: (mesh) => post.compile?.(mesh), getProps: () => props, low: () => q === 'low' });
    build = createBuild({ office, getCamera: () => rig.camera, canvas, hint: (q) => staff?.perks.playHint(q) ?? null, markers: () => staff?.perks.markers ?? [] });
    rival = createRival({ office, wallProps: () => office.hungSpans() });
    companySign = createCompanySign({ office });
    Promise.all([loadModels(), loadSurfaces(), loadEmotes(), rigLoaded]).then(() => { ready = true; });
  }
  const applyDebugCamera = () => {
    if (params.get('zoom')) rig.setZoom(Number(params.get('zoom')));
    if (params.get('at')) {
      const [ax, az] = params.get('at').split(',').map(Number);
      rig.focus({ x: ax, z: az });
      rig.update(10);
    }
  };
  if (debugBuild) applyDebugCamera();

  function size() {
    return { w: canvas.clientWidth || innerWidth, h: canvas.clientHeight || innerHeight };
  }
  // Software GL draws every pixel on the CPU, so Low renders it at half scale.
  const softwareGL = (() => {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return isSoftwareRenderer(String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)));
  })();
  // Inside, walls and floor fill every pixel at full shading cost, so Low draws first person smaller still.
  const FP_LOW_SCALE = 0.75;
  let drawingInside = false;
  function pixelRatio() {
    if (q !== 'low') return Math.min(devicePixelRatio || 1, 2);
    return (softwareGL ? 0.5 : 1) * (drawingInside ? FP_LOW_SCALE : 1);
  }

  const s0 = size();
  sizeCanvas(renderer, s0.w, s0.h, pixelRatio());
  const post = createPost(renderer, scene, rig.camera, q);
  // The dev flying camera (fly.js): a keyframed perspective camera for trailer shots.
  const fly = createFly({ getWallH: () => office?.current?.L?.wallH ?? 3 });
  let tiltWanted = true;
  // The swoop (swoops.js): in close for a big moment, and back to the player's view. A menu or a card
  // holds it off; a paused game doesn't, since the office still moves in while paused.
  const swoops = createSwoops({
    rig, getOffice: () => office, getStaff: () => staff, getSurroundings: () => surroundings,
    // closing: asked from the call that ends a stop, when whatever stopped the game still counts as open.
    // cardWaits: for a shot that an open question's card waits for (alarmHold).
    busy: (closing = false, cardWaits = false) => fp.mode !== 'off' || fly.active || !!build?.mode
      || (!closing && (menuOpen || (decisionOpen ? !cardWaits : menuPaused && !speedZero))),
  });
  const alarmHold = () => swoops.kind === 'first_alarm';
  let swoopDrawn = false;
  const moveWave = createMoveWave({ getOffice: () => office, playing: () => swoops.kind === 'office_move' && !plain() });
  // First-person views (firstperson.js). The overhead view is saved on entry and put back on exit.
  let overhead = null, drawCam = rig.camera;
  const fp = createFirstPerson({ getOffice: () => office, getStaff: () => staff, getBots: () => agents?.standing ?? [], onAutoExit: () => { leaveFirstPerson(); announceFirstPerson(); } });
  function enterFirstPerson() {
    if (!overhead) overhead = { at: rig.goal, zoom: rig.zoomGoal };
    post.setTiltShift(false);
  }
  function leaveFirstPerson() {
    if (!overhead) return;
    rig.focus(overhead.at, overhead.zoom);
    rig.update(10);
    overhead = null;
    post.setTiltShift(fly.active ? !!fly.path.tilt : tiltWanted);
  }
  function announceFirstPerson() {
    if (typeof dispatchEvent === 'function') dispatchEvent(new CustomEvent('hitl:firstPerson', { detail: { mode: fp.mode } }));
  }

  function applyQuality() {
    setRigEnabled(rigWanted());
    setSoftShadows(q !== 'low');
    lighting.sun.shadow.radius = SHADOW_RADIUS[q];
    lighting.setShadowSize(q === 'low' ? 1024 : 2048);
    // Sampling the sun's shadow map costs every lit pixel, which software GL draws on the CPU.
    lighting.sun.castShadow = !(q === 'low' && softwareGL);
    lighting.setInteriorBudget(q === 'low' ? 2 : 6);
    surroundings?.setQuality();
    staff?.setCharacterShadows(q !== 'low');
    // Morph targets cost vertex work per face; Low swaps in baked faces instead.
    setFaceMorphs(q !== 'low');
    setGlowScale(q === 'low' ? 0.45 : 1);
    screens.setBrightness(q === 'low' ? 1.0 : 1.7);
    labels.domElement.classList.toggle('hitl-flat', q === 'low');
  }
  applyQuality();

  function resize() {
    const { w, h } = size();
    sizeCanvas(renderer, w, h, pixelRatio());
    post.setSize(w, h);
    labels.setSize(w, h);
    rig.resize(w, h);
    swoops.camera.aspect = w / h;
    fly.camera.aspect = w / h;
    fly.camera.updateProjectionMatrix();
    fp.camera.aspect = w / h;
    fp.camera.updateProjectionMatrix();
  }
  resize();

  let timeOfDay = 0.45;
  let lastT = -1;
  // The day's own hour, unless a moment has one of its own.
  function lightHour() {
    const t = staff?.moments.hour(timeOfDay) ?? timeOfDay;
    if (Math.abs(t - lastT) < 0.0005) return;
    lastT = t;
    lighting.setTimeOfDay(t);
  }
  let pendingUpgrade = false;
  let stageJustBuilt = false;
  let kitsCut = false;    // the furniture sold in this office and era is ready to go up in parts
  let company = null;  // the state object of the company on show: another object is another company
  let buildSig = '';
  let partyDim = 0;
  let washT = 0;   // seconds the red takeover has been up
  let speedZero = false;
  let menuPaused = false;
  let playing = true;
  let menuOpen = false;
  let firstSync = true;

  const held = createHeldEvents(play);

  let decisionOpen = false;
  // Era art and clothes load the first time a company wears them; until then the office waits
  // as it does for the other models.
  let eraModels = null;
  let boombox = null;
  function eraModelsReady(state) {
    if (eraModels === 'ready' || !eraArtWanted(state)) return true;
    if (ERA_MODELS.every(hasModel)) { eraModels = 'ready'; return true; }
    // A model that fails to load is warned about and left out, as at the start.
    eraModels ??= loadModels(ERA_MODELS).then(() => { eraModels = 'ready'; });
    return false;
  }
  // The boombox models load in the background once a game has a radio; a placed boombox holds the
  // sync until they arrive, so it never shows as a crate.
  // A sync held for them runs again with the newest state once they arrive.
  let boomboxHeld = null;
  function boomboxReady(state) {
    if (boombox === 'ready' || !state.radio) return true;
    if (BOOMBOX_MODELS.every(hasModel)) { boombox = 'ready'; return true; }
    boombox ??= loadModels(BOOMBOX_MODELS).then(() => {
      boombox = 'ready';
      if (kitsCut) assembly.add(office.samples([BOOMBOX_MODELS[0]]));   // it looks the same at any level
      const s = boomboxHeld;
      boomboxHeld = null;
      if (s) sync(s);
    });
    if (!state.office?.placed?.some((p) => p.itemId === 'boombox')) return true;
    boomboxHeld = state;
    return false;
  }
  // The models of what the company is for load once it has been picked. A piece that already stands there, or a
  // trophy, holds the sync until they arrive.
  const ambitionLoads = new Set(), ambitionIn = new Set();   // asked for; there, or failed to load
  let ambitionHeld = null;
  function ambitionReady(state) {
    const missing = ambitionModels(state).filter((name) => !hasModel(name) && !ambitionIn.has(name));
    if (!missing.length) return true;
    for (const name of missing) {
      if (ambitionLoads.has(name)) continue;
      ambitionLoads.add(name);
      loadModels([name]).then(() => {
        ambitionIn.add(name);
        const s = ambitionHeld;
        ambitionHeld = null;
        if (s) sync(s);
      });
    }
    if (!pieceOf(state) && !state.ambition.finished?.length) return true;
    ambitionHeld = state;
    return false;
  }
  // Once for every office move or expansion, as the new office is down (audio's landing sound):
  // window event hitl:officeLanded.
  function announceLanded() {
    surroundings?.landed();
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hitl:officeLanded'));
  }
  function sync(state) {
    decisionOpen = !!state?.pendingDecision;
    if (state && !eraModelsReady(state)) return;
    if (state && !boomboxReady(state)) return;
    if (state && !ambitionReady(state)) return;
    currentWardrobe = state ? wardrobeEra(state) : null;
    employer = state;
    if (!office || !ready || !state) return;
    // Before any build: it also decides whether era art is on for this company.
    const artEra = syncEraArt(state);
    office.setThrowback(throwbackActive());
    reseed(state.seed, state.week);
    // Another company (the title's, a new one, a save): its office is there from the start, not moved into.
    const another = state !== company;
    if (another) { if (company) { swoops.cancel(); office.clearPlaced(); stageJustBuilt = true; } company = state; pendingUpgrade = false; swoops.setGame(state.seed); }
    const stage = state.officeStage ?? 0;
    const moving = !firstStage && pendingUpgrade;
    const swoopIn = moving && stage !== office.current?.stage ? swoops.beforeMove() : null, old = office.current?.L;
    if (office.setStage(stage, { animate: moving, expansion: state.office?.expansion ?? 0, ...swoopIn })) {
      stageJustBuilt = true;
      surroundings?.setStage(stage, office.current.L, office.dropping ? old : null);
      rig.setBounds(office.bounds, true, moving);
      // The big HQ floor starts a little closer so seated staff read; the whole office is a scroll away.
      rig.setZoom(STAGE_ZOOM[stage] ?? 1, moving);
      if (firstStage) applyDebugCamera();
      firstStage = false;
      pendingUpgrade = false;
      // An expansion grows in place: nothing drops, so it has landed already.
      if (moving && !office.dropping) announceLanded();
    }
    // Era dressing; a change after the first build gets the window-light swell.
    surroundings?.setThrowback(throwbackActive());
    surroundings?.setEra(eraArtActive() ? artEra : null);
    if (office.setEra(state.era?.id ?? 'classic', artEra)) {
      screens.setEra(office.era, !stageJustBuilt && !firstSync);
      lighting.setEraTone(office.era);
      kitsCut = false;
    }
    firstSync = false;
    noc = nocLook(state);
    screens.setNoc(noc, q === 'low');
    office.setAmbition(state);
    const changed = office.setPlaced(state.office?.placed ?? []);
    // Furniture with steps of its own (assemble.js KITS) puts itself together when it is bought or
    // upgraded; everything else drops in whole, as all of it does on Low or with reduced motion.
    const whole = plain();
    if (stageJustBuilt) kitsCut = false;
    if (!whole && !kitsCut) { assembly.prepare(office.samples(Object.keys(KITS))); kitsCut = true; }
    else if (!whole && changed.some((c) => c.isNew && kindOf(c.obj.userData.itemId) === 'desk')) assembly.add(office.samples(['desk']), true);
    if (!stageJustBuilt) for (const c of changed) if (whole || !assembly.start(c.obj, kindOf(c.obj.userData.itemId), () => office.unmerged(c.id))) fx.pop(c.obj);
    const theirs = swoopIn && new Set(state.staff.map((s) => s.deskId));
    if (swoopIn && swoops.move(theirs)) moveWave.begin(rig.yaw, theirs);
    // Before what stories hang on the walls, which goes beside it.
    companySign?.sync(state);
    // What a question puts on stage goes up with its card (ransomware takes over every screen).
    props?.sync(alarmHold() ? { ...state, pendingDecision: null } : state);
    // Placement validity depends on cash, the week, and what is placed; recheck when any changes.
    const sig = `${state.week}|${state.cash}|${changed.length}|${state.office?.placed?.length ?? 0}`;
    if (sig !== buildSig) { buildSig = sig; build?.invalidate(); }
    stageJustBuilt = false;
    screens.setAutomation(state.automation);
    agents.sync(state, another);
    // Lockdown: the office empties, plants wilt over time and recover after, the lights dim.
    const lk = lockdownLevel(state);
    lighting.setSkeleton(Math.max(lk.dim, partyDim));
    setWilt(lk.wilt);
    staff.sync(state);
    rival?.sync(state);
    if (!state.gameOver) swoops.endingOver();
  }

  function handleEvents(events, state) {
    if (events?.some((e) => e.type === 'officeUpgrade')) pendingUpgrade = true;
    if (!office || !held.hold(events, state)) play(events, state);
  }

  function play(events, state) {
    if (state) reseed(state.seed, state.week);
    for (const e of events ?? []) {
      if (e.type === 'incident' && !e.caught) { screens.alarm(3); swoops.scene(); }
      if (e.type === 'incident' && e.misread) screens.nocMisread();
    }
    staff?.handleEvents(events, state);
    // Through someone's eyes or not, the end of a run is filmed from outside.
    if (events?.some((e) => e.type === 'gameOver') && swoops.ending(state) && fp.mode !== 'off') { fp.exit(); leaveFirstPerson(); announceFirstPerson(); }
  }

  const api = {
    scene, camera: rig.camera, env: lighting.env,
    sync,
    handleEvents,
    setTimeOfDay(t) {
      timeOfDay = t;
      lightHour();
    },
    setQuality(nq) {
      if (!['low', 'medium', 'high'].includes(nq)) return;
      q = nq;
      applyQuality();
      post.setQuality(q);
      reflections.setQuality(q);
      lighting.setQuality(q);
      office?.setQuality();
      resize();
    },
    setTiltShift(on) { tiltWanted = !!on; if (!fly.active) post.setTiltShift(tiltWanted); },
    // Dev only: fly the perspective camera along a keyframed path (fly.js), or null to hand back.
    fly(path) {
      fly.set(path);
      post.setTiltShift(fly.active ? !!path.tilt : tiltWanted);
      labels.domElement.style.display = fly.active && !path.labels ? 'none' : '';
      setRingsShown(!fly.active || !!path.rings);
    },
    // Checks: the swoop playing now, if any (its debug), and cancel(), what a press does.
    get swoop() { return swoops; },
    // Checks: someone back from training (training.js), its debug.
    get training() { return staff?.training ?? null; },
    // Checks: the promotion and legend scenes (growth-scene.js), their debug.
    get growthScenes() { return staff?.growthScenes ?? null; },
    // Checks: the giant check for the first $1M month (million.js), its debug.
    get million() { return staff?.million ?? null; },
    // Checks: the closing scene of what the company is for (ambition-scene.js), its debug.
    get ambition() { return staff?.ambition ?? null; },
    get flying() { return fly.active ? { t: +fly.t.toFixed(2), warnings: fly.warnings.slice() } : null; },
    setRig(on) { setRigEnabled(on); },
    // Speed 0 or a menu pause freezes the diorama (camera and build mode keep working).
    setSpeed(k) { speedZero = k === 0; if (k > 0) staff?.setSpeed(k); },
    setPaused(on) { menuPaused = !!on; },
    // Whether a game is being played. Behind the title and while founding a company the office holds still, as when
    // paused, but the world outside goes on.
    setPlaying(on) { playing = !!on; },
    // The player has a panel or dialog open, whether or not it stops the clock.
    setMenuOpen(on) { menuOpen = !!on; },
    get paused() { return speedZero || menuPaused; },
    // Models loaded: the office and people can be built (headless checks wait on this).
    get ready() { return ready; },
    // Menu portraits from the office character builder (see portraits.js).
    portrait(person, opts) { return portraits.portrait(person, opts); },
    // An advisor's portrait (advisors.js): key 'cfo' | 'people' | 'tech'; idea: the "has an idea" frame.
    advisorPortrait(key, { idea = false, size } = {}) { const p = advisorPerson(key, { idea }); return p ? portraits.portrait(p, { size }) : null; },
    portraitLive(person, opts) { return portraits.portraitLive(person, opts); },
    // The Spot the AI call feed (see interview-feed.js): { el, dispose, drawAt } or null.
    interviewFeed(opts) { return feeds.create(opts); },
    // A celebrating big-head render (the framed caricature), as a canvas.
    caricature(person, px) { return portraits.caricature(person, px); },
    get portraitStats() { return portraits.stats; },
    // Build mode (see build.js): null, { select: true }, or { itemId, rot, level?, moveId?, validate? }.
    setBuildMode(m) { build?.setMode(m); },
    // validate(x, y, rot) -> boolean | { ok, reason }; the UI supplies it from the sim.
    set validate(fn) { if (build) build.validator = fn; },
    get validate() { return build?.validator ?? null; },
    // Picking is the overhead view's: in first person nothing is picked.
    pickTile(x, y) { return fp.mode === 'off' ? build?.pickTile(x, y) ?? null : null; },
    // Touch build mode: aim the ghost at the tile under a screen point; returns the placement corner.
    aimBuild(x, y) { return fp.mode === 'off' ? build?.aim(x, y) ?? null : null; },
    get buildGrabbing() { return !!build?.grabbing; },
    pickPlaced(x, y) { return fp.mode === 'off' ? build?.pickPlaced(x, y) ?? null : null; },
    // First-person views (firstperson.js), driven by ui: seeAs(staffId) and walk() enter (false when
    // they can't), exit() puts the overhead view back as it was, input() takes this frame's move and
    // look. 'hitl:firstPerson' { mode } fires when the view ends by itself.
    firstPerson: {
      seeAs(id) { const ok = fp.seeAs(id); if (ok) enterFirstPerson(); return ok; },
      walk(spawn) { const ok = fp.walk(spawn); if (ok) enterFirstPerson(); return ok; },
      exit() { fp.exit(); leaveFirstPerson(); },
      mode() { return fp.mode; },
      input(i) { fp.input(i); },
      get camera() { return fp.camera; },
      get walker() { return fp.walker; },
    },
    // Warm plates under these placed ids (adjacency preview); null clears.
    highlightItems(ids) { build?.highlightItems(ids); },
    // The yellow loop on the floor round these staff ids (loops.js), replacing the last set; [] or null
    // clears. It follows them, and someone out of sight has none until they are back.
    setLoops(ids) { loops.set(ids); },
    get loops() { return { ids: loops.ids, drawn: loops.drawn }; },
    // The ghost's anchor tile and rotation, plus whether the validator accepted it.
    get buildTarget() { return build?.target ?? null; },
    // Why an item would get no games (perks.playHint): { placedId } for a placed one, or the build
    // preview's { itemId, x, y, rot, level?, moveId? }. null, or { code: 'sides', self, ids }.
    playHint(q) { return staff?.perks.playHint(q) ?? null; },
    get hoverPlaced() { return build?.hoverId ?? null; },
    // Steps characters, labels, and effects without drawing (for headless verification).
    advance(seconds, step = 1 / 30) {
      for (let t = 0; t < seconds; t += step) { moveWave.update(step); office?.update(step, { yaw: rig.yaw, env: lighting.env }); agents?.update(step, step); staff?.update(step); floating.update(step); fx.update(step); assembly.update(step); props?.update(step, speedZero || menuPaused ? 0 : step); held.release(company); }
    },
    // Where a picked thing is on screen, for anchoring UI (tooltips): { left, top, width, height } in
    // client pixels, from its bounding box. kind: 'staff' | 'item' | 'moonshot' (as pick() returns; the
    // last is the curtain of a running moonshot, whose press opens its card); null if absent.
    // kind 'seat', with a placed desk's id: the middle of its chair's seat, a point (width and height 0).
    screenRectOf({ kind, id } = {}) {
      if (kind === 'seat') {
        const seat = office?.current?.desks.find((d) => d.id === id)?.seat;
        if (!seat) return null;
        const r = canvas.getBoundingClientRect(), v = new THREE.Vector3(seat.x, SEAT_Y, seat.z).project(rig.camera);
        return { left: r.left + ((v.x + 1) / 2) * r.width, top: r.top + ((1 - v.y) / 2) * r.height, width: 0, height: 0 };
      }
      let obj = null;
      if (kind === 'item') obj = office?.placed.get(id)?.obj ?? null;
      else if (kind === 'moonshot') obj = props?.objectOf(id) ?? null;
      else if (kind === 'staff') scene.traverse((o) => { if (!obj && o.userData.staffId === id) obj = o.parent; });
      if (!obj || !obj.visible) return null;
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj);
      if (box.isEmpty()) return null;
      const r = canvas.getBoundingClientRect(), v = new THREE.Vector3();
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let i = 0; i < 8; i++) {
        v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(rig.camera);
        const x = r.left + ((v.x + 1) / 2) * r.width, y = r.top + ((1 - v.y) / 2) * r.height;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
    },
    pick(x, y) {
      // Neither from inside the office, nor from where a shot waits for the game to go on.
      if (fp.mode !== 'off' || swoops.held) return { kind: null, id: null };
      const lab = build && props ? props.moonshotUnder(build.ray(x, y)) : null;
      const r = staff ? staff.pick(x, y, rig.camera, canvas, lab?.distance) : { kind: null, id: null };
      if (r.kind) return r;
      const id = build?.pickPlaced(x, y, lab?.distance);
      if (id) return { kind: 'item', id };
      return lab ? { kind: 'moonshot', id: lab.id } : r;
    },
    // Ease the camera to a world point (dev and snap use).
    focusAt(x, z, zoom = 2.5) { rig.focus({ x, y: 0.4, z }, zoom); rig.update(10); },
    // The same, eased: the camera glides there at `rate` (as the moment camera does) instead of jumping.
    easeTo(x, z, zoom = 2.5, rate = 2, y = 0.4) { rig.focus({ x, y, z }, zoom, rate); },
    // Frame the office clear of a card: the strips it covers, in CSS px in from each edge of the canvas
    // ({ left, right, top, bottom }, any left out are 0; all 0 is the framing with no card). `hud: false`
    // on a screen without the HUD gives the office its room too. The view glides there, or cuts with
    // `instant` or under reduced motion. Both stay until the next call.
    setViewInset(strips, { instant = false, hud = true } = {}) { rig.setInset(strips, { hud, instant: instant || !!lessMotion?.matches }); },
    // What the company's sign says while it is still being chosen: { name, color, motto }, on every change.
    // It holds for the state on screen, and is dropped when another one arrives.
    setCompanySign(sign) { companySign?.preview(sign); },
    get companySign() { return companySign; },
    // A quarter turn of the view, as Q (-1) and E (+1) do; yawStep says which view it turns to (0 to 3).
    rotateView(dir) { rig.rotate(dir); },
    get yawStep() { return rig.yawStep; },
    // The spotlight moment playing now (spotlight.js): null or { kind, key, since }. main.js holds the
    // game clock while there is one, and always while a swoop films it (holds: true); endSpotlight()
    // cuts it short (the Skip control).
    spotlight() { return swoops.spotlight(staff?.spotlights?.current() ?? null); },
    // True while questions wait for an incident to be shown (incident-scene.js): one that took nothing
    // down, or an outage with the clock waiting, from the handleEvents() that brings it until the time to
    // watch is up or the player skips it, a wait for something else being filmed included. Never for an
    // outage with the clock running.
    askHold() { return staff?.askHold() ?? false; },
    // True while the open question's card stays closed: the scene before it is still playing (the first
    // user test's, user-test.js). It lets go by itself, and at once when the player skips.
    cardHold() { return staff?.cardHold() ?? false; },
    // The same for any question that comes with an incident, while its close-up plays (first-alarm.js).
    alarmHold,
    // Checks: the spotlight registry itself, to start a scene without staging its moment.
    get spotlights() { return staff?.spotlights ?? null; },
    // Checks: a launch being filmed (launch.js), its debug.
    get launches() { return staff?.launches ?? null; },
    // Checks: a goodbye being filmed (goodbye.js), its debug, and why the last one was not.
    get goodbyes() { return staff?.goodbyes ?? null; },
    // Checks: the first worst incident being filmed (first-alarm.js), and why the last one was not.
    get firstAlarm() { return staff?.firstAlarm ?? null; },
    endSpotlight() { const cut = staff?.endSpotlight() ?? false; if (cut && swoops.kind !== 'ending' && swoops.kind !== 'ambition') swoops.cancel(); return cut; },
    // Where the camera looks now, and its zoom.
    // officeScale: how much wider a zoom-1 view is than the Office Floor's, so a close shot asks for
    // zoom * officeScale (capped at zoomMax), as the moment camera does.
    // frame: what else moves the picture (see the rig's `drawn`).
    view() { const t = rig.target; return { x: t.x, y: t.y, z: t.z, zoom: rig.zoom, officeScale: rig.officeScale, zoomMax: rig.zoomMax, frame: rig.drawn }; },
    focusStaff(id) {
      goTo.go(id);
    },
    // "Show me" for a step of what the company is for: over to its piece, which grows again as people cheer
    // (ambition-step.js). false when there is none in the office.
    showAmbitionPiece() {
      const p = staff?.ambitionSteps.again();
      if (p) { goTo.stop(); rig.closeUp({ x: p.x, y: 0.6, z: p.z }, 1.9 * rig.officeScale, PIECE_METRE_PX); }
      return !!p;
    },
    resize,
    // draw: false runs every update of a frame without drawing it (stepping a check to a pose).
    render(dt, { draw = true } = {}) {
      const t0 = performance.now();
      renderer.info.reset();
      rig.update(dt);
      goTo.step(dt);
      const inside = fp.step(dt);
      const flying = !inside && fly.step(dt);
      const swooping = swoops.step(dt, speedZero || menuPaused ? 0 : dt);
      if (swooping !== swoopDrawn) {
        swoopDrawn = swooping;
        post.setTiltShift(!swooping && tiltWanted);
        labels.domElement.style.display = swooping ? 'none' : '';
        setRingsShown(!swooping);
      }
      const cam = inside ? fp.camera : flying ? fly.camera : swooping ? swoops.camera : rig.camera;
      if (cam !== drawCam) {
        drawCam = cam;
        post.setCamera(cam);
        drawingInside = inside;
        if (renderer.getPixelRatio() !== pixelRatio()) resize();
        // Up close a lamp or a glowing stack fills more of the frame: bloom is held lower in flight.
        post.bloom.strength = cam === rig.camera ? BLOOM : FLY_BLOOM;
      }
      // Someone standing right by the flying camera fills the frame edge as a big soft head.
      if (flying && staff) {
        for (const p of staff.positions()) {
          if (Math.hypot(p.x - cam.position.x, p.z - cam.position.z) < FLY_NEAR && cam.position.y < 2.6) { fly.warn('near', { x: +p.x.toFixed(2), z: +p.z.toFixed(2) }); break; }
        }
      }
      lighting.setViewYaw(rig.yaw);
      debugRoot.userData.update?.(dt);
      // A run can end with the game paused: whoever the camera goes to still turns to it.
      // And a question that waits for a close-up doesn't hold the office still yet.
      // An ambition's ending opens over its closing scene, which goes on behind it.
      const paused = (speedZero || (menuPaused && !alarmHold())) && swoops.kind !== 'ending' && !staff?.ambition.showing;
      // simDt: for whatever lives, inside and outside, which all stops when the office does. stagedDt: for what a
      // question stages, which plays on behind its card. dt itself is for the camera and for things being placed.
      const simDt = paused ? 0 : dt, stagedDt = decisionOpen && !speedZero ? dt : simDt;
      held.tick(dt, paused);
      moveWave.update(dt);
      office?.update(dt, { yaw: rig.yaw, env: lighting.env, inside, facing: swoops.facing, building: !!build?.mode, playDt: simDt });
      nocT += simDt;
      paintNoc(office?.current?.dyn.noc?.look, !!noc?.alert && !screens.nocAllClear, nocT, q === 'low');
      surroundings?.setViewYaw(rig.yaw, inside);
      surroundings?.update(playing ? simDt : dt, lighting.env);
      screens.setWindowView(surroundings?.windowView ?? null);
      // In first person and in a swoop nobody is hidden behind a column the way the overhead view hides
      // them (a swoop stops clear of columns), and a faded one reads as a ghost: all solid, but for any
      // that the camera flies right by on its way.
      // The same goes for a board and whoever stands at the far side of it.
      if (staff && office && (!flying || fly.path.fade)) {
        const whole = inside || swooping;
        office.fadeColumns(cam, whole ? [] : staff.positions(), dt, swooping ? swoops.passing : null);
        office.fadeBoards(cam, whole ? { standing: [], still: [] } : { standing: staff.standing(), still: staff.still() }, dt);
      }
      // A screen takeover is a staged moment.
      screens.update(screens.overlay ? stagedDt : simDt, lighting.env);
      agents?.update(dt, simDt);
      // Before the lights on the racks, which are drawn where the finished piece stands in this frame.
      assembly.update(dt);
      // A decision holds the office still, except the moment it stages (unless the game is paused).
      staff?.update(dt, { paused, moments: paused && !speedZero });
      lightHour();
      // After people's step: a launch is filmed only at someone already sat down.
      held.release(company, { decisionOpen, menuOpen, frozen: menuPaused, speedZero });
      floating.update(simDt, stagedDt);
      fx.update(simDt, dt);
      loose.update(stagedDt);   // what a staged moment throws lands behind its card too
      props?.update(dt, simDt, stagedDt);
      build?.update(dt, scene);
      portraits.update(dt);
      feeds.update(dt);
      washT = screens.overlay === 'red' ? washT + stagedDt : 0;
      const wash = washT ? RED_WASH.k * Math.min(1, washT * 2) * (1 - RED_WASH.pulse * (0.5 + 0.5 * Math.cos(washT * RED_WASH.hz * Math.PI * 2))) : 0;
      lighting.setAlarm(Math.max(fx.alarmLevel * (1 - NIGHT_CALM * lighting.env.night), wash));
      fx.setWash(wash * RED_WASH.edge);
      const { w: viewW, h: viewH } = size();
      loops.update(dt, { floorOf: standingAt, wpp: cam.isOrthographicCamera ? (cam.top - cam.bottom) / cam.zoom / viewH : 0, ratio: renderer.getPixelRatio(), viewW });
      scene.updateMatrixWorld();
      // Skipping the draw is exact only while post keeps no state between frames (golden checks this).
      // Hidden for the draw only: walkers read root.visible in the next update.
      const near = inside ? fp.tooClose() : [];
      for (const c of near) c.root.visible = false;
      if (draw) { surroundings?.draw(renderer); post.render(dt, flying ? 0.5 : rig.focusLine); }
      for (const c of near) c.root.visible = true;
      labels.render(scene, cam);
      const ls = labels.getSize();
      floating.layout(dt, cam, ls.width, ls.height, labels.domElement);
      perf.calls = renderer.info.render.calls;
      perf.triangles = renderer.info.render.triangles;
      perf.ms = perf.frames ? perf.ms * 0.9 + (performance.now() - t0) * 0.1 : performance.now() - t0;
      perf.frames++;
    },
    dispose() {
      swoops.dispose();
      loops.dispose();
      staff?.officeGrowth.dispose();
      companySign?.dispose();
      rig.dispose();
      post.dispose();
      renderer.dispose();
      labels.domElement.remove();
    },
    get timeOfDay() { return timeOfDay; },
    get office() { return office; },
    // Checks: catch someone in a temp (a standup, a pose) and optionally mid-walk to a far point,
    // as the decision freeze may find them.
    catchFor(id, temp, { walk = false } = {}) { return staff?.catchFor?.(id, temp, { walk }) ?? false; },
    // Whether someone has a speech bubble up now (checks).
    isSpeaking(id) { const root = staff?.charOf(id)?.root; return !!root && floating.speaking(root); },
    // Staged props (props.js), for checks.
    get props() { return props; },
    // What has fallen and is lying about (loose.js), for checks.
    get loose() { return loose; },
    // The rival's wall touches (rival.js), for checks.
    get rival() { return rival; },
    // Draw calls and triangles for the last frame (all passes) and a smoothed CPU frame time.
    get perf() {
      let meshes = 0;
      scene.traverseVisible((o) => { if (o.isMesh) meshes++; });
      return { calls: perf.calls, triangles: perf.triangles, cpuMs: +perf.ms.toFixed(1), meshes, programs: renderer.info.programs?.length ?? 0, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    },
    // Dev and snap hook: perk visits (send people to a placed item, counts).
    get perks() { return staff?.perks ?? null; },
    get moments() { return staff?.moments ?? null; },
    // Dev and check tools: the page's own three.js, for measuring objects in page scripts.
    get THREE() { return import.meta.env?.DEV ? THREE : undefined; },
    // Staging probe (probe.js): how staff member `id` reads on screen this frame.
    // A staff id or a moment's own actor ('visitor:0'); for a staged prop (its id or its kind), how
    // much of it the camera sees and what hides it. While a swoop films, `film` is how they read
    // there, and `fadeOver` counts what is faded over them in that picture.
    probe(id) {
      const P = probeFor();
      if (charOf(id)) {
        const m = P.measure(id), film = swoops.active ? P.film(id, swoops.camera) : null;
        return { ...m, film, fadeOver: film ? film.fadeOver : m.fadeOver };
      }
      const prop = propOf(id);
      if (!prop) return null;
      const [v] = P.seen(prop, [0]);
      return { visible: v.visible, occluder: v.occluder };
    },
    // Where an actor's eyes are, [x, y, z], or null: for checks that ask it of everyone in every frame,
    // which probe()'s sight lines make far too slow.
    eyesOf(id) { return charOf(id)?.probe().eyes.toArray() ?? null; },
    // How much of an actor or staged prop each camera turn sees (0: this view, n: n presses of E),
    // and what hides it: [{ view, visible, occluder, blocked }].
    probeViews(id, views = [0, 1, 2, 3]) {
      const root = charOf(id)?.root ?? propOf(id);
      return root ? probeFor().seen(root, views) : null;
    },
    isSeated(id) { return staff?.isSeated(id) ?? false; },
    walkOf(id) { return staff?.walkOf(id) ?? null; },
    seatOf(id) { return staff?.seatOf(id) ?? null; },
    // Test hook: staff member `id` plays the monitor game at their desk for `seconds` (false if they can't).
    playGame(id, seconds = 12, opts = {}) { return staff?.playGame(id, seconds, opts) ?? false; },
    // The monitor game: the running session ({ id, desk, stall, snapped } or null) and the schedule.
    get game() { return staff?.game ?? null; },
    // Test hook for faces: show an expression on staff member `id` (character.js express).
    express(id, name, o) { const c = charOf(id); if (!c) return false; c.express(name, o); return true; },
    // Test hook: staff member `id`'s eyes follow `target` (an Object3D or Vector3; null stops).
    lookAt(id, target, o) { const c = charOf(id); if (!c) return false; c.lookAt(target, o); return true; },
    // Public (ui portraits read .name): staff member `id`'s expression and morph weights.
    face(id) { return charOf(id)?.face ?? null; },
    walkDebug(id) { return staff?.walkDebug(id) ?? null; },
    // Test hook: the scenery's standing footprints and moving cars (surroundings.exterior).
    exterior() { return surroundings?.exterior() ?? null; },
    // The moment ownership trace (sync.js): trace.on = true, then trace.lines(n).
    get debug() { return office ? spotDebug(office) : null; },
    // Record every spot search's candidates and rejection reasons (checks and traces turn it on).
    set spotTrace(on) { if (office) spotDebug(office).on = !!on; },
    get trace() { return staff?.trace ?? null; },
    get incentives() { return staff?.incentives ?? null; },
    standAt(id, x, z) { return staff?.standAt(id, x, z) ?? false; },
    walkTo(id, x, z) { return staff?.walkTo(id, x, z) ?? false; },
    get pets() { return staff?.pets ?? null; },
    get moveWave() { return moveWave.debug; },
    get robot() { return staff?.robot ?? null; },
    get agents() { return agents; },
    get incentivesFrame() { return staff?.incentives.frameAt ?? null; },
    get stats() { return { growth: staff?.officeGrowth.stats ?? null, perkVisits: staff?.perks.visiting ?? 0, standup: staff?.standup ?? null, labels: floating.count, confetti: fx.liveConfetti, staff: staff?.count ?? 0, leavers: staff?.leaverCount ?? 0 }; },
  };
  // Dev builds expose the renderer for snap-tool experiments (never read by game code).
  if (import.meta.env?.DEV) window.__hitlRender = api;
  return api;
}
