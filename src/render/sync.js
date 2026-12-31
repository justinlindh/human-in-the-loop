import { B } from '../sim/balance.js';
import { GROWTH, DEAL } from './growth-tune.js';
import { createMomentSpeech } from './moment-speech.js';
import { createSpeechBudget } from './speech-budget.js';
import { createStandupSpeech, standupContext, standupRevision, standupText, silentMark } from './standup-speech.js';
import * as THREE from 'three';
import { createCharacter, LYING, RETAIL_BOX_TINTS } from './character.js';
import { wardrobeEra } from './wardrobe.js';
import { inCompanyColor } from './company-color.js';
import { PALETTE as P, ROLE_COLORS } from './palette.js';
import { glow } from './materials.js';
import { nocLook } from './noc.js';
import { createPerks } from './perks.js';
import { createPets } from './pets.js';
import { createRobot } from './robot.js';
import { createIncentives, HOLD_NEAR_M } from './incentives.js';
import { offCart } from './cart-way.js';
import { createRadio } from './radio.js';
import { createMonitorGame } from './monitor-game.js';
import { gameSwitch } from './debug.js';
import { createMoments } from './moments.js';
import { createTraining } from './training.js';
import { createGrowthScenes } from './growth-scene.js';
import { createMillion } from './million.js';
import { createAmbitionScenes } from './ambition-scene.js';
import { createRocketScene } from './ambition-rocket.js';
import { createHeartScene } from './ambition-heart.js';
import { createLightScene } from './ambition-light.js';
import { createTreeScene } from './ambition-tree.js';
import { createAmbitionSteps } from './ambition-step.js';
import { bodyGeometry, trimGeometry } from './agents.js';
import { askSwoop } from './swoop.js';
import { createNameplates } from './nameplates.js';
import { createTiredDesks } from './tired.js';
import { createVisits } from './mentoring.js';
import { createMomentCamera } from './momentcam.js';
import { createSpotlights } from './spotlight.js';
import { createGrowthMoments } from './growth-moments.js';
import { createAiInterview, AI_INTERVIEW } from './ai-interview.js';
import { createOfficeGrowth, promotionWeek } from './growth-office.js';
import { MOMENT_KINDS } from './spotlight-kinds.js';
import { holdSeconds } from './reading.js';
import { nextQuietCaption, quietCaption } from './quiet-captions.js';
import { REPLY_ALL, ambientCarriers, ambientGlyph, ambientListener, ambientSeconds, createAmbientQueue } from './ambient.js';
import { handsOn, lookYaw, standYaw, turnedAway } from './turn.js';
import { pathLength, seatsOf } from './layout.js';
import { REACT, faceTriggers, sleepyBubble } from './face-triggers.js';
import { MISREAD_GREEN } from './screens.js';
import { matchSpots, pickSpot, spotDebug, spotRing } from './spots.js';
import { createCrowd } from './crowd.js';
import { createLaunches } from './launch.js';
import { createGoodbyes } from './goodbye.js';
import { createFirstAlarm } from './first-alarm.js';
import { createLaunchSigns } from './launch-sign.js';
import { createIncidentScene } from './incident-scene.js';
import { between, draw, fixed } from './rand.js';

// Keeps one character per staff member in step with state, and plays event effects.
// Characters are keyed by staff id; removed staff walk out and are disposed.

const WALK = 1.25;
const TASTE_EMOTE_S = 3;       // how long a like or dislike of the boombox's station shows
const CHAIR_BACK_M = 0.55;     // where a sitter stops behind their chair before sliding onto it
const CHAIR_BACK_MAX_M = 0.85; // how far back that stop moves to keep a walker's head off the seat's own furniture
const HEAD_LEAN_M = 0.3;       // how far ahead of the body a walker's head reaches
const BODY_R = 0.2;            // a standing person's footprint radius
const TALK_M = 1.0;            // how far from a colleague someone who walks over to talk stops
// Walks keep a cell off furniture where the room allows (a chibi head is wider than the body and
// reaches chair backs and desk edges at head height); a tight aisle is still taken.
const WALK_CLEAR = { clear: 0.35, soft: true };
const BESIDE_DRIFT = 0.3;      // per metre moved, how much nearness to the item a moved use spot gives up
const CELEBRATE_ROOM = 0.25;   // clear floor around someone who stops to celebrate
const CELEBRATE_APART = 0.5;   // and nobody else nearer than this
// Standing places at a whiteboard: rows of three, metres between neighbours and between rows, how near
// anyone else may be, how far a place may move for room (walk grid cells), and how far off the board is.
const BOARD = { rows: 3, across: 0.6, back: 0.6, apart: 0.58, reach: 4, off: 0.9 };
const QUIET_NOTE_PAD_S = 4, QUIET_NOTE_OVER_M = 0.05;   // a quiet event's note: seconds past its reading time, and how far over its prop's top
const GLIDE_M = CHAIR_BACK_MAX_M + 0.1; // further than this from their spot (beyond a seat's last step), people walk to it
const REWALK_S = 3;            // seconds between tries for someone left short of a spot they can't reach
const DOOR_SPREAD = 0.45;      // how far apart people leaving by the door head for
// Facial expressions for events (faceEvent): seconds each holds, and who sees a firing.
const FACE_HOLD = { deal: 2, notable: 2.5, hire: 4, launch: 3, award: 3, fired: 2, click: 2.5 };
// Someone waiting on the robot gives it a look this long into the wait, and again every
// ROBOT_HOLD_AGAIN_S while it stays.
const ROBOT_HOLD_LOOK_S = 0.6;
const ROBOT_HOLD_AGAIN_S = 6;
const ASIDE_SAMPLE_M = 0.05;   // the step out of the robot's way is checked against furniture this often
// A voice bark's face by its emotion; it holds VOICE_FACE_TAIL s past the bark. VOICE_TALK scales
// the bark's 0..1 loudness to mouth opening.
const VOICE_FACE = { happy: 'delighted', excited: 'delighted', laughing: 'delighted', questioning: 'questioning', annoyed: 'sideeye', tired: 'tired', sighing: 'sad' };
const VOICE_FACE_TAIL = 0.6, VOICE_TALK = 1, VOICE_CLOSE_S = 0.4;
const CLICK_SWIVEL = 1.4;     // radians someone clicked may turn their chair toward the camera (past it the chair back hides them)
// FACE_SEE: radians off a bystander's turned heading the person leaving may be and still be watched.
// FACE_AWAY_COS: a turned heading further than about 80 degrees off the camera hides the face.
const FACE_NEAR_M = 4, FACE_NEAR_MAX = 3, FACE_SEE = 1.1, FACE_AWAY_COS = 0.17;
// The founders grit their teeth through an outage of severity FACE_OUTAGE_SEV or worse wherever they
// are. Held faces refresh every FACE_REFRESH_S.
const HARD_SEV = 3, FACE_OUTAGE_SEV = 4, FACE_REFRESH_S = 0.3;
const WAVE_S = 1.1;            // someone leaving waves goodbye this long before heading out
const LEAVE_SPEED = 1.0;       // and walks to the door at this speed
const UP_M = 0.7;              // this far from their chair, someone leaving has got up from their desk
const ENTER_S = 0.7;           // sliding from the front of a couch or chair onto the spot
const PERSON_GAP = 0.45;       // two people's centres nearer than this overlap
// How far off a settled pet's body a way round it keeps someone's middle, and from how near they look for one.
const PET_CLEAR_M = 0.28, PET_SEEN_M = 3;
const PARTY_MERGE_S = 1.5;     // two company-wide celebrations this close make one party
const PARTY_CHEER_S = 3;       // how long each person cheers at a company party, once in place
const PARTY_STAND_M = 1.2;     // a seated cheerer stands up no further than this from their seat
const PASS_R = 1.2;            // a wait for someone standing in the way ends once they are this far off
const PASS_STAND_M = 0.65;     // someone standing further than this to one side of the line isn't in the way
const STAND_GIVE = 0.5;       // how freely someone standing makes room, against a walker's 1 (crowd.js)
const SHIFT_V = 0.2, SHIFT_OFF_V = 0.08;   // moved aside faster than the first they start stepping, and stop under the second
const STAND_HOLD_M = 0.75;    // a walker who can't get round someone standing holds this far short
const STAND_WAIT_S = 3;        // for this long at most
const SEAT_WAIT_S = 8;         // or this long when still getting out of a seat, with no way round from there
const STAND_MEET_M = 1;        // nobody drifts round or holds for someone their walk ends this near, or on a moment
const CROSS_R = 2;             // walkers whose lines cross within this of each other
const CROSS_DOT = 0.5;         // (headings no more alike or opposed than this, as a cosine)
const CROSS_LOOK_S = 1.2;      // and who would meet within this long: the later one holds
const CROSS_WAIT_S = 3;        // for this long at most
const PASS_DOT = 0.2;        // headings more alike than this (cosine) are going the same way
const PASS_MEET_M = 0.6;       // a walk ending this near the other person is walking to meet them
const PASS_FOLLOW_M = 0.55;    // someone following another holds back to this far behind
const PASS_CLEAR_M = 0.3;      // the room from furniture it takes to step round someone
const STEP_OFF_M = 0.35;       // a way round someone may end this close to furniture (a seat in its desk)
const AISLE_HALF_M = 0.35;     // the way is too narrow for two where a body this far out either side hits furniture
const AISLE_STEP_M = 0.25;     // how finely a route ahead is checked for that
const AISLE_LOOK_M = 4;        // and how far ahead
const AISLE_MOUTH_M = 0.6;     // a walker waits once this near a narrow stretch someone is coming through
const AISLE_BEYOND_M = 1.5;    // someone this far past its far end, heading in, counts as coming through
const AISLE_WAIT_S = 6;        // the longest they wait before going on regardless
const PARTY_AISLE_S = 0.8;     // and on the way to a party or a music night, which don't wait for them (behind a stander too)
const STEP_WAIT_S = 0.4;       // how long someone waits before trying to step out again
const STEP_WAITS = 6;          // and how many times
const STEP_IN_NEAR_M = 0.9;    // someone walking in stops this far short of a taken step-in point
const STEP_BACK_M = 0.45;      // and, giving up, backs this far away from it before walking off
const STEP_CLEAR_M = 0.6;      // when the way off would pass nearer than this to whoever stands there
const EXIT_NEAR_M = 0.5;       // how much further than its exit side from an item someone leaving it may be (nearExit)
const LIE_ANIMS = new Set(['nap', 'lie', 'sprawl']);
const RUN = 2.8;
const SEATED_ANIM = { ok: 'typing', coasting: 'slumped', burnout: 'burnout' };
const TIRED_ENERGY = 40;            // from here down (Energy is 100 - strain) a person shows the exhaustion warning signs, as in the sim
const isTired = (s) => s.mood !== 'burnout' && s.mood !== 'away' && 100 - (s.strain ?? 0) <= TIRED_ENERGY;
const STAT_TONES = new Set(['features', 'polish', 'reliability', 'novelty']);
const QUIET_R = 4;          // metres round a spotlight moment where only its own lines are spoken
const LEAVE_GAP_S = 0.2, LEAVE_MAX_S = 2.5;   // between one person leaving a standup and the next, and for all of them
const STANDUP_QUIET_M = 1.5;  // beyond the standup ring, how far other speech stays quiet
// Choosing who facepalms at a backfired post: someone in the camera's line within nearM to farM in
// front and acrossM to the side hides them; the weights favour clear, standing and idle people; a
// standing facepalmer turns this far off square to the camera.
const PALM_PICK = { nearM: 0.1, farM: 2.5, acrossM: 0.8, clear: 8, standing: 4, idle: 2, turn: 0.35 };
const POST_REACT_S = 2.2;
const PALM_SWIVEL = 1.4;       // radians a seated facepalmer swings round toward the camera
const SWIVEL = 0.9;            // radians a seated person turns in their chair, either way
const GLANCE_COS = -0.2;       // how far round something may be for a look over at it: just past the shoulder
const EYES_Y = 0.8;            // the height of a standing person's eyes, for a glance
// A standing person's bounds (metres) for screen tests, with room for a lean or a reaching arm:
// half-width and height.
const BODY_BOX = { r: 0.45, h: 1.3 };
// Incident responders stand at least `apart` metres from each other, off every chair by `seatClear`, out of
// the way of anyone getting up from a desk,
// never within `hideAcross` of the line to the camera from a seated lead or another responder closer
// than `hideAlong`, nearest the hub and then (weighted by `sideWeight`) nearest where they come from, a
// place behind a column costing `columnCost` metres more and one with their back to the camera up to
// `backCost`. One with nowhere in sight to stand keeps
// working at their own place and tries again `retry` seconds later. With neither a rack nor a desk to
// gather at they stand on an arc `ring` metres from the middle of the floor (then `ringStep` wider),
// tried `turn` radians either side of the way each comes from.
// They work the rack or watch the lead's screen, taking turns at `anims` or `huddleAnims` every `turnS`
// seconds, step `back` metres when nobody can fix it, and celebrate with `cheers` while the rest of the
// office claps for `clap` seconds. At HARD_SEV one more comes to a small one; above it somebody paces,
// between two places on `paceRadii`.
// Nobody takes a break at an item within `noBreaks` metres of it.
// Rings searched round each kind of hub (metres): the rack's middle, the lead's chair.
const SPOT_RADII = { rack: [0.9, 1.1, 1.4, 1.8], desk: [0.6, 0.9, 1.2, 1.6] };
const RESPOND = { ring: 1.1, ringStep: 0.5, apart: 0.6, turn: 0.45, tries: 21, turnS: 3.4, anims: ['rackfix', 'point', 'rackfix'], huddleAnims: ['pointscreen', 'idle', 'idle'], cheers: ['celebrate', 'growthpump', 'growthclap'], clap: 2.4, back: 0.3, paceRadii: [1.4, 1.8, 2.2, 2.6, 3, 3.5, 4], seatClear: 0.5, sideWeight: 0.3, hideAcross: 0.4, hideAlong: 2.2, keepOut: 0.55, columnCost: 2, backCost: 0.7, legsHidden: 0.1, retry: 2, noBreaks: 2.5, cameraWait: 3, near: 2.5 };
const NEAR_M = 1.8;            // closer than this, a conversation needs no walk
const WALK_MAX_S = 1.0;        // a walk-over longer than this, along the way they would take, is skipped; the opener talks from where they are
const FAST_HOLD = 0.9;         // at 4x, a line waits this long for a reply before showing

const jitter = (a, b) => between(a, b, 'fx');
function angleLerp(a, b, k) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

export function createStaffSync({ office, parent, labels, fx, loose = null, rig, caricature = () => null, setDim = () => {}, setAccent = () => {}, setPictureLight = () => {}, setBeam = () => {}, compile = () => null, getProps = () => null, agentScreen = () => null, low = () => false }) {
  const speech = createSpeechBudget();
  const momentSpeech = createMomentSpeech();
  function speak(text, r, e = {}, checked = false) {
    if (!r || r.hidden || !text || (!checked && quieted(e, r))) return 0;
    if (standup && !e.standup && !e.moment && (nearStandup(r) || nearStandup(e.toId && recs.get(e.toId)))) return 0;
    const seconds = holdSeconds(text, speed);
    if (!speech.admit(r.id, seconds, labels.speechCount?.() ?? 0, e)) return 0;
    labels.say(text, r.char.root, seconds, 1.45, { moment: !!e.moment });
    return seconds;
  }
  function clearForSpotlight(r) {
    // A priority scene may remove a bubble before its reading hold has elapsed.
    if (standup?.speech.current?.staffId === r.id && labels.speaking(r.char.root)) standup.speech.interrupt();
    labels.clearFor(r.char.root);
  }
  const group = new THREE.Group();
  group.name = 'staff';
  parent.add(group);
  const recs = new Map();       // staff id -> record
  const leavers = [];
  const hired = new Set();
  const leaving = new Map();    // staff id -> { fired, burntOut }
  let stageSeen = -1;
  let lastL = null;
  let lastStage = -1;
  let firstSync = true;
  let lastState = null;
  let company = null;          // the state object of the company on show
  const ledMats = {
    green: glow('led_green', 4), dim: glow('led_green', 0.5, 'dim'), amber: glow('led_amber', 4),
    red: glow('led_red', 5), redDim: glow('led_red', 1.2, 'dim'),
  };
  let ledClock = 0;
  let ledTime = 0;     // seconds of rendering, for the LEDs' blink phase

  let charShadows = true;
  function setCharacterShadows(on) {
    charShadows = on;
    for (const r of recs.values()) r.char.setShadows(on);
    for (const r of leavers) r.char.setShadows(on);
  }

  // Moment ownership trace, for checks (dump.mjs --trace, loop.mjs, clip.mjs): who sets each
  // person's temp (the pose or errand that overrides their goal), and when it starts, ends, is cut
  // short or replaced, with the function that did it; refusals and the decision freeze too. Off
  // unless a check turns it on.
  const trace = { on: false, t: 0, lines: [], max: 600, seq: 0 };
  // A refusal repeated for the same person within REFUSE_FOLD_S (a moment retrying every second) is
  // counted on the first line rather than logged again.
  const REFUSE_FOLD_S = 5;
  const lastRefuse = new Map();
  function traceLine(id, what, detail = {}) {
    if (!trace.on) return;
    if (what === 'refuse') {
      const k = `${id}|${detail.by}|${detail.why}`, prev = lastRefuse.get(id);
      if (prev?.k === k && trace.t - prev.at < REFUSE_FOLD_S) { prev.line.repeats = (prev.line.repeats ?? 1) + 1; prev.at = trace.t; return; }
      const line = { seq: trace.seq++, t: +trace.t.toFixed(2), id, what, ...detail };
      lastRefuse.set(id, { k, at: trace.t, line });
      trace.lines.push(line);
      if (trace.lines.length > trace.max) trace.lines.splice(0, trace.lines.length - trace.max);
      return;
    }
    trace.lines.push({ seq: trace.seq++, t: +trace.t.toFixed(2), id, what, ...detail });
    if (trace.lines.length > trace.max) trace.lines.splice(0, trace.lines.length - trace.max);
  }
  // The function that called into the temp setter: the first stack frame outside the tracer.
  function callerName() {
    for (const l of (new Error().stack ?? '').split('\n').slice(1)) {
      if (/callerName|traceTemp|\bset \[as temp\]|Object\.set\b/.test(l)) continue;
      const m = /at (?:Object\.|new )?([\w$.<>]+) \(.*?([\w.-]+\.js)/.exec(l) ?? /at .*?([\w.-]+\.js):(\d+)/.exec(l);
      if (m) return m[2] && !/^\d+$/.test(m[2]) ? `${m[1]} (${m[2]})` : `${m[1]}:${m[2]}`;
    }
    return '?';
  }
  const tempLabel = (t) => (t ? t.moment ?? t.perkKey ?? (t.standup ? 'standup' : null) ?? t.anim ?? 'temp' : null);
  function traceTemp(r, old, v) {
    const by = callerName();
    if (v) r.tempBy = by;
    if (!trace.on) return;
    const what = !old ? 'start' : !v ? (old.t <= 0.05 ? 'end' : 'interrupt') : 'replace';
    traceLine(r.id, what, { from: tempLabel(old), to: tempLabel(v), by });
  }

  const characterOf = (s) => createCharacter(inCompanyColor(s, lastState).appearance, ROLE_COLORS[s.role], { role: s.role, seed: s.id, voice: s.voice?.set, wardrobe: wardrobeEra(lastState) });
  function makeRec(s) {
    const char = characterOf(s);
    if (!charShadows) char.setShadows(false);
    char.pickProxy.userData.staffId = s.id;
    group.add(char.root);
    const r = {
      id: s.id, char, pos: new THREE.Vector3(), yaw: 0, path: [], speed: WALK,
      goal: null, goalKey: '', seat: null, mode: 'placed', hidden: false,
      temp: null, emoteT: 0, moodEmoteT: between(6, 14, 'mood', s.id), staff: s, walkAnim: 'walk', tempBy: null,
    };
    if (trace.on) traceRec(r);
    return r;
  }
  // While the trace is on, temp becomes a property that reports each change; the game never pays
  // for it otherwise.
  function traceRec(r) {
    if (r.traced) return;
    r.traced = true;
    let temp = r.temp;
    Object.defineProperty(r, 'temp', { enumerable: true, get: () => temp, set: (v) => { if (trace.on && v !== temp) traceTemp(r, temp, v); temp = v; } });
  }

  function disposeRec(r) {
    crowd.forget(r);
    labels.clearFor(r.char.root);
    r.char.dispose();
  }

  function assignSeats(state) {
    for (const [id, desk] of seatsOf(state, office.deskById)) recs.get(id).seat = desk;
  }

  function openSpot() {
    const W = office.current.zones.wander ?? [];
    return W.length ? W[W.length - 1] : office.current.zones.door;
  }

  // Open floor near someone with no desk, to stand and read on: the same place until something blocks it.
  function readingSpot(r) {
    if (!r.readAt || r.readAt.office !== office.current || office.nav().isBlocked(r.readAt.x, r.readAt.z, BODY_R)) {
      const q = moments.wavingSpot(r) ?? office.nav().freePoint(r.pos.x, r.pos.z);
      r.readAt = { office: office.current, x: q.x, z: q.z, yaw: rig?.yaw ?? Math.PI / 4 };
    }
    const { x, z, yaw } = r.readAt;
    return { x, z, yaw, anim: 'studyup', key: `study-up-${x.toFixed(2)},${z.toFixed(2)}` };
  }

  const visits = createVisits();
  const bothFree = (mentor, junior) => {
    const a = recs.get(mentor.id), b = recs.get(junior.id), settled = (r) => r?.mode === 'placed' && !r.hidden && !r.temp && !r.path.length;
    return settled(a) && settled(b) && b.char.seated;
  };
  // Where someone should be and what they should be doing, from assignment and mood.
  function goalFor(s, r, roleIndex) {
    const cur = office.current;
    const Z = cur.zones;
    const type = s.assignment?.type ?? 'idle';
    // Out the door. Each person heads for their own spot around it, so two leaving together do not
    // walk into each other there.
    if (s.mood === 'away' || s.remote || type === 'sabbatical') {
      let h = 0;
      for (const ch of String(r.id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      // Their own angle around the door, turned on until the whole body is clear there.
      const nav = office.nav();
      let at = null;
      for (let i = 0; i < 12 && !at; i++) {
        const a = (h % 360) * Math.PI / 180 + i * Math.PI / 6, x = Z.door.x + Math.cos(a) * DOOR_SPREAD, z = Z.door.z + Math.sin(a) * DOOR_SPREAD;
        if (!nav.isBlocked(x, z, BODY_R)) at = { x, z };
      }
      at ??= nav.freePoint(Z.door.x, Z.door.z);
      return { hidden: true, x: at.x, z: at.z, yaw: 0, anim: 'idle', key: 'away' };
    }
    const desk = r.seat !== null ? office.deskById(r.seat) : null;
    const seated = (d) => ({ x: d.seat.x, z: d.seat.z, yaw: d.seat.rotY, anim: isTired(s) ? 'tired' : SEATED_ANIM[s.mood] ?? 'typing', seated: true });
    // A workshop is taken at their own desk, whatever they usually do; with none, standing where they
    // can be seen.
    if (!training.atDesk(s)) r.readAt = null;
    else if (!desk) return readingSpot(r);
    else return { ...seated(desk), anim: 'study', key: `study-${desk.seat.x.toFixed(2)},${desk.seat.z.toFixed(2)},${desk.seat.rotY.toFixed(2)}` };
    const atOwn = () => ({ ...seated(desk), key: `desk-${desk.seat.x.toFixed(2)},${desk.seat.z.toFixed(2)},${desk.seat.rotY.toFixed(2)}-${s.mood}-${isTired(s) ? 't' : ''}`, thinking: type === 'hardProblem' });
    // A new legend's scene is at their own desk, and begins the moment a card or menu closes.
    if (desk && growthScenes.awaits(s.id)) return atOwn();
    // Ahead of their own job's place: a mentor's visit to their junior's desk takes them away from it.
    const junior = visits.with(s, lastState.staff, playTime, !!roleIndex.noc?.alert, bothFree);
    const seat = junior && recs.get(junior.id)?.seat, md = seat != null ? office.deskById(seat) : null;
    if (md) {
      const at = mentorSpot(md);
      return { x: at.x, z: at.z, yaw: at.yaw, anim: 'idle', key: `mentor-${junior.id}-${md.seat.x.toFixed(2)},${md.seat.z.toFixed(2)}`, mentoring: true, junior: junior.id };
    }
    if (type === 'oversight') {
      const wall = [...office.placed.values()].find((it) => it.itemId === 'monitoring_wall');
      if (wall) {
        const o = wall.obj.position, ry = wall.obj.rotation.y;
        const off = (roleIndex.oversight % 3 - 1) * 0.6;
        return { x: o.x + Math.sin(ry) * 1.1 + Math.cos(ry) * off, z: o.z + Math.cos(ry) * 1.1 - Math.sin(ry) * off, yaw: ry + Math.PI, anim: 'idle', key: `ov-item-${off}` };
      }
      // No monitoring wall: overseers watch the racks, or stand by the door with a laptop.
      const rack = cur.dyn.racks[roleIndex.oversight % Math.max(1, cur.dyn.racks.length)];
      const k = roleIndex.oversight;
      if (rack) {
        const ry = rack.rotation.y, o = rack.position;
        const off = (k % 3 - 1) * 0.55;
        return { x: o.x + Math.sin(ry) * 1.2 + Math.cos(ry) * off, z: o.z + Math.cos(ry) * 1.2 - Math.sin(ry) * off, yaw: ry + Math.PI, anim: 'idle', key: `ov-rack-${k}` };
      }
      const p = openSpot();
      return { x: p.x + (k % 3) * 0.6, z: p.z + Math.floor(k / 3) * 0.6, yaw: Math.PI, anim: 'idle', key: `ov-${k}` };
    }
    // The NOC crew (security assignment) sits at the NOC while humans watch it: up on their feet during an
    // alert, and in a quiet stretch the first of them dozes off. Anyone past the seats stands behind. The
    // keys say where, so they go to their new place when it is moved or upgraded.
    const noc = cur.dyn.noc && { ...cur.dyn.noc, ...nocRoom(cur.dyn.noc) };
    if (type === 'security' && noc && roleIndex.noc.mode === 'humans') {
      const k = roleIndex.security, { alert, quiet } = roleIndex.noc;
      const seat = !alert && noc.seats[k];
      if (seat) {
        const anim = quiet && k === 0 ? 'desknap' : noc.level === 1 ? 'sit' : 'typing';
        return { x: seat.x, z: seat.z, yaw: seat.yaw, anim, seated: true, nap: seat.nap, dozing: anim === 'desknap', uses: noc.id, key: `noc-seat-${k}-${seat.x.toFixed(2)},${seat.z.toFixed(2)}-${anim}` };
      }
      const st = noc.stands[(alert ? k : k - noc.seats.length) % noc.stands.length];
      return { x: st.x, z: st.z, yaw: st.yaw, anim: 'idle', key: `noc-stand-${k}-${st.x.toFixed(2)},${st.z.toFixed(2)}-${alert ? 'a' : ''}` };
    }
    if (type === 'hardProblem') {
      // With every place taken, they think at their desk until one comes free.
      const at = boardPlace(s.id, Z.whiteboard ?? { ...openSpot(), yaw: Math.PI });
      if (at) return { x: at.x, z: at.z, yaw: at.yaw, anim: 'idle', key: `hp-${at.x.toFixed(2)},${at.z.toFixed(2)}`, thinking: true };
    }
    if (desk) return atOwn();
    const W =Z.wander?.length ? Z.wander : [Z.door];
    const w = W[r.id.length % W.length];
    return { x: w.x + fixed('nodesk-x', s.id) - 0.5, z: w.z + fixed('nodesk-z', s.id) - 0.5, yaw: fixed('nodesk-yaw', s.id) * 6.28, anim: 'idle', key: 'nodesk' };
  }

  // The places round a whiteboard (`w`, where a group gathers at it), for people on hard problems: rows
  // of three facing it, each moved to the nearest floor on the board's side of the furniture that is
  // clear of it, of every desk's seat and of the places before it. A row with no room for one goes without.
  let board = null;
  function boardPlaces(w) {
    const v = office.navVersion;
    if (board && board.v === v && board.x === w.x && board.z === w.z && board.yaw === w.yaw) return board.places;
    const nav = office.nav(), places = [], fx = Math.sin(w.yaw), fz = Math.cos(w.yaw), seats = office.current.desks.map((d) => d.seat);
    const steps = [];
    for (let i = -BOARD.reach; i <= BOARD.reach; i++) for (let k = -BOARD.reach; k <= BOARD.reach; k++) steps.push([i * nav.cell, k * nav.cell]);
    const apart = (list, q) => list.every((p) => Math.hypot(p.x - q.x, p.z - q.z) >= BOARD.apart);
    // On the board's side of any desk: the straight way to the middle of the group (or to the first
    // place, when that is taken up) crosses no furniture.
    const middle = () => (nav.isBlocked(w.x, w.z) ? places[0] : w);
    const reaches = (q, to) => !to || [0.2, 0.4, 0.6, 0.8].every((t) => !nav.isBlocked(q.x + (to.x - q.x) * t, q.z + (to.z - q.z) * t));
    const checks = {
      clear: (q) => !nav.isBlocked(q.x, q.z, BODY_R),
      roomy: (q) => nav.room(q.x, q.z) >= HEAD_LEAN_M,
      facing: (q) => (q.x - w.x) * fx + (q.z - w.z) * fz <= nav.cell,
      seats: (q) => apart(seats, q),
      apart: (q) => apart(places, q),
      sameSide: (q) => reaches(q, middle()),
    };
    const needs = Object.keys(checks);
    // The office changed round the same board: whoever has a place keeps it while it still passes.
    const same = board && board.x === w.x && board.z === w.z && board.yaw === w.yaw;
    for (const [id, p] of [...boardHolders].sort((a, b) => a[1].k - b[1].k)) {
      if (same && needs.every((n) => checks[n](p))) places.push(p);
      else boardHolders.delete(id);
    }
    const kept = new Set(places.map((p) => p.k));
    for (let k = 0; k < BOARD.rows * 3; k++) {
      if (kept.has(k)) continue;
      const off = (k % 3 - 1) * BOARD.across, back = Math.floor(k / 3) * BOARD.back;
      const want = { x: w.x + fz * off - fx * back, z: w.z - fx * off - fz * back };
      const at = pickSpot(want, {
        candidates: steps.map(([x, z]) => ({ x: want.x + x, z: want.z + z })),
        needs, checks,
        score: (q) => Math.hypot(q.x - want.x, q.z - want.z),
        debug: debugSpots, moment: 'whiteboard', search: `place ${k}`,
      });
      if (!at) continue;
      // Off to one side of the rows, they turn to the board.
      const aside = (at.x - w.x) * fz - (at.z - w.z) * fx;
      at.yaw = Math.abs(aside) <= BOARD.across + nav.cell ? w.yaw : Math.atan2(w.x + fx * BOARD.off - at.x, w.z + fz * BOARD.off - at.z);
      at.k = k;
      places.push(at);
    }
    places.sort((a, b) => a.k - b.k);
    board = { v, x: w.x, z: w.z, yaw: w.yaw, places };
    return places;
  }
  // Whose place is whose: kept for as long as they are on a hard problem, so someone coming or going
  // never sends the others across each other to new ones. Null when every place is taken.
  const boardHolders = new Map();
  const quietTurns = new Map();     // which wording a quiet event says next (quiet-captions.js)
  function boardPlace(id, w) {
    const places = boardPlaces(w);
    if (!boardHolders.has(id)) {
      const held = new Set(boardHolders.values()), free = places.find((p) => !held.has(p));
      if (!free) return null;
      boardHolders.set(id, free);
    }
    return boardHolders.get(id);
  }

  // Where a mentor stands at the mentee's desk: just behind and beside the seat where the body is clear
  // and the head has room off the desks and chairs, nearest that first spot; facing the mentee's screen.
  function mentorSpot(md) {
    const f = md.seat.rotY, rx = Math.cos(f), rz = -Math.sin(f), bx = -Math.sin(f) * 0.15, bz = -Math.cos(f) * 0.15;
    const want = { x: md.seat.x - rx * 0.55 + bx, z: md.seat.z - rz * 0.55 + bz };
    const nav = office.nav();
    const at = pickSpot(md.seat, {
      candidates: [want, { x: md.seat.x + rx * 0.55 + bx, z: md.seat.z + rz * 0.55 + bz }, ...spotRing(md.seat, { radii: [0.6, 0.8, 1], count: 16 })],
      needs: ['clear', 'roomy', 'seats'],
      checks: {
        clear: (q) => !nav.isBlocked(q.x, q.z, BODY_R),
        roomy: (q) => nav.room(q.x, q.z) >= HEAD_LEAN_M,
        seats: (q) => !office.current.desks.some((d) => d !== md && Math.hypot(d.seat.x - q.x, d.seat.z - q.z) < RESPOND.seatClear),
      },
      score: (q) => Math.hypot(q.x - want.x, q.z - want.z),
      minScore: 0, fallback: want, debug: debugSpots, moment: 'mentor', search: 'beside',
    });
    const aim = { x: md.seat.x + Math.sin(f) * 0.55, z: md.seat.z + Math.cos(f) * 0.55 };
    return { x: at.x, z: at.z, yaw: Math.atan2(aim.x - at.x, aim.z - at.z) };
  }

  // A walk's route: a cell off furniture where the room allows, and round the office robot when it
  // stands out on the floor (the walk grid doesn't know it), unless there is no way round or the walk
  // ends at it. A robot on the move will be elsewhere by the time they get there, so the route ignores
  // it and keepOffRobot steps round it if they meet. `roundedAt` is where the robot stood when the
  // last route went round it, so that route is walked afresh once it moves off.
  let robotOut = () => null;
  let roundedAt = null;
  function walkPath(nav, from, to) {
    const b = robotOut();
    roundedAt = null;
    // A walk to the robot itself (the slap) keeps off it up to just short of the goal.
    const r = b && !b.way.length && Math.min(b.r + BODY_R, Math.hypot(to.x - b.x, to.z - b.z) - 0.1);
    if (r > 0.25) {
      const way = nav.path(from, to, WALK_CLEAR.clear, { ...WALK_CLEAR, avoid: [{ x: b.x, z: b.z, r }] });
      if (way) { roundedAt = { x: b.x, z: b.z }; return way; }
    }
    return nav.path(from, to, WALK_CLEAR.clear, WALK_CLEAR);
  }

  // Where a seat is walked to before the slide onto it: behind the chair, or round it (diagonally
  // behind, then beside) when other furniture stands there (a coffee corner backed onto a NOC's
  // chairs). The seat's own furniture is whatever already covers the seat.
  const APPROACH_TURNS = [0, 0.8, -0.8, 1.57, -1.57];
  // The NOC's seats and stands with no other furniture within a body's width (the NOC's chairs reach
  // past its front row, where the sim may place something); all of them when none are clear.
  let nocCache = null;
  function nocRoom(noc) {
    if (nocCache?.noc === noc && nocCache.v === office.navVersion) return nocCache.room;
    const obs = office.obstacles().filter((o) => o.by !== noc.id);
    const clear = (p) => !obs.some((o) => p.x > o.x0 - BODY_R && p.x < o.x1 + BODY_R && p.z > o.z0 - BODY_R && p.z < o.z1 + BODY_R);
    const pick = (list) => { const ok = list.filter(clear); return ok.length ? ok : list; };
    const room = { seats: pick(noc.seats), stands: pick(noc.stands) };
    nocCache = { noc, v: office.navVersion, room };
    return room;
  }
  // Whether a straight leg from a to b passes within BODY_R of furniture other than the seat's own,
  // with EXIT_SPREAD_M more for the star bases and armrests of chairs, which reach past their rects.
  const EXIT_SPREAD_M = 0.1;
  function brushesOther(seat, a, b) {
    const obs = office.obstacles();
    const near = (o, x, z, m) => x > o.x0 - m && x < o.x1 + m && z > o.z0 - m && z < o.z1 + m;
    const own = new Set(obs.filter((o) => near(o, seat.x, seat.z, 0.05)).map((o) => o.by));
    return [0.25, 0.5, 0.75, 1].some((t) => obs.some((o) => !own.has(o.by) && near(o, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, BODY_R + EXIT_SPREAD_M)));
  }
  function seatApproach(seat) {
    const obs = office.obstacles(), nav = office.nav();
    const near = (o, x, z, m) => x > o.x0 - m && x < o.x1 + m && z > o.z0 - m && z < o.z1 + m;
    const own = new Set(obs.filter((o) => near(o, seat.x, seat.z, 0.05)).map((o) => o.by));
    const L = office.current.L;
    const back = seat.yaw + Math.PI;
    const ownNear = (x, z) => obs.some((o) => own.has(o.by) && near(o, x, z, HEAD_LEAN_M));
    for (const a of APPROACH_TURNS) {
      // Back from any chair until a walker arriving face first keeps their head off the seat's own furniture,
      // as far as the floor behind keeps the room a seat exit needs. A stop on a free grid cell never
      // moves onto a blocked one.
      let d = CHAIR_BACK_M;
      const at = (m) => [seat.x + Math.sin(back + a) * m, seat.z + Math.cos(back + a) * m];
      const keepFree = !nav.isBlocked(...at(CHAIR_BACK_M));
      const roomy = (x, z) => !obs.some((o) => !own.has(o.by) && near(o, x, z, BODY_R + EXIT_SPREAD_M));
      while (d < CHAIR_BACK_MAX_M && ownNear(...at(d)) && roomy(...at(d + 0.05)) && !(keepFree && nav.isBlocked(...at(d + 0.05)))) d += 0.05;
      const [x, z] = at(d);
      const inside = Math.abs(x) < L.W / 2 - BODY_R && Math.abs(z) < L.D / 2 - BODY_R;
      // Off the walk grid, the route would end at the nearest free cell and cut across to it. Away
      // from straight behind, the slide between the seat and the point must clear other furniture too.
      const slideClear = a === 0 || [0.25, 0.5, 0.75].every((t) => !obs.some((o) => !own.has(o.by) && near(o, seat.x + (x - seat.x) * t, seat.z + (z - seat.z) * t, BODY_R)));
      if (inside && slideClear && (a === 0 || !nav.isBlocked(x, z)) && !obs.some((o) => !own.has(o.by) && near(o, x, z, BODY_R))) return { x, z };
    }
    return { x: seat.x + Math.sin(back) * CHAIR_BACK_M, z: seat.z + Math.cos(back) * CHAIR_BACK_M };
  }

  function bodyInFurniture(q) {
    return office.obstacles().some((o) => q.x > o.x0 - BODY_R && q.x < o.x1 + BODY_R && q.z > o.z0 - BODY_R && q.z < o.z1 + BODY_R);
  }

  // For a blocked use spot: the clear point (in steps of a grid cell round it) nearest the item's own
  // edge, so a person moved off a blocked side stands at another side, not further out on this one.
  function besideItem(nav, q) {
    const o = office.obstacles().find((b) => b.by === q.item);
    if (!o) return standClear(nav, q);
    let best = null, bs = Infinity;
    for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) {
      const x = q.x + i * nav.cell, z = q.z + k * nav.cell;
      if (nav.isBlocked(x, z) || bodyInFurniture({ x, z })) continue;
      const edge = Math.hypot(Math.max(0, o.x0 - x, x - o.x1), Math.max(0, o.z0 - z, z - o.z1));
      const s = edge + BESIDE_DRIFT * Math.hypot(x - q.x, z - q.z);
      if (s < bs) { best = { x, z }; bs = s; }
    }
    return best ?? standClear(nav, q);
  }

  // The nearest point to `q` (within a metre, in steps of a grid cell) with BODY_R clear all round;
  // the nearest walkable point when none is.
  function standClear(nav, q) {
    let best = null, bd = Infinity;
    for (let i = -3; i <= 3; i++) for (let k = -3; k <= 3; k++) {
      const x = q.x + i * nav.cell, z = q.z + k * nav.cell, d = Math.hypot(x - q.x, z - q.z);
      if (d < bd && !nav.isBlocked(x, z, BODY_R)) { best = { x, z }; bd = d; }
    }
    return best ?? nav.freePoint(q.x, q.z);
  }

  function walkTo(r, goal, run = false, from = r.goal) {
    const nav = office.nav();
    // A standing goal inside furniture, or close enough that the head would be, moves to the nearest
    // point with a body's width clear.
    // A spot for using an item (goal.item) is measured against the furniture itself rather than the
    // walk grid's cells, which would push it a whole cell back from the item; moved, it faces the item.
    if (goal.item && bodyInFurniture(goal)) {
      Object.assign(goal, besideItem(nav, goal));
      const c = office.placed.get(goal.item)?.target;
      if (c) goal.yaw = Math.atan2(c.x - goal.x, c.z - goal.z);
    } else if (!goal.item && !goal.seated && !goal.onItem && nav.isBlocked(goal.x, goal.z, BODY_R)) Object.assign(goal, standClear(nav, goal));
    // A seat is reached from behind its chair; the last step onto it happens once they arrive.
    let to = goal;
    if (goal.seated) to = seatApproach(goal);
    r.path = walkPath(nav, { x: r.pos.x, z: r.pos.z }, { x: to.x, z: to.z });
    r.path.shift();
    // Leaving a seat at an item (the NOC) the way they came, from the seat or partway along the slide onto
    // it: back out behind the chair first, the item still theirs until they're clear of it, as at a desk.
    const onSlide = (seat) => {
      const d = Math.hypot(r.pos.x - seat.x, r.pos.z - seat.z);
      if (d < 0.3) return true;
      const b = seatApproach(seat);
      return nav.isBlocked(r.pos.x, r.pos.z) && d < Math.hypot(b.x - seat.x, b.z - seat.z) + 0.1;
    };
    if (from && from !== goal && from.seated && from.uses && onSlide(from)) {
      const back = seatApproach(from);
      r.path = [back, ...walkPath(nav, back, { x: to.x, z: to.z }).slice(1)];
      r.exitFrom = from.uses;
      r.exitSide = back;
    }
    // Leaving a desk seat: the route starts from the nearest free cell, which can lie beside the chair
    // in the gap to the next desk. When that first leg would brush other furniture, back out behind
    // the chair first instead, when the way back is itself clear; any other exit keeps its route.
    else if (from && from !== goal && from.seated && !from.uses && r.path.length && Math.hypot(r.pos.x - from.x, r.pos.z - from.z) < 0.3
      && brushesOther(from, r.pos, r.path[0])) {
      const back = seatApproach(from);
      if (!nav.isBlocked(back.x, back.z) && !brushesOther(from, r.pos, back)) r.path = [back, ...walkPath(nav, back, { x: to.x, z: to.z }).slice(1)];
    }
    // Starting inside furniture (an item placed where they stood) finds no path: out to the nearest
    // clear point first, then on from there.
    if (!r.path.length && nav.isBlocked(r.pos.x, r.pos.z, BODY_R)) {
      const p = clearOf(r, nav);
      r.path = [p, ...walkPath(nav, p, { x: to.x, z: to.z }).slice(1)];
    }
    r.roundedAt = roundedAt;
    r.speed = run ? RUN : isTired(r.staff) ? WALK * 0.7 : WALK;
    r.walkAnim = run ? 'run' : 'walk';
  }

  // Whether someone is still on or beside the item they would step off by `side`: no further from its
  // centre than that side, and EXIT_NEAR_M more. Anyone further off takes the walk grid, never a
  // straight leg back to the item across the room.
  function nearExit(r, side, itemId) {
    const c = office.placed.get(itemId)?.target;
    if (!c) return false;
    return Math.hypot(r.pos.x - c.x, r.pos.z - c.z) < Math.hypot(side.x - c.x, side.z - c.z) + EXIT_NEAR_M;
  }

  // Whether someone on their feet already overlaps anyone else who is.
  const touching = (r) => {
    for (const o of recs.values()) if (o !== r && !o.hidden && !o.char?.seated && Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) < PERSON_GAP) return true;
    return false;
  };

  // Whether anyone else stands within PERSON_GAP of the point someone would step out to.
  function stepOutTaken(r, q) {
    for (const o of recs.values()) if (o !== r && !o.hidden && Math.hypot(o.pos.x - q.x, o.pos.z - q.z) < PERSON_GAP) return true;
    return false;
  }

  // Walking up to a use spot's step-in point while someone else stands on it: they stop short and
  // wait, as long as someone leaving waits at most. If it is still taken then, they drop the visit
  // and go back to what they were doing rather than walk through whoever stands there.
  function waitsToStepIn(r, dt) {
    const tp = r.temp, q = tp?.stepOut;
    if (!q || r.path.length !== 2) return false;
    const at = r.path[0];
    if (Math.hypot(at.x - q.x, at.z - q.z) > 0.05 || Math.hypot(r.pos.x - q.x, r.pos.z - q.z) > STEP_IN_NEAR_M) return false;
    if (!stepOutTaken(r, q)) return false;
    tp.inWait = (tp.inWait ?? 0) + dt;
    if (tp.inWait < STEP_WAIT_S * STEP_WAITS) return true;
    r.temp = null;
    r.path = [];
    if (tp.back && r.goal) walkTo(r, r.goal);
    if (r.path.length) r.path = routePast(r, q, r.path);
    return !r.path.length;
  }

  // The grid path ignores people, so a route from right beside someone may run through them. This
  // keeps the route if it stays clear of the point, else steps back (straight away, or turned up
  // to a right angle either way) before taking the grid, whichever route keeps furthest from it.
  function routePast(r, q, path) {
    const end = path[path.length - 1], nav = office.nav();
    const gap = (pts) => {
      let m = Infinity, a = r.pos;
      for (const b of pts) {
        const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz;
        const k = l ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / l)) : 0;
        m = Math.min(m, Math.hypot(a.x + dx * k - q.x, a.z + dz * k - q.z));
        a = b;
      }
      return m;
    };
    let best = path, bestGap = gap(path);
    const d = Math.hypot(r.pos.x - q.x, r.pos.z - q.z);
    if (bestGap >= STEP_CLEAR_M || d < 0.01) return best;
    const ux = (r.pos.x - q.x) / d, uz = (r.pos.z - q.z) / d;
    for (const t of [0, 0.8, -0.8, 1.57, -1.57]) {
      const a = { x: r.pos.x + (ux * Math.cos(t) - uz * Math.sin(t)) * STEP_BACK_M, z: r.pos.z + (ux * Math.sin(t) + uz * Math.cos(t)) * STEP_BACK_M };
      if (nav.isBlocked(a.x, a.z)) continue;
      const p = [a, ...nav.path(a, end, WALK_CLEAR.clear, WALK_CLEAR).slice(1)];
      if (p.length < 2) continue;
      p[p.length - 1] = end;
      const g = gap(p);
      if (g > bestGap) { best = p; bestGap = g; }
      if (g >= STEP_CLEAR_M) break;
    }
    return best;
  }

  function teleport(r, goal) {
    // A standing spot inside furniture moves to the nearest walkable point, as walkTo does.
    const nav = office.nav();
    if (!goal.seated && !goal.onItem && !goal.hidden && nav.isBlocked(goal.x, goal.z)) Object.assign(goal, nav.freePoint(goal.x, goal.z));
    r.pos.set(goal.x, 0, goal.z);
    r.yaw = goal.yaw;
    r.path = [];
  }

  function emote(r, kind, seconds = 2.5) {
    if ((kind === 'heart' || kind === 'music') && alarmed()) return;
    r.char.setEmote(kind);
    r.emoteT = seconds;
  }

  // Reaction faces (face-triggers.js). Someone acting in a staged moment keeps the moment's face.
  // A face held until released is kept in heldFaces (rec -> REACT key); `later` holds beats that
  // follow another ({ at, fn }, on playTime).
  const heldFaces = new Map();
  const later = [];
  function react(r, key, { look = null, force = false } = {}) {
    const f = REACT[key];
    if (!f || !r || r.hidden || (!force && r.temp?.moment && r.temp.moment !== 'click')) return false;
    r.char.express(f.name, { hold: f.hold });
    if (f.hold === Infinity) heldFaces.set(r, key);
    else heldFaces.delete(r);
    if (look) r.char.lookAt(look, { hold: Math.min(f.hold, 3) });
    if (f.emote) emote(r, f.emote, f.emoteS ?? Math.min(f.hold, 3));
    if (f.then) later.push({ at: playTime + f.hold, fn: () => recs.get(r.id) === r && react(r, f.then, { look, force: true }) });
    return true;
  }
  // Held faces whose REACT key is in `keys` end (unless something else took the face since).
  function releaseFaces(keys) {
    for (const [r, key] of heldFaces) {
      if (!keys.includes(key)) continue;
      heldFaces.delete(r);
      if (r.char.expression === REACT[key].name) r.char.express(null);
    }
  }
  function runLater() {
    for (let i = later.length - 1; i >= 0; i--) {
      const q = later[i];
      if (playTime < q.at) continue;
      later.splice(i, 1);
      q.fn();
    }
  }

  // Ends every scene under way: a new office (moved), or another company's.
  function dropScenes(moved = false) {
    later.length = 0;
    firstAlarm.forget();
    momentSpeech.clear(); perks.reset(); pets.reset(); robot.reset(); game.reset(); incentives.reset(); moments.reset(); training.reset({ moved }); growthScenes.reset(); million.reset({ moved }); ambition.reset({ moved }); ambitionSteps.reset(); spotlights.clear();
    // An outage that is still on goes on in the new office, with no second alarm.
    incidents.reset({ moved }); heldStats.clear(); crew = []; justLoaded = true; hub = null;
  }
  // Another company's state: staff, pet and desk ids start again from the same few in every game, so
  // nothing kept by id belongs to it. Everyone goes at once, and the next sync puts its people in place.
  function forgetCompany() {
    if (standup) endStandup();
    dropScenes();
    launchSigns.reset();
    goodbyes.forget();
    visits.clear();
    interview.reset();
    loose?.clear();
    for (const r of [...recs.values(), ...leavers]) disposeRec(r);
    recs.clear();
    leavers.length = 0;
    for (const kept of [hired, leaving, heldFaces, voices, sayIds, fastQ, boardHolders, quietTurns]) kept.clear();
    growthCast = []; partyCast = []; partyBanner = false; lastParty = -1e9; companyUntil = 0;
    named = []; lastOutage = null; misreadUntil = -Infinity; holdWalkers = 0;
    if (growthGlow) growthGlow.visible = false;
    firstSync = true;
  }

  function sync(state) {
    // The sim changes one state object in place for as long as a game lasts.
    if (state !== company) { if (company) forgetCompany(); company = state; goodbyes.meet(state); firstAlarm.meet(state); }
    lastState = state;
    if (!state?.pendingDecision) releaseFaces(['decision', 'emergency']);
    if (!state?.gameOver) releaseFaces(['won', 'lost']);
    launchSigns.sync(state);
    growth.sync(state);
    million.sync(state);
    ambition.sync(state);
    // What someone gained in training is told by the card about them, if there is one, not by a celebration as well.
    for (const p of state?.staff ?? []) {
      if (training.covers(p.id, state.week)) growth.drop(p.id);
      // A new legend has a scene of their own to come.
      else if (growth.kindOf(p.id) === 'legend') { growthScenes.legend(p.id); growth.drop(p.id); }
    }
    officeGrowth.sync(state);
    const cur = office.current;
    if (!cur) return;
    const key = cur.key ?? cur.stage;
    const stageChanged = key !== stageSeen;
    // An HQ expansion grows the floor, so its centre (the world origin) moves: everyone keeps their
    // tile by shifting with it.
    if (stageChanged && lastL && cur.stage === lastStage) {
      const dx = (lastL.W - cur.L.W) / 2, dz = (lastL.D - cur.L.D) / 2;
      for (const r of [...recs.values(), ...leavers]) {
        r.pos.x += dx; r.pos.z += dz;
        for (const q of r.path) { q.x += dx; q.z += dz; }
      }
    }
    stageSeen = key;
    lastL = cur.L;
    lastStage = cur.stage;
    const list = state.staff ?? [];
    const ids = new Set(list.map((s) => s.id));

    // Removed staff walk out (or vanish quietly on a stage rebuild).
    for (const [id, r] of recs) {
      if (ids.has(id)) continue;
      recs.delete(id);
      const info = leaving.get(id);
      leaving.delete(id);
      if (r.hidden || stageChanged) { disposeRec(r); continue; }
      r.mode = 'leave';
      r.leaveT = 0;
      r.fired = !!info?.fired;
      // Someone being filmed on their way out keeps the scene's own timing (goodbye.js).
      if (!goodbyes.drives(r)) {
        r.char.setAnim('wave');
        emote(r, r.fired ? 'storm' : info?.burntOut ? 'tired' : 'heart', 2.2);
      }
      r.char.setRingScale(1);
      leavers.push(r);
    }

    for (const s of list) {
      let r = recs.get(s.id);
      if (!r) {
        r = makeRec(s);
        recs.set(s.id, r);
        r.isNew = true;
      }
      r.staff = s;
      r.char.setWardrobe(wardrobeEra(state));
    }
    if (stageChanged) { for (const r of recs.values()) r.seat = null; dropScenes(true); }
    assignSeats(state);

    const roleIndex = { oversight: 0, security: 0 };
    const look = nocLook(state);
    const occupied = new Map();
    const thinkers = new Set(list.filter((s) => s.assignment?.type === 'hardProblem' && s.mood !== 'away' && !s.remote).map((s) => s.id));
    for (const id of boardHolders.keys()) if (!thinkers.has(id)) boardHolders.delete(id);
    for (const s of list) {
      const r = recs.get(s.id);
      const idx = { oversight: roleIndex.oversight, security: roleIndex.security, noc: look };
      if (s.assignment?.type === 'security' && s.mood !== 'away' && !s.remote) roleIndex.security++;
      if (s.assignment?.type === 'oversight') roleIndex.oversight++;
      const g = goalFor(s, r, idx);
      r.char.setNap(g.nap ?? 1, g.nap !== undefined);
      // Off on time away: relieved as they get up to go.
      if (s.mood === 'away' && r.simMood && r.simMood !== 'away' && !stageChanged) react(r, 'away');
      r.simMood = s.mood;
      if (r.char.mood !== s.mood && s.mood !== 'away') r.char.setMood(s.mood);
      r.char.setTired(isTired(s));
      r.char.setLegend(!!s.legend && !growthScenes.hidesHalo(s.id));
      if (r.seat !== null) occupied.set(r.seat, s);

      if (r.isNew) {
        r.isNew = false;
        r.goal = g; r.goalKey = g.key;
        const seat = interview.wanted(s.id) && hired.has(s.id) && !firstSync && !g.hidden ? interviewSeat() : null;
        interview.drop(s.id);
        if (seat) {
          // Interviewed by a laptop in the meeting room first, then off to the desk (ai-interview.js).
          hired.delete(s.id);
          const side = seatApproach(seat);
          r.pos.set(side.x, 0, side.z);
          r.yaw = seat.yaw;
          r.mode = 'placed';
          r.temp = interview.start(r, seat, side);
          r.char.express('delighted', { hold: FACE_HOLD.hire });
        } else if (hired.has(s.id) && !firstSync && !g.hidden) {
          hired.delete(s.id);
          const d = cur.zones.door;
          r.pos.set(d.x, 0, d.z);
          r.yaw = Math.PI / 2;
          r.mode = 'enter';
          emote(r, 'sparkle', 2.5);
          r.char.express('delighted', { hold: FACE_HOLD.hire });
          walkTo(r, g);
        } else {
          teleport(r, g);
          r.hidden = !!g.hidden;
          r.char.root.visible = !r.hidden;
        }
        continue;
      }
      if (stageChanged) {
        r.goal = g; r.goalKey = g.key; r.temp = null;
        teleport(r, g);
        r.hidden = !!g.hidden;
        r.char.root.visible = !r.hidden;
        continue;
      }
      const backFrom = !g.hidden && r.onCourse;
      r.onCourse = !!g.hidden && !!s.training;
      if (g.key !== r.goalKey) {
        const was = r.goal;
        r.goalKey = g.key;
        r.goal = g;
        r.heartDue = !!g.mentoring;
        if (g.hidden && !r.hidden) {
          // A perk visit ends: on the way there it is dropped; at the item, its ending steps them
          // off the way they came and then heads for the door. Kept, it would slide them back from
          // the door onto the spot through whatever stands between.
          if (r.temp?.perkKey && !r.path.length) { r.temp.t = 0; continue; }
          if (r.temp?.perkKey) r.temp = null;
          // Head for the door, then disappear. Off to a course or a conference, they wave first.
          if (s.training && s.mood === 'away') training.leaving(r, was, () => { if (r.goal === g) walkTo(r, g, false, was); });
          else walkTo(r, g, false, was);
        } else if (!g.hidden && r.hidden) {
          if (training.comesIn(r, state.week, backFrom)) continue;
          const d = cur.zones.door;
          r.pos.set(d.x, 0, d.z);
          r.hidden = false;
          r.char.root.visible = true;
          if (backFrom) training.enters(r);
          walkTo(r, g);
        } else if (backFrom) {
          training.turnBack(r);
        } else if (!r.temp) {
          // Mood-only changes at the same desk need no walk, and a walk still heading for the old
          // goal (the door, for a goal that went hidden and came back) stops where they are.
          if (Math.hypot(r.pos.x - g.x, r.pos.z - g.z) > 0.2) walkTo(r, g, false, was);
          else r.path = [];
        }
      }
    }
    firstSync = false;
    pets.sync(state);
    robot.sync(state);
    radio.sync(state);

    // Desk screens and sabbatical signs.
    deskSitters = occupied;
    deskOutage = !!state.outage;
    for (const d of cur.desks) {
      const s = occupied.get(d.id);
      const away = s && (s.mood === 'away' || s.assignment?.type === 'sabbatical');
      office.setDeskSign(d.id, !!away);
      if (d.id !== launches.deskId && d.id !== goodbyes.deskId && d.id !== moments.testDeskId && !firstAlarm.holdsDesk(d.id)) office.setDeskScreen(d.id, !deskOutage && s && !away && game.playing(s.id) ? 'factory' : deskKind(d.id));
      office.setDeskRole(d.id, s && !away ? s.role : null);
    }
  }

  // What a desk's screen shows from its sitter's state alone: red in an outage, with nobody there an
  // agent's work or off, gray when they're coasting or burnt out, else their work.
  let deskSitters = new Map(), deskOutage = false;
  function deskKind(id, outage = deskOutage) {
    const s = deskSitters.get(id);
    const away = s && (s.mood === 'away' || s.assignment?.type === 'sabbatical');
    return outage ? 'red' : !s ? agentScreen(id) ?? 'off' : away ? 'off' : s.mood === 'coasting' || s.mood === 'burnout' ? 'gray' : 'work';
  }

  function recByName(name) {
    for (const r of recs.values()) if (r.staff.name === name) return r;
    return null;
  }

  function handleEvents(events, state) {
    const cur = office.current;
    million.land(events);
    ambition.land(events);
    ambitionSteps.land(events);
    if (state) events = growthScenes.land(events, training.land(events, state), state);
    if (state?.pendingDecision?.stage && events?.some(e => e.type === 'decision')) {
      // Old ambient bubbles would otherwise remain frozen behind the decision card.
      for (const r of recs.values()) if (onScreen(r) || r.temp?.moment) clearForSpotlight(r);
    }
    // The first launch that can be filmed is. The company's party waits until the camera is back.
    const party = () => { const p = heldParty; heldParty = null; if (p) companyParty(p.cause); };
    (events ?? []).some((e) => e.type === 'launch' && launches.start(state, e, party));
    for (const e of events ?? []) if (e.type === 'launch') launchSigns.launch(e, state);
    for (const e of events ?? []) {
      switch (e.type) {
        case 'hire': if (e.staffId) hired.add(e.staffId); break;
        case 'aiInterview': if (e.staged && e.staffId) interview.want(e.staffId); break;
        case 'decisionResolved': releaseFaces(['decision', 'emergency']); momentSpeech.clear(e.eventId); moments.decided(e); getProps()?.decided?.(e); break;
        // Resolved with no card: its stage goes up for a beat and its moment plays as if answered.
        case 'quietEvent': {
          getProps()?.quiet?.(e); moments.decided({ ...e, quiet: true });
          const at = quietCaption(e) && getProps()?.current().findLast((p) => p.prop === e.stage?.prop)?.obj, line = at && nextQuietCaption(e, quietTurns);
          if (line) labels.say(line, at, holdSeconds(line) + QUIET_NOTE_PAD_S, QUIET_NOTE_OVER_M, { over: true });
          break;
        }
        case 'chatPromptResolved': {
          // A prompt that delivered an event resolves it as its card would have.
          const c = state?.chatPrompts?.find((x) => x.id === e.promptId);
          if (c?.stage) {
            const d = { eventId: c.kind, choice: e.choice, subjectId: c.subjectId ?? null };
            moments.decided(d);
            getProps()?.decided?.(d);
          }
          break;
        }
        case 'resign': leaving.set(e.staffId, { fired: !!e.fired, burntOut: e.reason === 'burnout' }); if (state) goodbyes.start(state, e); break;
        case 'bubble': {
          const r = recs.get(e.staffId);
          if (!r || r.hidden) break;
          if (STAT_TONES.has(e.tone) || e.tone === 'good') statLabel(r, e.text, e.tone);
          else if (e.tone === 'bad') emote(r, sleepyBubble(e.text) ? 'zzz' : 'storm', 3);
          break;
        }
        case 'chat': {
          // Yak messages are typed, not spoken: a short typing emote, never a bubble.
          const r = (e.fromId && recs.get(e.fromId)) || recByName(e.from);
          if (!r || r.hidden || r.char.emote) break;
          emote(r, 'typing', 1.6);
          break;
        }
        case 'say': {
          if (!e.moment) { sayLine(e); break; }
          const resolved = events.find(x => (x.type === 'decisionResolved' || x.type === 'quietEvent') && x.eventId === e.moment);
          const prompt = state?.chatPrompts?.find(x => x.kind === e.moment);
          const choice = resolved?.choice ?? prompt?.resolved?.choice;
          const open = state?.pendingDecision?.eventId === e.moment || (prompt && !prompt.resolved);
          momentSpeech.add(e, { open: !!open, choice });
          break;
        }
        case 'celebrate': {
          if (e.staffId && promotionWeek(state.staff.find(p => p.id === e.staffId), state.week)) break;
          if (e.staffId) {
            const r = recs.get(e.staffId);
            if (r && !r.hidden && !r.temp?.standup) celebrate(r, 2.4, true);
          } else {
            // The end of the run is filmed at somebody's desk: no party calls them away from it.
            if (state?.gameOver) break;
            const cause = typeof e.cause === 'string' && e.cause ? e.cause : null;
            if (launches.active) heldParty = { cause }; else companyParty(cause);
          }
          break;
        }
        case 'deal': dealBell(e); break;
        case 'posted': postReaction(e.outcome); break;
        case 'incident': incident(e, state); break;
        case 'standup': if (e.mode === 'daily') startStandup(e, state); break;
        case 'incentive':
          // A standup waits out a spotlight where it stands, so one gathered on the floor a party
          // takes would stand in front of it the whole time: the party ends it instead.
          if (e.reward === 'music_night' || e.reward === 'waffle_party') breakUpStandup();
          incentives.handle(e);
          break;
        case 'robot': robot.event(e); break;
        case 'radioTaste': {
          // Someone reacts to the station: they turn to the boombox (seated, a swivel) with a liking
          // or a sour note bubble. Busy people and moment actors only show the bubble.
          const r = recs.get(e.staffId);
          if (!r || r.hidden || r.mode !== 'placed') break;
          const at = radio.at();
          if (at && !r.temp && !r.path.length) faceToward(r, { pos: at });
          emote(r, e.verdict === 'dislike' ? 'music_dislike' : 'music_like', TASTE_EMOTE_S);
          break;
        }
        default: break;
      }
      faceEvent(e);
      faceReactions(e, state, events);
    }
    officeGrowth.events(events ?? [], state);
  }

  // Clicking someone (ui's hitl:characterClick): they look up at the camera with a face that fits
  // the voice bark audio picks for them (worn out, fed up, or pleased). Someone free turns to the
  // camera as well: seated, they sit back and swivel the chair round to it (up to CLICK_SWIVEL).
  function clickFace(id) {
    const r = recs.get(id);
    if (!r || r.hidden || !rig?.camera) return;
    const s = r.staff;
    const name = s.mood === 'burnout' || isTired(s) ? 'sad'
      : (s.meaning ?? 100) < 35 || s.mood === 'coasting' ? 'sideeye' : 'delighted';
    // A bark already under way sets the face from its own emotion.
    if (!voices.has(r)) r.char.express(name, { hold: FACE_HOLD.click });
    r.char.lookAt(rig.camera, { hold: FACE_HOLD.click });
    turnRound(r, Math.PI / 4 + (rig.yawStep ?? 0) * Math.PI / 2, FACE_HOLD.click);
  }
  // The end of the run: they look round at the camera beside their desk, which is there for `close`,
  // [from, to] in seconds from now (their `face` beat).
  function faceCamera(id, at, name, hold, close = [0, hold]) {
    const r = recs.get(id);
    if (!r) return;
    // The face they are filmed with, whatever else happens in the week the run ends.
    const wear = (left) => { if (r.char.expression !== name) r.char.express(name, { hold: left }); };
    wear(hold);
    r.char.lookAt(at, { hold });
    holdWalkers = hold;
    turnRound(r, Math.atan2(at.x - r.pos.x, at.z - r.pos.z), hold, 'ending', { role: 'star', beatAt: (s) => { wear(hold - s); return s < close[0] ? 'turn' : s <= close[1] ? 'face' : 'back'; } });
  }
  // Seconds left in which nobody walks: the camera is among them, on a line picked clear of where
  // everyone stood.
  let holdWalkers = 0;
  // Someone free turns toward yaw for t seconds, in their chair if they have one. The end of the run
  // takes them from whatever they are doing there (a company collapses with its responders at work),
  // and from pulling their chair in.
  function turnRound(r, yaw, t, moment = 'click', { role, beatAt } = { role: 'clicked', beatAt: () => 'look' }) {
    const last = moment === 'ending';
    if (r.path.length || r.mode !== 'placed' || !r.goal || (!last && (r.temp || Math.hypot(r.pos.x - r.goal.x, r.pos.z - r.goal.z) > 0.05))) return;
    const seated = r.char.seated;
    const d = Math.atan2(Math.sin(yaw - r.goal.yaw), Math.cos(yaw - r.goal.yaw));
    const turnTo = seated ? r.goal.yaw + Math.max(-CLICK_SWIVEL, Math.min(CLICK_SWIVEL, d)) : yaw;
    const stage = { beat: beatAt(0), role };
    let s = 0;
    r.temp = {
      anim: seated ? 'sit' : 'idle', t, keepPos: true, moment, stage,
      tick: (rr, dt) => { stage.beat = beatAt(s += dt); rr.yaw = angleLerp(rr.yaw, turnTo, 1 - Math.exp(-dt * 8)); return false; },
    };
  }
  const onCharacterClick = (ev) => clickFace(ev.detail?.staffId);
  if (typeof addEventListener === 'function') addEventListener('hitl:characterClick', onCharacterClick);

  // Voice barks (audio's hitl:voice): from the moment the bark sounds, the speaker wears its
  // emotion's face and the mouth follows the take's loudness envelope. voiceT runs on real frame
  // time, paused or not, since the audio does.
  let voiceT = 0;
  const voices = new Set();
  function onVoice(ev) {
    const d = ev.detail, r = d && recs.get(d.staffId);
    if (!r || r.hidden || !d.loudness?.length) return;
    r.voice = { at: voiceT + Math.max(0, d.startsIn ?? 0), rate: d.rate || 30, env: d.loudness, face: VOICE_FACE[d.emotion] ?? null, seconds: d.seconds ?? d.loudness.length / (d.rate || 30), started: false };
    voices.add(r);
  }
  if (typeof addEventListener === 'function') addEventListener('hitl:voice', onVoice);

  // Status news (ui's 'hitl:ambient'): a bubble over the first carrier in the office who isn't
  // mid-line, or a floating label over the room for company news. News takes the next speech slot,
  // so chatter waits for it. News whose carrier is busy, or that meets a company banner already up,
  // is claimed and waits in `waiting` for a free slot. Only news with nobody in the office to carry
  // it stays a toast. A reply-all storm is a quick run of envelopes over different desks.
  const COMPANY_GAP_S = 2, WORKSHOP_NOTE_S = 2.2;
  let companyUntil = 0, ambientT = 0;
  // The company news up now, and the point it hangs over.
  let companyNews = null;
  const companyAt = { x: 0, z: 0 };
  const waiting = createAmbientQueue();
  // What waits for an incident's scene to end: company news, and news whose every carrier is part of the
  // scene. News of the incident itself doesn't, since it would be old by then.
  const heldNews = (d) => {
    if (!incidentQuiet() || d.envelope || d.topic === 'incident') return false;
    if (d.subjectKind === 'company' || !d.subjectId) return true;
    const carriers = ambientCarriers(d, lastState).map((id) => recs.get(id)).filter(present);
    return carriers.length > 0 && carriers.every(hushed);
  };
  const glyphSrc = (name) => `${import.meta.env?.BASE_URL ?? '/'}icons/glyphs/${name}.svg`;
  const present = (r) => r && !r.hidden && !r.staff.remote && r.staff.mood !== 'away';
  function showAmbient(d) {
    const text = d.short || d.text || '';
    const seconds = ambientSeconds(text, speed, d.icon);
    const src = glyphSrc(ambientGlyph(d.icon, d.tone));
    const opts = { iconOnly: low(), icon: /^[a-z]+$/.test(d.icon ?? '') ? d.icon : '' };
    if (d.subjectKind === 'company' || !d.subjectId) {
      if (ambientT < companyUntil || incidentQuiet()) return false;
      const L = office.current?.L;
      companyAt.z = L ? -L.D / 6 : 0;
      // Company news has no person to say whose it is, so its banner keeps its words on Low too.
      labels.note(text, src, d.tone, companyAt, seconds, { ...opts, iconOnly: false, float: true });
      companyUntil = ambientT + seconds + COMPANY_GAP_S;
      companyNews = d;
      return true;
    }
    for (const id of ambientCarriers(d, lastState)) {
      const r = recs.get(id);
      if (!present(r) || hushed(r) || labels.lineUp(r.char.root)) continue;
      // A workshop starting: soon out of the way of the mark that stays over them.
      const shop = d.topic === 'timeoff' && training.atDesk(r.staff), hold = shop ? Math.min(seconds, WORKSHOP_NOTE_S) : seconds;
      speech.admit(r.id, hold, 0, { moment: true });
      labels.note(text, shop ? glyphSrc('training') : src, d.tone, r.char.root, hold, opts);
      return true;
    }
    return false;
  }
  function replyAll() {
    const seated = [...recs.values()].filter((r) => present(r) && r.char.seated)
      .map((r) => [between(0, 1, 'fx'), r]).sort((a, b) => a[0] - b[0]).map(([, r]) => r);
    if (!seated.length) return false;
    // Everyone at a desk gets it: eyes roll for as long as the envelopes keep landing.
    for (const r of seated) react(r, 'replyall');
    seated.slice(0, REPLY_ALL.count).forEach((r, i) => {
      const at = ambientT + i * REPLY_ALL.gapS;
      waiting.push({ envelope: r, at }, at);
    });
    return true;
  }
  function showWaiting(item) {
    if (!item.envelope) return showAmbient(item);
    const r = item.envelope;
    if (ambientT < item.at) return false;
    if (present(r) && !hushed(r) && !labels.lineUp(r.char.root)) labels.note('', glyphSrc('mail'), 'info', r.char.root, REPLY_ALL.holdS, { iconOnly: true, icon: 'mail' });
    return true;
  }
  function ambient(d) {
    if (!d || !lastState) return false;
    if (d.topic === 'replyall') return replyAll();
    // People back from a big training are told of by the one scene about all of them (training.js).
    const from = d.topic === 'back' ? recs.get(d.subjectId)?.staff.bigTrainedWeek : null;
    if (from != null && from === lastState.week) return true;
    if (showAmbient(d)) return true;
    const company = d.subjectKind === 'company' || !d.subjectId;
    if (!company && !ambientCarriers(d, lastState).some((id) => present(recs.get(id)))) return false;
    waiting.push(d, ambientT);
    return true;
  }
  const onAmbient = ambientListener(ambient);
  if (typeof addEventListener === 'function') addEventListener('hitl:ambient', onAmbient);

  // 'hitl:faceChange' { staffId, name } whenever the expression someone shows changes (a reaction
  // starts or ends, a mood changes), so portraits can follow; blinks, gaze and talk don't count.
  function announceFaces() {
    if (typeof dispatchEvent !== 'function') return;
    for (const r of recs.values()) {
      const name = r.char.expression;
      if (name === r.faceShownName) continue;
      const first = r.faceShownName === undefined;
      r.faceShownName = name;
      if (!first) dispatchEvent(new CustomEvent('hitl:faceChange', { detail: { staffId: r.id, name } }));
    }
  }
  function updateVoices(dt) {
    voiceT += dt;
    ambientT += dt;
    if (waiting.size && lastState) waiting.drain(ambientT, showWaiting, heldNews);
    for (const r of voices) {
      const v = r.voice;
      if (!v || !recs.has(r.id) || r.hidden) { r.char.setTalk(0); r.voice = null; voices.delete(r); continue; }
      const i = Math.floor((voiceT - v.at) * v.rate);
      if (i < 0) continue;
      if (i >= v.env.length) { r.char.setTalk(0); r.voice = null; voices.delete(r); continue; }
      if (!v.started) { v.started = true; if (v.face) r.char.express(v.face, { hold: v.seconds + VOICE_FACE_TAIL }); }
      r.char.setTalk(v.env[i] * VOICE_TALK);
      r.talkUntil = voiceT + VOICE_CLOSE_S;
    }
  }
  // Paused, nobody's update runs, but the bark still sounds: speakers' faces (and the mouth closing
  // after) keep blending. Someone a staged moment updates is left to that.
  function talkWhilePaused(dt, staging) {
    for (const r of recs.values()) {
      if (!(r.talkUntil > voiceT) || r.hidden) continue;
      if (staging && (r.temp?.moment || r.temp?.party)) continue;
      r.char.faceOnly(dt);
    }
  }

  // Facial expressions (face.js) for game events, on top of whatever pose or moment is playing.
  function faceEvent(e) {
    const shown = (r) => r && !r.hidden;
    if (e.type === 'deal' && e.first) {
      const r = recs.get(e.sellerId);
      if (shown(r)) r.char.express('delighted', { hold: FACE_HOLD.deal });
    } else if (e.type === 'deal' && e.notable) {
      // A notable deal: the seller looks pleased with themselves, at most once a game week.
      const r = recs.get(e.sellerId);
      if (shown(r) && r.smugWeek !== e.week) { r.smugWeek = e.week; r.char.express('smug', { hold: FACE_HOLD.notable }); }
    } else if (e.type === 'launch' || e.type === 'award') {
      for (const r of recs.values()) if (shown(r)) r.char.express('delighted', { hold: FACE_HOLD[e.type] });
    } else if (e.type === 'resign' && e.fired) {
      // Whoever is near the person fired, and not busy, turns to follow them (seated people only
      // swivel), shocked.
      const gone = recs.get(e.staffId);
      if (!shown(gone)) return;
      const { near, toward, camYaw } = bystanders(gone);
      for (const r of near) {
        const seat = r.char.seated ? r.goal : null;
        r.temp = {
          // Seated, they lean back startled and swivel (hands left on the keys would swing into the desk).
          anim: seat ? 'recoil' : 'idle', t: FACE_HOLD.fired, keepPos: true, moment: 'fired',
          stage: { beat: 'react', role: 'bystander', target: gone.char.root },
          tick: (rr, dt) => { rr.yaw = angleLerp(rr.yaw, toward(rr), 1 - Math.exp(-dt * 8)); return false; },
        };
        r.char.express('shocked', { hold: FACE_HOLD.fired });
        r.char.lookAt(gone.char.head, { hold: FACE_HOLD.fired });
        // Turned away from the camera, the face can't carry it: a "!" over the head does.
        if (Math.cos(toward(r) - camYaw) < FACE_AWAY_COS) emote(r, 'exclamation', FACE_HOLD.fired);
      }
    }
  }

  // People near someone leaving, settled at their spot and free, whose turn (seated, a swivel)
  // brings the leaver into view: at most FACE_NEAR_MAX, the most camera-facing first. toward(r) is
  // the heading each turns to.
  function bystanders(gone) {
    const camYaw = Math.PI / 4 + (rig?.yawStep ?? 0) * Math.PI / 2;
    const toward = (r) => {
      const yaw = Math.atan2(gone.pos.x - r.pos.x, gone.pos.z - r.pos.z);
      if (!r.char.seated) return yaw;
      const d = Math.atan2(Math.sin(yaw - r.goal.yaw), Math.cos(yaw - r.goal.yaw));
      return r.goal.yaw + Math.max(-SWIVEL, Math.min(SWIVEL, d));
    };
    const sees = (r) => { const yaw = Math.atan2(gone.pos.x - r.pos.x, gone.pos.z - r.pos.z), t = toward(r); return Math.cos(yaw - t) >= Math.cos(FACE_SEE); };
    const near = [...recs.values()].filter((r) => r !== gone && !r.hidden && !r.temp && !r.path.length && r.goal && Math.hypot(r.pos.x - r.goal.x, r.pos.z - r.goal.z) < 0.25 && r.staff.mood !== 'away' && r.pos.distanceTo(gone.pos) < FACE_NEAR_M && sees(r))
      .sort((a, b) => Math.cos(toward(b) - camYaw) - Math.cos(toward(a) - camYaw)).slice(0, FACE_NEAR_MAX);
    return { near, toward, camYaw };
  }

  // The reaction faces of face-triggers.js. Whole-office reactions skip people away or working
  // remotely.
  function faceReactions(e, state, events) {
    for (const { who, key } of faceTriggers(e, state, events)) {
      // The office is relieved when the scene gets to its all-clear.
      if (key === 'resolved' && incidents.phase) continue;
      if (who === 'office') {
        const look = key === 'eraAgents' ? incidentRack() : null;
        for (const r of recs.values()) if (present(r)) react(r, key, { look });
      } else if (who.bystandersOf != null) {
        const gone = recs.get(who.bystandersOf);
        if (!gone || gone.hidden) continue;
        farewell(gone, key);
      } else {
        for (const id of who.ids) {
          const r = recs.get(id);
          // A level-up shows at most once a game week per person.
          if (key === 'levelUp') { if (!r || r.proudWeek === state?.week) continue; r.proudWeek = state?.week; }
          react(r, key);
        }
      }
      if (key === 'reveal') founderFacepalm();
    }
  }

  // Someone leaves of their own accord (or is found out): the nearest colleagues turn to watch them
  // go (seated, a swivel), wearing the reason's face and its follow-up, eyes on them.
  function farewell(gone, key) {
    const { near, toward, camYaw } = bystanders(gone);
    const f = REACT[key], t = f.hold + (f.then ? REACT[f.then].hold : 0);
    for (const r of near) {
      if (!react(r, key, { look: gone.char.head })) continue;
      if (f.awayEmote && Math.cos(toward(r) - camYaw) < FACE_AWAY_COS) emote(r, f.awayEmote, t);
      r.temp = {
        anim: r.char.seated ? 'sit' : 'idle', t, keepPos: true, moment: 'farewell',
        stage: { beat: 'watch', role: 'bystander', target: gone.char.root },
        tick: (rr, dt) => { rr.yaw = angleLerp(rr.yaw, toward(rr), 1 - Math.exp(-dt * 8)); return false; },
      };
    }
  }

  // A gamed hire's real skills show: a founder free to react drops their face into their hand.
  function founderFacepalm() {
    const f = [...recs.values()].find((r) => r.staff.founder && present(r) && !r.temp?.moment && !LYING.has(r.char.anim));
    if (!f) return;
    const yaw = rig?.yaw ?? Math.PI / 4;
    // The hand on the cheek nearer the camera.
    f.char.gesture('facepalm', REACT.reveal.hold, Math.sin(f.yaw - yaw) >= 0 ? 1 : -1);
  }

  // Conversations: a say that answers or addresses someone in the office is staged between the
  // two of them. They turn to each other (a speaker far away walks over), the listener shows a
  // typing "..." until their reply, and at 4x only the last line of an exchange is shown.
  const sayIds = new Map();     // say id -> { root, staffId }
  const fastQ = new Map();      // root id -> { e, t } lines held at 4x
  // While a spotlight moment plays, speech in and round it is about the moment: a line not marked
  // as the moment's own (say.moment) from anyone in a moment or party, near where the spotlight
  // plays or on screen, is dropped, and one addressed to them too. Off screen every other line
  // still shows.
  let farLines = 0, quietKey = null;
  const quietNdc = new THREE.Vector3();
  // In the camera's frame (the moment camera is on the moment, so anyone seen is round it).
  function onScreen(x) {
    const cam = rig?.camera;
    if (!cam) return false;
    quietNdc.set(x.pos.x, 1, x.pos.z).project(cam);
    return Math.abs(quietNdc.x) < 1 && Math.abs(quietNdc.y) < 1;
  }
  function quieted(e, r) {
    const active = spotlights.current();
    if (e.moment) return !!active && e.moment !== active.kind;
    // Nobody talks across a training card, or chats their way through a workshop. One that starts while
    // they stand in a standup lets them say their line there: the standup waits for it.
    if (training.hushes(r) || (training.atDesk(r.staff) && !e.standup)) return true;
    if (hushed(r) || hushed(e.toId && recs.get(e.toId))) return true;
    if (!active) return false;
    const at = spotlights.where();
    const near = (x) => x && (x.temp?.moment || x.temp?.party || (at && Math.hypot(x.pos.x - at.x, x.pos.z - at.z) < QUIET_R) || onScreen(x));
    if (near(r) || near(e.toId && recs.get(e.toId))) return true;
    return (farLines++ % 2) === 1;
  }

  function updateMomentSpeech(dt) {
    const active = spotlights.current();
    momentSpeech.step(dt, q => {
      const e = q.event, r = recs.get(e.staffId);
      if (!r || r.hidden) return 'drop';
      const pending = lastState?.pendingDecision?.eventId === e.moment
        || lastState?.chatPrompts?.some(p => p.kind === e.moment && !p.resolved);
      if (q.open && !pending) return 'drop';
      if (q.spot && q.spot !== active?.key) return 'drop';
      // Routine celebration lines wait their turn outside an ordered meeting; a spotlight keeps priority.
      if (standup && !active && !q.open && nearStandup(r)) return 'wait';
      if (active && active.kind !== e.moment) return 'wait';
      if (active) q.spot = active.key;
      if (q.age < B.momentSpeechStartDelay) return 'wait';
      if (e.moment === 'waffle_party' && !incentives.party) return 'wait';
      if (e.moment === 'music_night' && !incentives.dance) return 'wait';
      if (e.moment === 'printer_jam' && q.choice === 0 && !low()) {
        // The relief belongs after the final blow, never over the carry or wind-up.
        if (!moments.printerState?.smashed) return 'wait';
      }
      if (e.moment === 'open_plan_office' && q.choice === 0 && !low()
        && moments.hammer?.phase !== 'swing') return 'wait';
      if (q.open && r.path.length && r.temp?.moment) return 'wait';
      if (labels.speechCount?.() > 0) return 'wait';
      return 'play';
    }, e => {
      // Speaking does not turn or move someone out of the pose the moment owns.
      speak(e.text, recs.get(e.staffId), e);
      return holdSeconds(e.text, speed);
    });
  }

  function sayLine(e) {
    const r = recs.get(e.staffId);
    if (!r || r.hidden || !e.text) return;
    if (quieted(e, r)) return;
    const parent = e.replyTo ? sayIds.get(e.replyTo) : null;
    const root = parent?.root ?? e.id;
    sayIds.set(e.id, { root, staffId: e.staffId });
    if (sayIds.size > 300) sayIds.delete(sayIds.keys().next().value);
    const exchange = !!(e.toId || e.replyTo);
    if (!e.moment && speed >= 4 && exchange) { fastQ.set(root, { e, t: FAST_HOLD }); return; }
    showLine(e, parent, true);
  }

  function showLine(e, parent = e.replyTo ? sayIds.get(e.replyTo) : null, checked = false) {
    const r = recs.get(e.staffId);
    if (!r || r.hidden) return;
    if (!checked && quieted(e, r)) return;
    const otherId = e.toId ?? parent?.staffId ?? null;
    const other = otherId && otherId !== e.staffId ? recs.get(otherId) : null;
    const staged = other && !other.hidden && other.mode === 'placed';
    if (r.char.emote === 'typing') { r.char.setEmote(null); r.emoteT = 0; }
    if (staged) faceToward(other, r);
    // Only the opening line may walk over, and only a short way; its bubble then shows on arrival.
    if (staged && !e.replyTo && !other.temp?.talk && approach(r, other, e.text, e.moment)) return;
    speak(e.text, r, e, true);
    if (!staged) return;
    faceToward(r, other);
    if (speed < 4 && !other.char.emote && !labels.speaking?.(other.char.root)) emote(other, 'typing', 1.5);
  }

  // A Yak post lands in the office. Backfired: someone drops their face into their hand (a gesture
  // over whatever they're doing), the two nearest turn to look, and a couple more sweat. Landed: a
  // couple of people light up. Nobody in a staged moment reacts.
  function postReaction(outcome) {
    const here = [...recs.values()].filter((r) => !r.hidden && r.mode === 'placed' && !r.temp?.moment && (outcome === 'backfired' || !r.path.length));
    if (!here.length) return;
    if (outcome === 'landed') {
      for (let i = 0; i < 2 && here.length; i++) emote(here.splice(Math.floor(draw('post') * here.length), 1)[0], 'sparkle', 2);
      return;
    }
    if (outcome !== 'backfired') return;
    // Prefer a clear standing actor: a seated actor's monitor can hide the temple hand.
    const yaw = rig?.yaw ?? Math.PI / 4, cx = Math.sin(yaw), cz = Math.cos(yaw);
    const hides = (x, r) => { const dx = x.pos.x - r.pos.x, dz = x.pos.z - r.pos.z, along = dx * cx + dz * cz; return along > PALM_PICK.nearM && along < PALM_PICK.farM && Math.abs(dx * cz - dz * cx) < PALM_PICK.acrossM; };
    const pillar = (r) => (office.current?.columns ?? []).some((c) => { const dx = c.x - r.pos.x, dz = c.z - r.pos.z, along = dx * cx + dz * cz; return along > 0 && along < 3 && Math.abs(dx * cz - dz * cx) < 0.55; });
    const clear = (r) => !pillar(r) && !here.some((x) => x !== r && hides(x, r));
    // Clear actors win first, then standing actors, then the most camera-facing heading.
    const facing = (r) => Math.cos(r.yaw - yaw) + (clear(r) ? PALM_PICK.clear : 0) + (!r.char.seated ? PALM_PICK.standing : 0) + (!r.temp ? PALM_PICK.idle : 0);
    here.sort((a, b) => facing(b) - facing(a));
    // Not someone lying down: they nap face up, and the turn to the camera would spin them on the couch.
    // Nor someone whose hands are on something, which would play on without them.
    const pi = here.findIndex((r) => !LYING.has(r.char.anim) && !handsOn(r));
    if (pi < 0) return;
    const [palm] = here.splice(pi, 1);
    // No emote over the facepalmer: the head bows, and a bubble would sit over the face.
    // Bring the temple hand toward the camera instead of behind the far cheek.
    // Seated, they swing round in the chair further than for a glance, so a desk facing a wall still shows the palm.
    let turnTo = yaw + PALM_PICK.turn;
    const seat = palm.char.seated && palm.goal?.seated ? palm.goal : null;
    if (seat) {
      // Of the headings the chair reaches, the one nearest the camera.
      const steps = [-1, -0.5, 0, 0.5, 1].map((k) => seat.yaw + k * PALM_SWIVEL);
      turnTo = steps.reduce((a, b) => (Math.cos(b - yaw) > Math.cos(a - yaw) ? b : a));
    }
    palm.face = { yaw: turnTo, t: POST_REACT_S, post: true };
    palm.char.setEmote(null);
    palm.emoteT = 0;
    // Whichever hand's cheek the turn leaves facing the camera.
    palm.char.gesture('facepalm', POST_REACT_S, Math.sin(turnTo - yaw) >= 0 ? 1 : -1);
    const near = here.sort((a, b) => a.pos.distanceToSquared(palm.pos) - b.pos.distanceToSquared(palm.pos));
    // The nearest two turn to look. Nobody standing in front of the facepalmer on screen gets a
    // bubble, since it would sit over their face.
    near.slice(0, 2).forEach((r, i) => { faceToward(r, palm); if (!hides(r, palm)) emote(r, i ? 'sweat' : 'exclamation', POST_REACT_S); });
    const rest = near.slice(2).filter((r) => !hides(r, palm));
    for (let i = 0; i < 2 && rest.length; i++) emote(rest.splice(Math.floor(draw('post') * rest.length), 1)[0], 'sweat', POST_REACT_S);
  }

  // Turn toward someone for a few seconds; seated people only swivel so they stay in the chair.
  // Someone with their hands on something looks over with their eyes alone.
  function faceToward(a, b) {
    if (handsOn(a)) { a.char.lookAt(new THREE.Vector3(b.pos.x, EYES_Y, b.pos.z), { hold: 3.6 }); return; }
    const yaw = lookYaw(a, b, SWIVEL);
    if (yaw !== null) a.face = { yaw, t: 3.6 };
  }

  // The nearest person who is free and has (x, z) in view looks over at it, about at desk height, and goes on.
  function glanceAt(x, z, { near = 2.6, hold = 2.2 } = {}) {
    let who = null, wd = near;
    for (const r of recs.values()) {
      if (r.hidden || r.temp || r.face || r.path.length || r.mode !== 'placed' || r.staff.mood === 'burnout' || r.char.leaning || r.char.roused) continue;
      const dx = x - r.pos.x, dz = z - r.pos.z, d = Math.hypot(dx, dz);
      if (d < wd && Math.cos(Math.atan2(dx, dz) - r.yaw) > GLANCE_COS) { who = r; wd = d; }
    }
    who?.char.lookAt(new THREE.Vector3(x, EYES_Y, z), { hold });
    return who?.id ?? null;
  }

  function approach(r, other, text, moment = null) {
    // From a chair they turn and say it: getting up, round the desk and back for one line looks busy.
    if (r.char.seated || r.temp || r.path.length || r.mode !== 'placed' || r.staff.mood === 'burnout') return false;
    const dx = r.pos.x - other.pos.x, dz = r.pos.z - other.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < NEAR_M || d - TALK_M > WALK * WALK_MAX_S) return false;
    // A place a step from the colleague, nearest the walker's side, where the head turned to talk
    // keeps clear of furniture; with none, the line is said from where they are.
    const nav = office.nav(), c = other.pos;
    const at = pickSpot(c, {
      ring: { radii: [TALK_M], count: 16, start: Math.atan2(dz, dx) },
      needs: ['clear', 'roomy'],
      checks: { clear: (q) => !nav.isBlocked(q.x, q.z, BODY_R), roomy: (q) => nav.room(q.x, q.z) >= HEAD_LEAN_M },
      score: (q) => Math.hypot(q.x - r.pos.x, q.z - r.pos.z),
      debug: debugSpots, moment: 'talk', search: 'approach',
    });
    if (!at) return false;
    const spot = { x: at.x, z: at.z, yaw: Math.atan2(c.x - at.x, c.z - at.z), anim: 'idle' };
    // The way round what stands between them can be much longer than the gap.
    walkTo(r, spot);
    if (pathLength(r.pos, r.path) > WALK * WALK_MAX_S) { r.path = []; return false; }
    r.temp = { anim: 'idle', t: 5, goal: spot, back: true, talk: true, sayText: text, sayMoment: moment };
    return true;
  }

  function updateFast(dt) {
    for (const [root, q] of fastQ) {
      q.t -= dt;
      if (q.t <= 0) { fastQ.delete(root); showLine(q.e); }
    }
  }

  // Someone already taken up: at a standup, or playing a part in a moment (moments.js), which ends
  // if they are called away.
  const taken = (r) => !!(r.temp?.standup || r.temp?.moment);

  // Whether someone can stop right where they are to celebrate: seated, or standing clear of
  // furniture and of everyone else. Otherwise they carry on to where they were going.
  function roomToCelebrate(r) {
    if (r.char.seated) return true;
    if (office.nav().isBlocked(r.pos.x, r.pos.z, CELEBRATE_ROOM)) return false;
    for (const o of recs.values()) if (o !== r && !o.hidden && o.pos.distanceTo(r.pos) < CELEBRATE_APART) return false;
    return true;
  }

  // Their own good news always shows as a sparkle; the pose needs clear floor around them.
  function celebrate(r, seconds, sparkle) {
    if (sparkle) emote(r, 'sparkle', seconds);
    if (r.temp?.moment) { traceLine(r.id, 'refuse', { by: 'celebrate', why: `in moment ${r.temp.moment}` }); return; }
    if (!roomToCelebrate(r)) { traceLine(r.id, 'refuse', { by: 'celebrate', why: 'no room' }); return; }
    r.temp = { anim: 'celebrate', t: seconds, keepPos: true };
  }

  // A notable deal: the seller, seated at their desk, rings a bell held up on the camera side,
  // turned toward the camera as far as the chair allows, and the nearest seated coworkers turn to
  // clap. Low plays the seller alone. Nobody stands or walks, and the clock never holds for it.
  // Who can raise the deal at their desk right now.
  const dealReady = (r) => !!r && !r.hidden && !r.temp && !r.path.length && r.char.seated && !!r.goal && r.staff.mood !== 'away';
  // A boxed sale has no seller: the product's owner raises the box, else someone working on the
  // product, else someone in sales, whoever of them is at their desk.
  function boxSeller(e) {
    const owner = lastState?.products?.find((p) => p.id === e.productId)?.ownerId;
    const staff = lastState?.staff ?? [];
    const projects = lastState?.projects ?? [];
    const onProduct = (s) => s.assignment?.type === 'project' && e.productId != null && projects.find((j) => j.id === s.assignment.targetId)?.productId === e.productId;
    const on = (type) => staff.filter((s) => s.assignment?.type === type).map((s) => s.id);
    // Owner, then the crew of a project on this product, then sales, then upkeep, then anyone free.
    const tiers = [
      owner != null ? [owner] : [],
      staff.filter(onProduct).map((s) => s.id),
      on('sales'),
      on('maintenance'),
      staff.map((s) => s.id),
    ];
    for (const ids of tiers) {
      const r = ids.map((id) => recs.get(id)).find(dealReady);
      if (r) return r;
    }
    return null;
  }
  // A product's box colour, the same every week.
  function boxTint(productId) {
    let h = 0;
    for (const ch of String(productId ?? '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    return RETAIL_BOX_TINTS[h % RETAIL_BOX_TINTS.length];
  }
  function dealBell(e) {
    if (!e.notable) return;
    const seller = e.boxed ? boxSeller(e) : e.sellerId && recs.get(e.sellerId);
    if (!dealReady(seller)) return;
    if (spotlights.current() || standup || incentives.on) return;
    const turn = (r, yaw) => {
      const d = Math.atan2(Math.sin(yaw - r.goal.yaw), Math.cos(yaw - r.goal.yaw));
      return r.goal.yaw + Math.max(-DEAL.turnLimit, Math.min(DEAL.turnLimit, d));
    };
    // The turn stops a three-quarter short of the camera so one shoulder comes forward, and that
    // arm pumps; square to the camera, either fist would sit level with the head and hide behind it.
    const camYaw = Math.PI / 4 + (rig?.yawStep ?? 0) * Math.PI / 2;
    const toCam = Math.atan2(Math.sin(camYaw - seller.goal.yaw), Math.cos(camYaw - seller.goal.yaw));
    const turnTo = turn(seller, camYaw - Math.sign(toCam || 1) * DEAL.threeQuarter);
    emote(seller, 'sparkle', DEAL.seconds);
    seller.temp = {
      anim: 'typing', t: DEAL.seconds, keepPos: true, moment: 'deal', stage: { beat: 'ring', role: 'seller', get held() { return seller.char.dealBell(); } },
      tick: (r, dt) => { r.yaw = angleLerp(r.yaw, turnTo, 1 - Math.exp(-dt * 8)); return false; },
    };
    seller.char.setDealProp(e.boxed ? 'box' : 'bell', boxTint(e.productId));
    // faceEvent finds a seller by sellerId; the box holder is picked here, so their face is set here.
    if (e.boxed && e.first) seller.char.express('delighted', { hold: FACE_HOLD.deal });
    else if (e.boxed && seller.smugWeek !== e.week) { seller.smugWeek = e.week; seller.char.express('smug', { hold: FACE_HOLD.notable }); }
    seller.char.gesture('deal', DEAL.seconds, Math.sin(turnTo - camYaw) >= 0 ? 1 : -1);
    // 'hitl:dealBell' { staffId, seconds, boxed } when the deal is raised on screen, so its sound plays
    // only with the picture (a skipped beat stays silent); boxed: a retail box, not the bell.
    if (typeof dispatchEvent === 'function') dispatchEvent(new CustomEvent('hitl:dealBell', { detail: { staffId: seller.id, seconds: DEAL.seconds, boxed: !!e.boxed } }));
    if (low()) return;
    const crowd = [...recs.values()]
      .filter((r) => r !== seller && !r.hidden && !r.temp && !r.path.length && r.char.seated && r.goal && r.staff.mood !== 'away' && r.pos.distanceTo(seller.pos) < DEAL.nearby)
      .sort((a, b) => a.pos.distanceTo(seller.pos) - b.pos.distanceTo(seller.pos))
      .slice(0, DEAL.coworkerMax);
    for (const r of crowd) {
      r.temp = {
        anim: 'growthclapsit', t: DEAL.clapSeconds, delay: DEAL.clapDelay, keepPos: true, moment: 'deal',
        stage: { beat: 'cheer', role: 'coworker', target: seller.char.root },
        tick: (rr, dt) => { rr.yaw = angleLerp(rr.yaw, turn(rr, Math.atan2(seller.pos.x - rr.pos.x, seller.pos.z - rr.pos.z)), 1 - Math.exp(-dt * 8)); return false; },
      };
    }
  }

  const officeGrowth = createOfficeGrowth({ recs, labels, parent: group, low,
    blocked: () => !!(spotlights.current() || standup || incentives.on || lastState?.pendingDecision || lastState?.chatPrompts?.some(c => !c.resolved && c.stage)),
    ready: (r, medium) => !growth.has(r.id) && !r.hidden && !r.goal?.hidden && r.char.root.visible && r.mode === 'placed' && !r.temp && !r.path.length && r.staff.mood !== 'away' && r.staff.mood !== 'burnout' && onScreen(r) && (!medium || roomToCelebrate(r)),
    faceToward: (r, star, seconds) => {
      let yaw = star ? Math.atan2(star.pos.x - r.pos.x, star.pos.z - r.pos.z) : (rig?.yaw ?? Math.PI / 4);
      if (r.char.seated && r.goal) {
        let d = Math.atan2(Math.sin(yaw - r.goal.yaw), Math.cos(yaw - r.goal.yaw));
        yaw = r.goal.yaw + Math.max(-GROWTH.turnLimit, Math.min(GROWTH.turnLimit, d));
      }
      r.face = { yaw, t: seconds };
    },
  });
  const interview = createAiInterview({ labels, parent: group, low, camYaw: () => rig?.yaw ?? Math.PI / 4 });
  // A free meeting chair for the ai_interview moment, or null when there is none or another moment,
  // a standup or a decision has the office (the beat is then dropped and the hire walks in as usual).
  function interviewSeat() {
    if (spotlights.current() || standup || incentives.on || lastState?.pendingDecision || interview.active) return null;
    // Free chairs, three-quarter away from the camera first: the laptop ahead of the sitter then
    // shows its screen to the camera, and the sitter turns to it in profile.
    const cam = rig?.yaw ?? Math.PI / 4;
    const off = (st) => Math.abs(Math.abs(Math.atan2(Math.sin(st.yaw - cam), Math.cos(st.yaw - cam))) - AI_INTERVIEW.seatOff);
    const seats = [...(office.current?.zones?.meeting?.seats ?? [])].sort((a, b) => off(a) - off(b));
    return seats.find((st) => ![...recs.values()].some((o) => !o.hidden && Math.hypot(o.pos.x - st.x, o.pos.z - st.z) < 0.6)) ?? null;
  }
  const growth = createGrowthMoments();
  let growthGlow = null;
  let growthCast = [];
  // Seconds until someone with no open floor in view near them looks again.
  const GROWTH_RETRY_S = 1;
  function startGrowth() {
    if (spotlights.current() || standup || incentives.on) return;
    let spot;
    const beat = growth.take((id) => {
      const r = recs.get(id);
      if (!r || r.hidden || r.goal?.hidden || r.temp || r.path.length || (r.growthRetry ?? 0) > playTime) return false;
      spot = moments.growthSpot(r);
      if (!spot) r.growthRetry = playTime + GROWTH_RETRY_S;
      return !!spot;
    });
    if (!beat) return;
    if (!growthGlow) {
      growthGlow = new THREE.Mesh(new THREE.CircleGeometry(0.7, 32), new THREE.MeshBasicMaterial({ color: P.gold, transparent: true, opacity: 0.22, depthWrite: false }));
      growthGlow.rotation.x = -Math.PI / 2;
      group.add(growthGlow);
    }
    const star = recs.get(beat.staffId), seconds = MOMENT_KINDS[beat.kind].seconds;
    const crowd = [...recs.values()].filter((r) => r !== star && !r.hidden && !taken(r) && !r.path.length && roomToCelebrate(r) && r.pos.distanceTo(star.pos) < 3).slice(0, 2);
    growthCast = [star, ...crowd];
    star.face = null;
    walkTo(star, spot);
    for (const r of growthCast) {
      const seated = r.char.seated;
      r.temp = {
        anim: 'celebrate', t: seconds, keepPos: true, back: r === star, moment: 'growth',
        stage: { beat: 'cheer', role: r === star ? 'honoree' : 'coworker', target: star.char.root },
        tick: (rr, dt) => {
          if (rr !== star && seated) return false;
          const yaw = rr === star ? rig?.yaw ?? Math.PI / 4 : Math.atan2(star.pos.x - rr.pos.x, star.pos.z - rr.pos.z);
          if (rr === star) growthGlow.visible = !low();
          rr.yaw = angleLerp(rr.yaw, yaw, 1 - Math.exp(-dt * 8));
          return false;
        },
      };
      emote(r, r === star ? 'sparkle' : 'heart', seconds);
    }
    growthGlow.position.set(spot.x, 0.025, spot.z);
    growthGlow.visible = false;
    if (!low()) fx.confetti(star.pos.x, 1.2, star.pos.z, { spread: 0.5, power: 0.5 });
    const cast = [...growthCast];
    spotlights.begin(beat.kind, () => {
      for (const r of cast) if (r.temp?.moment === 'growth') { r.temp = null; if (r === star && r.goal) walkTo(r, r.goal); }
      growthGlow.visible = false;
    }, seconds + 8, () => star.pos, () => cast.some((r) => r.temp?.moment === 'growth'));
  }

  let lastParty = -1e9;
  const partyAt = new THREE.Object3D();
  let partyBanner = false, partyCast = [];
  function showBanner(cause) {
    if (!partyCast.length) return;
    partyAt.position.set(partyCast.reduce((v, r) => v + r.pos.x, 0) / partyCast.length, 0, partyCast.reduce((v, r) => v + r.pos.z, 0) / partyCast.length);
    partyBanner = true;
    // A launch puts up a sign of its own over them, with the score.
    if (launchSigns.party(cause, { x: partyAt.position.x, z: partyAt.position.z })) return;
    if (!partyAt.parent) group.add(partyAt);
    labels.banner?.(cause, partyAt);
  }
  // Where somebody in a desk chair gets up to, a step behind it, or null where they have no room for that.
  function besideChair(r) {
    const nav = office.nav(), back = seatApproach(r.goal);
    const at = nav.isBlocked(back.x, back.z, BODY_R) ? standClear(nav, back) : back;
    // The jump and raised arms swing the head out past a cell-wide grid test: a neighbour's chair
    // back closer than HEAD_LEAN_M keeps them cheering in their seat.
    return at && (at === back || !brushesOther(r.goal, r.pos, at)) && Math.hypot(at.x - r.goal.x, at.z - r.goal.z) < PARTY_STAND_M && nav.room(at.x, at.z) >= HEAD_LEAN_M ? { x: at.x, z: at.z } : null;
  }

  // Gets everybody in `crowd` cheering where they are, each as how(r, k) says: { t, delay, yaw(at), moment,
  // stage, tick, to }, yaw(at) being where they look from a spot they step out to; to: a place they run to
  // first.
  function cheerThere(crowd, how) {
    // Floor already spoken for, as { a, b } steps taken together: whoever isn't getting up from a desk
    // stays put, a passer-by who stops to cheer included; only someone walking on past is still on
    // their way. Each step out is added as it is chosen. Chairs back to back step out across each
    // other, so both ends and the way between have to be clear.
    const stopping = new Set(crowd);
    const held = [...recs.values()].filter((r) => !r.hidden && !(stopping.has(r) && r.char.seated && r.goal?.seated)).map((r) => ({ a: { ...r.pos }, b: { ...((stopping.has(r) ? null : r.path[r.path.length - 1]) ?? r.pos) } }));
    const stepClear = (a, b) => held.every((h) => [0, 0.25, 0.5, 0.75, 1].every((k) => Math.hypot(
      a.x + (b.x - a.x) * k - h.a.x - (h.b.x - h.a.x) * k, a.z + (b.z - a.z) * k - h.a.z - (h.b.z - h.a.z) * k) >= CELEBRATE_APART));
    crowd.forEach((r, k) => {
      const { yaw, delay, stage, to, ...part } = how(r, k);
      const own = { anim: 'celebrate', ...part, stage: { beat: 'cheer', role: r.char.seated ? 'seated' : 'standing', ...stage } };
      if (to) {
        const spot = { x: to.x, z: to.z, yaw: yaw(to), anim: 'idle' };
        r.temp = { ...own, goal: spot, back: true };
        held.push({ a: { ...r.pos }, b: spot });
        walkTo(r, spot, true);
        return;
      }
      if (r.char.seated && r.goal?.seated) {
        // From a desk chair the cheer is hidden behind its back: up out of the chair, a step behind
        // it, then back to the seat. Anyone in the way keeps them in it.
        const at = besideChair(r);
        if (at && stepClear(r.pos, at)) {
          const spot = { x: at.x, z: at.z, yaw: yaw(at), anim: 'idle' };
          r.temp = { ...own, goal: spot, back: true };
          held.push({ a: { ...r.pos }, b: spot });
          walkTo(r, spot);
          // Straight there: a grid route starts from the free cell beside the chair, where a whole row
          // getting up at once would meet.
          r.path = [{ x: at.x, z: at.z }];
          return;
        }
      }
      // A passer-by stops right there, where there is room, then makes for wherever they belong by then:
      // the place they were walking to may be someone else's.
      r.temp = { ...own, keepPos: true, back: r.path.length > 0, delay };
      r.path = [];
    });
  }

  // cause: what the company is celebrating (celebrate.cause: "Product 5 launched", "Product of the
  // Year: Product 5"), shown as a banner over the crowd. No cause, no banner. rain: confetti all over.
  function companyParty(cause = null, { rain = true } = {}) {
    const cur = office.current;
    if (!cur) return;
    // Only a company-wide celebrate throws a party (a launch or award on its own doesn't); two in
    // quick succession make one.
    // Measured on the renderer's own clock, so a slow or busy browser counts the same gap.
    const now = playTime;
    // A second one's cause still gets its banner.
    if (now - lastParty < PARTY_MERGE_S) { if (cause && !partyBanner) showBanner(cause); return; }
    lastParty = now;
    partyBanner = false;
    const L = cur.L;
    for (let i = 0; rain && i < 3; i++) fx.confetti(jitter(-L.W / 4, L.W / 4), 1.0, jitter(-L.D / 4, L.D / 4), { spread: 1.4 });
    const camYaw = rig?.yaw ?? Math.PI / 4;
    const cast = [...recs.values()].filter((r) => !r.hidden && r.mode === 'placed' && !taken(r) && roomToCelebrate(r));
    cheerThere(cast, (r, k) => ({ t: PARTY_CHEER_S + (k % 5) * 0.12, delay: ((k + 1) % 7) * 0.08, yaw: () => camYaw, moment: 'company_party' }));
    partyCast = cast;
    if (cause) showBanner(cause);
    if (cast.length) spotlights.begin('company_party', () => {
      for (const r of cast) if (r.temp?.moment === 'company_party') r.temp = null;
    }, 3, () => ({ x: cast.reduce((v, r) => v + r.pos.x, 0) / cast.length, z: cast.reduce((v, r) => v + r.pos.z, 0) / cast.length }), () => cast.some((r) => r.temp?.moment === 'company_party'));
  }

  // The rack an incident plays at (the first placed one), or null in an office without one.
  const incidentRack = () => office.current?.dyn.racks[0] ?? null;
  // A place on an arc round the rack on the side `r` comes from, apart from `places` and clear of
  // furniture by the head's lean as well as the body, so nobody crosses the group to reach their place.
  function arcSpot(r, hot, places) {
    const nav = office.nav();
    const toward = Math.atan2(r.pos.x - hot.x, r.pos.z - hot.z);
    for (let k = 0; k < RESPOND.tries; k++) {
      const j = k % 7, ring = RESPOND.ring + Math.floor(k / 7) * RESPOND.ringStep;
      const a = toward + Math.ceil(j / 2) * RESPOND.turn * (j % 2 ? 1 : -1);
      const x = hot.x + Math.sin(a) * ring, z = hot.z + Math.cos(a) * ring;
      if (nav.isBlocked(x, z, BODY_R) || nav.room(x, z) < HEAD_LEAN_M || places.some((p) => Math.hypot(p.x - x, p.z - z) < RESPOND.apart)) continue;
      return { x, z, yaw: Math.atan2(hot.x - x, hot.z - z), anim: 'idle' };
    }
    return null;
  }
  // Places already taken round the rack: other responders and anyone whose own goal stands there
  // (an overseer watching the racks) or who is standing there now.
  function rackPlaces(except) {
    return [...recs.values()].filter((r) => r !== except).flatMap((r) => [
      r.temp?.respond ? r.temp.goal : null, !r.goal?.seated && !r.goal?.hidden ? r.goal : null,
      !r.hidden && !r.path.length && !r.char.seated ? r.pos : null,
    ]).filter(Boolean);
  }

  function incident(e, state) {
    const cur = office.current;
    if (!cur) return;
    const land = () => incidents.land({ outage: !e.caught && !!state?.outage, caught: !!e.caught, severity: e.severity });
    if (e.misread && !e.caught) {
      // The NOC's agents read it as routine: while its screen shows the false all-clear, the
      // people on call stay calm. Then the red lands and the response starts.
      misreadUntil = playTime + MISREAD_GREEN;
      misreadOutage = !!state?.outage;
      const onCall = state?.outage?.responderIds?.map((id) => recs.get(id)).filter(Boolean) ?? [];
      for (const r of onCall.length ? onCall : nearestFew(4)) react(r, 'misread');
      later.push({ at: misreadUntil, fn: land });
      return;
    }
    if (!incidents.phase && firstAlarm.start(state, e, land)) return;
    land();
  }

  // The incident people are at now (incident-scene.js says what comes when): an outage's named
  // responders, or for anything smaller the nearest few, `crew`.
  // shotAt: when the camera went in on the scene, or null if it left the player's view alone.
  let crew = [], named = [], lastOutage = null, justLoaded = true, shotAt = null;
  const hotSpot = () => incidentRack()?.position ?? new THREE.Vector3(0, 0, 0);
  const incidents = createIncidentScene({
    free: () => !spotlights.current() && !launches.active,
    manned: () => [...recs.values()].some(present),
    hold: () => {
      const key = spotlights.begin('outage', () => incidents.cut(), MOMENT_KINDS.outage.seconds, () => (nobodyThere() ? null : hubAt()));
      shotAt = momentCam.held ? performance.now() : null;
      return key;
    },
    release: (key) => spotlights.end(key),
    on: incidentBeat,
  });
  function nearestFew(n) {
    const hot = hotSpot();
    return [...recs.values()].filter((r) => present(r) && r.mode === 'placed' && !taken(r))
      .sort((a, b) => a.pos.distanceToSquared(hot) - b.pos.distanceToSquared(hot)).slice(0, n);
  }
  // Who goes to an incident that took nothing down. With no rack to stand at they need a desk to gather
  // round: somebody sitting at theirs, with room beside it, and whoever is nearest to them.
  function nearestCrew(n) {
    const near = nearestFew(Infinity);
    if (incidentRack()) return near.slice(0, n);
    const lead = near.find((r) => !r.temp && !r.path.length && r.goal?.seated && r.seat != null && roomAt(office.deskById(r.seat)) > 1);
    if (!lead) return near.slice(0, n);
    return [lead, ...near.filter((r) => r !== lead).sort((a, b) => a.pos.distanceToSquared(lead.pos) - b.pos.distanceToSquared(lead.pos))].slice(0, n);
  }
  function hubAt() {
    const at = hub?.kind === 'desk' ? hub.desk.seat : hub?.target?.position ?? hotSpot();
    return { x: at.x, z: at.z };
  }
  // Nobody is where they gather yet: the camera stays where it is until somebody (at a desk, whoever sits
  // there) is nearly there, for a few seconds at most.
  function nobodyThere() {
    if (!hub || incidents.phase !== 'run' || incidents.t >= RESPOND.cameraWait) return false;
    const at = hubAt();
    return !(hub.kind === 'desk' ? [hub.lead] : atIt()).some(({ pos }) => Math.hypot(pos.x - at.x, pos.z - at.z) < RESPOND.near);
  }
  const atIt = () => [...recs.values()].filter((r) => r.temp?.respond && r.temp.stage.beat !== 'writeup');
  // In the office, or at it already: whoever is there stays, though this week they would work from home.
  const inOffice = (r) => present(r) || !!r?.temp?.respond;
  function incidentBeat(beat, run) {
    if (beat === 'alarm') {
      const { L } = office.current;
      fx.alarm(new THREE.Vector3(0, 0, 0), Math.min(L.W, L.D) * 0.3, run.caught ? 1.6 : 3.2, { little: run.caught });
      if (!run.caught) rig?.shake(0.22, 0.4);
      const need = run.caught || run.severity < HARD_SEV ? 2 : 3;
      // A small one leaves a standup to its talk, as long as enough others are free to go.
      if (!run.outage && nearestFew(need).length < need) breakUpStandup();
      crew = run.outage ? [] : nearestCrew(need).map((r) => r.id);
      hushFrom = true;
    } else if (beat === 'groan') {
      for (const r of atIt()) emote(r, 'storm', 1.8);
    } else if (beat === 'clear') {
      const at = hubAt();
      fx.allClear(at);
      for (const r of atIt()) emote(r, run.caught ? 'lightbulb' : 'sparkle', 2);
      if (!run.outage) return;
      if (run.kind === 'full' && !low()) fx.confetti(at.x, 1.3, at.z, { spread: 0.6, power: 0.8 });
      for (const r of recs.values()) {
        if (!present(r) || r.temp || r.path.length) continue;
        if (r.char.seated) r.temp = { anim: 'growthclapsit', t: RESPOND.clap, delay: 0.3 + 0.5 * draw('incident', r.id), keepPos: true };
        react(r, 'resolved');
      }
    }
  }

  // Nothing cheerful floats over anybody while the light is red, and round the people at it no score label,
  // note or chat bubble covers the scene: a score waits for it to end, each person's latest of a kind.
  const alarmed = () => incidents.active && incidents.phase !== 'hold' && incidents.phase !== 'clear';
  const incidentQuiet = () => !!hub && incidents.active && incidents.phase !== 'hold';
  const hushed = (r) => {
    if (!r || !incidentQuiet()) return false;
    const c = hubAt();
    return !!r.temp?.respond || Math.hypot(r.pos.x - c.x, r.pos.z - c.z) < QUIET_R;
  };
  const heldStats = new Map();
  let hushFrom = false;
  function statLabel(r, text, tone) {
    if (!hushed(r)) { labels.stat(text, tone, r.char.root); return; }
    const key = `${r.id} ${tone}`, waiting = heldStats.has(key);
    heldStats.set(key, text);
    if (!waiting) laterStat(r, tone, key);
  }
  function laterStat(r, tone, key) {
    later.push({ at: playTime + 0.3, fn: () => {
      if (recs.get(r.id) === r && hushed(r)) { laterStat(r, tone, key); return; }
      if (recs.get(r.id) === r && !r.hidden) labels.stat(heldStats.get(key), tone, r.char.root);
      heldStats.delete(key);
    } });
  }
  // What was already up there as it starts goes; company news not yet read through comes back after.
  function hush() {
    if (companyNews && ambientT < companyUntil - COMPANY_GAP_S) {
      labels.clearFor(companyAt);
      waiting.push(companyNews, ambientT);
      companyUntil = 0;
    }
    companyNews = null;
    for (const r of recs.values()) {
      if (r.char.emote === 'heart' || r.char.emote === 'music') { r.char.setEmote(null); r.emoteT = 0; }
      if (hushed(r)) clearForSpotlight(r);
    }
  }
  // Nobody walks in front of those whose faces say how it went; someone in front of one of them already
  // walks on out, though not to in front of the next.
  function keepsClear(r) {
    if (!r.path.length || r.temp?.respond || !incidents.active || !SHOWN.includes(incidentPose().beat)) return false;
    const yaw = rig?.yaw ?? Math.PI / 4, cx = Math.sin(yaw), cz = Math.cos(yaw);
    const before = (q, { pos }) => { const dx = q.x - pos.x, dz = q.z - pos.z, along = dx * cx + dz * cz; return along > 0 && along < RESPOND.hideAlong && Math.abs(dx * cz - dz * cx) < RESPOND.keepOut; };
    const next = r.path[0], d = Math.hypot(next.x - r.pos.x, next.z - r.pos.z) || 1, k = Math.min(1, 0.4 / d);
    const then = { x: r.pos.x + (next.x - r.pos.x) * k, z: r.pos.z + (next.z - r.pos.z) * k };
    return atIt().some((p) => before(then, p) && !before(r.pos, p));
  }

  // Who is at it now, then whoever is still writing up the postmortem (flags.postmortem, until its week).
  function responderIds(state) {
    const ids = new Set(incidents.active ? [...(incidents.outage ? named : []), ...crew] : []);
    const pm = state?.flags?.postmortem;
    if (pm && (state.week ?? 0) < pm.untilWeek) for (const id of pm.staffIds ?? []) ids.add(id);
    return ids;
  }
  // Responders gather where the fix happens (the hub) and stay until the incident is over: at a
  // rack they work it; without one they crowd round a responder seated at a desk, who types while
  // the rest watch the screen. Someone busy (a moment, a standup, a walk in or out) joins once free.
  let hub = null;
  // The places there are round a desk's chair beside those `taken`, none when a column stands in front of it.
  const placesAt = (desk, taken = []) => (!desk || columnFront(desk.seat) ? [] : [...spotRing(desk.seat, { radii: SPOT_RADII.desk, count: 16 })].filter((q) => spotFree(q, desk.seat, taken)));
  const roomAt = (desk) => placesAt(desk).length;
  // A test for one search: whether the camera sees somebody standing at a place, whole or, without `legs`,
  // from the waist up. An office just built, as when a game is loaded, has not been drawn yet, so its
  // matrices are brought up to date first.
  function sight() {
    let covered;
    return (q, legs = true) => {
      if (covered === undefined) { office.current?.root.updateMatrixWorld(); covered = moments.coverTest({ walls: true }); }
      return moments.inView(q, { body: true, legs, covered });
    };
  }
  // The hub holds for the whole outage while it stays usable: a rack still standing, a lead still
  // named and at the same desk. A rack whose every nearby spot is out of the camera's sight (its
  // front turned away) gives way to a desk.
  function findHub(ids) {
    if (hub?.kind === 'rack' && office.current?.dyn.racks.includes(hub.target)) return hub;
    if (hub?.kind === 'desk' && ids.has(hub.lead.id) && inOffice(hub.lead) && recs.get(hub.lead.id) === hub.lead && office.deskById(hub.lead.seat) === hub.desk) return hub;
    const rack = incidentRack(), seen = sight();
    if (rack && [...spotRing(rack.position, { radii: SPOT_RADII.rack, count: 16 })].some((q) => spotFree(q, null, []) && seen(q))) return { kind: 'rack', target: rack };
    // The responder with the most room round their chair that the camera sees, and no column in front of
    // it, leads, among those free to come: one still away from it gives up room for each second of the
    // way. Ties go to the first named.
    let best = null, room = 0;
    for (const id of ids) {
      const r = recs.get(id), desk = inOffice(r) && r.seat != null ? office.deskById(r.seat) : null;
      if (!desk || !r.goal?.seated) continue;
      const away = Math.hypot(r.pos.x - desk.seat.x, r.pos.z - desk.seat.z);
      const n = placesAt(desk, rackPlaces(r)).reduce((sum, q) => sum + (!seen(q, false) ? 0 : seen(q) ? 1 : RESPOND.legsHidden), 0) - (away > 0.3 ? 2 * away / RUN : 0) - (canCome(r) ? 0 : 100);
      if (!best || n > room) { best = { kind: 'desk', lead: r, desk, target: desk.screen ?? desk.obj }; room = n; }
    }
    return best;
  }
  // Whether something they would not leave has them: a part in a moment, a party, a course.
  const canCome = (r) => !r.hidden && r.mode === 'placed' && (!r.temp || !!r.temp.respond || !!r.temp.standup || !!r.temp.perkKey || r.temp.moment === 'game' || idling(r.temp));
  // Taken up with something of their own that can stop any time: a chat, a cheer, a nap at the desk.
  const idling = (tp) => !tp.moment && !tp.party && !tp.standup && !tp.respond && !tp.perkKey && !!(tp.talk || tp.keepPos);
  // Whether a column nearer the camera than a person standing at `q` overlaps them on screen (the
  // column would fade over them): their screen rectangles, as the staging probe measures it.
  const colBox = new THREE.Box3(), bodyBox = new THREE.Box3(), corner = new THREE.Vector3();
  function screenRect(box, cam) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(cam);
      x0 = Math.min(x0, corner.x); x1 = Math.max(x1, corner.x); y0 = Math.min(y0, corner.y); y1 = Math.max(y1, corner.y);
    }
    return { x0, x1, y0, y1 };
  }
  function columnFront(q) {
    const cam = rig?.camera, cols = office.current.columns ?? [];
    if (!cam || !cols.length) return false;
    bodyBox.min.set(q.x - BODY_BOX.r, 0, q.z - BODY_BOX.r);
    bodyBox.max.set(q.x + BODY_BOX.r, BODY_BOX.h, q.z + BODY_BOX.r);
    const b = screenRect(bodyBox, cam), own = cam.position.distanceTo(corner.set(q.x, 0.5, q.z));
    return cols.some((col) => {
      if (cam.position.distanceTo(corner.set(col.x, 0.5, col.z)) >= own) return false;
      colBox.min.set(col.x - 0.3, 0, col.z - 0.3);
      colBox.max.set(col.x + 0.3, col.h, col.z + 0.3);
      const c = screenRect(colBox, cam);
      return c.x0 < b.x1 && c.x1 > b.x0 && c.y0 < b.y1 && c.y1 > b.y0;
    });
  }
  // The tests a standing place passes, by name (for the spot search's diagnostics): clear of
  // furniture, `apart` from `places`, off every chair, out of the way of anyone else getting up from their
  // desk, and hiding nobody gathered (the seated lead, if any, or anyone at `places`) nor hidden by them.
  // `r` is who the place is for, when that is known.
  function spotTests(lead, places, r = null) {
    let exits = null;
    const yaw = rig?.yaw ?? Math.PI / 4, cx = Math.sin(yaw), cz = Math.cos(yaw);
    const hides = (a, b) => { const dx = a.x - b.x, dz = a.z - b.z, along = dx * cx + dz * cz; return along > 0 && along < RESPOND.hideAlong && Math.abs(dx * cz - dz * cx) < RESPOND.hideAcross; };
    return {
      clear: (q) => !office.nav().isBlocked(q.x, q.z, BODY_R),
      // The grid test above is a cell wide; a huddle pose leans the head toward the hub, over a chair back.
      roomy: (q) => office.nav().room(q.x, q.z) >= HEAD_LEAN_M,
      apart: (q) => !places.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < RESPOND.apart),
      seats: (q) => !office.current.desks.some((d) => Math.hypot(d.seat.x - q.x, d.seat.z - q.z) < RESPOND.seatClear),
      wayOut: (q) => !(exits ??= waysOut(lead, r)).some(([a, b]) => segDist(q, a, b) < PERSON_GAP),
      unhidden: (q) => !(lead && hides(q, lead)) && !places.some((p) => hides(q, p) || hides(p, q)),
    };
  }
  // The way from each desk chair to the floor behind it, for those who sit there and aren't at the incident:
  // from the chair there is no way round somebody standing in it.
  let exitCache = null;
  function waysOut(lead, except) {
    if (exitCache?.cur !== office.current || exitCache.v !== office.navVersion) exitCache = { cur: office.current, v: office.navVersion, at: new Map() };
    const out = [];
    for (const r of recs.values()) {
      const g = r.goal;
      if (r === except || !g?.seated || g.hidden || r.hidden || r.temp?.respond || lead && g.x === lead.x && g.z === lead.z) continue;
      const key = `${g.x},${g.z},${g.yaw}`;
      if (!exitCache.at.has(key)) exitCache.at.set(key, [{ x: g.x, z: g.z }, seatApproach(g)]);
      out.push(exitCache.at.get(key));
    }
    return out;
  }
  const SPOT_NEEDS = ['clear', 'roomy', 'apart', 'seats', 'wayOut', 'unhidden'];
  function spotFree(q, lead, places) {
    const t = spotTests(lead, places);
    return SPOT_NEEDS.every((k) => t[k](q));
  }
  // A clear place near the hub (spotFree) that the camera sees whole, facing what it works on:
  // nearest the hub first, then nearest the side the person comes from, then clear of any column
  // that would fade over them (a faded column beats leaving someone out).
  const debugSpots = spotDebug(office);
  const rackMiddle = new THREE.Box3(), rackAim = new THREE.Vector3();
  function hubSpot(r, h, places) {
    const c = h.kind === 'rack' ? h.target.position : h.desk.seat;
    const aim = h.kind === 'rack' ? rackMiddle.setFromObject(h.target).getCenter(rackAim) : { x: c.x + Math.sin(c.rotY) * 0.55, z: c.z + Math.cos(c.rotY) * 0.55 };
    const seen = sight();
    const search = (legs) => pickSpot(c, {
      ring: { radii: SPOT_RADII[h.kind], count: 16 },
      needs: [...SPOT_NEEDS, 'inView'],
      checks: { ...spotTests(h.kind === 'desk' ? c : null, places, r), inView: (q) => seen(q, legs) },
      score: (q) => Math.hypot(q.x - c.x, q.z - c.z) + RESPOND.sideWeight * Math.hypot(q.x - r.pos.x, q.z - r.pos.z) + (columnFront(q) ? RESPOND.columnCost : 0)
        // Side on to the camera rather than with their back to it.
        + RESPOND.backCost * Math.max(0, -Math.cos(Math.atan2(aim.x - q.x, aim.z - q.z) - (rig?.yaw ?? Math.PI / 4))),
      debug: debugSpots, moment: 'respond', search: legs ? h.kind : `${h.kind}:waist up`,
    });
    const spot = search(true) ?? (h.kind === 'desk' ? search(false) : null);
    return spot && { x: spot.x, z: spot.z, yaw: Math.atan2(aim.x - spot.x, aim.z - spot.z), anim: 'idle' };
  }

  // misreadUntil: the end of a misread alarm's false all-clear, when the panic starts.
  let misreadUntil = -Infinity, misreadOutage = false;
  function wear(r, want) {
    if (r.faceSet === want && playTime - r.faceAt < FACE_REFRESH_S) return;
    r.char.express(want, { hold: FACE_REFRESH_S * 2 });
    r.faceSet = want; r.faceAt = playTime;
  }
  // What everyone at it looks like and does right now: { beat, face, anim(k, lead) }, the k-th of them.
  function incidentPose() {
    const { phase, beat, t, outage } = incidents, turn = Math.floor(playTime / RESPOND.turnS);
    const working = hub?.kind === 'desk' ? RESPOND.huddleAnims : RESPOND.anims;
    const work = (k, lead) => (lead ? 'typing' : working[(k + turn) % working.length]);
    if (phase === 'clear' && outage) return { beat: 'cheer', face: t < 0.9 ? 'relieved' : 'delighted', anim: (k, lead) => (lead ? ['growthpumpsit', 'growthclapsit'][t < 1.8 ? 0 : 1] : RESPOND.cheers[k % RESPOND.cheers.length]) };
    if (phase === 'clear') return { beat: 'relief', face: incidents.kind === 'caught' ? 'proud' : 'relieved', anim: (k, lead) => (lead ? 'typing' : incidents.kind === 'caught' ? 'gotit' : 'idle') };
    if (phase === 'stuck') return { beat: 'stuck', face: 'sad', anim: (k, lead) => (lead ? 'sigh' : 'headshake') };
    if (beat === 'hope') return { beat: 'hope', face: 'awed', anim: (k, lead) => (lead ? 'typing' : 'idle') };
    if (beat === 'groan') return { beat: 'groan', face: 'frustrated', anim: (k, lead) => (lead ? 'facepalmsit' : ['despair', 'facepalm', 'groan'][k % 3]) };
    const face = incidents.kind === 'caught' ? 'ok' : !outage ? 'worried' : phase === 'run' || (phase === 'work' && t < 1.5) ? 'panicked' : 'gritted';
    return { beat: 'fix', face, anim: work };
  }
  // The step back from it when nobody can fix it, and up to it again after.
  function stepBack(r, dt, tp) {
    const want = tp.stage.beat === 'stuck' ? RESPOND.back : 0, off = tp.off ?? 0;
    if (off === want) return false;
    const c = hubAt(), d = Math.hypot(tp.goal.x - c.x, tp.goal.z - c.z) || 1, next = want > off ? Math.min(want, off + dt * 0.7) : Math.max(want, off - dt * 0.7);
    const x = tp.goal.x + ((tp.goal.x - c.x) / d) * next, z = tp.goal.z + ((tp.goal.z - c.z) / d) * next;
    // Not into furniture, nor in behind a column.
    if (next > off && (office.nav().isBlocked(x, z, BODY_R) || (columnFront({ x, z }) && !columnFront(tp.goal)))) { tp.off = want; return false; }
    tp.off = next;
    r.pos.x = x; r.pos.z = z;
    r.char.setMoveSpeed(0.7);
    r.char.setAnim('walk');
    return true;
  }
  // Someone who can only worry: up and down beside the others while the worst outages are worked on. They
  // are a founder if one is free, else whoever is nearest.
  let paceRetry = 0, filmed = null;
  const STAY_S = 10, SHOWN = ['groan', 'stuck', 'cheer', 'relief'];
  function pace(want, dt) {
    let r = [...recs.values()].find((x) => x.temp?.respond && x.temp.stage.role === 'pacer');
    if (!want || !hub) { if (r) { r.temp = null; if (r.goal) walkTo(r, r.goal); } return; }
    if (!r) {
      // Once the others have picked their places.
      if (paceRetry > playTime || !['run', 'work'].includes(incidents.phase) || !atIt().length) return;
      paceRetry = playTime + RESPOND.retry;
      const free = nearestFew(Infinity).filter((x) => !x.temp && !named.includes(x.id) && !crew.includes(x.id));
      r = free.find((x) => x.staff.founder) ?? free[0];
      const c = hubAt(), places = r ? rackPlaces(r) : [], tests = spotTests(null, places, r);
      const ends = r ? [...spotRing(c, { radii: RESPOND.paceRadii, count: 20 })].filter((q) => ['clear', 'roomy', 'apart', 'seats', 'wayOut'].every((k) => tests[k](q)) && moments.inView(q, { body: true, walls: true })) : [];
      const open = (a, b) => { for (let i = 1; i < 6; i++) { const q = { x: a.x + (b.x - a.x) * i / 6, z: a.z + (b.z - a.z) * i / 6 }; if (!tests.clear(q) || !tests.apart(q)) return false; } return true; };
      // As long a stretch as fits, near the others and not in front of them, nor behind a column.
      const cost = new Map(ends.map((q) => [q, Math.hypot(q.x - c.x, q.z - c.z) * 0.3 + (tests.unhidden(q) ? 0 : 0.8) + (columnFront(q) ? RESPOND.columnCost : 0)]));
      let best = null;
      for (const a of ends) for (const b of ends) {
        const d = Math.hypot(a.x - b.x, a.z - b.z), score = d - cost.get(a) - cost.get(b);
        if (d >= 1.1 && d <= 2.4 && !(score <= best?.score) && open(a, b)) best = { score, a, b };
      }
      if (!best) return;
      if (Math.hypot(best.b.x - r.pos.x, best.b.z - r.pos.z) < Math.hypot(best.a.x - r.pos.x, best.a.z - r.pos.z)) [best.a, best.b] = [best.b, best.a];
      const goal = { x: best.a.x, z: best.a.z, yaw: Math.atan2(c.x - best.a.x, c.z - best.a.z), anim: 'idle' };
      r.temp = { anim: 'idle', t: Infinity, goal, ends: [best.a, best.b], end: 0, respond: true, moment: 'respond', stage: { beat: 'fix', role: 'pacer', target: hub.target } };
      walkTo(r, goal, true);
      return;
    }
    const tp = r.temp, { phase } = incidents;
    // They stop where they are for the end of it, and share it.
    if (phase === 'stuck' || phase === 'clear') {
      const pose = incidentPose();
      if (r.path.length) { r.path = []; tp.goal = { x: r.pos.x, z: r.pos.z, yaw: 0, anim: 'idle' }; }
      tp.stage.beat = pose.beat; tp.anim = pose.anim(1, false); tp.goal.yaw = rig?.yaw ?? Math.PI / 4;
      wear(r, pose.face);
      return;
    }
    tp.stage.beat = 'fix'; tp.anim = 'idle';
    wear(r, 'worried');
    if (r.path.length) { tp.still = 0; return; }
    tp.still = (tp.still ?? 0) + dt;
    if (incidents.beat || tp.still < 0.4) return;
    tp.end = 1 - tp.end;
    const q = tp.ends[tp.end], c = hubAt();
    tp.goal = { x: q.x, z: q.z, yaw: Math.atan2(c.x - q.x, c.z - q.z), anim: 'idle' };
    walkTo(r, tp.goal);
  }

  function updateResponders(state, dt) {
    const outage = state?.outage ?? null;
    if (outage) {
      named = outage.responderIds ?? [];
      // One with no incident event behind it: a loaded game's has been on for a while.
      if (!incidents.phase && playTime >= misreadUntil && !firstAlarm.active) { if (justLoaded) incidents.resume(outage.severity); else incidents.land({ outage: true, severity: outage.severity }); }
    }
    justLoaded = false;
    const gone = !outage && !!lastOutage && !state?.products?.some((p) => p.id === lastOutage.productId && !p.killed);
    if (outage) lastOutage = outage;
    incidents.tick(dt, { outage, gone, arrived: atIt().some((r) => (hub?.kind === 'desk' ? r === hub.lead : r.temp.stage.role !== 'pacer') && !r.path.length) });
    // Not when it turns out nobody can fix it: whoever shakes their head over that is there already.
    if (incidents.outage && alarmed() && incidents.phase !== 'stuck') breakUpStandup();
    // With everyone it names working from home, whoever is in goes to it.
    if (outage && incidents.outage && incidents.active && !crew.length && !named.some((id) => inOffice(recs.get(id)))) crew = nearestCrew(3).map((r) => r.id);
    const all = responderIds(state);
    hub = all.size ? findHub(all) ?? (incidents.active ? { kind: 'floor', target: null } : null) : null;
    if (hushFrom && hub) { hushFrom = false; hush(); }
    const ids = hub ? all : new Set(), { phase, severity } = incidents, pose = incidentPose();
    const writing = (r) => !incidents.active || !(crew.includes(r.id) || (incidents.outage && named.includes(r.id)));
    // Dim, since it stands right over the face in the picture and would flood it.
    if (firstAlarm.at) fx.setAlert(0.35, firstAlarm.at);
    else fx.setAlert(!incidents.active || phase === 'clear' || incidents.beat === 'hope' ? 0
      : !incidents.outage ? 0.6
        : phase === 'hold' ? 0.3 : 0.5 + 0.12 * Math.max(0, severity - 2) * (incidents.beat === 'groan' ? 1.3 : 1), hub ? hubAt() : null);
    // The camera stays with a full scene while the clock runs again: to its end when that is near, and back
    // for the all-clear, unless the player skipped the scene or has steered since it began.
    const theirs = incidents.skipped || shotAt == null || rig?.lastInput >= shotAt;
    const film = incidents.kind === 'full' && !incidents.holding && !theirs && (phase === 'clear' || (phase === 'hold' && incidents.t < STAY_S && !outage?.unrecoverable));
    if (film && filmed !== phase) { filmed = phase; if (momentCam.held !== 'incident') momentCam.hold('incident', hubAt, { zoom: MOMENT_KINDS.outage.zoom }); }
    if (!film && filmed) { filmed = null; momentCam.release('incident'); }
    pace(incidents.outage && severity >= FACE_OUTAGE_SEV && incidents.active, dt);
    // Founders at their desks sweat the worst ones too.
    if (incidents.outage && severity >= FACE_OUTAGE_SEV && phase !== 'clear') for (const r of recs.values()) if (r.staff.founder && !r.hidden && !r.temp) wear(r, 'gritted');
    let k = 0;
    for (const r of recs.values()) {
      const tp = r.temp;
      if (tp?.stage?.role === 'pacer') continue;
      const lead = hub?.lead === r;
      if (tp?.respond && (!ids.has(r.id) || (tp.stage.role === 'lead') !== lead || tp.stage.target !== hub.target)) {
        r.temp = null;
        if (r.goal && !tp.keepPos) walkTo(r, r.goal);
        continue;
      }
      if (tp?.respond) {
        // In their own chair: the lead, and whoever found no place beside them.
        const p = writing(r) ? WRITEUP : pose, sits = !!tp.keepPos, i = sits ? 0 : k++;
        tp.stage.beat = p.beat;
        tp.anim = p.anim(i, sits);
        if (p.face) wear(r, p.face);
        // How it is going shows on their faces: they turn from the rack to the camera, and to each other,
        // whoever is talking to them.
        const shown = SHOWN.includes(p.beat);
        if (!sits) tp.goal.yaw = shown ? (rig?.yaw ?? Math.PI / 4) + [0, 0.55, -0.55][i % 3] : tp.workYaw;
        if (!sits && shown) r.face = null;
        continue;
      }
      if (!ids.has(r.id) || r.hidden || !present(r) || r.mode !== 'placed' || phase === 'clear') continue;
      // A coffee can wait: whoever was on the way to something turns round, and whoever is at it gets up.
      if (tp?.perkKey && !writing(r)) { if (r.path.length) r.temp = null; else tp.t = 0; }
      else if (tp && idling(tp) && !writing(r)) r.temp = null;
      if (r.temp) { r.rushed = null; continue; }
      const stage = { beat: writing(r) ? 'writeup' : pose.beat, role: lead ? 'lead' : 'responder', target: hub.target };
      if (lead) {
        // The lead stays in their own chair: they join once seated there, and run to it from anywhere else.
        const away = Math.hypot(r.pos.x - r.goal.x, r.pos.z - r.goal.z);
        if (away > GLIDE_M && r.rushed !== hub && !writing(r)) { r.rushed = hub; walkTo(r, r.goal, true); }
        if (r.path.length || away > 0.05) continue;
        emote(r, 'exclamation', 3);
        r.temp = { anim: 'typing', t: Infinity, keepPos: true, respond: true, moment: 'respond', stage };
        continue;
      }
      // A search that found nothing waits a moment before the next: each costs sight tests.
      if ((r.respondRetry ?? 0) > playTime) continue;
      const places = rackPlaces(r);
      const spot = hub.kind === 'floor' ? arcSpot(r, hotSpot(), places) : hubSpot(r, hub, places);
      if (!spot) {
        // No place the second time either: they work on it from their own desk, and run back to it.
        const away = r.goal?.seated && r.seat != null ? Math.hypot(r.pos.x - r.goal.x, r.pos.z - r.goal.z) : null;
        if (r.noPlace === hub && away != null && !writing(r)) {
          if (away > GLIDE_M) { if (r.rushed !== hub) { r.rushed = hub; walkTo(r, r.goal, true); } }
          else if (away < 0.05 && !r.path.length) {
            emote(r, 'exclamation', 3);
            r.temp = { anim: 'typing', t: Infinity, keepPos: true, respond: true, moment: 'respond', stage: { ...stage, role: 'desk' } };
          }
        }
        r.noPlace = hub;
        r.respondRetry = playTime + RESPOND.retry;
        continue;
      }
      emote(r, 'exclamation', 3);
      r.temp = { anim: 'idle', t: Infinity, goal: spot, run: true, respond: true, moment: 'respond', stage, workYaw: spot.yaw, tick: stepBack };
      if (Math.hypot(r.pos.x - spot.x, r.pos.z - spot.z) > 0.05) walkTo(r, spot, true);
    }
  }
  // The week spent on the postmortem: back at it, with nothing on fire.
  const WRITEUP = { beat: 'writeup', face: null, anim: (k, lead) => (lead ? 'typing' : (hub?.kind === 'desk' ? RESPOND.huddleAnims : RESPOND.anims)[k % 3]) };

  // Perk visits (coffee, nap pod, couch, arcade, shelves, tables) replace plain wandering.
  // No new visits start while a standup or a music night holds the floor, nor beside an incident.
  const besideIncident = ({ x, z }) => { if (!incidents.active || !hub) return false; const h = hubAt(); return Math.hypot(x - h.x, z - h.z) < RESPOND.noBreaks; };
  // The borrowed light is a party's or a music night's first, and an open fridge's otherwise.
  const lamp = (...a) => { if (!incentives.party && !incentives.dance) setAccent(...a); };
  const perks = createPerks({ office, recs, walkTo, emote, parent: group, isBusy: () => !!standup || !!incentives.dance || incidents.holding, shut: besideIncident, low, lamp, meeting: (r) => visits.meeting(r.id, playTime) || growthScenes.awaits(r.id) });
  const pets = createPets({ office, recs, emote, parent: group, getProps, loose, resumeWalk: walkTo, low, gone: (r) => crowd.forget(r), robotAt: () => robotOut(), alarmed, filming: () => !!spotlights.current() || !!askSwoop('filming'), coverTest: () => moments.coverTest({ walls: true }), camYaw: () => rig?.yaw ?? Math.PI / 4 });
  const robot = createRobot({ office, recs, emote, parent: group, walkTo, restingPets: () => pets.resting(), inView: (q) => moments.inView(q, { body: true, walls: true }), camYaw: () => rig?.yaw ?? Math.PI / 4 });
  robotOut = () => robot.blocker();
  const momentCam = createMomentCamera(rig);
  const spotlights = createSpotlights({ camera: momentCam });
  const launchSigns = createLaunchSigns({ labels, recs, office, filming: () => launches.active, speed: () => speed });
  let heldParty = null;
  const launches = createLaunches({ office, recs, spotlights, low, fx, speed: () => speed, parent: group });
  const goodbyes = createGoodbyes({ office, recs, spotlights, walkTo, stepWalker, speed: () => speed, leftOn: (deskId, state) => getProps()?.leftOn(deskId, state) ?? null });
  const firstAlarm = createFirstAlarm({ office, recs, spotlights, calmKind: (id) => deskKind(id, false), low, speed: () => speed });
  const radio = createRadio({ office, parent: group, low });
  const game = createMonitorGame({ office, recs, emote, deskKind, forced: gameSwitch, getCamera: () => rig?.camera ?? null, busy: () => moments.active.some(([, k]) => k !== 'game') || alarmed() || !!standup || !!incentives.party || !!incentives.dance });
  const incentives = createIncentives({ office, recs, walkTo, emote, parent: group, caricature, setDim, setAccent, setPictureLight, getYaw: () => rig?.yaw ?? Math.PI / 4, rig, fx, spotlights, robot, low });
  // Ambient moments wait out a standup or party; a decision's own moment does not (the game holds
  // still behind its card, so a standup or party under way would never end).
  const moments = createMoments({ office, recs, walkTo, emote, getProps, low, fx, loose, parent: group, note: (id, what, detail) => traceLine(id, what, detail), getYaw: () => rig?.yaw ?? Math.PI / 4, getCamera: () => rig?.camera ?? null, spotlights, keepOff: labels.keepOff, goer: () => goodbyes.goer, busyWith: (r) => training.keeps(r.staff), isBusy: () => !lastState?.pendingDecision && !lastState?.chatPrompts?.some((c) => !c.resolved && c.stage) && (!!standup || !!incentives.party || !!incentives.dance) });

  // The last time anything staged held the floor, for training returns (they leave it five minutes).
  let stagedAt = -Infinity;
  const tiredDesks = createTiredDesks({ recs, office, parent: group, isTired, limit: TIRED_ENERGY, least: 100 - B.strainBurnout });
  const training = createTraining({
    recs, office, walkTo, parent: group, spotlights, momentCam, getYaw: () => rig?.yaw ?? Math.PI / 4, aspect: () => rig?.aspect ?? 16 / 9,
    spotNear: (r) => moments.wavingSpot(r), standNear: (r) => moments.growthSpot(r, { alone: true }) ?? moments.wavingSpot(r),
    burst: (r) => { if (!low()) fx.confetti(r.pos.x, 1.2, r.pos.z, { spread: 0.5, power: 0.5 }); }, sinceStaged: () => playTime - stagedAt, speaking: (r) => !!labels.speaking?.(r.char.root),
    busy: () => growthScenes.active, leftOn: (deskId) => getProps()?.leftOn(deskId) ?? null,
  });
  const growthScenes = createGrowthScenes({
    recs, office, walkTo, parent: group, spotlights, training, getYaw: () => rig?.yaw ?? Math.PI / 4, aspect: () => rig?.aspect ?? 16 / 9,
    burst: (p, how = { spread: 0.5, power: 0.5 }) => { if (!low()) fx.confetti(p.x, 1.2, p.z, how); }, sinceStaged: () => playTime - stagedAt,
    stateOf: () => lastState, dropCheer: (id) => growth.drop(id),
  });
  const checkAt = new THREE.Object3D();
  // Whether nothing but an everyday standup has the floor.
  const floorFree = () => !(spotlights.current() || incentives.on || incidents.active || launches.active || training.debug || growthScenes.active || askSwoop('filming')
    || lastState?.pendingDecision || lastState?.gameOver || lastState?.chatPrompts?.some((c) => !c.resolved && c.stage));
  const million = createMillion({
    office, recs, walkTo, parent: group, spotlights, busy: (r) => !!r.temp, sinceStaged: () => playTime - stagedAt,
    getYaw: () => rig?.yaw ?? Math.PI / 4,
    clear: () => !standup && floorFree(),
    makeWay: () => { if (floorFree()) cutStandup(); },
    party: companyParty,
    banner: (text, at, seconds, y, off) => { checkAt.position.set(at.x, 0, at.z); group.add(checkAt); labels.banner?.(text, checkAt, seconds, y, { off }); },
    burst: (p) => { if (!low()) fx.confetti(p.x, 1.2, p.z, { spread: 0.6, power: 0.8 }); },
  });
  const ambition = createAmbitionScenes({
    office, recs, walkTo, parent: group, spotlights, busy: (r) => !!r.temp, sinceStaged: () => playTime - stagedAt,
    scenes: {
      craft: createHeartScene({ parent: group }),
      growth: createRocketScene({ parent: group, low, agent: () => ({ body: bodyGeometry(low()), trim: trimGeometry(low()) }) }),
      trust: createLightScene({ parent: group, setDim, setBeam, compile }),
      people: createTreeScene({ parent: group, copy: ({ staff: s }) => characterOf(s) }),
    },
    getYaw: () => rig?.yaw ?? Math.PI / 4,
    clear: () => !standup && floorFree(),
    makeWay: () => { if (floorFree()) cutStandup(); },
    burst: (p) => { if (!low()) fx.confetti(p.x, 1.2, p.z, { spread: 0.6, power: 0.8 }); },
  });
  const ambitionSteps = createAmbitionSteps({
    office, recs, low, cheer: cheerThere, stands: besideChair, inPicture: (p) => rig?.shows?.(p) ?? true,
    getYaw: () => rig?.yaw ?? Math.PI / 4, clear: (ready) => floorFree() && (ready || !standup),
    free: (r) => !r.hidden && !r.offstage && r.mode === 'placed' && !!r.goal && !r.goal.hidden && !LIE_ANIMS.has(r.goal.anim) && !taken(r) && !(r.temp && !r.path.length) && !r.staff.remote
      && r.staff.mood !== 'away' && r.staff.mood !== 'burnout' && roomToCelebrate(r),
    burst: (p) => { if (!low()) fx.confetti(p.x, 1.2, p.z, { spread: 0.6, power: 0.6 }); },
    grow: (piece) => fx.pop(piece),
  });
  const nameplates = createNameplates({ office, recs, parent: group });

  const dir = new THREE.Vector3();
  function stepWalker(r, dt, anim) {
    const target = r.path[0];
    // Their way ends where the robot stands (it serves a desk, or stopped on a seat's approach):
    // they wait at its edge until it moves off. Only its fixer walks up to it.
    const b = robot.blocker();
    r.robotHold = !!b && r.id !== b.fixer && Math.hypot(target.x - b.x, target.z - b.z) < b.r && Math.hypot(r.pos.x - b.x, r.pos.z - b.z) < b.r + 0.1;
    if (!r.robotHold) { r.robotHoldT = 0; r.steppingAside = false; }
    if (r.robotHold) {
      // They face the robot and give it a look, so the wait reads as waiting on it.
      const held = r.robotHoldT ?? 0;
      r.robotHoldT = held + dt;
      if (held < ROBOT_HOLD_LOOK_S && r.robotHoldT >= ROBOT_HOLD_LOOK_S || Math.floor(held / ROBOT_HOLD_AGAIN_S) < Math.floor(r.robotHoldT / ROBOT_HOLD_AGAIN_S)) {
        r.char.express(b.broken && held > ROBOT_HOLD_LOOK_S ? 'questioning' : 'sideeye', { hold: FACE_HOLD.notable });
      }
      // When it drives off towards them, they step to the side of its way and let it pass.
      const aside = stepAsideOf(b, r);
      r.steppingAside = !!aside;
      if (aside) {
        dir.set(aside.x - r.pos.x, 0, aside.z - r.pos.z);
        const d = dir.length(), step = r.speed * dt;
        if (d > 0.01) r.pos.addScaledVector(dir, Math.min(1, step / d));
      }
      keepOffRobot(r, target);
      r.yaw = angleLerp(r.yaw, Math.atan2(b.x - r.pos.x, b.z - r.pos.z), 1 - Math.exp(-dt * 6));
      r.char.setMoveSpeed(aside ? r.speed : 0);
      r.char.setAnim(aside ? anim : 'idle');
      return;
    }
    dir.set(target.x - r.pos.x, 0, target.z - r.pos.z);
    const d = dir.length(), was = { x: r.pos.x, z: r.pos.z };
    // Someone on a moment keeps its timing.
    const speed = r.speed * (r.temp?.moment ? 1 : r.slow ?? 1), step = speed * dt;
    if (d <= step) {
      r.pos.set(target.x, 0, target.z);
      r.path.shift();
    } else {
      dir.multiplyScalar(1 / d);
      r.pos.addScaledVector(dir, step);
      r.yaw = angleLerp(r.yaw, r.temp?.walkYaw ?? Math.atan2(dir.x, dir.z), 1 - Math.exp(-dt * 12));
    }
    keepOffRobot(r, target);
    goRoundPets(r);
    for (const g of incentives.guests?.cast ?? []) if (g.root.visible) keepOffGuest(r, target, g);
    const passing = incentives.rolling && letCartBy(r, target, was, incentives.rolling);
    r.cartWait = !!passing;
    followWalkers(r, dt);
    r.char.setMoveSpeed(passing ? 0 : speed);
    r.char.setAnim(passing ? 'idle' : anim);
  }

  // The last step of a frame: everyone on the floor, pets included, is drawn clear of everyone else
  // (crowd.js).
  const crowd = createCrowd({ isBlocked: (x, z) => office.nav().isBlocked(x, z), room: (x, z) => office.nav().room(x, z) });
  const STAND_TURN = 0.8;  // how far someone standing turns for a passer, against a walker's 1
  const LEAN_M = 0.16;     // how far the lean away from a passer takes a head sideways (PASS in character.js)
  const NO_WAY = [], crowdList = [], robotBody = { id: 'robot', give: 0, r: 0.28, petsOnly: true };

  // How freely someone gives way. Whoever is seated, lying, at an item or in place in a scene stays
  // exactly there, as does a walker whose hands are on something a scene is carrying.
  function givesWay(r) {
    const t = r.temp;
    if (r.char.seated || LYING.has(r.char.anim)) return 0;
    if (r.path.length) return t?.moment && /^(carry|shoulder)/.test(r.char.anim) ? 0 : r.wait ? STAND_GIVE : 1;
    return t?.moment || t?.party || t?.perkKey ? 0 : STAND_GIVE;
  }

  // Someone standing idle who is moved aside takes steps instead of sliding.
  function standAnim(r, anim) {
    if (!r.shift || anim !== 'idle') return anim;
    r.char.setMoveSpeed(r.shift);
    return 'walk';
  }

  function spreadOut(dt) {
    crowdList.length = 0;
    for (const list of [recs.values(), leavers]) for (const r of list) {
      if (r.hidden || !r.char.root.visible) continue;
      const b = r.body ??= { id: r };
      // Up on a couch or a pod they are in nobody's way, and any offset they arrived with eases out.
      b.up = !r.path.length && (r.temp?.lift ?? 0) > 0.2;
      b.x = r.pos.x; b.z = r.pos.z; b.give = b.up ? 0 : givesWay(r);
      // No route tells crowd.js nothing (a scene can move someone without one); an empty one, that they stay.
      b.path = r.wait || r.robotHold ? NO_WAY : !r.path.length && r.temp?.moment ? null : r.path; b.pace = r.speed;
      crowdList.push(b);
    }
    crowdList.push(...pets.bodies());
    const bot = robotOut();
    if (bot) { robotBody.x = bot.x; robotBody.z = bot.z; crowdList.push(robotBody); }
    for (const b of crowd.step(crowdList, dt)) {
      if (b === robotBody) continue;
      if (b.light) { pets.shift(b); continue; }
      const p = b.id.char.root.position;
      p.x += b.ox; p.z += b.oz;
      b.id.slow = b.slow;
      b.id.shift = b.v > (b.id.shift ? SHIFT_OFF_V : SHIFT_V) ? b.v : 0;
      if (b.give && !b.id.temp?.moment) turnFor(b); else b.id.char.setPass(0);
    }
  }

  // A shoulder turns to whoever is squeezing past. Someone standing whom they pass behind or in front
  // of turns to the side they come from, and leans out of their way.
  function turnFor(b) {
    const ry = b.id.char.root.rotation.y, c = Math.cos(ry), s = Math.sin(ry), left = b.tx * c - b.tz * s;
    const pass = (side, ahead) => {
      const away = -Math.sign(side) * LEAN_M;
      b.id.char.setPass(side, ahead, side ? crowd.leanRoom(b, away * c, -away * s) : 1);
    };
    if (!b.still) return pass(left);
    const from = b.fx * c - b.fz * s, ahead = b.tx * s + b.tz * c;
    return pass((Math.abs(from) > Math.abs(left) ? from : left) * STAND_TURN, ahead * STAND_TURN);
  }

  // The walk grid doesn't know where people are: someone right behind another going the same way holds
  // back rather than walk into them. Stepping aside is spreadOut's job. Anyone walking to meet the
  // other is left alone.
  function followWalkers(r, dt) {
    r.drift = null;
    if (!r.path.length) return;
    const h = heading(r);
    if (!h) return;
    const end = r.path[r.path.length - 1];
    for (const o of recs.values()) {
      if (o === r || o.hidden || !o.char?.root.visible) continue;
      // Nobody running to an incident, or called to a party, queues behind a stroller.
      if (r.temp?.respond && !o.temp?.respond || r.temp?.party && !o.temp?.party) continue;
      const dx = o.pos.x - r.pos.x, dz = o.pos.z - r.pos.z, d = Math.hypot(dx, dz);
      if (d >= PASS_FOLLOW_M || d < 1e-4 || !o.path.length || o.wait) continue;
      const oEnd = o.path[o.path.length - 1];
      if (Math.hypot(end.x - o.pos.x, end.z - o.pos.z) < PASS_MEET_M || Math.hypot(oEnd.x - r.pos.x, oEnd.z - r.pos.z) < PASS_MEET_M) continue;
      const oh = heading(o);
      if (!oh) continue;
      const lat = h.x * dz - h.z * dx;
      const lon = h.x * dx + h.z * dz;
      if (h.x * oh.x + h.z * oh.z > PASS_DOT && lon > Math.abs(lat)) {
        const k = Math.min(r.speed * dt, PASS_FOLLOW_M - d);
        r.pos.set(r.pos.x - h.x * k, 0, r.pos.z - h.z * k);
        r.drift = { rule: 'hold-back', other: o.id, step: [-h.x * k, -h.z * k], refused: false };
      }
    }
  }

  // Whether a walker has room to step aside to (x, z): PASS_CLEAR_M from furniture (or no nearer than they
  // already are), and with a straight line from there to the next point of their route that stays
  // off it and keeps as much room (PASS_CLEAR_M, or what the line from where they stand has), since
  // the walk heads straight there from wherever the drift left them (a waypoint metres away, past
  // the corner the route went round).
  function driftClear(r, x, z, nav) {
    if (nav.isBlocked(x, z) || nav.room(x, z) < Math.min(PASS_CLEAR_M, nav.room(r.pos.x, r.pos.z))) return false;
    const t = r.path[0];
    if (!t) return true;
    // The last cell before the point is left out: a route can end on a seat inside its desk's cells.
    const d = Math.hypot(t.x - x, t.z - z), n = Math.ceil(d / (nav.cell / 2));
    for (let i = 1; i < n && d * (1 - i / n) > nav.cell; i++) if (nav.isBlocked(x + (t.x - x) * i / n, z + (t.z - z) * i / n)) return false;
    return nav.roomAlong({ x, z }, t, 0, nav.cell) >= Math.min(PASS_CLEAR_M, nav.roomAlong(r.pos, t, 0, nav.cell)) - 0.001;
  }

  // Whether a way round someone (a nav path from `from`) keeps PASS_CLEAR_M of furniture, or no less
  // than the walker already has where they stand. The last steps into the goal are left out, as a
  // goal can be a seat inside its desk.
  function wayClear(nav, from, way) {
    const need = Math.min(PASS_CLEAR_M, nav.room(from.x, from.z));
    for (let j = 0; j < way.length - 1; j++) {
      const a = j ? way[j] : from;
      if (nav.roomAlong(a, way[j + 1], 0, j === way.length - 2 ? STEP_OFF_M : 0) < need) return false;
    }
    return true;
  }

  // A standing, unseated person ahead on a walker's line whom the walk doesn't end at, as
  // { lon, lat, sx, sz }: how far ahead and to the side, and the unit step away from them.
  function standerAhead(r, o, h, end) {
    if (o.path.length && !o.wait || o.char?.seated || r.temp?.moment || Math.hypot(end.x - o.pos.x, end.z - o.pos.z) < STAND_MEET_M) return null;
    const dx = o.pos.x - r.pos.x, dz = o.pos.z - r.pos.z;
    const lon = h.x * dx + h.z * dz, lat = h.x * dz - h.z * dx;
    if (lon <= 0 || Math.abs(lat) > PASS_STAND_M) return null;
    const s = lat > 0 ? -1 : 1;
    return { lon, lat, sx: -h.z * s, sz: h.x * s };
  }

  // Two walkers whose lines bring them within PERSON_GAP of each other within CROSS_LOOK_S: the one
  // who reaches that closest point later (the higher id on a tie) holds, CROSS_WAIT_S at most.
  function waitsToCross(r, dt) {
    const h = heading(r);
    if (!h) return false;
    const end = r.path[r.path.length - 1];
    for (const o of recs.values()) {
      if (o === r || o.hidden || !o.path.length || !o.char?.root.visible) continue;
      const dx = o.pos.x - r.pos.x, dz = o.pos.z - r.pos.z;
      if (Math.hypot(dx, dz) > CROSS_R) continue;
      const oEnd = o.path[o.path.length - 1];
      if (Math.hypot(end.x - o.pos.x, end.z - o.pos.z) < PASS_MEET_M || Math.hypot(oEnd.x - r.pos.x, oEnd.z - r.pos.z) < PASS_MEET_M) continue;
      const oh = heading(o);
      if (!oh || Math.abs(h.x * oh.x + h.z * oh.z) > CROSS_DOT) continue;
      const vs = r.speed ?? 0, vo = o.wait ? 0 : o.speed ?? 0;
      const rvx = oh.x * vo - h.x * vs, rvz = oh.z * vo - h.z * vs, rv2 = rvx * rvx + rvz * rvz;
      if (rv2 < 1e-6) continue;
      const t = -(dx * rvx + dz * rvz) / rv2;
      if (t <= 0 || t > CROSS_LOOK_S) continue;
      if (Math.hypot(dx + rvx * t, dz + rvz * t) >= PERSON_GAP) continue;
      // each one's distance along their own line to where their lines cross
      const den = h.x * oh.z - h.z * oh.x;
      if (Math.abs(den) < 1e-4) continue;
      const mine = (dx * oh.z - dz * oh.x) / den, theirs = (dx * h.z - dz * h.x) / den;
      const myT = mine / Math.max(vs, 1e-3), theirT = theirs / Math.max(vo, 1e-3);
      if (myT < theirT || myT === theirT && r.id < o.id) continue;
      r.crossWait = (r.crossWait ?? 0) + dt;
      return r.crossWait < CROSS_WAIT_S;
    }
    r.crossWait = 0;
    return false;
  }

  // Someone standing close ahead with no room to step round them on the far side: the walker takes
  // another way round them on the walk grid, or, with none, holds STAND_HOLD_M short of them,
  // STAND_WAIT_S at most for each encounter (which lasts until they are PASS_R apart), then goes on.
  function waitsForStander(r, dt) {
    const hold = r.standHold;
    if (hold) {
      const o = recs.get(hold.id);
      if (!o || o.hidden || Math.hypot(o.pos.x - r.pos.x, o.pos.z - r.pos.z) > PASS_R) r.standHold = null;
    }
    const h = heading(r);
    if (!h) return false;
    const end = r.path[r.path.length - 1], nav = office.nav();
    for (const o of recs.values()) {
      if (o === r || o.hidden || !o.char?.root.visible) continue;
      const a = standerAhead(r, o, h, end);
      if (!a || a.lon > STAND_HOLD_M || Math.abs(a.lat) > PERSON_GAP) continue;
      // Joining a standup past someone already in place there: they won't move until it ends.
      if (r.temp?.standup && o.temp?.standup) continue;
      const need = PERSON_GAP - Math.abs(a.lat);
      const x = r.pos.x + a.sx * need, z = r.pos.z + a.sz * need;
      if (driftClear(r, x, z, nav)) continue;
      // Still getting out of a seat, a way round would start through the seat's own furniture: they
      // wait in it instead, longer, until the stander moves.
      const inSeat = nav.isBlocked(r.pos.x, r.pos.z);
      if (r.standHold?.id !== o.id) {
        // First try another way round them; hold only when there is none.
        r.standHold = { id: o.id, t: 0 };
        const way = !inSeat && nav.path(r.pos, end, WALK_CLEAR.clear, { ...WALK_CLEAR, avoid: [{ x: o.pos.x, z: o.pos.z, r: PERSON_GAP + BODY_R }] });
        if (way && way.length >= 2 && wayClear(nav, r.pos, way)) {
          r.path = [...way.slice(1, -1), end];
          r.standHold.rerouted = true;
          return false;
        }
      }
      if (r.standHold.rerouted) return false;
      r.standHold.t += dt;
      return r.standHold.t < (inSeat ? SEAT_WAIT_S : r.temp?.party ? PARTY_AISLE_S : STAND_WAIT_S);
    }
    return false;
  }

  function heading(r) {
    const t = r.path[0];
    if (!t) return null;
    const dx = t.x - r.pos.x, dz = t.z - r.pos.z, d = Math.hypot(dx, dz);
    return d > 1e-4 ? { x: dx / d, z: dz / d } : null;
  }

  // Points every AISLE_STEP_M along someone's route ahead, up to AISLE_LOOK_M, each with the
  // distance to it and whether the way is too narrow there for two to pass (furniture both sides).
  function routeAhead(r) {
    const nav = office.nav(), out = [];
    let a = r.pos, s = 0;
    for (const b of r.path) {
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz);
      if (l < 1e-4) continue;
      const ux = dx / l, uz = dz / l;
      for (let t = out.length ? AISLE_STEP_M - (s % AISLE_STEP_M) : 0; t <= l; t += AISLE_STEP_M) {
        const x = a.x + ux * t, z = a.z + uz * t;
        const narrow = nav.isBlocked(x - uz * AISLE_HALF_M, z + ux * AISLE_HALF_M, BODY_R) && nav.isBlocked(x + uz * AISLE_HALF_M, z - ux * AISLE_HALF_M, BODY_R);
        out.push({ x, z, s: s + t, narrow });
        if (s + t > AISLE_LOOK_M) return out;
      }
      s += l;
      a = b;
    }
    return out;
  }

  // Walking up to a stretch too narrow for two while someone comes the other way through it (or
  // will reach it first from the far end): they wait at its mouth until it is clear, AISLE_WAIT_S at
  // most. Someone already in the narrow stretch keeps going.
  function waitsForAisle(r, dt) {
    const pts = routeAhead(r);
    r.narrow = pts.map((p) => p.narrow);
    const i0 = pts.findIndex((p) => p.narrow);
    if (i0 < 0 || pts[i0].s > AISLE_MOUTH_M || pts[0]?.narrow) { r.aisleWait = 0; return false; }
    let i1 = i0;
    while (i1 + 1 < pts.length && pts[i1 + 1].narrow) i1++;
    const h = heading(r);
    if (!h) return false;
    const onWay = (o) => {
      for (let i = i0; i < pts.length && pts[i].s <= pts[i1].s + AISLE_BEYOND_M; i++) {
        if (Math.hypot(o.pos.x - pts[i].x, o.pos.z - pts[i].z) < AISLE_STEP_M) return pts[i];
      }
      return null;
    };
    for (const o of recs.values()) {
      if (o === r || o.hidden || !o.path.length || !o.char?.root.visible) continue;
      const oh = heading(o);
      if (!oh || h.x * oh.x + h.z * oh.z > -PASS_DOT) continue;
      const at = onWay(o);
      if (!at) continue;
      // Inside the stretch, or nearer its far end than this walker is to its near end: they go first.
      const inside = at.s <= pts[i1].s;
      const theirs = at.s - pts[i1].s, mine = pts[i0].s;
      if (!inside && (theirs > mine || theirs === mine && o.id > r.id)) continue;
      r.aisleWait = (r.aisleWait ?? 0) + dt;
      return r.aisleWait < (r.temp?.party ? PARTY_AISLE_S : AISLE_WAIT_S);
    }
    r.aisleWait = 0;
    return false;
  }

  // The walk grid doesn't know where the office robot is: a walker whose step lands inside its
  // circle slides round it to the open floor on its edge nearest where they are, favouring the side
  // toward their target. One heading for a point inside the circle walks on.
  // Where someone standing in the moving robot's way steps to: level with them along its heading,
  // just outside its circle, on whichever side keeps further off its next turns (and isn't
  // furniture). Null when the robot is still, they are behind it or already clear of its way.
  function stepAsideOf(b, r) {
    const to = b.way?.find((q) => Math.hypot(q.x - b.x, q.z - b.z) > 0.05);
    if (!to) return null;
    const hl = Math.hypot(to.x - b.x, to.z - b.z), ux = (to.x - b.x) / hl, uz = (to.z - b.z) / hl;
    const vx = r.pos.x - b.x, vz = r.pos.z - b.z;
    const along = vx * ux + vz * uz, across = vz * ux - vx * uz;
    // Inside the b.r + 0.1 band that keeps them waiting, so they don't walk back into its way.
    const off = b.r + 0.08;
    if (along <= 0 || Math.abs(across) >= off - 0.02) return null;
    const nav = office.nav(), legs = [b, ...b.way];
    const offWay = (p) => Math.min(...legs.slice(1).map((q, i) => segDist(p, legs[i], q)));
    // The whole straight step there, not only where it ends, keeps off furniture.
    const clearStep = (p) => {
      const n = Math.max(1, Math.ceil(Math.hypot(p.x - r.pos.x, p.z - r.pos.z) / ASIDE_SAMPLE_M));
      for (let k = 1; k <= n; k++) if (nav.isBlocked(r.pos.x + (p.x - r.pos.x) * k / n, r.pos.z + (p.z - r.pos.z) * k / n, BODY_R)) return false;
      return true;
    };
    const sides = [1, -1].map((s) => ({ x: b.x + ux * along - uz * s * off, z: b.z + uz * along + ux * s * off })).filter(clearStep);
    return sides.sort((p, q) => offWay(q) - offWay(p))[0] ?? null;
  }
  function segDist(p, a, q) {
    const dx = q.x - a.x, dz = q.z - a.z, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / l2)) : 0;
    return Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz);
  }

  // A cart on its way in (roll-in.js): someone about to step onto the floor it rolls over next waits for it to
  // go by (true). Whoever is on that floor already walks on, round the cart itself.
  const CART_GAP = 0.3, CART_R = 0.7, ON_WAY_M = 0.15;
  function letCartBy(r, target, was, cart) {
    const off = cart.off(r.pos), before = off < CART_GAP ? cart.off(was) : 0;
    if (off < CART_GAP && before > ON_WAY_M && off < before) {
      r.pos.set(was.x, 0, was.z);
      if (r.path[0] !== target) r.path.unshift(target);
      return true;
    }
    if (offCart(r.pos, cart, cart.yaw, cart.half) < CART_GAP) slideRound(r, target, { x: cart.x, z: cart.z, r: CART_R });
    return false;
  }
  const GUEST_R = 0.55;      // floor walkers keep out of round the waffle party's guests (mascots.js)
  function keepOffGuest(r, target, g) {
    const b = { x: g.x, z: g.z, r: GUEST_R }, near = (q, d) => Math.hypot(q.x - b.x, q.z - b.z) < d;
    // A turn of their way that lies under the guest counts as reached at its edge.
    if (r.path.length > 1 && near(r.path[0], b.r) && near(r.pos, b.r + 0.05)) r.path.shift();
    const next = r.path[0];
    // Where the straight leg to their next turn runs through a guest in its place, they take a way round,
    // looked for once a turn; with none, they squeeze by.
    if (next && g.state === 'stay' && !near(next, b.r) && segDist(b, r.pos, next) < b.r) {
      const legs = (r.guestLegs ??= {}), key = `${next.x},${next.z},${b.x},${b.z}`;
      if (legs[g.who]?.key !== key) {
        const way = wayRound(r, next, b) ?? wayRound(r, next, b, 0);
        legs[g.who] = { key, through: !way };
        if (way) r.path.splice(0, 1, ...way);
      }
      if (legs[g.who].through) return;
    }
    slideRound(r, r.path[0] ?? target, b);
  }

  // The turns of a way to `target` round the circle b, `spare` metres off it, when there is one not much
  // longer than straight on.
  const wayRound = (r, target, b, spare = BODY_R) => wayPast(r, target, [{ x: b.x, z: b.z, r: b.r + spare }]);
  // The same round several, with at least `least` points on it, both ends counted.
  function wayPast(r, target, avoid, least = 3) {
    const from = { x: r.pos.x, z: r.pos.z };
    const way = office.nav().path(from, target, WALK_CLEAR.clear, { avoid });
    const len = (w) => w.slice(1).reduce((s, q, k) => s + Math.hypot(q.x - w[k].x, q.z - w[k].z), 0);
    if (!(way?.length >= least && len(way) < 2 * Math.hypot(target.x - from.x, target.z - from.z) + 1.5)) return null;
    return [...way.slice(1, -1), target];
  }

  const ROUND = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2];
  function keepOffRobot(r, target) {
    const b = robot.blocker();
    if (!b) return;
    // The robot stopped on a turn of their way that isn't where the walk ends: they go round it to
    // the first turn past it instead.
    const inside = (q) => Math.hypot(q.x - b.x, q.z - b.z) < b.r;
    if (inside(target) && r.path.length > 1 && !inside(r.path[r.path.length - 1])) {
      const i = r.path.findIndex((q) => !inside(q));
      // A full cell off furniture where there is one: the way round can be a tighter squeeze than
      // the route it replaces.
      const nav = office.nav(), from = { x: r.pos.x, z: r.pos.z }, avoid = [{ x: b.x, z: b.z, r: b.r + BODY_R }];
      const way = nav.path(from, r.path[i], WALK_CLEAR.clear, { avoid }) ?? walkPath(nav, from, r.path[i]);
      if (way?.length > 1 && way.slice(1).every((q) => !inside(q))) { way.shift(); r.path.splice(0, i + 1, ...way); target = r.path[0]; }
    } else if (!inside(target) && !inside(r.pos) && segDist(b, r.pos, target) < b.r) {
      // The straight leg to their next turn runs through the robot's circle: they take a way round it
      // when there is one not much longer (tried once per turn and robot spot).
      const key = `${target.x},${target.z},${b.x.toFixed(1)},${b.z.toFixed(1)}`;
      if (r.robotLeg !== key) {
        r.robotLeg = key;
        const way = wayRound(r, target, b);
        if (way) { r.path.splice(0, 1, ...way); target = r.path[0]; }
      }
    }
    if (r.id !== b.fixer || !inside(target)) slideRound(r, target, b);
  }

  // The straight leg to their next turn runs over a pet that has settled there: they take a way round it
  // when there is one not much longer, clear of every other pet near them, past any turns that lie under
  // one. It is looked for once while the pets lie where they do. Where there is none, or their walk ends
  // there, the pet gets up, and they squeeze by meanwhile, as crowd.js has it.
  function goRoundPets(r) {
    const next = r.path[0];
    if (!next) return;
    const near = pets.settled().filter((b) => Math.hypot(b.x - r.pos.x, b.z - r.pos.z) <= PET_SEEN_M).map((b) => ({
      id: b.id, spot: `${b.x.toFixed(1)},${b.z.toFixed(1)}`, clear: b.r + PET_CLEAR_M,
      line: [-1, 0, 1].map((k) => ({ x: b.x + b.hx * k, z: b.z + b.hz * k })),
    }));
    const over = near.filter((b) => b.line.some((q) => segDist(q, r.pos, next) < b.clear));
    // r.petWay: the turns that were looked at, and where the pets lay then.
    if (!over.length || (r.petWay?.turns.includes(next) && over.every((b) => r.petWay.spots.includes(b.spot)))) return;
    const room = (b, p) => Math.min(...b.line.map((q) => Math.hypot(q.x - p.x, q.z - p.z)));
    const i = r.path.findIndex((p) => over.every((b) => room(b, p) >= b.clear)), to = r.path[i];
    // Someone who starts beside one has only what room there is there, and so at the turn they are going to.
    const left = (q) => Math.min(...[r.pos, to].map((p) => Math.hypot(q.x - p.x, q.z - p.z))) - 0.04;
    const way = to ? wayPast(r, to, near.flatMap((b) => b.line.map((q) => ({ ...q, r: Math.min(b.clear, left(q)) }))), 2) : null;
    if (way) r.path.splice(0, i + 1, ...way); else for (const b of over) pets.makeWay(b.id);
    r.petWay = { turns: way ?? [next], spots: (way ? near.filter((b) => room(b, to) >= b.clear) : over).map((b) => b.spot) };
  }

  // Out of the circle b ({ x, z, r }) someone has walked into, toward the side their way goes on.
  function slideRound(r, target, b) {
    const dx = r.pos.x - b.x, dz = r.pos.z - b.z;
    if (Math.hypot(dx, dz) >= b.r) return;
    const a0 = Math.atan2(dz, dx), toward = Math.atan2(target.z - b.z, target.x - b.x);
    const side = Math.sin(toward - a0) >= 0 ? 1 : -1;
    const nav = office.nav();
    for (const k of ROUND) {
      const a = a0 + k * side;
      const x = b.x + Math.cos(a) * b.r, z = b.z + Math.sin(a) * b.r;
      if (!nav.isBlocked(x, z)) { r.pos.set(x, 0, z); return; }
    }
  }

  function updateRec(r, dt) {
    const c = r.char;
    if (r.face) { r.face.t -= dt; if (r.face.t <= 0) r.face = null; }
    if (r.emoteT > 0) { r.emoteT -= dt; if (r.emoteT <= 0) c.setEmote(null); }

    // A mentor who has just come over shows it at once: the visit may end before their next mood emote.
    // Their junior turns round to them from the chair; one who is up for a moment is waited for.
    if (r.heartDue && !r.path.length && !r.temp && !r.hidden && Math.hypot(r.pos.x - r.goal.x, r.pos.z - r.goal.z) < 0.2) {
      const junior = recs.get(r.goal.junior);
      if (junior?.char.seated && !junior.temp) {
        r.heartDue = false;
        visits.arrived(r.id, playTime);
        emote(r, 'heart', 2);
        faceToward(junior, r);
      }
    }

    // Mood emotes now and then, so state reads without UI.
    r.moodEmoteT -= dt;
    // Not in the middle of a moment (moments.js): their own emotes carry it.
    if (r.moodEmoteT <= 0 && !r.hidden && !r.temp?.moment && !c.anim.startsWith('facepalm') && !training.atDesk(r.staff)) {
      // Each person's own stream, so one person's rolls never shift another's.
      const roll = () => draw('mood', r.id);
      r.moodEmoteT = 9 + roll() * 9;
      const m = r.staff.mood;
      if (!c.emote) {
        if (r.goal?.dozing && !r.path.length) { emote(r, 'zzz', 3); r.moodEmoteT = 4 + roll() * 3; }
        else if (m === 'burnout') emote(r, 'zzz', 3);
        else if (isTired(r.staff)) {
          emote(r, 'tired', 2.6);
          // Now and then a tired person nods off at the desk for a few seconds, though not while they look at somebody.
          if (r.goal?.seated && !r.temp && !r.path.length && roll() < 0.35 && !r.face && !c.roused) r.temp = { anim: 'desknap', t: 3 + roll() * 2, keepPos: true };
        }
        else if (m === 'coasting' && roll() < 0.6) emote(r, 'sweat', 2.5);
        else if (r.goal?.thinking && roll() < 0.7) emote(r, 'lightbulb', 2.5);
        else if (r.goal?.mentoring && !r.heartDue && roll() < 0.5) emote(r, 'heart', 2);
        // Nobody hums while the screens are taken over.
        else if (m === 'ok' && !getProps()?.overlay && roll() < 0.12) emote(r, 'music', 2.2);
      }
    }

    // Pause a walking reactor without discarding their route or errand.
    r.wait = null;
    if ((c.anim === 'facepalm' || c.anim === 'facepalmsit') && r.face?.post && !r.temp?.moment) {
      r.yaw = angleLerp(r.yaw, r.face.yaw, 1 - Math.exp(-dt * 8));
    } else if (r.path.length && waitsToStepIn(r, dt)) {
      r.wait = { kind: 'stepIn', timer: r.temp?.inWait ?? 0 };
      c.setMoveSpeed(0);
      c.setAnim('idle');
    // Nobody walks between the camera and someone back from training or saying goodbye, or people showing
    // how an incident went, or anywhere at the end of the run.
    } else if (r.path.length && (holdWalkers > 0 || training.keepsOut(r) || growthScenes.keepsOut(r) || million.keepsOut(r) || ambition.keepsOut(r) || goodbyes.keepsOut(r) || keepsClear(r))) {
      r.wait = { kind: 'scene' };
      c.setMoveSpeed(0);
      c.setAnim('idle');
    // Someone on a moment keeps its timing and walks on through the holds below.
    // Nor does anyone stop where they already touch somebody: holding there would keep the two merged.
    } else if (r.path.length && !r.temp?.moment && !touching(r) && waitsForAisle(r, dt)) {
      r.wait = { kind: 'aisle', timer: r.aisleWait ?? 0 };
      c.setMoveSpeed(0);
      c.setAnim('idle');
    } else if (r.path.length && !r.temp?.moment && !touching(r) && waitsToCross(r, dt)) {
      r.wait = { kind: 'cross', timer: r.crossWait };
      c.setMoveSpeed(0);
      c.setAnim('idle');
    } else if (r.path.length && !r.temp?.moment && !touching(r) && waitsForStander(r, dt)) {
      r.wait = { kind: 'stander', timer: r.standHold.t };
      c.setMoveSpeed(0);
      c.setAnim('idle');
    } else if (r.path.length) {
      stepWalker(r, dt, r.walkAnim);
      // Stepping off an item lasts until they reach the side they got on from.
      if (r.exitFrom && !r.path.includes(r.exitSide)) { r.exitFrom = null; r.exitSide = null; }
    } else if (r.temp) {
      const tp = r.temp;
      if (tp.delay > 0) { tp.delay -= dt; }
      else if (tp.enter && tp.enter.t < ENTER_S && tp.goal) {
        // Getting onto the furniture from its side: slide onto the spot seated, turning to the
        // spot's heading; a lying pose lies down once the slide ends, at full height.
        const en = tp.enter;
        en.from ??= { x: r.pos.x, z: r.pos.z };
        en.t = Math.min(ENTER_S, en.t + dt);
        const k = en.t / ENTER_S, e = k * k * (3 - 2 * k);
        r.pos.set(en.from.x + (tp.goal.x - en.from.x) * e, 0, en.from.z + (tp.goal.z - en.from.z) * e);
        r.yaw = angleLerp(r.yaw, tp.goal.yaw, 1 - Math.exp(-dt * 10));
        c.setAnim(LIE_ANIMS.has(tp.anim) ? 'sit' : tp.anim);
      } else {
        if (tp.sayText) { speak(tp.sayText, r, { moment: tp.sayMoment }); tp.sayText = null; }
        tp.t -= dt;
        if (!tp.tick?.(r, dt, tp)) c.setAnim(standAnim(r, tp.anim));
        if (tp.goal && !tp.keepPos) r.yaw = angleLerp(r.yaw, standYaw(r, tp.goal), 1 - Math.exp(-dt * 6));
        // Someone standing where they would step out to: they wait at the spot a moment longer (a
        // few times at most, so someone who stays there can't hold them for good).
        if (tp.t <= 0 && tp.stepOut && (tp.waited ?? 0) < STEP_WAITS && stepOutTaken(r, tp.stepOut)) { tp.t = STEP_WAIT_S; tp.waited = (tp.waited ?? 0) + 1; }
        if (tp.t <= 0) {
          r.temp = null;
          const next = r.goal, go = () => { if (next && r.goal === next) walkTo(r, next); };
          // A break that ends because a course or a conference starts: they still wave before they go.
          if (next?.hidden && r.staff.training && r.staff.mood === 'away') training.leaving(r, undefined, go);
          else if (tp.back) go();
          // From a use spot in front of an item, straight back out first, then onward: never along
          // the item's front past whoever stands at its other spot.
          if (tp.stepOut && tp.goal && Math.hypot(r.pos.x - tp.goal.x, r.pos.z - tp.goal.z) < 0.3 && r.path.length) {
            const q = tp.stepOut;
            r.path = [{ x: q.x, z: q.z }, ...walkPath(office.nav(), q, r.path[r.path.length - 1]).slice(1)];
          }
          // Off the furniture the way they got on: back to the side they came from, then onward.
          if (tp.enter?.side && nearExit(r, tp.enter.side, tp.enter.item)) {
            const side = tp.enter.side;
            const rest = r.path.length ? walkPath(office.nav(), side, r.path[r.path.length - 1]) : [];
            r.path = [side, ...rest.slice(1)];
            r.exitFrom = tp.enter.item;
            r.exitSide = side;
          }
        }
      }
    } else if (r.goal) {
      if (r.goal.hidden) {
        if (!r.hidden) { r.hidden = true; c.root.visible = false; }
      } else {
        if (r.mode === 'enter') r.mode = 'placed';
        const g = r.goal;
        const d = Math.hypot(r.pos.x - g.x, r.pos.z - g.z);
        // Left away from their spot with no route (a pose that kept them where it caught them, a
        // goal that changed meanwhile): they walk back rather than glide there, once per goal.
        // One that walked and still stands short (no way in from here) tries again now and then
        // rather than gliding the rest of the way through the furniture.
        if (d > GLIDE_M && (r.walkedTo !== g || (!r.path.length && (r.rewalkT = (r.rewalkT ?? 0) - dt) <= 0))) { r.walkedTo = g; r.rewalkT = REWALK_S; walkTo(r, g); }
        if (r.path.length) stepWalker(r, dt, r.walkAnim);
        else {
          if (d > 0.05 && d <= GLIDE_M) r.pos.lerp(dir.set(g.x, 0, g.z), 1 - Math.exp(-dt * 8));
          // A tired person leaning on the desk gets their arms off it before the chair turns, and keeps
          // them off until it is back.
          c.rouse(!!r.face || (c.roused && turnedAway(r, g)));
          if (!r.face || !c.leaning) r.yaw = angleLerp(r.yaw, r.face?.yaw ?? g.yaw, 1 - Math.exp(-dt * 8));
          // With their desk still going up they sit back from it.
          c.setAnim(g.seated && office.waiting(r.seat) ? 'sit' : standAnim(r, g.anim));
        }
      }
    }
    c.setRingScale(c.seated ? 1.4 : 1);
    c.root.position.copy(r.pos);
    // Lying on a nap pod lifts the whole character onto it once they have arrived.
    if (r.temp?.lift && !r.path.length) {
      const en = r.temp.enter;
      // Up onto the item during the first half of the slide.
      const k = en ? Math.min(1, (2 * en.t) / ENTER_S) : 1;
      c.root.position.y = r.temp.lift * k * k * (3 - 2 * k);
    }
    c.root.rotation.y = r.yaw;
    // While a new office lowers in, its people come with it (and are hidden before it appears).
    const sy = office.shellY;
    if (sy === null) c.root.visible = false;
    else if (!r.hidden) { c.root.visible = !r.offstage; c.root.position.y += sy; }   // offstage: out of sight for a closing scene (ambition-scene.js)
    c.setHeadSteady(r.temp?.moment);
    c.update(dt);
  }

  function updateLeaver(r, dt) {
    r.leaveT += dt;
    const c = r.char;
    if (r.emoteT > 0) { r.emoteT -= dt; if (r.emoteT <= 0) c.setEmote(null); }
    const filmed = goodbyes.drives(r);
    if (filmed) goodbyes.drive(r, dt);
    else if (r.leaveT >= WAVE_S && !r.exitPath) {
      const d = office.current.zones.door;
      r.exitPath = true;
      walkTo(r, { x: d.x, z: d.z });
      r.speed = LEAVE_SPEED;
    }
    if (r.exitPath && r.path.length) stepWalker(r, dt, 'carry');
    else if (r.exitPath) {
      r.fade = (r.fade ?? 1) - dt * 2.5;
      const s = Math.max(0.001, r.fade);
      c.root.scale.setScalar(s);
      if (r.fade <= 0) return false;
    }
    c.root.position.copy(r.pos);
    c.root.rotation.y = r.yaw;
    c.update(dt);
    return true;
  }

  function updateLeds(dt) {
    blinkLeds(dt);
    office.drawLeds();
  }

  function blinkLeds(dt) {
    ledClock += dt;
    ledTime += dt;
    if (ledClock < 0.125) return;
    const t = ledTime;
    ledClock = 0;
    const leds = office.leds();
    const scene = incidents.lights(), outage = scene ? scene === 'red' : !!lastState?.outage && !firstAlarm.calm;
    const products = (lastState?.products ?? []).filter((p) => !p.killed).length;
    const rate = 0.6 + products * 0.45;
    for (const l of leds) {
      if (outage) l.mesh.material = Math.sin(t * 7 + l.phase * 0.2) > 0 ? ledMats.red : ledMats.redDim;
      else if (scene) l.mesh.material = scene === 'green' || (scene === 'flicker' && Math.sin(t * 40 + l.phase) > 0) ? ledMats.green : ledMats.dim;
      else {
        const v = Math.sin(t * rate * (1 + (l.phase % 3) * 0.37) + l.phase);
        l.mesh.material = v > 0.55 ? ledMats.dim : v < -0.93 ? ledMats.amber : ledMats.green;
      }
    }
  }

  // Standups: attendees gather in a loose ring (meeting room when the stage has one, otherwise
  // the whiteboard), speak their lines in turn, then return. Timings scale with game speed; at 4x
  // there is no gathering, only a quick emote at the desk.
  const GATHER = 2.2;
  let speed = 1;
  let standup = null;
  // Whether someone stands close enough to the standup ring for their chatter to talk over it.
  const nearStandup = (x) => !!standup && !!x && Math.hypot(x.pos.x - standup.at.x, x.pos.z - standup.at.z) < standup.quietR;
  function setSpeed(k) { speed = k; officeGrowth.setSpeed(k); training.setSpeed(k); growthScenes.setSpeed(k); }

  // Where a standup gathers: around the meeting table, else in front of the whiteboard, else on
  // open floor. Everyone faces the middle of the group.
  // The most open patch of floor: the walkable cell farthest from anything blocked.
  function clearing() {
    const nav = office.nav();
    const L = office.current.L;
    const { nx, nz, cell, blocked } = nav;
    let best = null, bestD = -1;
    for (let i = 1; i < nx - 1; i++) for (let k = 1; k < nz - 1; k++) {
      if (blocked[i + k * nx]) continue;
      let d = 99;
      for (let r = 1; r < 12 && d === 99; r++) {
        for (let di = -r; di <= r && d === 99; di++) for (let dk = -r; dk <= r; dk++) {
          if (Math.max(Math.abs(di), Math.abs(dk)) !== r) continue;
          const a = i + di, b = k + dk;
          if (a < 0 || b < 0 || a >= nx || b >= nz || blocked[a + b * nx]) { d = r; break; }
        }
      }
      if (d > bestD) { bestD = d; best = { x: -L.W / 2 + (i + 0.5) * cell, z: -L.D / 2 + (k + 0.5) * cell }; }
    }
    return best ?? { x: 0, z: 0 };
  }

  // Keeps a gathering indoors: the ring's center moves inward until every spot is inside the walls
  // with a margin. onFloor then moves each spot to the nearest point where a stander fits.
  function indoors(spots) {
    const L = office.current.L;
    const M = 0.6;
    for (let pass = 0; pass < 20; pass++) {
      let dx = 0, dz = 0;
      for (const p of spots) {
        if (p.x < -L.W / 2 + M) dx = Math.max(dx, -L.W / 2 + M - p.x);
        if (p.x > L.W / 2 - M) dx = Math.min(dx, L.W / 2 - M - p.x);
        if (p.z < -L.D / 2 + M) dz = Math.max(dz, -L.D / 2 + M - p.z);
        if (p.z > L.D / 2 - M) dz = Math.min(dz, L.D / 2 - M - p.z);
      }
      if (!dx && !dz) break;
      for (const p of spots) { p.x += dx; p.z += dz; p.cx += dx; p.cz += dz; }
    }
    return spots;
  }
  // Each spot moves to the nearest point with the body clear, a head's room off furniture and walls,
  // and a step from the spots already placed; with none in reach, to the nearest walkable point.
  function onFloor(spots) {
    const nav = office.nav();
    const placed = [];
    spots.forEach((p, i) => {
      const at = pickSpot(p, {
        candidates: [{ x: p.x, z: p.z }, ...spotRing(p, { radii: [0.2, 0.35, 0.5, 0.7, 0.9], count: 12 })],
        needs: ['clear', 'roomy', 'apart'],
        checks: {
          clear: (q) => !nav.isBlocked(q.x, q.z, BODY_R),
          roomy: (q) => nav.room(q.x, q.z) >= HEAD_LEAN_M,
          apart: (q) => !placed.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < RESPOND.seatClear),
        },
        score: (q) => Math.hypot(q.x - p.x, q.z - p.z),
        minScore: 0, fallback: () => nav.freePoint(p.x, p.z), debug: debugSpots, moment: 'standup', search: `ring${i}`,
      });
      Object.assign(p, { x: at.x, z: at.z });
      placed.push(p);
    });
    return spots;
  }

  // Where a standup gathers. A ring whose spots mostly land on furniture (a board with desks in
  // front of it) moves to the most open floor instead.
  function ringSpots(n, out = 0) {
    const nav = office.nav();
    const crowded = (spots) => spots.filter((p) => nav.isBlocked(p.x, p.z, 0.2)).length > spots.length * 0.25;
    let spots = ringSpotsRaw(n, null, out);
    if (crowded(indoors(spots))) spots = indoors(ringSpotsRaw(n, clearing()));
    return onFloor(spots);
  }

  // `out` widens the ring round a meeting table, so standers stay clear of people in its chairs.
  function ringSpotsRaw(n, at = null, out = 0) {
    const Z = office.current.zones;
    const spots = [];
    if (Z.meeting && !at) {
      const M = Z.meeting;
      const a = M.L / 2 + 0.5 + out, b = M.D / 2 + 0.5 + out;
      const c = Math.cos(M.rotY), sn = Math.sin(M.rotY);
      for (let i = 0; i < n; i++) {
        const lap = Math.floor(i / 8);
        const t = ((i % 8) / Math.min(8, n - lap * 8)) * Math.PI * 2 + 0.4 + lap * 0.4;
        const lx = Math.cos(t) * (a + lap * 0.6), lz = Math.sin(t) * (b + lap * 0.6);
        spots.push({ x: M.x + c * lx + sn * lz, z: M.z - sn * lx + c * lz, cx: M.x, cz: M.z });
      }
      return spots;
    }
    const w = at ? null : Z.whiteboard;
    const base = at ?? w ?? clearing();
    const yaw = w?.yaw ?? Math.PI;
    // The ring sits in front of the board so faces and the board stay visible.
    const r = Math.max(0.6, n * 0.17);
    const cx = base.x - Math.sin(yaw) * (w ? r * 0.7 : 0), cz = base.z - Math.cos(yaw) * (w ? r * 0.7 : 0);
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2 + 2.2;
      spots.push({ x: cx + Math.cos(t) * r, z: cz + Math.sin(t) * r, cx, cz });
    }
    return spots;
  }

  // In-person standups are staged only every few game weeks so the office is not always in a
  // meeting; the other weeks get a quick emote at the desks and one short spoken update.
  const STAGE_GAP_S = 165;          // real seconds of play between staged standups
  let playTime = 0;
  let lastStagedAt = -Infinity;
  let lastStagedWeek = -Infinity;
  let standupCount = 0;

  function deskStandup(lines) {
    for (const l of lines) {
      const r = recs.get(l.staffId), mark = l.text ? 'lightbulb' : r && silentMark(r.staff, isTired(r.staff));
      if (mark) emote(r, mark, 1.4);
    }
    // While a staged standup is still talking, the desk week stays silent so bubbles never overlap.
    if (speed >= 4 || standup) return;
    const said = lines.filter((l) => l.text).sort((a, b) => a.text.length - b.text.length)[0];
    if (said) speak(said.text, recs.get(said.staffId));
  }

  function startStandup(e, state) {
    // A spotlight owns the room's speech. Do not assemble a meeting that must wait silently for it, nor
    // one that an incident about to play, or playing, would break up.
    if (!office.current || spotlights.current() || incidents.waiting || alarmed()) return;
    const week = Number.isFinite(state?.week) ? state.week : standupCount;
    standupCount++;
    if (week < lastStagedWeek) { lastStagedWeek = -Infinity; lastStagedAt = -Infinity; }   // a new or loaded game
    // In person only now and then (by real play time, so speed doesn't change how often); a
    // standup still talking is never cut off by the next, and the weeks between stay at the desks. So does one
    // that would take the floor from the $1M check, or a new legend from their desk: the week after is the standup's.
    const stage = !standup && speed < 4 && playTime - lastStagedAt >= STAGE_GAP_S && !million.wanted && !ambition.wanted && !growthScenes.wanted;
    // Not someone at a workshop, nor anyone whose training card is still to come: a standup would keep them from
    // it. Nor anyone working on an outage.
    const fixing = responderIds(state);
    const here = (l) => { const r = recs.get(l.staffId); return r && !r.hidden && r.mode === 'placed' && !training.keeps(r.staff) && !fixing.has(r.id) ? r : null; };
    if (!stage) { deskStandup((e.lines ?? []).filter((l) => { const r = here(l); return r && !taken(r); })); return; }
    const lines = (e.lines ?? []).filter((l) => { const r = here(l); return r && !r.temp?.moment; });
    if (!lines.length) return;
    lastStagedWeek = week;
    lastStagedAt = playTime;
    // A speaker can take several turns, but occupies one place in the ring.
    const attendees = [...new Map(lines.map(l => [l.staffId, l])).values()];
    // At a meeting table (not on Low) attendees take its chairs, speakers first and in the chairs
    // facing the camera; anyone left over (everyone, on Low) stands round the table.
    const seats = !low() && office.current.zones.meeting?.seats?.length ? seatOrder(office.current.zones.meeting.seats) : [];
    const speaks = new Set(lines.filter((l) => l.text).map((l) => l.staffId));
    attendees.sort((a, b) => speaks.has(b.staffId) - speaks.has(a.staffId));
    const seated = attendees.slice(0, seats.length);
    const standing = attendees.slice(seats.length);
    const spots = [
      ...seated.map((l, i) => ({ seat: seats[i], x: seats[i].x, z: seats[i].z })),
      ...(standing.length ? (office.current.zones.meeting ? standersNear(office.current.zones.meeting, standing.length, seats.slice(0, seated.length)) : ringSpots(standing.length)) : []),
    ];
    // Speakers share out the best chairs among themselves and everyone else the other places, each group
    // so that its walks are shortest and don't cross.
    const best = Math.min(speaks.size, seated.length);
    const placeOf = matchSpots(attendees.map((l) => recs.get(l.staffId).pos), spots, (i, k) => i < best === k < best);
    const people = attendees.map((l, i) => {
      const r = recs.get(l.staffId);
      const sp = spots[placeOf[i]];
      labels.clearFor(r.char.root);
      if (sp.seat) {
        const st = sp.seat;
        const spot = { x: st.x, z: st.z, yaw: st.yaw, anim: 'sit' };
        // Reached from behind the chair, then a slide onto the seat (as onto a couch).
        const side = seatApproach(st);
        r.temp = { anim: 'sit', t: Infinity, goal: spot, standup: true, seat: true, enter: { t: 0, side } };
        walkTo(r, { ...side, yaw: st.yaw });
      } else {
        const spot = { x: sp.x, z: sp.z, yaw: Math.atan2(sp.cx - sp.x, sp.cz - sp.z), anim: 'idle' };
        r.temp = { anim: 'idle', t: Infinity, goal: spot, standup: true };
        walkTo(r, spot);
      }
      // They make for arriving within GATHER seconds (weeks are short) by jogging, but never faster than
      // a run: from far across a big office they come in late.
      let len = 0, px = r.pos.x, pz = r.pos.z;
      for (const q of r.path) { len += Math.hypot(q.x - px, q.z - pz); px = q.x; pz = q.z; }
      const need = Math.min(RUN, len / (GATHER / (speed >= 2 ? 2 : 1)));
      if (need > r.speed) { r.speed = need; r.walkAnim = need > 2 ? 'run' : 'walk'; }
      return { r };
    });
    const at = { x: spots.reduce((v, sp) => v + sp.x, 0) / spots.length, z: spots.reduce((v, sp) => v + sp.z, 0) / spots.length };
    const quietR = Math.max(0, ...spots.map((sp) => Math.hypot(sp.x - at.x, sp.z - at.z))) + STANDUP_QUIET_M;
    standup = { people, phase: 'gather', t: 0, speech: createStandupSpeech(lines), context: standupContext(state, e.lines), spoken: null, at, quietR };
    office.tuckMeetingChairs(true, seats.slice(0, seated.length).map((st) => st.chair));
  }

  // Standing places for those without a chair: free floor on widening rings round the table, clear of
  // the seats and each other, nearest ring first. Too few (a table boxed in by desks) falls back to
  // the usual ring.
  function standersNear(M, n, seats) {
    const nav = office.nav();
    const L = office.current.L;
    const c = Math.cos(M.rotY), sn = Math.sin(M.rotY);
    const yaw = rig?.yaw ?? Math.PI / 4, camX = Math.sin(yaw), camZ = Math.cos(yaw);
    const cands = [];
    for (let k = 0; k < 4; k++) {
      const a = M.L / 2 + 0.85 + k * 0.5, b = M.D / 2 + 0.85 + k * 0.5;
      const steps = 12 + k * 4;
      for (let i = 0; i < steps; i++) {
        const t = (i / steps) * Math.PI * 2 + k * 0.3;
        const lx = Math.cos(t) * a, lz = Math.sin(t) * b;
        const p = { x: M.x + c * lx + sn * lz, z: M.z - sn * lx + c * lz, cx: M.x, cz: M.z };
        if (Math.abs(p.x) > L.W / 2 - 0.6 || Math.abs(p.z) > L.D / 2 - 0.6 || nav.isBlocked(p.x, p.z, 0.25) || nav.room(p.x, p.z) < HEAD_LEAN_M) continue;
        // Standing between the camera and the table hides the people in its chairs.
        const toCam = ((p.x - M.x) * camX + (p.z - M.z) * camZ) / Math.hypot(p.x - M.x, p.z - M.z);
        cands.push({ p, score: k + Math.max(0, toCam) * 3 });
      }
    }
    cands.sort((u, v) => u.score - v.score);
    const taken = seats.map((st) => ({ x: st.x, z: st.z }));
    const out = [];
    for (const { p } of cands) {
      if (out.length === n) break;
      if (taken.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.6)) continue;
      taken.push(p);
      out.push(p);
    }
    return out.length === n ? out : ringSpots(n, 0.45);
  }

  // Meeting seats, best first: those whose sitter faces the camera most, so faces read.
  function seatOrder(seats) {
    const yaw = rig?.yaw ?? Math.PI / 4;
    return [...seats].sort((a, b) => Math.cos(b.yaw - yaw) - Math.cos(a.yaw - yaw));
  }

  // The meeting is over: they go in turn, whoever stands furthest out first, so nobody has to get past
  // someone who hasn't set off yet.
  function closeStandup() {
    const out = ({ r }) => Math.hypot(r.pos.x - standup.at.x, r.pos.z - standup.at.z);
    office.tuckMeetingChairs(false);
    standup.phase = 'leave';
    standup.t = 0;
    standup.leaving = [...standup.people].sort((a, b) => out(b) - out(a));
    standup.gap = Math.min(LEAVE_GAP_S, LEAVE_MAX_S / standup.leaving.length);
  }
  function leaveStandup(r) {
    if (!recs.has(r.id) || r.temp?.standup !== true) return;
    const tp = r.temp;
    r.temp = null;
    if (!r.goal || r.goal.hidden) return;
    walkTo(r, r.goal);
    // Out of a meeting chair the way they got in: back behind it first, then on to their spot.
    if (tp.seat && tp.enter.from && r.path.length) {
      const side = tp.enter.side;
      r.path = [side, ...walkPath(office.nav(), side, r.path[r.path.length - 1]).slice(1)];
    }
  }
  // Everyone still there goes at once.
  function endStandup() {
    office.tuckMeetingChairs(false);
    for (const { r } of standup.people) leaveStandup(r);
    standup = null;
  }
  // Something else needs them now: whoever is talking stops there.
  function breakUpStandup() {
    if (!standup) return;
    if (standup.spoken) labels.clearSpeech(standup.spoken.root, standup.spoken.text);
    endStandup();
  }
  // A scene the game has only once is waiting for the floor: one still gathering goes back, and one that has
  // begun ends after the line being said.
  function cutStandup() {
    if (standup?.phase === 'gather') endStandup();
    else if (standup?.phase === 'talk') standup.speech.cut();
  }

  function updateStandup(dt) {
    if (!standup) return;
    const st = standup;
    st.t += dt;
    // An attendee sent away follows the door goal instead of keeping the meeting's idle pose.
    for (const { r } of st.people) if (r.goal?.hidden && r.temp?.standup) { r.temp = null; labels.clearFor(r.char.root); }
    const live = st.people.filter((p) => recs.has(p.r.id) && !p.r.hidden && p.r.temp?.standup);
    if (!live.length) { endStandup(); return; }
    // At 4x and above the meeting is skipped: everyone goes back to what they were doing.
    if (speed >= 4) { breakUpStandup(); return; }
    if (spotlights.current()) return;
    if (st.phase === 'gather') {
      // Talking starts once most of the ring is in place; stragglers finish walking in.
      const arrived = live.filter((p) => !p.r.path.length).length;
      if (arrived >= Math.ceil(live.length * 0.6) || st.t > GATHER / (speed >= 2 ? 2 : 1)) { st.phase = 'talk'; st.t = 0; }
      return;
    }
    if (st.phase === 'talk') {
      st.speech.step(dt, l => {
        const r = recs.get(l.staffId);
        if (!r || r.hidden || !r.temp?.standup) return 'drop';
        // Nothing to say and nothing to show: the turn passes to the next person.
        if (!l.text && !silentMark(r.staff, isTired(r.staff))) return 'drop';
        return r.path.length || training.hushes(r) ? 'wait' : 'play';
      }, l => {
        const r = recs.get(l.staffId);
        if (l.text) {
          const text = standupText(l, st.context, lastState);
          const seconds = speak(text, r, { standup: true });
          if (seconds > 0) {
            st.spoken = { root: r.char.root, text };
            // The others in the ring turn to whoever is talking, for as long as the line shows.
            for (const { r: o } of st.people) if (o !== r && o.temp?.standup && !o.path.length) { faceToward(o, r); if (o.face) o.face.t = seconds; }
          }
          return seconds;
        }
        emote(r, silentMark(r.staff, isTired(r.staff)), B.standupSilenceSeconds);
        return B.standupSilenceSeconds;
      });
      if (st.speech.done) { st.phase = 'close'; st.t = 0; }
      return;
    }
    if (st.phase === 'close' && st.t > 0.3) closeStandup();
    if (st.phase === 'leave') {
      while (st.leaving.length && st.t >= st.gap * (st.people.length - st.leaving.length)) leaveStandup(st.leaving.shift().r);
      if (!st.leaving.length) standup = null;
    }
  }

  function refreshStandupContext() {
    if (!standup || standup.phase === 'leave' || !lastState) return;
    const revision = standupRevision(standup.context, lastState);
    if (!revision) return;
    const st = standup;
    if (st.spoken) labels.clearSpeech(st.spoken.root, st.spoken.text);
    const active = st.people.map(p => p.r).filter(r => recs.has(r.id) && !r.hidden && r.temp?.standup &&
      !['away', 'burnout', 'coasting'].includes(r.staff.mood) && !r.staff.remote && r.staff.assignment.type !== 'sabbatical');
    const texts = active.length > 1 ? [revision, 'What do we need to carry forward?', 'The facts, the next step, and who is checking it.'] : [revision];
    st.speech = createStandupSpeech(active.length ? texts.map((text, i) => ({ staffId: active[i % active.length].id, text })) : []);
    st.context = null; st.spoken = null;
    if (st.phase === 'close') { st.phase = 'talk'; st.t = 0; }
  }

  // paused: nothing moves, plans, or times out; people only breathe.
  // Furniture changed: walkers take a fresh path to where they were going, and anyone standing
  // where something now stands steps aside (sitters, people on a perk item, and leavers excepted).
  let navSeen = -1;
  function repath() {
    const nav = office.nav();
    for (const r of recs.values()) {
      if (r.hidden || r.mode !== 'placed' && r.mode !== 'enter') continue;
      // A dancer this near their spot already holds the floor round it: straight on in.
      const g = r.temp?.holdsFloor && r.temp.goal;
      if (r.path.length && g && Math.hypot(r.pos.x - g.x, r.pos.z - g.z) < HOLD_NEAR_M) { r.path = [{ x: g.x, z: g.z }]; continue; }
      if (r.path.length) { rewalk(r, nav); continue; }
      // In the chair for a moment (or sliding into it), whatever they were doing before it.
      if (r.char.seated && (r.temp?.claim || r.temp?.delay > 0)) continue;
      // A dancer stands inside the floor they hold (incentives.js), so stays put.
      if (r.temp?.enter || r.temp?.lift || r.temp?.holdsFloor || r.goal?.seated && Math.hypot(r.pos.x - r.goal.x, r.pos.z - r.goal.z) < 0.3) continue;
      if (nav.isBlocked(r.pos.x, r.pos.z, BODY_R)) stepOut(r, nav);
    }
    // Someone on their way out takes a fresh way to the door; one still waving goodbye where
    // something now stands (not at their own desk) sets off at once.
    for (const r of leavers) {
      if (r.exitPath && r.path.length) rewalkOut(r);
      else if (!r.exitPath && !(r.goal?.seated && Math.hypot(r.pos.x - r.goal.x, r.pos.z - r.goal.z) < 0.3) && nav.isBlocked(r.pos.x, r.pos.z, BODY_R)) r.leaveT = Math.max(r.leaveT, WAVE_S);
    }
  }

  // A fresh way to where a walker was going, at the pace they were going.
  function rewalk(r, nav) {
    const end = r.path[r.path.length - 1];
    const goal = r.temp?.goal && !r.temp.enter ? r.temp.goal : r.goal;
    const dest = goal && Math.hypot(goal.x - end.x, goal.z - end.z) < 0.9 ? goal : { x: end.x, z: end.z };
    const speed = r.speed, anim = r.walkAnim;
    // Someone still stepping off an item keeps going out by its side, the item still theirs.
    const exit = r.exitFrom && r.path.includes(r.exitSide) && nearExit(r, r.exitSide, r.exitFrom) ? { from: r.exitFrom, side: r.exitSide } : null;
    if (!exit) { r.exitFrom = null; r.exitSide = null; }
    walkTo(r, dest);
    if (exit) {
      const to = r.path[r.path.length - 1] ?? dest;
      r.path = [exit.side, ...walkPath(nav, exit.side, { x: to.x, z: to.z }).slice(1)];
      r.roundedAt = roundedAt;
      r.exitFrom = exit.from;
      r.exitSide = exit.side;
    }
    r.speed = speed; r.walkAnim = anim;
  }
  function rewalkOut(r) { walkTo(r, { ...office.current.zones.door }); r.speed = LEAVE_SPEED; }

  // A walker whose route went round the robot where it stood takes a fresh way once it moves off.
  function robotMoved() {
    const b = robotOut(), nav = office.nav();
    const gone = (r) => r.roundedAt && r.path.length && (!b || b.way.length || Math.hypot(b.x - r.roundedAt.x, b.z - r.roundedAt.z) > 0.3);
    for (const r of recs.values()) if (!r.hidden && (r.mode === 'placed' || r.mode === 'enter') && gone(r)) rewalk(r, nav);
    for (const r of leavers) if (r.exitPath && gone(r)) rewalkOut(r);
  }

  // The nearest point, in widening rings, where the whole body is clear.
  function clearOf(r, nav) {
    for (let d = 0.3; d < 3; d += 0.2) {
      for (let a = 0; a < 12; a++) {
        const q = { x: r.pos.x + Math.cos((a / 12) * Math.PI * 2) * d, z: r.pos.z + Math.sin((a / 12) * Math.PI * 2) * d };
        if (!nav.isBlocked(q.x, q.z, BODY_R)) return q;
      }
    }
    return nav.freePoint(r.pos.x, r.pos.z);
  }

  // Someone standing where the whole body is not clear walks out to the nearest point where it is.
  function stepOut(r, nav) {
    const p = clearOf(r, nav);
    r.path = [{ x: p.x, z: p.z }];
    if (r.temp) r.temp.goal = { ...r.temp.goal, x: p.x, z: p.z };
    else if (r.goal && !r.goal.seated) Object.assign(r.goal, r.goal && nav.isBlocked(r.goal.x, r.goal.z) ? p : {});
  }

  let frozen = false;
  function update(dt, { paused = false, moments: momentsToo = false } = {}) {
    if (!office.current) return;
    updateVoices(dt);
    refreshStandupContext();
    moments.releaseLetters();
    spotlights.update();
    if (growthGlow && !growthCast.some((r) => r.temp?.moment === 'growth')) growthGlow.visible = false;
    trace.t += dt;
    if (paused !== frozen) { frozen = paused; traceLine(null, paused ? 'freeze' : 'unfreeze', { decision: lastState?.pendingDecision?.eventId ?? null }); }
    // A spotlight just began: bubbles already up round it go, so only the moment's own lines follow.
    const spot = spotlights.current();
    if (spot && spot.key !== quietKey) {
      const at = spotlights.where();
      for (const r of recs.values()) if (r.temp?.moment || r.temp?.party || (at && Math.hypot(r.pos.x - at.x, r.pos.z - at.z) < QUIET_R) || onScreen(r)) clearForSpotlight(r);
    }
    quietKey = spot?.key ?? null;
    officeGrowth.update(dt, { paused });
    if (paused) {
      // An open decision ends a game session (its clock doesn't run while paused).
      if (lastState?.pendingDecision) game.update(0, lastState);
      // With a decision open (momentsToo), the moment it stages still plays: its actors, its
      // visitors and the moment camera. Everything else holds still.
      const staging = momentsToo && !!lastState?.pendingDecision;
      if (staging) {
        if (incentives.on) incentives.update(dt);
        moments.update(dt, lastState); momentCam.update(dt);
      }
      // Nothing else advances, but everyone is still drawn where they are (new arrivals included).
      for (const r of [...recs.values(), ...leavers]) {
        if (staging && (r.temp?.moment || r.temp?.party) && recs.has(r.id)) { updateRec(r, dt); continue; }
        r.char.root.position.copy(r.pos);
        if (r.temp?.lift && !r.path.length) r.char.root.position.y = r.temp.lift;
        r.char.root.rotation.y = r.yaw;
        if (!r.hidden) r.char.breathe(dt);
      }
      spreadOut(0);
      if (staging) updateMomentSpeech(dt);
      talkWhilePaused(dt, staging);
      // A face held through the pause (worry while a decision waits) still blends in.
      for (const r of heldFaces.keys()) {
        if (r.hidden || r.talkUntil > voiceT || (staging && (r.temp?.moment || r.temp?.party))) continue;
        r.char.faceOnly(dt);
      }
      announceFaces();
      // Furniture can be moved and sold while paused, and its lights go with it.
      office.drawLeds();
      return;
    }
    startGrowth();
    playTime += dt;
    holdWalkers = Math.max(0, holdWalkers - dt);
    runLater();
    speech.step(dt, lastState?.staff?.length ?? 0);
    if (office.navVersion !== navSeen) { navSeen = office.navVersion; repath(); }
    updateStandup(dt);
    updateFast(dt);
    perks.update(dt, lastState);
    pets.update(dt);
    robot.update(dt);
    robotMoved();
    radio.update(dt);
    game.update(dt, lastState);
    incentives.update(dt);
    interview.update(dt);
    launches.update(dt);
    goodbyes.update(dt);
    firstAlarm.update(dt);
    launchSigns.update(dt);
    moments.update(dt, lastState);
    training.update(dt);
    growthScenes.update(dt);
    if (growthScenes.wanted && standup?.people.some(({ r }) => growthScenes.awaits(r.id))) cutStandup();
    million.update(dt);
    ambition.update(dt);
    ambitionSteps.update(dt);
    nameplates.sync((id) => growthScenes.hidesPlate(id) || office.waiting(recs.get(id)?.seat));
    tiredDesks.update();
    if (spotlights.current()) stagedAt = playTime;
    updateResponders(lastState, dt);
    updateMomentSpeech(dt);
    momentCam.update(dt);
    for (const r of recs.values()) updateRec(r, dt);
    training.posed();
    growthScenes.posed();
    million.posed();
    ambition.posed();
    announceFaces();
    for (let i = leavers.length - 1; i >= 0; i--) {
      if (!updateLeaver(leavers[i], dt)) { disposeRec(leavers[i]); leavers.splice(i, 1); }
    }
    spreadOut(dt);
    updateLeds(dt);
  }

  // Picking: character proxies first, then racks.
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  // `within`: only what is nearer to the camera than this along the ray.
  function pick(clientX, clientY, camera, canvas, within = Infinity) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const proxies = [...recs.values()].filter((r) => !r.hidden).map((r) => r.char.pickProxy);
    const hit = raycaster.intersectObjects(proxies, false)[0];
    if (hit?.distance < within) return { kind: 'staff', id: hit.object.userData.staffId };
    const racks = office.current?.dyn.racks ?? [];
    const rh = raycaster.intersectObjects(racks, true)[0];
    if (rh?.distance < within) {
      let o = rh.object;
      while (o && !racks.includes(o)) o = o.parent;
      return { kind: 'rack', id: racks.indexOf(o) };
    }
    return { kind: null, id: null };
  }

  function positionOf(id) {
    return recs.get(id)?.pos ?? null;
  }

  function dispose() {
    if (typeof removeEventListener === 'function') removeEventListener('hitl:characterClick', onCharacterClick);
    if (typeof removeEventListener === 'function') removeEventListener('hitl:voice', onVoice);
    if (typeof removeEventListener === 'function') removeEventListener('hitl:ambient', onAmbient);
    spotlights.clear();
    officeGrowth.dispose();
    growthScenes.dispose();
    million.dispose();
    ambition.dispose();
    nameplates.dispose();
    growthGlow?.geometry.dispose(); growthGlow?.material.dispose();
    for (const r of recs.values()) disposeRec(r);
    for (const r of leavers) disposeRec(r);
    recs.clear();
    leavers.length = 0;
  }

  return {
    // A staff member's character (character.js), for the staging probe.
    charOf(id) { return recs.get(id)?.char ?? null; },
    faceCamera,
    // The desk staff member `id` sits at, or null.
    seatOf(id) { return recs.get(id)?.seat ?? null; },
    // Staff member `id` plays the monitor game at their desk for `seconds` (monitor-game.js).
    playGame(id, seconds, opts) { return game.start(recs.get(id), seconds, { keep: true, ...opts }); },
    get game() { return { session: game.session, schedule: game.schedule, shows: game.shows }; },
    // For checks and the scene dump: where someone is headed and why (read only).
    // The moment ownership trace: trace.on = true starts it; lines(n) are the last n entries.
    trace: {
      get on() { return trace.on; },
      set on(v) { trace.on = !!v; if (v) for (const r of recs.values()) traceRec(r); else trace.lines.length = 0; },
      lines(n = 50) { return trace.lines.slice(-n); },
      // Refusals and other notes from the moments module.
      note(id, what, detail) { traceLine(id, what, detail); },
    },
    walkOf(id) {
      const r = recs.get(id);
      if (!r) return null;
      const pt = (p) => p && { x: p.x, z: p.z, ...(p.yaw != null ? { yaw: p.yaw } : {}) };
      const t = r.temp;
      return {
        // at: where the walk has them; they are drawn up to a shoulder's width from it (spreadOut)
        mode: r.mode, hidden: !!r.hidden, at: pt(r.pos), anim: r.char.anim, pass: r.char.pass, speed: r.speed ?? null, path: r.path.map(pt),
        goal: r.goal && { ...pt(r.goal), key: r.goal.key ?? null, anim: r.goal.anim ?? null, seated: !!r.goal.seated, hidden: !!r.goal.hidden },
        temp: t && { anim: t.anim ?? null, t: t.t ?? null, delay: t.delay ?? 0, moment: t.moment ?? null, standup: !!t.standup, perk: t.perkKey ?? null, back: !!t.back, keepPos: !!t.keepPos, goal: pt(t.goal), by: r.tempBy },
      };
    },
    // Test hook: what a walker decided this frame (for checks and the studio's walker fact), or null
    // when they aren't walking. drift is followWalkers' hold-back, the other person and the step it
    // took back; wait is a hold (stepIn, aisle, cross or
    // stander) and how long it has lasted; narrow marks the route ahead too narrow for two.
    walkDebug(id) {
      const r = recs.get(id);
      if (!r || r.hidden || !r.path.length) return null;
      const h = heading(r);
      const n = (v) => +v.toFixed(4);
      return {
        path: r.path.map((p) => [n(p.x), n(p.z)]),
        target: [n(r.path[0].x), n(r.path[0].z)],
        heading: h ? [n(h.x), n(h.z)] : null,
        speed: r.speed ?? null,
        drift: r.drift ? { ...r.drift, step: r.drift.step?.map(n) ?? null } : { rule: null, other: null, step: null, refused: false },
        wait: r.wait ? { kind: r.wait.kind, timer: n(r.wait.timer) } : { kind: null, timer: 0 },
        narrow: r.narrow ?? [],
        robotHold: r.robotHold ? n(r.robotHoldT ?? 0) : 0,
        steppingAside: !!r.steppingAside,
        roundedAt: r.roundedAt ? [n(r.roundedAt.x), n(r.roundedAt.z)] : null,
      };
    },
    // Whether someone is in a seated pose (for checks).
    isSeated(id) { return !!recs.get(id)?.char.seated; },
    // Whether someone is in the office and drawn (not away, remote or gone).
    shown(id) { const r = recs.get(id); return !!r && !r.hidden && r.mode === 'placed'; },
    // Floor positions of everyone visible, for effects that react to where people are.
    positions() { const out = []; for (const r of recs.values()) if (!r.hidden) out.push(r.pos); return out; },
    // The same, of those on their feet and not on their way somewhere.
    standing() { const out = []; for (const r of recs.values()) if (!r.hidden && !r.char.seated && !r.path.length) out.push(r.pos); return out; },
    // The same, with those who are seated.
    still() { const out = []; for (const r of recs.values()) if (!r.hidden && !r.path.length) out.push(r.pos); return out; },
    // Everyone and everything on the floor that moves about: { x, z, path (the way ahead), seated, staged }.
    walkers() {
      const out = [], add = (x, z, path, seated = false, staged = false) => out.push({ x, z, path, seated, staged });
      for (const list of [recs.values(), leavers]) for (const r of list) if (!r.hidden) add(r.pos.x, r.pos.z, r.path, r.char.seated, !!r.temp?.stage);
      for (const b of pets.bodies()) if (!b.up) add(b.x, b.z, b.id.path);
      const bot = robotOut(), guest = moments.visitorState?.guest;
      if (bot) add(bot.x, bot.z, bot.way);
      for (const g of guest ? [guest, ...moments.guests] : moments.guests) add(g.pos.x, g.pos.z, g.path, g.state === 'seated', true);
      return out;
    },
    glanceAt,
    // Everyone drawn within r of (x, z) on the floor, but `except`:[{ char, d, x, z }] with d their distance
    // and (x, z) where they stand.
    charsNear(x, z, r, except = null) {
      const out = [];
      for (const o of recs.values()) {
        if (o.id === except || o.hidden || !o.char.root.visible) continue;
        const d = Math.hypot(o.pos.x - x, o.pos.z - z);
        if (d < r) out.push({ char: o.char, d, x: o.pos.x, z: o.pos.z });
      }
      return out;
    },
    // Checks: put someone in a temp and optionally set them walking across the office.
    catchFor(id, temp, { walk = false } = {}) {
      const r = recs.get(id);
      if (!r) return false;
      r.temp = temp ? { ...temp } : null;
      // The dilemma pose sweats for as long as it lasts.
      if (temp?.anim === 'dilemma') emote(r, 'sweat', Number.isFinite(temp.t) ? temp.t : 6);
      if (walk) { const d = office.current.zones.door; walkTo(r, office.nav().freePoint(d.x, d.z)); }
      return true;
    },
    endSpotlight() {
      const kind = spotlights.current()?.kind;
      if (kind) {
        momentSpeech.clear(kind);
        for (const r of recs.values()) labels.clearFor(r.char.root);
      }
      return spotlights.cut();
    },
    // While the monitoring desk still reads an incident as routine, its scene has yet to start.
    askHold: () => firstAlarm.active || ['full', 'through'].includes(incidents.watch ?? (!incidents.phase && playTime < misreadUntil ? incidents.kindOf({ outage: misreadOutage }) : null)),
    cardHold: () => moments.cardHold(lastState),
    // The player's own view at once, whatever moment the camera is on.
    giveViewBack() { momentCam.giveBack(); },
    officeGrowth, sync, handleEvents, update, pick, positionOf, dispose, setSpeed, perks, pets, robot, incentives, moments, training, growthScenes, million, ambition, ambitionSteps, spotlights, launches, goodbyes, firstAlarm, setCharacterShadows,
    get playTime() { return playTime; },
    // Test hook: stand a person at a floor point, idle, with no errand.
    standAt(id, x, z) {
      const r = recs.get(id);
      if (!r) return false;
      r.temp = { anim: 'idle', t: 30, goal: { x, z, yaw: 0, anim: 'idle' }, back: true };
      r.path = [];
      r.pos.set(x, 0, z);
      return true;
    },
    // Test hook: staff member `id` walks to the free floor nearest (x, z), then goes back to their spot.
    walkTo(id, x, z) {
      const r = recs.get(id);
      if (!r || r.hidden) return false;
      r.temp = null;
      walkTo(r, office.nav().freePoint(x, z));
      return true;
    },
    get standup() { return standup ? { phase: standup.phase, n: standup.people.length, i: standup.speech.index, at: { ...standup.at }, quietR: standup.quietR } : null; },
    get count() { return recs.size; },
    get leaverCount() { return leavers.length; },
    // Whether somebody who leaves has got up from this desk by now, or left already.
    upAndGone(id, deskId) {
      if (recs.has(id)) return false;
      const r = leavers.find((l) => l.id === id), seat = r && office.current.desks.find((d) => d.id === deskId)?.seat;
      if (!seat) return true;
      if (goodbyes.waiting?.who === id && goodbyes.waiting.back) return false;   // on the way back for their things
      return Math.hypot(r.pos.x - seat.x, r.pos.z - seat.z) > UP_M;
    },
  };
}
