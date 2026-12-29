import { YAK_HELPERS, YAK_CHECK } from './yak.js';
import {
  PLAY, PRE_UNTIL, PRE_DECISION, IN_OFFICE, DROP_UNSTAFFED, STAFF_IDLE, INCIDENT_ON_FLOOR, CHAT_HISTORY,
  BARE, CLEAN, STAGE_ONLY, YAK_ONLY, NO_CARD, CLEAR_CARDS, CLEAR_EARLY, DISMISS_AT, CHOOSE_WHEN, CLICK, CLICK_SEL, CLICK_STARTS, KEY,
  FOLLOW, SEATED, BEST_VIEW, CAMLOG, WAFFLE_SETUP, WAFFLE_ACTIONS, MARK_MOMENTS, NO_SAY, PIN_PACING, IDLE,
} from '../capture-manifest.js';

// Feature media: capture.js items (see scripts/capture-manifest.js for the item fields) with the files
// to make from each recording (`out`, see scripts/feature-media/render.mjs). Paths mirror where the files are
// used: img/ and media/ are the landing page's (humanintheloopgame-site), so a render drops straight
// into a checkout of it.
// Every shot plays through the real game loop: a bot plays a real game to the week before the moment
// (PRE_UNTIL, or an indexed moment with pre), and the game's own tick brings it live, card, freeze and
// staging as in play. Cards are answered by key. The camera glides (FOLLOW) or holds; clips log it
// every frame (CAMLOG) for scripts/reels/camstats.mjs.

// The HQ in the Agents era.
const HQ = "s.office.stage === 2 && s.era.id === 'agents'";
const STILL = (name, from, crop) => ({ path: `img/${name}.webp`, size: '1280x720', from, crop });
// A 1280x720 loop with a 1280x720 poster, as the landing page's event loops are.
const LOOP = (name, from, seconds, crop, crf) => ({ path: `media/loops/${name}.mp4`, size: '1280x720', from, seconds, webm: true, poster: `img/loops/${name}.webp`, crop, ...(crf ? { crf, webmCrf: crf + 12 } : {}) });
// The middle two thirds of the frame: a 1280x720 window of a 1920x1080 recording, at native pixels.
const MIDDLE = { x: 1 / 6, y: 1 / 6, w: 2 / 3, h: 2 / 3 };
// The opening seconds of a staged nod: queued cards closed, and the view turned to see the prop.
const OPEN = (props) => [...[0, 0.5, 1, 1.5].map((at) => ({ at, js: CLEAR_CARDS })), ...(props ? [1.5, 2, 2.5, 3].map((at) => ({ at, js: BEST_VIEW(props) })) : [])];
// Quarter turns of the view, as the rotate key makes them, run in setup so the warm-up settles them.
const TURN = (n) => `for (let i = 0; i < ${n}; i++) window.__hitlRender.rotateView(1);`;
// Which view an office shot opens on: desks face one way, so a turned view shows faces.
const FACES = { floor: 1, hq: 1 };
// The floating words over the office (speech, gains, banners), for a shot of the place itself.
const NO_LABELS = `(() => { const st = document.createElement('style'); st.textContent = '.hitl-lbl, .hitl-leads { display: none !important; }'; document.head.append(st); })()`;
// Where the people are, as { id, x, z } for everyone drawn.
const STAFF_AT = `(() => { const out = []; window.__hitlRender.scene.traverse((o) => { if (o.userData.staffId !== undefined) { const v = o.parent.getWorldPosition(new o.parent.position.constructor()); out.push({ id: o.userData.staffId, x: v.x, z: v.z }); } }); return out; })()`;
const MEAN = `((ps) => ps.length ? { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, z: ps.reduce((a, p) => a + p.z, 0) / ps.length } : undefined)`;
// The middle of the busiest patch of the office (the person with most others within reach), found
// once, offset by (dx, dz).
const DENSE_AT = (dx = 0, dz = 0) => ({ js: `(() => { const c = window.__dense ??= (() => { const ps = ${STAFF_AT}; let best; for (const p of ps) { const near = ps.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 3.5); if (!best || near.length > best.length) best = near; } return ${MEAN}(best ?? []); })(); return c && { x: c.x + ${dx}, z: c.z + ${dz} }; })()` });
// The staged scene's own centre, while one is up (a party, a dance).
const SCENE_AT = { js: '(window.__hitlRender.spotlights?.where?.() ?? undefined)' };
// The middle of the people working an outage, while there is one.
const RESPONDERS_AT = { js: `((ids) => ids ? ${MEAN}(${STAFF_AT}.filter((p) => ids.includes(p.id))) : undefined)(window.__HITL.state.outage?.responderIds)` };
// Everything in the office and nothing over it, from a real game played until `until`.
const OFFICE = (weeks, until, time = 'day', turns = 0) => ({
  query: `seed=1&speed=1&time=${time}`, warmup: 6,
  setup: `(async () => { await ${PLAY({ weeks, until, after: IN_OFFICE })}; ${STAGE_ONLY}; ${NO_LABELS}; ${TURN(turns)} })()`,
});

// The growth timelapse (eras section): one company, seed 5, grown by the balanced bot and then, from
// Consolidation, run by the automate-everything bot without hiring, so headcount peaks at HQ and then
// falls. Each stage is the game played to `week`, then shown live with nothing over the office.
// Each row ends with the office stage and the fewest and most people at work that tell its part of
// the story: the company grows until it has filled out HQ, then thins out there.
const GROWTH_STAGES = [['garage', 16, 'Classic', 0, 1, 4], ['floor', 138, 'Classic', 1, 8, 20], ['floor-full', 262, 'ChatGBT', 2, 20, 60], ['hq', 600, 'Consolidation', 2, 10, 20], ['late', 680, 'Consolidation', 2, 1, 12]];
// Page JS: whether a person is drawn, from the node carrying their staffId (an always hidden click
// target, so only its parents count).
const DRAWN = `((o) => { let v = o.parent; while (v && v.visible) v = v.parent; return !v; })`;
// The game is in the stage, era and size the row says, its people are drawn, and no visitor is in to
// make the room hold more people than the label counts.
const GROWN = (era, stage, least, most) => `(() => { const s = window.__HITL.state; const n = s.staff.filter((p) => p.mood !== 'away').length; let drawn = 0; window.__hitlRender.scene.traverse((o) => { if (o.userData.staffId !== undefined && ${DRAWN}(o)) drawn++; }); return !s.gameOver && s.office.stage === ${stage} && s.era.id === '${era.toLowerCase()}' && n >= ${least} && n <= ${most} && drawn > 0 && !window.__hitlRender.props.current().some((p) => p.prop === 'visitor_chair'); })()`;
// Where the camera looks at the start: the stage's own fitted view.
const VIEW0 = { js: '(window.__view0 ??= window.__hitlRender.view())' };
// The people's centre, for a tighter frame on a filled room.
const PEOPLE = { js: "(() => { let n = 0, x = 0, z = 0; window.__hitlRender.scene.traverse((o) => { if (o.userData.staffId !== undefined) { const v = o.parent.getWorldPosition(new o.parent.position.constructor()); x += v.x; z += v.z; n++; } }); return window.__people ??= (n ? { x: x / n, z: z / n } : null); })()" };
// The middle of the largest group of empty desks (desks with nobody seated within 1.2 m), found once,
// for a push-in that shows who's gone. Desk and seat positions come from their screen boxes projected
// onto the floor.
export const EMPTY_DESKS = { js: `(window.__emptyAt ??= (() => {
  const R = window.__hitlRender, T = R.THREE, s = window.__HITL.state, cam = R.camera, ray = new T.Raycaster(), floor = new T.Plane(new T.Vector3(0, 1, 0), 0);
  const ground = (r) => { if (!r) return null; ray.setFromCamera(new T.Vector2(((r.left + r.width / 2) / innerWidth) * 2 - 1, -(((r.top + r.height * 0.7) / innerHeight) * 2 - 1)), cam); const p = new T.Vector3(); return ray.ray.intersectPlane(floor, p) ? p : null; };
  const people = s.staff.map((p) => ground(R.screenRectOf({ kind: 'staff', id: p.id }))).filter(Boolean);
  const empty = s.office.placed.filter((i) => i.itemId === 'desk').map((i) => ground(R.screenRectOf({ kind: 'item', id: i.id }))).filter((d) => d && !people.some((p) => Math.hypot(p.x - d.x, p.z - d.z) < 1.2));
  if (!empty.length) return undefined;
  const near = (d) => empty.filter((e) => Math.hypot(e.x - d.x, e.z - d.z) < 2.5);
  const best = empty.reduce((a, d) => (near(d).length > near(a).length ? d : a));
  const g = near(best); return { x: g.reduce((t, d) => t + d.x, 0) / g.length, z: g.reduce((t, d) => t + d.z, 0) / g.length };
})())` };
const GROWTH_CAMERA = {
  garage: [{ at: 0, target: PEOPLE, zoom: 1.75 }],
  'floor-full': [{ at: 0, target: PEOPLE, zoom: 1.7 }],
  late: [{ at: 0, target: VIEW0, zoom: 1.25 }, { at: 1, target: VIEW0, zoom: 1.25 }, { at: 5.5, target: [-0.9, -4.8], zoom: 2.5, ease: 'inOut' }],
};
// lateHires: false plays the late eras without hiring, so attrition thins the office out.
export const GROW = (week, { lateHires = true } = {}) => `(async () => {
  const sim = await import('/src/sim/index.js');
  const b = await import('/src/sim/bots.js');
  const s = window.__HITL.state;
  while (s.week < ${week} && !s.gameOver) {
    const late = s.era.id === 'consolidation' || s.era.id === 'plateau';
    const bot = late ? 'automateAll' : 'balanced';
    const hold = late && ${!lateHires} ? s.candidates : null;
    if (hold) s.candidates = [];
    b.botDecide(bot, s); b.botTurn(bot, s);
    if (hold) s.candidates = hold;
    sim.tick(s);
  }
  b.botDecide(s.era.id === 'consolidation' || s.era.id === 'plateau' ? 'automateAll' : 'balanced', s);
  ${IN_OFFICE}
  ${STAGE_ONLY};
})()`;

// For FOLLOW: the centre of a staged prop's bounds, for a prop drawn away from its origin (on a wall).
const BOX = (prop) => `() => { const R = window.__hitlRender, T = R.THREE; const o = R.props.current().find((x) => x.prop === '${prop}')?.obj; return o ? new T.Box3().setFromObject(o).getCenter(new T.Vector3()) : null; }`;

// A camera target that eases toward `goal` (a js expression for a point, or undefined), so a walking
// group or a change of subject never jerks the frame.
const EASED = (goal) => ({ js: `((g) => { if (!g) return window.__eased; const e = window.__eased ??= { x: g.x, z: g.z }; e.x += (g.x - e.x) * 0.03; e.z += (g.z - e.z) * 0.03; return { x: e.x, z: e.z }; })(${goal})` });

// The decision card moved in from the screen's right edge and up, so a crop keeps a margin round
// it and the page's corner controls don't cover it.
const CARD_IN = `(() => { const st = document.createElement('style'); st.textContent = '#ui .modal.decision { translate: -180px -120px; } #ui .hud-card { translate: -20px -30px; }'; document.head.append(st); })();`;

// A staged decision opens at the snapshot the week before it, and the item answers the card itself, so the
// index filter never names the choice a bot made: bot or balance changes cannot take the game away.
const ANY_CHOICE = (q) => q.replace(/ --choice \d+/g, '');

// [name, event id and index filters, prop to follow, choice index to make, follow zoom (none: the game's
// wide view, for scenes on every screen)]. The big offices need a closer zoom than the garage.
const MOMENTS = [
  ['pizza', 'hackathon_week --stage floor --choice 0', 'pizza_boxes', 0, 2.8],
  // The all-hands screen on its floor stand: the camera holds on it, where the hammer goes through.
  ['hammer', 'open_plan_office --seed 10', '() => ({ x: -9.8, z: -6.25 })', 0, 3, 22],
  ['carrier', 'cat_request --choice 0', 'pet_carrier', 0, 2.8],
  // No follow zoom: the game's own moment camera frames these (it zooms further in the bigger offices).
  ['consultants', 'efficiency_consultants --seed 1 --choice 1', 'visitor_chair', 1],
  ['letter', 'hearing_summons --seed 1 --choice 0', 'envelope_thick', 0],
  // "Live with it" (the third answer) keeps the smoke up for 12 s after the card closes, so the fanning plays in it.
  ['fumes', 'coffee_machine_broke --stage floor --seed 2 --choice 0', '() => ({ x: -2.5, z: -5.5 })', 2, 3, 17],
  ['bridge-loan', 'bridge_loan --choice 0', 'screens_red', 0],
  ['ransomware', 'ransomware --stage garage --choice 0', 'screens_skull', 0],
  ['printer', 'printer_jam --stage floor --choice 0', 'printer_jammed', 0, 2.6, 27],
  // The card opens about 8 s into the visit, so this one is answered when it is up.
  ['user-test', 'first_user_test --choice 1', 'visitor_chair', 1, 2.6, 34],
  ['banner', 'banner_company --choice 1', 'banner_company', 0, 3.2],
  ['the-box', 'the_box --choice 1', 'box_poster', 0, 3.2],
  ['incubator', 'incubator_house --choice 0', 'house_sign', 0, 2.6],
];

// Moments the event index reaches in too few games to rely on: each is staged from a real game by scheduling its
// decision for the next week, so the game's own tick raises it with its card, freeze and staging.
const SCHEDULED = (eventId, weeks) => `${PLAY({ weeks, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE} s.scheduled.push({ id: 'sch_pin', week: s.week + 1, kind: 'event', payload: { eventId: '${eventId}', subjectId: null } });` })}; await ${PRE_DECISION(eventId, 12)}`;
// Notes the pinned decision when it is on screen, and fails the item at `at` if it never was. Once it is up,
// every entry still scheduled for it goes, so a second copy never raises it again after the card is answered.
const SEEN_GUARD = (eventId, length) => [
  ...Array.from({ length: 2 * length - 4 }, (_, i) => ({ at: 0.5 + i / 2, js: `(() => { const s = window.__HITL.state; if (s.pendingDecision?.eventId === '${eventId}') { window.__pinSeen = true; s.scheduled = (s.scheduled ?? []).filter((x) => x.payload?.eventId !== '${eventId}'); } })()` })),
  { at: length - 1.5, js: `(() => { if (!window.__pinSeen) console.error('capture: the ${eventId} decision never opened'); })()` },
];
// Fails the item unless the staged prop stood in the office at some point of the shot. A screens_* prop is
// drawn as a takeover of the screens, not as an object.
const PROP_GUARD = (prop, length) => [
  ...Array.from({ length: 2 * length - 4 }, (_, i) => ({ at: 0.5 + i / 2, js: `(() => { const P = window.__hitlRender.props; if (${prop.startsWith('screens_') ? `P.overlay === '${prop.slice(8)}'` : `P.current().some((p) => p.prop === '${prop}')`}) window.__propSeen = true; })()` })),
  { at: length - 1.5, js: `(() => { if (!window.__propSeen) console.error('capture: the ${prop} never stood in the office'); })()` },
];
// Fails the item unless its own scene played at some point, so a stored game that no longer raises it does
// not film an ordinary office. `playing` is page JS that holds while that scene does, and no other: one
// stored game can film more than one scene.
const SCENE_GUARD = (length, playing) => [
  ...Array.from({ length: 2 * length - 4 }, (_, i) => ({ at: 0.5 + i / 2, js: `(() => { if (${playing}) window.__shot = true; })()` })),
  { at: length - 1.5, js: `(() => { if (!window.__shot) console.error('capture: the scene never played'); })()` },
];
// Fails the item unless the page JS `holds` at second `at`. `why` goes into a quoted string: no apostrophes.
const MUST = (at, holds, why) => ({ at, js: `(() => { if (!(${holds})) console.error('capture: ${why}'); })()` });
// A staged prop is up, its middle falls inside `crop` of the frame (fractions, as an output's crop),
// and on screen it is at least `least` of the crop wide.
const SHOWN = (prop, crop = { x: 0, y: 0, w: 1, h: 1 }, least = 0) => `(() => { const R = window.__hitlRender, T = R.THREE; const o = R.props.current().find((p) => p.prop === '${prop}')?.obj; if (!o || !o.visible) return false; const box = new T.Box3().setFromObject(o); const v = box.getCenter(new T.Vector3()).project(R.camera); const x = (v.x + 1) / 2, y = (1 - v.y) / 2; const across = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (new T.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(R.camera).x + 1) / 2); return x >= ${crop.x} && x <= ${crop.x + crop.w} && y >= ${crop.y} && y <= ${crop.y + crop.h} && (Math.max(...across) - Math.min(...across)) / ${crop.w} >= ${least}; })()`;
// The stranger's chair (hidden while they sit at a desk) and both people hiding from them fall inside `crop`.
const VISIT_SHOWN = (crop) => `(() => { const R = window.__hitlRender, T = R.THREE; const inside = (p) => { const v = p.project(R.camera), x = (v.x + 1) / 2, y = (1 - v.y) / 2; return x >= ${crop.x} && x <= ${crop.x + crop.w} && y >= ${crop.y} && y <= ${crop.y + crop.h}; }; const chair = R.props.current().find((p) => p.prop === 'visitor_chair')?.obj; let hiding = 0; R.scene.traverse((o) => { if (o.userData.staffId !== undefined && ${DRAWN}(o) && R.walkOf(o.userData.staffId)?.temp?.moment === 'visitor' &&inside(o.parent.getWorldPosition(new T.Vector3()))) hiding++; }); return !!chair && inside(new T.Box3().setFromObject(chair).getCenter(new T.Vector3())) && hiding >= 2; })()`;
// Nothing in the current view stands in front of a staged prop.
const UNHIDDEN = (prop) => `(window.__hitlRender.probeViews('${prop}')?.[0].visible >= 0.95)`;
// At least `count` people have their heads inside `crop` and clear above the card with `button` on it.
const PEOPLE_ABOVE_CARD = (button, count, crop) => `(() => { const R = window.__hitlRender, T = R.THREE; const card = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '${button}' && b.getClientRects().length)?.closest('[class*="modal"], [class*="card"]'); if (!card) return false; const top = card.getBoundingClientRect().top / innerHeight; let n = 0; R.scene.traverse((o) => { if (o.userData.staffId === undefined || !${DRAWN}(o)) return; const v = o.parent.getWorldPosition(new T.Vector3()); v.y += 1; v.project(R.camera); const x = (v.x + 1) / 2, y = (1 - v.y) / 2; if (x >= ${crop.x} && x <= ${crop.x + crop.w} && y >= ${crop.y} && y <= top - 0.03) n++; }); return n >= ${count}; })()`;
const SEEN_ON_SCREEN = (selector) => `[...document.querySelectorAll('${selector}')].some((e) => e.getClientRects().length)`;
const SAYS = (words) => `document.body.innerText.includes('${words}')`;
// Somebody is acting in the named staged moment (walkOf(id).temp.moment).
const CAST_IN = (moment) => `window.__HITL.state.staff.some((p) => window.__hitlRender.walkOf(p.id)?.temp?.moment === '${moment}')`;
const IN_SCENE = (test) => `(() => { let found = false; window.__hitlRender.scene.traverse((o) => { found ||= (${test})(o); }); return found; })()`;
// What each pack still is there to show, which its camera target alone does not prove: a CRT desk, a
// medallion's face on the shelf, and the plaque (the dartboard shares its wall and is narrower).
const PACK_SHOWS = {
  // The desk itself is merged into one mesh; its tube screen stays its own.
  throwback: IN_SCENE("(o) => o.name.startsWith('crt_screen')"),
  'pack-medallions': IN_SCENE("(o) => o.geometry?.type === 'CircleGeometry' && Math.abs(o.geometry.parameters.radius - 0.085 * 0.78) < 0.001"),
  'rival-trophies': IN_SCENE("(o) => o.userData.movesOver && o.userData.span && Math.abs(o.userData.span.b - o.userData.span.a - 0.7) < 0.01"),
};
// A question already open in a snapshot holds the clock, so the week that brings the shot never ticks.
const ANSWER_FIRST = { at: 0.2, js: "(() => { const H = window.__HITL; if (H.state.pendingDecision) H.dispatch({ type: 'resolveDecision', choice: 0 }); })()" };
// Yak prompts the index reaches too rarely: a real game played into the situation that raises them (the weeks of
// low cash are held up, or the staff's meaning held down, each week while the look-ahead runs), stopping the
// week before the prompt opens. Everyone's is held, so that somebody is still in to ask.
const PINNED_PROMPTS = {
  coasting_check: `${PLAY({ weeks: 100, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE}` })}; await ${PRE_UNTIL({ weeks: 40, prep: "for (const q of s.staff) if (!q.founder && !q.remote && q.mood !== 'away') q.meaning = 25;", hit: `(c) => (c.chatPrompts ?? []).some((p) => p.kind === 'coasting_check' && !p.resolved)` })}`,
  lowcash_lunch: `${PLAY({ weeks: 100, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE}` })}; await ${PRE_UNTIL({ weeks: 16, prep: 's.cash = Math.min(s.cash, -1e6); s.lowCashWeeks = Math.max(s.lowCashWeeks, 1);', hit: `(c) => (c.chatPrompts ?? []).some((p) => p.kind === 'lowcash_lunch' && !p.resolved)` })}`,
};
const PINNED_EVENT = { 'bridge-loan': 'bridge_loan', fumes: 'coffee_machine_broke', consultants: 'efficiency_consultants', letter: 'hearing_summons', hammer: 'open_plan_office', ransomware: 'ransomware' };
// A game stored under scripts/feature-media/pins/, the state the week before the decision (fumes: with its card
// open), loaded through the game's own save. The clip's framing is written for that office, so the game is kept
// exactly as it was rather than replayed by a bot. `event` ({ eventId, subjectId }) schedules the decision for
// the next week with the subject it had, so the game's own tick raises it whatever the event roll does.
const PIN_LOAD = (name, event) => `(async () => {
  ${PIN_PACING}
  const res = await fetch('/scripts/feature-media/pins/${name}.snap');
  if (!res.ok) throw new Error('feature-media: no pinned game ${name}');
  const state = JSON.parse(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).text());
  ${event ? `if (!(state.scheduled ?? []).some((x) => x.payload?.eventId === '${event.eventId}')) state.scheduled = [...(state.scheduled ?? []), { id: 'sch_pin', week: state.week + 1, kind: 'event', payload: { eventId: '${event.eventId}', subjectId: ${JSON.stringify(event.subjectId)} } }];` : ''}
  const { saveGame } = await import('/src/save/save.js');
  if (!saveGame(state, localStorage)) throw new Error('feature-media: could not save pinned game ${name}');
  const r = window.__HITL.controls.continueGame();
  if (!r.ok) throw new Error('feature-media: the game refused pinned game ${name}: ' + (r.reason ?? ''));
  window.__HITL.setSpeed?.(1);
})()`;
const PINNED_MOMENTS = {
  'bridge-loan': SCHEDULED('bridge_loan', 176),
  fumes: PIN_LOAD('fumes'),
  consultants: PIN_LOAD('consultants', { eventId: 'efficiency_consultants', subjectId: null }),
  letter: PIN_LOAD('letter', { eventId: 'hearing_summons', subjectId: null }),
  hammer: PIN_LOAD('hammer', { eventId: 'open_plan_office', subjectId: 's2' }),
  ransomware: PIN_LOAD('ransomware-garage', { eventId: 'ransomware', subjectId: 'p72' }),
};

// [event id, find.js query, staged prop, follow zoom]: the staged decisions of docs/features/decisions.md.
const DECISION_PROPS = [
  ['hackathon', 'hackathon --choice 0', 'pizza_boxes'],
  ['team_offsite', 'team_offsite --choice 0', 'brochure'],
  ['no_show', 'no_show --choice 0', 'sticky_notes'],
  ['junior_overwhelmed', 'junior_overwhelmed --choice 0', 'sticky_notes'],
  ['pivot_pitch', 'pivot_pitch --choice 1', 'whiteboard_scrawl'],
  ['founder_burnout', 'founder_burnout --choice 0', 'mug_pile'],
  ['enterprise_rfp', 'enterprise_rfp --choice 0', 'binder'],
  ['onprem_bank', 'onprem_bank --choice 0', 'binder'],
  ['phishing_ceo', 'phishing_ceo --choice 1', 'gift_cards'],
  ['pet_mishap', 'pet_mishap --choice 0', 'cable_chewed'],
  ['cloud_bill', 'cloud_bill --choice 0', 'invoice', 5.5, true],
  ['coffee_wanted_corner', 'coffee_wanted_corner --choice 0', 'printout', 5.5, true],
  ['floor_next_door', 'floor_next_door --choice 0', 'tape_measure'],
  ['mission_test_support', 'mission_test_support --choice 0', 'printout', 5.5, true],
  ['moonshot_pitch', 'moonshot_pitch --choice 1', 'printout', 5.5, true],
  ['conference_expo', 'conference_expo --choice 1', 'printout', 5.5, true],
  ['ping_pong', 'ping_pong --choice 1', 'picture_pingpong', 5.5, true],
  // Props a choice leaves behind, opened at the week before the decision.
  ['rival_jab', 'rival_jab', 'sign_rival_copied', 5.5, true],
  ['alumni_reunion', 'alumni_reunion', 'old_sign', 5.5, true],
  ['mission_statement', 'mission_statement', 'mug_typo', 5.5, true],
  ['ai_summit_hackathon', 'ai_summit_hackathon', 'giant_cheque', 5.5, true],
  ['last_bet', 'last_bet', 'whiteboard_scrawl', 5.5, true],
];

// The interface keeps the full Yak folded until the small one's Reply is pressed. Safe to repeat.
const OPEN_YAK = "document.querySelector('.chat.yak')?.getClientRects().length || document.querySelector('#ui .hud-yak button')?.click()";

// The Yak reply prompt kinds of docs/features/yak.md (src/data/prompts.js).
const YAK_PROMPTS = ['strain_vent', 'incident_blame', 'launch_hype', 'rival_itch', 'project_late', 'agent_prs', 'newhire_lost', 'coasting_check', 'support_swamped', 'lowcash_lunch', 'desk_squeeze', 'office_full', 'junior_pr'];

// Decisions whose prop appears when a choice is made, not while the card is open.
// Each maps to the choice that leaves the prop; the moment is opened without a choice, since the save is
// from before the decision and the clip answers it.
const LEFT_BEHIND = new Map([['rival_jab', 0], ['alumni_reunion', 0], ['mission_statement', 0], ['ai_summit_hackathon', 1], ['last_bet', 0]]);

// Decisions whose prop is small: they open the game's own best view of it and scale the zoom with the office.
// Gags that resolve with no card in a player's game (an ev.quiet event): their item opens the pre-tick save with
// the quiet-events switch back on and shows what a player sees, the prop and its bubble, with no decision.
const QUIET_GAGS = new Set(['pet_mishap', 'conference_expo', 'ping_pong']);
const QUIET_ON =`Object.assign((await import('/src/sim/balance.js')).B.pacing, { quietEvents: true })`;
// Where the standing agent bots are thickest; the middle of the office until any are up.
const CROWD = `(() => {
  const R = window.__hitlRender, g = R.scene.getObjectByName('agents'), desks = new Set(window.__HITL.state.office.placed.map((p) => p.id));
  if (window.__crowd) return window.__crowd;
  const bots = R.agents.units.filter((u) => u.x !== undefined && u.k > 0.9 && !desks.has(u.id));
  const by = (a) => bots.filter((b) => Math.hypot(a.x - b.x, a.z - b.z) < 2.5).length;
  const v = (x, z) => g.localToWorld(new g.position.constructor(x, 0, z));
  if (bots.length < 8) return v(0, 0);
  const at = bots.reduce((a, b) => (by(b) > by(a) ? b : a));
  return window.__crowd = v(at.x, at.z);
})()`;
// A launch can land while a still is being set up, and its results card would cover the prop.
const NO_LAUNCH_CARD = `(() => { const st = document.createElement('style'); st.textContent = '#ui .modal.launch { visibility: hidden !important; }'; document.head.append(st); })()`;
const SMALL_PROP_DECISIONS = new Set(['no_show', 'junior_overwhelmed', 'founder_burnout', 'enterprise_rfp', 'phishing_ceo', 'alumni_reunion']);

// [item id, camera zoom, era the item needs] of the shop items shown in docs/features/office.md.
const ITEM_STILLS = [
  ['disk_duplicator', 3.2, 'preinternet'], ['retail_shelf', 3.2, 'preinternet'], ['dotcom_banner', 3.2, 'dotcom'],
  ['desk'], ['meeting_table'], ['whiteboard'], ['water_cooler'], ['plant'], ['bookshelf'], ['couch'], ['foosball'], ['ping_pong_table'],
  ['espresso'], ['plant_wall'], ['nap_pod'], ['arcade'], ['standing_desk'], ['whiteboard_wall'], ['library'], ['monitoring_wall'], ['noc'],
  ['office_robot'], ['server_rack'], ['trophy_case'], ['boombox'],
];

// The two-player tables are shot mid-game, at this second of running play.
const TABLE_SHOT = { foosball: 9, ping_pong_table: 9 };
// Notes when two people start playing the table, and fails the capture unless that game is still on at
// the shot: a game lasts at least 7 s.
const NOTE_PLAY = (itemId) => `addEventListener('hitl:propUse', (e) => { if (e.detail.itemId === '${itemId}' && e.detail.staffIds.length === 2) window.__playAt = window.__capture.now; });`;
const STILL_PLAYING = `if (!(window.__capture.now - window.__playAt < 7000)) throw new Error('capture: nobody is playing the table at the shot');`;
// Places a table on the free spot nearest the middle of the room, so both long sides are open to play from.
const PLACE_MID = (itemId) => `const { suggestPlacement } = await import('/src/sim/office.js');
      const rot = suggestPlacement(s, '${itemId}')?.rot ?? 0, cells = [];
      for (let x = 2; x < 14; x++) for (let y = 2; y < 12; y++) cells.push({ x, y });
      cells.sort((a, b) => Math.hypot(a.x - 7, a.y - 5) - Math.hypot(b.x - 7, b.y - 5));
      if (!cells.some((c) => H.dispatch({ type: 'placeItem', itemId: '${itemId}', x: c.x, y: c.y, rot }).ok)) throw new Error('no free spot for ${itemId}');`;

// A real game played to week 176 with the Incentives Program on and the ladder set to `reward`'s rung, then
// advanced to the week before the award (found by ticking a copy ahead): the first live week awards it.
const RUNG = (reward) => PLAY({ weeks: 176, after: `${IN_OFFICE}${CHAT_HISTORY}${DROP_UNSTAFFED}${STAFF_IDLE}
  s.policies.incentives = true;
  const { INCENTIVES } = await import('/src/data/incentives.js');
  s.flags.incentiveCount = window.__rung = INCENTIVES.filter((r) => r.id !== 'waffle_party').findIndex((r) => r.id === '${reward}');
  s.flags.incentiveWeek = s.week - (await import('/src/sim/balance.js')).B.incentiveEveryWeeks;
  const ahead = structuredClone(s); let weeks = 0, found = false;
  while (weeks < 12 && !found) { weeks++; const ev = sim.tick(ahead) ?? []; const hit = ev.find((e) => e.type === 'incentive' && e.reward === '${reward}'); found = !!hit; if (hit) window.__winner = hit.staffId; else b.botDecide('balanced', ahead); }
  if (!found) throw new Error('capture: no ${reward} award within 12 weeks');
  for (let i = 1; i < weeks; i++) { sim.tick(s); b.botDecide('balanced', s); }` });

// The world point of the person an incentive was staged for (window.__winner), for FOLLOW.
const WINNER = `() => { const R = window.__hitlRender; let o = null; R.scene.traverse((x) => { if (!o && x.userData.staffId === window.__winner) o = x.parent; }); return o ? o.getWorldPosition(new o.position.constructor()) : null; }`;

// The framed caricature the award hangs on either back wall (userData.at holds the picture's point and
// its wall), for FOLLOW. The look point sits a little under the picture, so the frame shows more wall
// below it than backdrop above.
const CARICATURE = `() => { const R = window.__hitlRender; let g = null; R.scene.traverse((x) => { if (!g && x.userData.at?.wall) g = x; }); if (!g) return null;
  const a = g.userData.at; return g.localToWorld(new g.position.constructor(a.x, a.y - 0.25, a.z)); }`;

// The balloons the award ties to the winner's desk top, for FOLLOW (a bunch standing on the floor is
// another moment's).
const BALLOONS = `() => { let o = null; window.__hitlRender.scene.traverse((x) => { if (!o && x.name === 'balloons' && x.position.y > 0.3) o = x; }); return o ? o.getWorldPosition(new o.position.constructor()) : null; }`;

// A look point that travels from one FOLLOW source to another over `seconds`, easing both ends.
const GLIDE = (a, b, seconds) => `() => { const to = (${b})(), g = window.__glide ??= { t0: window.__capture.now, from: (${a})() }; if (!to || !g.from) return to;
  const u = Math.min(1, (window.__capture.now - g.t0) / ${seconds * 1000}), k = u * u * (3 - 2 * u), mix = (p, q) => p + (q - p) * k;
  return { x: mix(g.from.x, to.x), y: mix(g.from.y ?? 0.4, to.y ?? 0.4), z: mix(g.from.z, to.z) }; }`;

// The winner without a height, so the camera looks at its usual height and their bubbles stay in frame.
const WINNER_ON_FLOOR = `() => { const p = (${WINNER})(); return p && { x: p.x, z: p.z }; }`;

// The rewards that leave something in the office: the camera stays on the winner while the award is
// announced over them, then moves to the thing itself. The first follow asks for height because it
// builds the camera tick the second one uses.
const AWARD_PROPS = { balloons: BALLOONS, caricature: CARICATURE };
const WINNER_THEN_PROP = (prop) => [...FOLLOW(WINNER_ON_FLOOR, 3.4, 0, 15.4, 0, true), ...FOLLOW(GLIDE(WINNER_ON_FLOOR, prop, 2), 3.4, 15.5, 22, 0, true)];

// The clock crawls once the session has started, so no week turns and no decision interrupts it. A
// paused clock would also freeze the screen, which runs on the sim's time.
const CRAWL = '(() => { window.__HITL.setSpeed?.(0.01); })()';
// The monitor the game runs on (the debug switch `?game=1` starts a session), for FOLLOW.
const GAME_DESK = `() => { const R = window.__hitlRender, g = R.game?.session; const sc = g && R.office.deskById(g.desk)?.screen; if (!sc) return null;
  const p = sc.getWorldPosition(new R.THREE.Vector3()); return { x: p.x, y: p.y, z: p.z }; }`;
// The camera's point for the recruiter's farewell: the person RECRUITER_NEXT picked, where they stood
// when their card opened (the office is frozen then), and once a colleague turns to watch them go
// (the first with the 'farewell' moment), the middle of the two. The leaver walks out of frame; the
// watcher and the desk stay in it.
const SUBJECT_HELD = `() => { const R = window.__hitlRender, s = window.__HITL.state;
  const at = (id) => { let o = null; R.scene.traverse((x) => { if (!o && x.userData.staffId === id) o = x.parent; }); if (!o) return null; const p = o.getWorldPosition(new o.position.constructor()); return { x: p.x, z: p.z }; };
  if (!window.__subjAt && window.__subj != null) { const a = at(window.__subj); if (!a || s.pendingDecision?.eventId !== 'poached_by_bigco') return a; window.__subjAt = a; }
  if (window.__by == null) window.__by = s.staff.find((p) => R.walkOf?.(p.id)?.temp?.moment === 'farewell')?.id;
  const a = window.__subjAt, b = window.__by != null ? at(window.__by) : null;
  return a && b ? { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 } : a; }`;
// Schedules the BigCo recruiter for next week about the senior with the most colleagues within 4 m (the
// farewell's reach), so the farewell has people to watch them go, and runs the clock until the card opens.
const RECRUITER_NEXT = `(() => { if (window.__subj) return; const R = window.__hitlRender, H = window.__HITL, s = H.state;
  const at = new Map(); R.scene.traverse((o) => { if (o.userData.staffId) at.set(o.userData.staffId, o.parent.getWorldPosition(new o.position.constructor())); });
  const near = (p) => s.staff.filter((q) => q.id !== p.id && at.has(q.id) && at.get(q.id).distanceTo(at.get(p.id)) < 4).length;
  const seniors = s.staff.filter((p) => p.seniority === 'senior' && !p.founder && at.has(p.id));
  if (!seniors.length) return;
  const who = seniors.reduce((a, b) => (near(b) > near(a) ? b : a));
  window.__subj = who.id;
  (s.scheduled ??= []).push({ id: 'sch_pin', week: s.week + 1, kind: 'event', payload: { eventId: 'poached_by_bigco', subjectId: who.id } });
  H.setSpeed?.(4); })()`;
// Any other decision that turns up first is answered with its first choice, as a player would.
const ANSWER_OTHERS = (eventId, from, to) => Array.from({ length: Math.round((to - from) * 2) }, (_, i) => ({ at: from + i / 2, js: `(() => { const H = window.__HITL, d = H.state.pendingDecision; if (d && d.eventId !== '${eventId}') H.dispatch({ type: 'resolveDecision', choice: 0 }); })()` }));

// A real game played to `until` and on until nobody is training, so no earlier return lands in the clip.
const TRAINEES = (weeks, until) => `(async () => { await ${PLAY({ weeks, until, after: `for (let i = 0; i < 6 && s.staff.some((p) => p.training); i++) sim.tick(s);
      ${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE}` })}; ${CLEAN}; ${NO_SAY};
      window.addEventListener('hitl:trainingCard', (e) => (window.__captureMarks ??= []).push({ t: 0, label: 'card ' + e.detail.phase + ' ' + (e.detail.size ?? '') + ' ' + performance.now().toFixed(0) })); })()`;
// The engineer with the most to gain is followed and sent on a real course.
const SEND_ON_COURSE = [
  { at: 0.2, js: `(() => { const H = window.__HITL, s = H.state; s.cash = Math.max(s.cash, 1e6);
        const sum = (p) => Object.values(p.skills).reduce((a, b) => a + b, 0);
        const who = s.staff.filter((p) => p.role === 'engineer' && !p.founder && !p.remote && p.mood !== 'away').sort((a, b) => sum(a) - sum(b))[0];
        if (!who) { console.error('capture: nobody to train'); return; }
        window.__winner = who.id; })()` },
  ...FOLLOW(WINNER, 2.6, 0.5, 12),
  { at: 1.5, js: `(() => { const r = window.__HITL.dispatch({ type: 'train', staffId: window.__winner, program: 'course' }); if (r && r.ok === false) console.error('capture: train refused: ' + r.reason); })()` },
];

// The landing page shows one company throughout, in the founding screen's blue: the default yellow reads
// as the interface's own color. It is set before an item's setup, so the office is dressed in it, and
// again after, for a setup that loads another game.
const PAGE_COMPANY = "(() => { const s = window.__HITL.state; s.companyName = 'Loopworks'; if (s.founding) s.founding.logoColor = '#4f8cff'; })()";
const forPage = (item) => {
  if (!/^(site|growth)-/.test(item.id)) return item;
  const own = item.setup ? `await (${item.setup.trim().replace(/;$/, '')});` : '';
  return { ...item, setup: `(async () => { ${PAGE_COMPANY}; ${own} ${PAGE_COMPANY}; })()` };
};

const ALL_ITEMS = [
  // The office, by stage and time.
  {
    // The hero: recorded at 4K with the tilt-shift off, so it stays crisp on large and HiDPI screens.
    // The camera drifts across the staff's centre and back along an eased path, so the loop's two
    // ends frame the same and the join shows no ghost. The still is taken from it.
    id: 'site-hero', title: 'Landing page hero: the HQ by day, and a drift over it', ...OFFICE(500, HQ, 'day', 3), seconds: 14.5, record: '3840x2160',
    camera: [{ at: 0, target: DENSE_AT(-0.8, 0.4), zoom: 2.8 }, { at: 7, target: DENSE_AT(0.8, -0.4), zoom: 2.8, ease: 'inOut' }, { at: 14, target: DENSE_AT(-0.8, 0.4), zoom: 2.8, ease: 'inOut' }],
    actions: [{ at: 0, js: 'window.__hitlRender.setTiltShift(false)' }, ...CLEAR_EARLY, ...CAMLOG(14.5)],
    // The stills are cut from the loop's own opening frame (0), not a later one: the site checks the
    // poster against the loop's first frame and refuses a page jump when the loop starts.
    screenshots: [0],
    out: [
      { path: 'img/hero.webp', size: '1920x1080', from: 0, quality: 88 },
      { path: 'img/hero-2560.webp', size: '2560x1440', from: 0, quality: 86 },
      { path: 'media/loops/hero.mp4', size: '1600x900', from: 0, seconds: 14, fps: 24, webm: true, xfade: 0.4, crf: 30, webmCrf: 40 },
      { path: 'media/loops/hero-2560.mp4', size: '2560x1440', from: 0, seconds: 14, fps: 24, webm: true, xfade: 0.4, crf: 31, webmCrf: 42 },
    ],
  },
  {
    // A celebration stands people up facing the camera, so faces read in daylight.
    id: 'site-still-closeup-day', title: 'Landing page: the people you hire', query: 'seed=1&speed=1&time=day', seconds: 6, warmup: 3, still: true, record: '3840x2160',
    setup: `(async () => { await ${PLAY({ weeks: 400, until: 's.office.stage === 0 && s.staff.length >= 5', after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE}` })}; ${CLEAN}; ${NO_SAY}; ${NO_LABELS}; })()`,
    actions: [...CLEAR_EARLY, { at: 1, js: `window.__HITL.emit([{ type: 'celebrate', cause: 'Launched' }])` }],
    camera: [{ at: 0, target: DENSE_AT(), zoom: 3.6 }], screenshots: [3],
    out: [{ path: 'img/closeup.webp', size: '1600x900', from: 3, crop: { x: 100 / 3840, y: 990 / 2160, w: 2080 / 3840, h: 1170 / 2160 } }],
  },
  {
    // The agents arriving: the Office Floor in the agents era with its dials off, then turned all the way up.
    id: 'office-agents', title: 'The office: agents at work', query: 'seed=10&speed=1&time=day', seconds: 14, warmup: 3,
    setup: `(async () => { await ${PLAY({ weeks: 600, until: "s.era.id === 'agents' && s.office.stage === 1", after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE} for (const fn of Object.keys(s.automation)) sim.dispatch(s, { type: 'setAutomation', fn, level: 0 }); s.cash = Math.max(s.cash, 1e8);` })}; ${CLEAN}; ${NO_CARD}; ${NO_SAY}; })()`,
    actions: [...CLEAR_EARLY, { at: 1.5, js: `(() => { for (const fn of Object.keys(window.__HITL.state.automation)) { const r = window.__HITL.dispatch({ type: 'setAutomation', fn, level: 1 }); if (r && r.ok === false) console.warn('agents: ' + fn + ' ' + r.reason); } if (!Object.values(window.__HITL.state.automation).some((a) => a.level > 0)) console.error('capture: no dial went up'); })()` }],
    // Held wide while they come up, then in on the bot with the most others round it.
    camera: [{ at: 0, target: [0, 0], zoom: 1.6 }, { at: 5, target: [0, 0], zoom: 1.6 }, { at: 9, target: { js: CROWD }, zoom: 5, ease: 'inOut' }],
    screenshots: [1, 5, 9, 13],
    out: [{ path: 'moments/agents.mp4', size: '1280x720', from: 0.5, seconds: 13, loop: 'none' }],
    publish: true,
  },
  {
    // Moving out of the garage: the game's own camera films it, so there is no camera path here.
    id: 'site-loop-move', title: 'Landing page loop: the office move', query: 'seed=1&speed=1&time=day', seconds: 14, warmup: 5, audio: true,
    setup: `(async () => { await ${PLAY({ weeks: 400, until: "s.office.stage === 0 && s.staff.length >= 5 && ((c) => { c.cash = 1e9; return sim.dispatch(c, { type: 'upgradeOffice' }).ok; })(structuredClone(s))", after: `${IN_OFFICE}${DROP_UNSTAFFED} s.cash = Math.max(s.cash, 1e6);` })}; ${CLEAN}; ${NO_SAY}; ${NO_CARD}; })()`,
    actions: [...CLEAR_EARLY, { at: 1.5, js: `(() => { const r = window.__HITL.dispatch({ type: 'upgradeOffice' }); if (r && r.ok === false) console.error('capture: move refused: ' + r.reason); })()` }, ...CAMLOG(14)],
    screenshots: [3, 4.5, 6, 8],
    out: [{ path: 'moments/move.mp4', size: '1280x720', from: 0.5, seconds: 8.5, loop: 'none' }],
  },
  {
    // The dancers at music night face the camera, so their faces read.
    id: 'site-still-closeup', title: 'Landing page: four faces at music night', query: 'seed=1&speed=1', seconds: 24, warmup: 0.5, still: true,
    setup: `(async () => { await ${PLAY({ weeks: 176, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE} sim.stageIncentive(s, 'music_night');` })}; await ${PRE_DECISION('music_night_genre', 16)}; ${CLEAN}; ${NO_LABELS}; })()`,
    actions: [{ at: 0, js: NO_SAY }, ...CLEAR_EARLY, ...CHOOSE_WHEN('music_night_genre', 0, 1, 20, 3), ...Array.from({ length: 19 }, (_, n) => ({ at: n + 4.5, js: CLICK('Onward') }))],
    camera: [{ at: 0, target: SCENE_AT, zoom: 5 }], screenshots: [21],
    out: [{ path: 'img/closeup.webp', size: '1600x900', from: 21, crop: { x: 500 / 1920, y: 185 / 1080, w: 1024 / 1920, h: 576 / 1080 } }],
  },
  {
    // The company's first launch, filmed by the game's own camera: no camera path here, so it stays on.
    id: 'site-loop-launch', title: 'Landing page: the first launch', query: 'seed=1&speed=1', seconds: 22, warmup: 0.5, audio: true,
    setup: `(async () => { await ${PRE_UNTIL({ weeks: 60, bot: 'balanced', hit: "(c, ev) => ev.some((e) => e.type === 'launch')" })}; ${CLEAN}; document.getElementById('clean-shot').textContent += ' #ui .modal.launch { visibility: hidden !important; }'; })()`,
    // The reviews card is never drawn, so it cannot flash half filled before it is closed. It and the
    // Marketing unlock are closed as soon as the film ends, which leaves the launch sign over the founders.
    actions: [...CLEAR_EARLY, ...[12.8, 13, 13.3, 13.6, 14, 14.5, 15, 16].map((at) => ({ at, js: `(() => { for (const b of document.querySelectorAll('button')) if (b.getClientRects().length && ['Nice!', 'Got it'].includes(b.textContent.trim())) b.click(); })()` })), ...CAMLOG(22)], screenshots: [11, 14, 16, 19],
    // The page's loop opens on the laptop going live beside the red button, so its still picture says
    // what the loop is about; the wide opening follows at the end.
    out: [{ path: 'moments/launch.mp4', size: '1280x720', from: 7, seconds: 11, loop: 'none' },
      { path: 'media/loops/launch.mp4', size: '1280x720', from: 7, seconds: 11, loop: 'none', wrap: 2.73, crf: 27, webm: true, webmCrf: 39, poster: 'img/loops/launch.webp' }],
  },
  {
    id: 'site-hq-night', title: 'Landing page: the HQ at night', ...OFFICE(500, HQ, 'night', FACES.hq), still: true,
    actions: CLEAR_EARLY, screenshots: [4],
    out: [{ path: 'img/hq-night.webp', size: '1600x900' }],
  },
  {
    id: 'site-floor', title: 'Landing page: the Office Floor', ...OFFICE(400, 's.office.stage === 1 && s.staff.length >= 12', 'day', FACES.floor), still: true,
    actions: CLEAR_EARLY, screenshots: [4],
    out: [{ path: 'img/floor.webp', size: '1600x900' }],
  },
  {
    id: 'site-garage', title: 'Landing page: the garage, two founders at their first desks', ...OFFICE(2, 'false'), warmup: 4, still: true,
    actions: CLEAR_EARLY, screenshots: [4],
    out: [{ path: 'img/garage.webp', size: '1600x900' }],
  },
  {
    // The office in its surroundings: the view as far out as the camera goes, on the HQ.
    id: 'site-outdoors', title: 'Landing page: the HQ and the streets around it', ...OFFICE(500, HQ), still: true,
    actions: CLEAR_EARLY, camera: [{ at: 0, target: VIEW0, zoom: 0.7 }], screenshots: [4],
    out: [{ path: 'img/outdoors.webp', size: '1600x900' }],
  },
  {
    id: 'site-lockdown', title: 'Landing page: lockdown, the call over the empty office', query: 'seed=1&speed=1', warmup: 1, still: true,
    setup: `(async () => { await ${PLAY({ weeks: 200, until: 's.lockdown', after: CHAT_HISTORY })}; ${BARE}; document.head.append(Object.assign(document.createElement('style'), { textContent: '.hitl-lbl.hitl-stat { display: none !important; }' })); })()`,
    actions: [...DISMISS_AT([0.1, 1, 2, 3, 4, 5, 6, 7, 8, 9]), ...CHOOSE_WHEN(null, 0, 1, 10, 2), MUST(9.9, `window.__HITL.state.lockdown && ${SEEN_ON_SCREEN('#ui .callgrid')}`, 'the call over the empty office is not up')], screenshots: [10],
    out: [{ path: 'img/lockdown.webp', size: '1920x1080', publishAs: 'lockdown' }], publish: true,
  },
  {
    // The live week launches the first product; a decision raised the same week is answered first.
    // The results card then waits out the UI's spacing after the last card (about 30 s of play).
    id: 'site-launch', title: 'Landing page: launch day reviews', query: 'seed=33&speed=1', warmup: 0.5, still: true,
    setup: `(async () => { await ${PRE_UNTIL({ weeks: 120, bot: 'balanced', hit: "(c, ev) => ev.some((e) => e.type === 'launch')" })}; ${BARE}; ${NO_LABELS}; })()`,
    // The camera aims past the team, so they sit above the card with the company sign beside them.
    camera: [{ at: 0, target: { js: `((m) => m && { x: m.x + 2.2, z: m.z + 2.2 })(${MEAN}(${STAFF_AT}))` }, zoom: 1.6 }],
    actions: [...DISMISS_AT([0.1, 0.6, 1.5, 3, 4, 5, 6, 8, 10], { escape: false }), ...CHOOSE_WHEN(null, 0, 1, 20, 2), MUST(43.9, PEOPLE_ABOVE_CARD('Nice!', 2, { x: 160 / 1920, y: 80 / 1080, w: 1600 / 1920 }), 'the team is not showing above the launch card')],
    screenshots: [44],
    // 16:10, the shape of the page's card, so it shows the whole picture.
    out: [{ path: 'img/launch.webp', size: '1920x1200', crop: { x: 160 / 1920, y: 80 / 1080, w: 1600 / 1920, h: 1000 / 1080 } }],
  },

  // Event loops: the office in motion, no side panels.
  {
    // The week before an era turns, from the index: the office redresses itself live. The era card is
    // hidden so the redress shows.
    id: 'site-loop-era', title: 'Landing page loop: an era arrives', query: 'seed=1&speed=1', moment: 'era --era agents --stage hq --snapshot', seconds: 16, warmup: 0.5,
    setup: `(() => { ${CLEAN}; document.getElementById('clean-shot').textContent += ' #ui .announce-back.docked { display: none !important; }'; })()`,
    actions: [ANSWER_FIRST, ...DISMISS_AT([2, 3, 4, 5, 6, 8, 10], { escape: false }), MUST(10, "window.__HITL.state.era.id === 'agents'", 'the era never arrived'), ...CAMLOG(16)], screenshots: [4, 8, 12],
    out: [LOOP('era', 5, 6.1)],
  },
  {
    // The feature inventory's era arrival: the same moment with the era card kept, so the card, the cheer
    // and the redress all show; the card is read and then closed, leaving the redressed office.
    id: 'era-arrival', title: 'Era arrival: the card, then the office redresses', query: 'seed=1&speed=1', moment: 'era --era chatgbt --stage floor --snapshot', seconds: 19, warmup: 0.5,
    setup: `(() => { ${CLEAN}; })()`,
    actions: [ANSWER_FIRST, MUST(11, "window.__HITL.state.era.id === 'chatgbt' && [...document.querySelectorAll('#ui button')].some((b) => b.getClientRects().length && b.textContent.trim() === 'Onward')", 'the era card is not up'), { at: 15, js: CLICK('Onward') }, ...CAMLOG(19)], screenshots: [6, 11, 17],
    out: [{ path: 'era-arrival.mp4', size: '1280x720', from: 4, seconds: 14, loop: 'none' }], publish: true,
  },
  {
    // A real incident on the Office Floor: the alarm, and the nearest people run to the servers. A
    // decision the same week freezes the office, so it is answered quickly.
    id: 'site-loop-incident', title: 'Landing page loop: an incident', query: 'seed=11&speed=1', seconds: 22, warmup: 0.5,
    setup: `(async () => { await ${PRE_UNTIL({ weeks: 500, hit: INCIDENT_ON_FLOOR, prep: IN_OFFICE })}; ${CLEAN}; })()`,
    actions: [...CLEAR_EARLY, ...DISMISS_AT([3, 5, 7, 9, 11, 13, 15, 17, 19], { escape: false }), ...CHOOSE_WHEN(null, 1, 1, 22, 0.5), ...CAMLOG(22)],
    screenshots: [14, 17, 20],
    camera: [{ at: 0, target: EASED(`${RESPONDERS_AT.js} ?? ${DENSE_AT().js}`), zoom: 2.3 }],
    // The loop starts once the follow camera has settled on the responders, so both ends of the join
    // show the same view.
    out: [LOOP('incident', 13.5, 7, undefined, 27)],
  },
  {
    // A real seed grown to the Office Floor, where there is room for one: bots never buy a meeting
    // table on their own (it is not in their decor list), so this places it the way a player would,
    // then forces daily standups on. The next one gathers everyone round it live.
    id: 'site-loop-meeting', title: 'Landing page loop: a standup round the meeting table', query: 'seed=26&speed=1', seconds: 30, warmup: 0.5,
    setup: `(async () => { await ${PLAY({
      weeks: 300, until: 's.office.stage >= 1 && s.staff.length >= 8',
      after: `${IN_OFFICE}
        { const { suggestPlacement } = await import('/src/sim/office.js');
          if (!s.office.placed.some((p) => p.itemId === 'meeting_table')) { const spot = suggestPlacement(s, 'meeting_table'); if (spot) window.__HITL.dispatch({ type: 'placeItem', itemId: 'meeting_table', x: spot.x, y: spot.y, rot: spot.rot }); } }
        window.__HITL.dispatch({ type: 'setPolicy', id: 'async_standups', on: false });
        window.__HITL.dispatch({ type: 'setPolicy', id: 'daily_standups', on: true });`,
    })}; ${CLEAN}; })()`,
    // The week the table is placed can raise a decision (a poaching offer, say) that holds the office still
    // under its card: answer whichever one it is in the first seconds.
    actions: [...CLEAR_EARLY, ...CHOOSE_WHEN(null, 0, 0.3, 26, 0.4), ...DISMISS_AT([2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18], { escape: false }), ...CAMLOG(26)],
    screenshots: [8.5, 12, 15, 18],
    // Everyone is seated by 10s and the exchange over the table follows from about 16s. The loop takes
    // the stretch after the trend chip has left the crop's edge. Cropped on the table (it sits in a back
    // corner, so the full frame reads as mostly empty), with room above for the speech bubbles.
    out: [LOOP('meeting', 21, 7, { x: 950 / 1920, y: 240 / 1080, w: 800 / 1920, h: 450 / 1080 })],
  },
  {
    id: 'site-loop-waffle', title: 'Landing page loop: the Waffle Party', query: 'seed=1&speed=1', seconds: 30,
    setup: `(async () => { await ${WAFFLE_SETUP}; ${CLEAN}; })()`, actions: [{ at: 0, js: NO_SAY }, ...WAFFLE_ACTIONS(30), ...[16.5, 19.5].map((at) => MUST(at, "window.__hitlRender.spotlight()?.kind === 'waffle_party'", 'no party during the loop')), ...CAMLOG(30)], screenshots: [12, 16, 20, 24],
    camera: [{ at: 0, target: SCENE_AT, zoom: 2.6 }],
    out: [LOOP('waffle', 16, 4.2, MIDDLE, 28)], publish: true,
  },
  {
    // Music night is made the next reward, and the live week raises its genre decision; the first
    // genre is picked by key and the dance break plays.
    id: 'site-loop-music', title: 'Landing page loop: music night', query: 'seed=1&speed=1', seconds: 40, warmup: 0.5,
    setup: `(async () => { await ${PLAY({ weeks: 176, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE} sim.stageIncentive(s, 'music_night');` })}; await ${PRE_DECISION('music_night_genre', 16)}; ${CLEAN}; })()`,
    actions: [{ at: 0, js: NO_SAY }, ...CLEAR_EARLY, ...CHOOSE_WHEN('music_night_genre', 0, 1, 20, 3), ...Array.from({ length: 36 }, (_, i) => ({ at: i + 4.5, js: CLICK('Onward') })), ...[19.5, 22.5].map((at) => MUST(at, "window.__hitlRender.spotlight()?.kind === 'music_night'", 'no music night during the loop')), ...CAMLOG(40)],
    screenshots: [16, 20, 24, 28],
    camera: [{ at: 0, target: SCENE_AT, zoom: 2.6 }],
    out: [LOOP('music', 19, 4.2, MIDDLE, 30)], publish: true,
  },
  {
    // Every monitor shows the ransom skull while the decision is open; the office holds still under
    // the card, so the camera sits on one person at their desk. The window keeps the card out.
    id: 'site-loop-ransomware', title: 'Landing page loop: ransomware on every screen', query: 'seed=9&speed=1', seconds: 14, warmup: 6.5,
    setup: `(async () => { await ${PIN_LOAD('ransomware-floor', { eventId: 'ransomware', subjectId: 'p169' })}; ${BARE}; })()`, actions: [{ at: 0, js: NO_SAY }, ...FOLLOW(SEATED, 3.2, 0, 14, -320), ...CAMLOG(14), ...[5, 7, 9.1].map((at) => MUST(at, `window.__hitlRender.props.overlay === 'skull'`, 'no ransom skull on the screens'))], screenshots: [3, 6, 9],
    out: [LOOP('ransomware', 5, 4.2, { x: 0, y: 1 / 6, w: 2 / 3, h: 2 / 3 }, 27)],
  },
  {
    // Turning the view, not a cut: an establishing hold, a quarter turn right, a hold on the new
    // side, then back left to the start, so the loop's two ends frame the same. Nothing over the office.
    id: 'site-loop-rotate', title: 'Landing page loop: turning the view', ...OFFICE(500, HQ), seconds: 10,
    actions: [
      ...CLEAR_EARLY,
      { at: 2.2, js: 'window.__hitlRender.rotateView(1)' },
      { at: 6.0, js: 'window.__hitlRender.rotateView(-1)' },
      ...CAMLOG(10),
    ],
    screenshots: [1, 3, 5, 9],
    out: [LOOP('rotate', 0, 9.5)],
  },
  // The early-era starts for the landing page's Eras section: a stored game from each era, side panels hidden,
  // the office as the era dresses it. Each fails its guard when the game is not in the era it was stored in.
  ...[
    ['preinternet', 'era-inventory', 'preinternet', 5, 2.1],
    ['dotcom', 'era-float', 'dotcom', 5, 2.1],
    // The Y2K still is a close-up on the wall clock and chart; the Web 2.0 office is cropped to its staff (the
    // camera's zoom stops short of that in an office this big).
    ['y2k', 'era-y2k', 'dotcom', 13.5, 2.1, { x: 0.46, y: 0.03, w: 0.46, h: 0.46 }],
    ['people', 'era-y2k', 'dotcom', 5, 3.1],
    ['web2', 'era-web2', 'web2', 5, 1.5, { x: 0.40, y: 0.24, w: 0.52, h: 0.52 }],
  ].map(([name, pin, era, at, zoom, crop]) => ({
    id: `site-still-era-${name}`, title: `Landing page: ${name} era office`, query: 'seed=7&speed=1&eras', still: true, warmup: 0.5, seconds: at + 1.5,
    // The room shots keep the default view, where the era's wall dressing is; the clothes shot turns for faces.
    setup: `(async () => { await ${PIN_LOAD(pin)}; ${CLEAN}; ${TURN(name === 'people' ? 2 : 0)} if (window.__HITL.state.era.id !== '${era}') console.error('capture: not in the ${era} era'); })()`,
    actions: [...Array.from({ length: 20 }, (_, i) => ({ at: i + 0.2, js: CLEAR_CARDS })), ...CHOOSE_WHEN(null, 0, 1, 30, 3)],
    // The camera eases to the middle of the staff, as the game's own moment camera does.
    camera: [{ at: 0, target: { js: `(() => { let n = 0, x = 0, z = 0; window.__hitlRender.scene.traverse((o) => { if (o.userData.staffId !== undefined) { const v = o.parent.getWorldPosition(new o.parent.position.constructor()); x += v.x; z += v.z; n++; } }); return window.__people ??= (n ? { x: x / n, z: z / n } : null); })()` }, zoom }],
    screenshots: [at],
    out: [{ path: `img/eras/${name}.webp`, size: '1600x900', ...(crop ? { crop } : {}), publishAs: `site-still-era-${name}` }],
    publish: true,
  })),
  {
    // A real game played by the squads bot (src/sim/bots.js), which forms squads once they unlock
    // and posts them to projects, so cohesion has time to build. Staff opens straight to the tab.
    id: 'site-still-squads', title: 'Landing page: the Squads tab in Staff', query: 'seed=8&speed=0', still: true, warmup: 0.5,
    setup: `(async () => { await ${PLAY({ weeks: 400, bot: 'squads', until: 's.squads.length >= 2 && s.squads.some((q) => q.cohesion >= 0.5)', after: IN_OFFICE })}; ${BARE}; })()`,
    actions: [...CLEAR_EARLY, { at: 3.3, js: KEY('t', 'KeyT') }, { at: 4, js: CLICK_STARTS('Squads') }, MUST(4.5, SAYS('Cohesion'), 'the Squads tab is not open')],
    screenshots: [4.6],
    // Close on the People panel, about half the width so it reads at page size, with a strip of the office
    // beside it. It starts above the panel's header and ends below the second squad's members. 16:10, as
    // the page's feature cards show it.
    out: [{ path: 'img/squads.webp', size: '1280x800', crop: { x: 858 / 1920, y: 105 / 1080, w: 1062 / 1920, h: 664 / 1080 }, publishAs: 'site-still-squads' }], publish: true,
  },

  {
    // Automate it, and live with it: a stored Agents-era HQ run by the automate-everything bot, the week before
    // the runaway cloud bill. The office holds still under the card (the bill), so the camera pushes in on the hot rack.
    id: 'site-loop-automation', title: 'Landing page loop: the runaway cloud bill and the hot rack', query: 'seed=6&speed=1', seconds: 22, warmup: 0.5,
    setup: `(async () => { await ${PIN_LOAD('cloud', { eventId: 'agent_runaway_spend', subjectId: null })}; ${BARE}; ${NO_SAY}; ${CARD_IN} })()`,
    actions: [...CLEAR_EARLY, { at: 0, js: MARK_MOMENTS }, ...CAMLOG(22), ...[10, 14, 18, 21].map(at => ({ at, js: `(() => {
      const s = window.__HITL.state, R = window.__hitlRender;
      const card = document.querySelector('#ui .modal.decision, #ui .hud-card:not([hidden])');
      if (s.gameOver || s.pendingDecision?.eventId !== 'agent_runaway_spend' || s.pendingDecision.stage?.prop !== 'rack_hot' || !R.props.current().some(p => p.prop === 'rack_hot') || !card?.getClientRects().length || !card.innerText.includes('The cloud bill has feelings')) throw new Error('capture: runaway cloud bill and hot rack must be up in a live office');
    })()` }))],
    // The camera holds still on the rack, so the loop's two ends frame the same.
    // The rack's bounds grow with its smoke, so the aim point is taken once, when it appears.
    camera: [{ at: 0, target: { js: `(window.__rackAt ??= (${BOX('rack_hot')})() ?? undefined)` }, zoom: 2.8 }],
    screenshots: [10, 14, 18],
    // Cropped round the smoking rack and the bill card, from after the incident footer has left
    // the card (so the blend at the loop point never changes the card) and people have stopped walking.
    out: [{ ...LOOP('automation', 16.5, 4.3, { x: 624 / 1920, y: 254 / 1080, w: 1296 / 1920, h: 810 / 1080 }, 29), size: '1280x800', xfade: 0.8 }],
  },

  // New on the page: Yak, the Office Space nods, and decisions you can see.
  {
    // A meme posted mid-outage backfires: 😬 reactions and the team's replies under it, in #random.
    // The large Yak keeps the game running (the maximised one pauses it). A stored game, the week before an
    // outage on the Office Floor, so the replies arrive in time for the still.
    // Recorded at 4K, so the crop round the meme and its replies stays at native pixels.
    id: 'site-yak-backfire', title: 'Landing page: a meme mid-outage, and the replies', query: 'seed=2&speed=1', warmup: 0.5, still: true, record: '3840x2160',
    setup: `(async () => { await ${PIN_LOAD('yak-outage')}; const s = window.__HITL.state; ${CHAT_HISTORY} ${IDLE}; ${YAK_ONLY}; ${YAK_HELPERS} })()`,
    actions: [
      ...CLEAR_EARLY, ...DISMISS_AT([4, 5, 6, 12, 18, 24, 28, 30, 31, 32, 32.5, 32.9], { escape: false }),
      // The launch results card (its button reads "Nice!") can land any time after the first 30 s of play.
      ...[36, 40, 44, 48, 52, 56, 58, 59, 59.4, 59.8].map((at) => ({ at, js: CLEAR_CARDS })), ...CHOOSE_WHEN('outage_unfixable', 2, 1, 64, 1), ...CHOOSE_WHEN(null, 0, 1, 64, 1),
      { at: 9.2, js: OPEN_YAK },
      { at: 9.5, js: CLICK_SEL('.chat.yak .ysz[aria-label="large size"]') },
      { at: 10, js: CLICK_SEL('.ypost-btn') },
      { at: 11, js: `(() => {
        const b = [...document.querySelectorAll('.ypost-opt')].find((b) => b.getClientRects().length && /meme/i.test(b.textContent));
        if (!b || b.disabled || !window.__HITL.state.outage) throw new Error('capture: the meme must be available during an outage');
        const before = new Set(window.__HITL.state.chatLog.map(m => m.id));
        b.click();
        const post = window.__HITL.state.chatLog.find(m => !before.has(m.id) && m.image);
        if (post?.image.id !== 'this_is_fine') throw new Error('capture: Share a meme did not post the outage image');
        window.__yakMeme = structuredClone(post);
        (window.__captureMarks ??= []).push({ t: 11, label: 'yak-post', id: post.id, image: post.image.id, outage: true });
      })()` },
      ...[11.5, 16, 22, 28, 32, 48, 59].map((at) => ({ at, js: `[...document.querySelectorAll('.chat.yak button')].find((b) => b.getClientRects().length && b.textContent.trim().startsWith('#random'))?.click()` })),
      { at: 59.5, js: "(async () => { const m = document.querySelector('.chat.yak .msg[data-id=\"' + CSS.escape(window.__yakMeme.id) + '\"]'); m?.scrollIntoView({ block: 'start' }); const img = m?.querySelector('.ymeme-img'); if (!img) throw new Error('yak: missing displayed image'); await img.decode(); })()" },
      // A question can be raised at any point in the run up; the picture is of the chat alone.
      { at: 59.9, js: NO_CARD },
      { at: 60, js: 'window.__frameYak()' },
      YAK_CHECK(60.1, { crop: [470 / 1920, 338 / 1080, 980 / 1920, 612 / 1080] }),
    ],
    screenshots: [11.1, 60.1],
    out: [{ path: 'img/yak-backfire.webp', size: '1280x800', from: 60.1, crop: { x: 470 / 1920, y: 338 / 1080, w: 980 / 1920, h: 612 / 1080 } }], publish: true,
  },
  {
    // No follow camera: the game's own swoop lies beside the printer for the blows, and a follow turns it off.
    id: 'site-printer', title: 'Landing page loop: the printer taken out back', query: 'seed=1&speed=1', moment: 'printer_jam --stage floor --seed 3', pre: true, seconds: 31, warmup: 6.5,
    setup: CLEAN,
    actions: [{ at: 0, js: NO_SAY }, ...OPEN(), { at: 3.5, js: KEY('1', 'Digit1') }, ...DISMISS_AT([4, 4.5, 5.5], { escape: false }), ...CAMLOG(31), ...[25, 29].map((at) => MUST(at, SHOWN('printer_wrecked'), 'the wrecked printer is not in frame'))],
    screenshots: [25, 29],
    out: [LOOP('printer', 23.5, 7.3)],
  },
  {
    // "Let them keep it" leaves the stapler on the desk. Recorded at 4K for a native crop.
    id: 'site-stapler', title: 'Landing page: the red stapler', query: 'seed=1&speed=1', moment: 'the_stapler', pre: true, warmup: 6.5, still: true, record: '3840x2160',
    setup: CLEAN,
    // The view is picked after the choice, from the desk the stapler is left on.
    actions: [...OPEN(), ...FOLLOW(['stapler'], 3.2, 0, 9), { at: 4, js: KEY('2', 'Digit2') }, ...DISMISS_AT([4.5, 5], { escape: false }), { at: 5.5, js: BEST_VIEW(['stapler']) }, MUST(7.9, `${SHOWN('stapler', { x: 0.4297, y: 0.4069, w: 0.15, h: 0.15 })} && ${UNHIDDEN('stapler')}`, 'the stapler is not clear in the still')],
    screenshots: [8],
    out: [STILL('stapler', 8, { x: 0.4297, y: 0.4069, w: 0.15, h: 0.15 })], publish: true,
  },
  {
    // Both choices clear the stack, so it is shot while the decision is open, the card hidden.
    id: 'site-cover-sheets', title: 'Landing page: the TPS cover sheets', query: 'seed=1&speed=1', moment: 'cover_sheets', pre: true, warmup: 6.5, still: true, record: '3840x2160',
    setup: `(() => { ${CLEAN}; ${NO_CARD}; })()`,
    actions: [...OPEN(['cover_sheets']), ...FOLLOW(['cover_sheets'], 3.2, 0, 5), MUST(4.4, SHOWN('cover_sheets', { x: 0.3917, y: 0.4125, w: 0.2083, h: 0.2083 }), 'the cover sheets are not in the still')],
    screenshots: [4.5],
    out: [STILL('cover-sheets', 4.5, { x: 0.3917, y: 0.4125, w: 0.2083, h: 0.2083 })], publish: true,
  },
  {
    // "Rise above it" hangs the sign; the live week raises the jab.
    id: 'site-rival-sign', title: 'Landing page: days since they copied us', query: 'seed=1&speed=1', moment: 'rival_jab --stage floor', pre: true, warmup: 6.5, still: true, record: '3840x2160',
    setup: `(async () => { ${CLEAN}; ${NO_LABELS}; })()`,
    actions: [...CLEAR_EARLY, ...CHOOSE_WHEN('rival_jab', 0, 1, 14), ...DISMISS_AT([12, 13], { escape: false }), ...FOLLOW(BOX('sign_rival_copied'), 3.2, 0, 20),
      { at: 13.5, js: `(() => { if (!window.__hitlRender.props.current().some((x) => x.prop === 'sign_rival_copied')) console.error('capture: the rival sign is not up'); })()` }],
    screenshots: [14],
    out: [STILL('rival-sign', 14, { x: 0.2917, y: 0.2315, w: 0.4167, h: 0.4167 })],
  },
  {
    // The sign moving, for the decisions loop (scripts/reels/decisions.sh).
    id: 'site-rival-sign-beat', title: 'Landing page loop: days since they copied us', query: 'seed=1&speed=1', moment: 'rival_jab --stage floor', pre: true, warmup: 6.5, seconds: 18, record: '3840x2160',
    setup: `(async () => { ${CLEAN}; ${NO_LABELS}; })()`,
    actions: [...CLEAR_EARLY, ...CHOOSE_WHEN('rival_jab', 0, 1, 14), ...DISMISS_AT([12, 13], { escape: false }), ...FOLLOW(BOX('sign_rival_copied'), 3.2, 0, 20), ...[14, 15.5, 16.9].map((at) => MUST(at, SHOWN('sign_rival_copied'), 'the sign is not in frame'))],
    screenshots: [15],
    out: [{ path: 'moments/rival-sign-beat.mp4', size: '1280x720', from: 14, seconds: 3, loop: 'none' }],
  },
  {
    // "Sponsor a prize" hangs the cheque; the live week raises the hackathon.
    id: 'site-cheque', title: 'Landing page: the giant novelty cheque', query: 'seed=1&speed=1', warmup: 0.5, seconds: 20.5, record: '3840x2160',
    setup: `(async () => { await ${PRE_DECISION('ai_summit_hackathon', 600)}; ${CLEAN}; })()`,
    actions: [...CLEAR_EARLY, ...CHOOSE_WHEN('ai_summit_hackathon', 1, 1, 14), ...DISMISS_AT([12, 13, 14, 15], { escape: false }), ...FOLLOW(['giant_cheque'], 3.2, 0, 20)],
    screenshots: [17],
    out: [STILL('cheque', 17, { x: 0.3698, y: 0.2454, w: 0.25, h: 0.25 })],
  },
  {
    // Shot while the pivot is open, the card hidden. The cheque, this and the visitor also make the
    // decisions loop (scripts/reels/decisions.sh).
    id: 'site-whiteboard', title: 'Landing page: the whiteboard, the market has spoken', query: 'seed=1&speed=1', moment: 'pivot_pitch --stage floor', pre: true, warmup: 6.5, seconds: 8, record: '3840x2160',
    setup: `(() => { ${CLEAN}; ${NO_CARD}; })()`,
    actions: [...OPEN(['whiteboard_scrawl']), ...FOLLOW(['whiteboard_scrawl'], 3.2, 0, 8), MUST(4.4, SHOWN('whiteboard_scrawl', { x: 0.3125, y: 0.2106, w: 0.375, h: 0.375 }, 0.2), 'the scrawl is not readable in the still')],
    screenshots: [4.5],
    out: [STILL('whiteboard', 4.5, { x: 0.3125, y: 0.2106, w: 0.375, h: 0.375 })],
  },
  {
    // "Watch in silence": the founders flinch together behind the visitor.
    id: 'site-visitor', title: 'Landing page loop: the first user test, the founders hiding', query: 'seed=1&speed=1', moment: 'first_user_test', pre: true, seconds: 16, warmup: 6.5,
    setup: BARE,
    actions: [{ at: 0, js: NO_SAY }, ...OPEN(), { at: 5, js: KEY('1', 'Digit1') }, ...DISMISS_AT([5.5, 6], { escape: false }), ...CAMLOG(16), ...[5, 7, 10.9].map((at) => MUST(at, VISIT_SHOWN(MIDDLE), 'the visitor or the founders hiding are not in frame'))],
    screenshots: [7],
    // Framed between the founders and the person they are watching, so all three are in.
    camera: [{ at: 0, target: EASED(`((m, o) => { if (!m || !o) return undefined; const v = o.getWorldPosition(new o.position.constructor()); return { x: 0.65 * m.x + 0.35 * v.x, z: 0.65 * m.z + 0.35 * v.z }; })(${MEAN}(${STAFF_AT}), window.__hitlRender.props.current().find((p) => p.prop === 'visitor_chair')?.obj)`), zoom: 2.2 }],
    out: [LOOP('visitor', 5, 6, MIDDLE), STILL('visitor', 7, MIDDLE)],
  },

  // The growth timelapse, one clip per stage (cut, labelled and joined by scripts/reels/growth.sh). Each
  // records its headcount as a mark. The filled floor frames a little tighter on the people; the late
  // HQ pushes in from the wide view onto its row of empty desks.
  ...GROWTH_STAGES.map(([name, week, era, stage, least, most]) => ({
    id: `growth-${name}`, title: `Growth timelapse: ${name}, ${era} (week ${week})`, query: 'seed=5&speed=1&time=day', seconds: 6, warmup: 3,
    setup: GROW(week, { lateHires: false }),
    actions: [{ at: 0, js: NO_SAY }, ...CLEAR_EARLY, ...CHOOSE_WHEN(null, 0, 1, 6, 1),...CAMLOG(6),
      { at: 0.5, js: `(() => { const s = window.__HITL.state; (window.__captureMarks ??= []).push({ t: 0, label: 'headcount ' + s.staff.filter((p) => p.mood !== 'away').length + ' era ${era}' }); })()` },
      ...[2, 5.5].map((at) => MUST(at, GROWN(era, stage, least, most), 'the office is not at the stage and size this shot is for'))],
    ...(GROWTH_CAMERA[name] ? { camera: GROWTH_CAMERA[name] } : {}),
    screenshots: [2, 5.5],
  })),

  // Feature inventory: one clip per staged moment in docs/features/moments.md. The week before the
  // decision comes from the event index, the game's own tick raises it, the camera follows the prop,
  // and the card is held about 5 s before its choice is made by key.
  // The dog is asked for in Yak: the clip shows the question, says yes there, then folds Yak away and
  // follows the dog through being petted. The seed is one where nobody crosses the dog meanwhile.
  {
    id: 'moment-dog', title: 'Staged moment: a dog joins the office', query: 'seed=1&speed=1', moment: 'pet_request --seed 10', pre: true, seconds: 27, warmup: 0.5, audio: true,
    // The panel is drawn larger, so the question reads in a 720p clip.
    setup: `(() => { ${YAK_ONLY}; document.head.append(Object.assign(document.createElement('style'), { textContent: '#ui .chat.yak { scale: 1.5; transform-origin: bottom left; }' })); })()`,
    actions: [
      ...[0, 0.5, 1, 1.5, 2, 3, 4, 5, 6].map((at) => ({ at, js: CLEAR_CARDS })),
      { at: 0.4, js: OPEN_YAK },
      { at: 0.7, js: CLICK_SEL('.chat.yak .ysz[aria-label="large size"]') },
      // The question arrives with the week's tick, so it is looked for until it is answered.
      ...[8, 8.5, 9, 9.5, 10, 11, 12].map((at) => ({ at, js: `(() => {
        const p = window.__HITL.state.chatPrompts.find((q) => q.kind === 'pet_request');
        if (!p) return;
        const el = document.querySelector('.chat.yak .yprompt[data-prompt="' + CSS.escape(p.id) + '"]');
        if (!el) return void [...document.querySelectorAll('.chat.yak button')].find((b) => b.getClientRects().length && b.textContent.trim().startsWith('#' + p.channel))?.click();
        el.scrollIntoView({ block: 'center' });
      })()` })),
      { at: 15, js: `(() => {
        const p = window.__HITL.state.chatPrompts.find((q) => q.kind === 'pet_request');
        const yes = p && document.querySelector('.chat.yak .yprompt[data-prompt="' + CSS.escape(p.id) + '"] .yp-opt');
        if (!yes) return console.error('capture: the pet_request prompt is not in the Yak panel');
        yes.click();
      })()` },
      { at: 17, js: "document.head.append(Object.assign(document.createElement('style'), { textContent: '#ui .chat, #ui .hud-yak { display: none !important; }' }))" },
      ...FOLLOW(`() => { const d = window.__hitlRender.pets.peek().find((q) => q.species === 'dog'); return d ? { x: d.pos[0], z: d.pos[1] } : null; }`, 3, 17, 27),
      MUST(19, "window.__hitlRender.pets.peek().some((q) => q.species === 'dog' && q.plan === 'petted')", 'nobody is petting the dog'),
      ...CAMLOG(27),
    ],
    screenshots: [19],
    out: [{ path: 'moments/dog.mp4', size: '1280x720', from: 10, seconds: 13, loop: 'none' }],
    publish: true,
  },

  ...MOMENTS.map(([name, query, prop, choice, zoom, length = 18]) => ({
    id: `moment-${name}`, title: `Staged moment: ${name}`, query: 'seed=1&speed=1', ...(PINNED_MOMENTS[name] ? {} : { moment: ANY_CHOICE(query), pre: name !== 'fumes' }), seconds: length, warmup: 6.5,
    setup: PINNED_MOMENTS[name] ? `(async () => { await ${PINNED_MOMENTS[name]}; ${CLEAN}; })()` : CLEAN,
    // No zoom: the game's wide view.
    actions: [{ at: 0, js: NO_SAY }, ...OPEN(), ...(zoom ? FOLLOW(prop.startsWith('(') ? prop : [prop], zoom, 0, length) : []),
      // Fumes: the card opens about 8 s in (the tick that raises it), so it is answered when it is up, not at a fixed time.
      // Any other decision that comes first (the pre-tick week can raise one) gets its first answer.
      ...(name === 'fumes' ? [...Array.from({ length: 2 * length }, (_, i) => ({ at: i / 2, js: `(() => { const H = window.__HITL, d = H.state.pendingDecision; if (d && d.eventId !== 'coffee_machine_broke') H.dispatch({ type: 'resolveDecision', choice: 0 }); })()` })), ...CHOOSE_WHEN('coffee_machine_broke', choice, 1, length, 1.5), ...SEEN_GUARD('coffee_machine_broke', length)] : PINNED_MOMENTS[name] ? [...SEEN_GUARD(PINNED_EVENT[name], length), ...CHOOSE_WHEN(null, choice, 1, length, 1.5)] : name === 'user-test' ? CHOOSE_WHEN('first_user_test', choice, 2, length - 2, 13) : [{ at: 6.5, js: KEY(String(choice + 1), `Digit${choice + 1}`) }]),
      ...(name === 'user-test' ? [] : DISMISS_AT([7, 7.5, 9, 12], { escape: false })),
      // A moment whose prop is drawn by name is checked for it; a pinned one for its decision, above.
      ...(prop.startsWith('(') ? [] : PROP_GUARD(prop, length)), ...CAMLOG(length)],
    screenshots: [5],
    // The fumes clip ends before the next week's incident card raises its red alarm.
    out: [{ path: `moments/${name}.mp4`, size: '1280x720', from: name === 'fumes' ? 0.5 : 1.5, seconds: name === 'fumes' ? 9.8 : name === 'user-test' ? 25 : length - 4, loop: 'none' }],
    publish: true,
  })),

  // Scenes the game raises and films by itself: a stored game the week before, played on by the real loop.
  // [name, seconds recorded, where the clip starts, clip length]
  ...[
    ['million', 26, 12, 10],
    // Its question is read for longer than the others': a key press ends the scene while it plays.
    ['first-alarm', 21, 5, 14],
    ['goodbye', 26, 12, 12],
    ['ending', 30, 3, 17],
  ].map(([name, length, from, clip]) => ({
    id: `moment-${name}`, title: `Staged moment: ${name}`, query: 'seed=1&speed=1', seconds: length, warmup: 2, audio: true,
    // The home-working call panel is a side panel, so the shot leaves it out.
    setup: `(async () => { ${PIN_PACING} await ${PIN_LOAD(name)}; ${CLEAN}; ${NO_SAY}; document.head.append(Object.assign(document.createElement('style'), { textContent: '#ui .callgrid { display: none !important; }' })); })()`,
    // A departure that arrives as a recruiter's offer is answered by letting them go (choice 1),
    // dispatched, not keyed: a key press counts as the player's hand and holds the moment's camera off.
    actions: [...CLEAR_EARLY, ...(name === 'goodbye' ? Array.from({ length: 2 * length - 6 }, (_, i) => ({ at: 3 + i / 2, js: `(() => { const H = window.__HITL, d = H.state.pendingDecision; if (!d) { window.__held = 0; return; } if (++window.__held === 8) H.dispatch({ type: 'resolveDecision', choice: d.eventId === 'poached_by_bigco' ? 1 : 0 }); })()` })) : CHOOSE_WHEN(null, 0, 3, length - 2, name === 'first-alarm' ? 7 : 2)), // The ending's camera move is not a spotlight, so it is checked by the run being over.
      ...SCENE_GUARD(length, name === 'ending' ? 'window.__HITL.state.gameOver' : `window.__hitlRender.spotlight()?.kind === '${name.replace('-', '_')}'`), ...CAMLOG(length)],
    screenshots: [5],
    out: [{ path: `moments/${name}.mp4`, size: '1280x720', from, seconds: clip, loop: 'none' }],
    publish: true,
  })),

  // Feature inventory: each shop item placed in the HQ mock the way a player would and upgraded to its top
  // level, the camera held close on it.
  ...ITEM_STILLS.map(([itemId, zoom = 3.2, era]) => ({
    id: `office-${itemId}`, title: `Office item: ${itemId}`, query: `mock=hq&time=day${era ? `&eras&eraArt=${era}` : ''}`, still: true, warmup: 1.5, record: '3840x2160',
    setup: `(async () => {
      const H = window.__HITL, s = H.state; s.cash = 1e9;
      ${era ? `s.era = { id: '${era}', since: s.week };` : ''}
      // An empty office, so the one item is the subject; a table keeps two people, who walk over and play.
      s.office.placed = []; s.staff = ${TABLE_SHOT[itemId] ? "s.staff.filter((p) => !p.founder).slice(0, 2).map((p) => Object.assign(p, { mood: 'ok' }))" : '[]'};
      ${itemId === 'boombox' ? "s.radio = { on: true, station: 'lofi' };" : ''}
      ${TABLE_SHOT[itemId] ? NOTE_PLAY(itemId) : ''}
      ${TABLE_SHOT[itemId] ? PLACE_MID(itemId) : `const { suggestPlacement } = await import('/src/sim/office.js');
      const spot = suggestPlacement(s, ${JSON.stringify(itemId)});
      if (!spot) throw new Error('no free spot for ${itemId}');
      const r = H.dispatch({ type: 'placeItem', itemId: ${JSON.stringify(itemId)}, x: spot.x, y: spot.y, rot: spot.rot });
      if (!r.ok) throw new Error('placeItem refused: ' + (r.reason ?? ''));`}
      const p = s.office.placed.filter((q) => q.itemId === ${JSON.stringify(itemId)}).pop();
      for (let i = 0; i < 4; i++) if (!H.dispatch({ type: 'upgradeItem', id: p.id }).ok) break;
      ${CLEAN};
      // The "new things to place" card that a stage or era change raises would cover the item.
      document.getElementById('clean-shot').textContent += ' #ui .announce-back, #ui .modal-back, #ui .modal-dock { display: none !important; }';
    })()`,
    actions: [...[0.2, 0.6, 1, 1.4, 1.8].map((at) => ({ at, js: CLEAR_CARDS })), ...(TABLE_SHOT[itemId] ? [{ at: TABLE_SHOT[itemId], js: STILL_PLAYING }] : []),
      { at: (TABLE_SHOT[itemId] ?? 2) - 0.1, js: `(() => { let drawn = false; window.__hitlRender.scene.traverse((x) => { drawn ||= x.userData.itemId === ${JSON.stringify(itemId)}; }); if (!drawn) console.error('capture: the ${itemId} is not drawn'); })()` }],
    camera: [{ at: 0, target: { js: `(() => { let o = null; window.__hitlRender.scene.traverse((x) => { if (!o && x.userData.itemId === ${JSON.stringify(itemId)}) o = x; }); if (!o) return null; const v = o.getWorldPosition(new o.position.constructor()); return { x: v.x, z: v.z }; })()` }, zoom }],
    screenshots: [TABLE_SHOT[itemId] ?? 2],
    // The item sits at the middle of the frame; the 4K recording is cropped tight round it.
    out: [{ path: `items/${itemId}.webp`, size: '1280x720', from: TABLE_SHOT[itemId] ?? 2, crop: { x: 0.31, y: 0.285, w: 0.38, h: 0.43 } }],
    publish: true,
  })),

  // docs/features/company.md: an outage on the Office Floor. The game's own tick brings it, the game's
  // camera frames the scene, and it runs to its ending.
  {
    id: 'moment-outage', title: 'Staged moment: an outage', query: 'seed=1&speed=1', seconds: 40, warmup: 1, audio: true,
    // A stored game the week before an outage the team fixes within a week, so the scene reaches its green
    // light, with daily standups off so nobody is called away. A bot search for one stops holding when the
    // balance moves, and then films an ordinary office.
    setup: `(async () => { await ${PIN_LOAD('yak-outage')}; ${CLEAN}; })()`,
    // A decision freezes the scene, so any later card is answered once it has been up long enough to read.
    actions: [...OPEN(), ...Array.from({ length: 34 }, (_, i) => ({ at: i + 3, js: `(() => { for (const b of document.querySelectorAll('button')) if (b.getClientRects().length && ['Nice!', 'Onward', 'Got it'].includes(b.textContent.trim())) b.click(); })()` })), ...[13, 19, 25, 31].map((at) => ({ at, js: `(() => { const H = window.__HITL; if (H.state.pendingDecision) H.dispatch({ type: 'resolveDecision', choice: 0 }); })()` })),
      // Two of the named responders are at it together, and not in a standup.
      ...[10, 14].map((at) => ({ at, js: `(() => { const R = window.__hitlRender, o = window.__HITL.state.outage; if (!o) { console.error('capture: no outage is running'); return; } const spots = []; R.scene.traverse((x) => { if (o.responderIds.includes(x.userData.staffId)) spots.push(x.parent.getWorldPosition(new x.position.constructor())); }); const paired = spots.some((a, i) => spots.some((b, j) => i < j && a.distanceTo(b) < 2.5)); if (R.stats.standup || !paired) console.error('capture: the responders are not at the desk', JSON.stringify(spots.map((p) => [p.x.toFixed(1), p.z.toFixed(1)]))); })()` })),
      // And it ends on camera, fixed.
      { at: 31, js: `if (window.__HITL.state.outage) console.error('capture: the outage was not fixed by the end of the clip')` }, ...CAMLOG(40)],
    screenshots: [12, 24],
    out: [{ path: 'moments/outage.mp4', size: '1280x720', from: 5, seconds: 28, loop: 'none' }],
    publish: true,
  },

  // docs/features/people.md: somebody low on Energy, with their stack of coffee cups. Staged on the floor
  // mock: in a played game people are sent on leave long before the stack shows. Energy is 100 - strain.
  {
    id: 'moment-tired', title: 'Staged moment: running low on Energy', query: 'mock=floor&time=day&speed=1', seconds: 24, warmup: 1,
    setup: `(async () => {
      const p = window.__HITL.state.staff.find((x) => x.assignment?.type === 'project' && !x.remote);
      if (!p) throw new Error('capture: nobody is at work on a project');
      p.mood = 'ok'; p.strain = 80; window.__tired = p.id;
      ${TURN(FACES.floor)} ${CLEAN}; })()`,
    actions: [...OPEN(), ...FOLLOW(`() => { let o = null; window.__hitlRender.scene.traverse((x) => { if (!o && x.userData.staffId === window.__tired) o = x.parent; }); return o ? o.getWorldPosition(new o.position.constructor()) : null; }`, 4.5, 0.5, 24), ...CAMLOG(24)],
    screenshots: [6, 12, 18],
    out: [{ path: 'moments/tired.mp4', size: '1280x720', from: 4, seconds: 16, loop: 'none' }],
    publish: true,
  },

  // The landing page's loops of training and of Energy, cut from the two staged moments above.
  {
    id: 'site-loop-training', title: 'Landing page loop: back from training', query: 'seed=1&speed=1', seconds: 30, warmup: 2,
    setup: TRAINEES(400, 's.office.stage === 1 && s.staff.length >= 8'),
    actions: [...CLEAR_EARLY, ...SEND_ON_COURSE,
      // Somebody with room to learn whose course goes well, so the card's numbers climb: the return is tried on
      // a copy of the game for each candidate.
      { at: 0.3, js: `(async () => { const { landTraining } = await import('/src/sim/training.js'); const s = window.__HITL.state;
        let best = null;
        for (const p of s.staff.filter((q) => !q.founder && !q.remote && q.mood !== 'away')) {
          const copy = structuredClone(s), c = copy.staff.find((q) => q.id === p.id);
          copy.week += 2; c.training = { program: 'course', focus: null };
          landTraining({ state: copy, emit: () => {}, happenings: {} }, c);
          const gain = Object.keys(c.skills).reduce((n, k) => n + c.skills[k] - p.skills[k], 0);
          if (!best || gain > best.gain) best = { id: p.id, gain };
        }
        if (!best || best.gain < 4) console.error('capture: nobody learns enough on a course');
        else window.__winner = best.id; })()` },
      { at: 12.5, js: `dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }))` },
      ...CHOOSE_WHEN(null, 0, 3, 18, 1)], screenshots: [22],
    // A cut back to the start: the camera ends somewhere else, so a blend would show the office twice.
    out: [{ ...LOOP('training', 22.4, 5.5), loop: 'none' }],
  },
  {
    id: 'site-loop-tired', title: 'Landing page loop: running low on Energy', query: 'mock=floor&time=day&speed=1', seconds: 26, warmup: 1, record: '3840x2160',
    setup: `(async () => {
      const p = window.__HITL.state.staff.find((x) => x.assignment?.type === 'project' && !x.remote);
      if (!p) throw new Error('capture: nobody is at work on a project');
      p.mood = 'ok'; p.strain = 80; window.__tired = p.id;
      ${TURN(FACES.floor)} ${CLEAN};
      const st = document.createElement('style'); st.textContent = '.hitl-stat:not(.hitl-banner) { display: none !important; }'; document.head.append(st); })()`,
    actions: [...OPEN(), ...FOLLOW(`() => { let o = null; window.__hitlRender.scene.traverse((x) => { if (!o && x.userData.staffId === window.__tired) o = x.parent; }); return o ? o.getWorldPosition(new o.position.constructor()) : null; }`, 4.5, 0.5, 20)], screenshots: [12],
    // One whole round of the worn-out idle, so the clip ends on the pose it opens with and needs no blend.
    out: [{ ...LOOP('tired', 10.8, 13.7, { x: 0.27, y: 0.14, w: 0.5, h: 0.5 }), loop: 'none' }],
  },

  // docs/features/office.md, Desk sets: three desks bought one after another, each putting itself together.
  {
    id: 'moment-desk-build', title: 'Office: desks putting themselves together', query: 'seed=1&speed=0', seconds: 8, warmup: 1.5,
    setup: `(async () => { await ${PLAY({ weeks: 600, until: 's.office.stage === 1', after: IN_OFFICE })};
      window.__HITL.state.cash = 1e9;
      const { suggestPlacement } = await import('/src/sim/office.js');
      const { tileCenter } = await import('/src/render/layout.js');
      window.__desk = () => { const H = window.__HITL, p = suggestPlacement(H.state, 'desk'); if (!p || !H.dispatch({ type: 'placeItem', itemId: 'desk', x: p.x, y: p.y, rot: p.rot }).ok) throw new Error('capture: no desk could be placed'); };
      const first = suggestPlacement(window.__HITL.state, 'desk');
      if (!first) throw new Error('capture: no free spot for a desk');
      // The floor's layout exists once a frame has been drawn, so the spot is worked out when followed.
      window.__spot = () => { const L = window.__hitlRender.office.current?.L; return L ? tileCenter(L, first.x, first.y) : null; };
      ${CLEAN}; })()`,
    actions: [...OPEN(), ...FOLLOW('() => window.__spot()', 3.5, 0, 8),...[3, 3.6, 4.2].map((at) => ({ at, js: 'window.__desk()' })), ...CAMLOG(8)],
    screenshots: [3.5, 6],
    out: [{ path: 'moments/desk-build.mp4', size: '1280x720', from: 2, seconds: 5.5, loop: 'none' }],
    publish: true,
  },

  // docs/features/people.md, Standups: a played game with daily standups on; the camera follows the ring.
  {
    id: 'moment-standup', title: 'Staged moment: a standup', query: 'seed=26&speed=1', seconds: 36, warmup: 1,
    setup: `(async () => { await ${PLAY({ weeks: 600, until: 's.office.stage === 1', after: `${IN_OFFICE} window.__HITL.dispatch({ type: 'setPolicy', id: 'async_standups', on: false }); window.__HITL.dispatch({ type: 'setPolicy', id: 'daily_standups', on: true });` })}; ${STAGE_ONLY}; })()`,
    // A card of any kind freezes the meeting, so each is put away within a second, unseen.
    actions: [...OPEN(), ...FOLLOW('() => window.__hitlRender.stats.standup?.at ?? null', 3.2, 0, 36), ...Array.from({ length: 35 }, (_, i) => ({ at: i + 1, js: `(() => { for (const b of document.querySelectorAll('button')) if (b.getClientRects().length && ['Nice!', 'Onward', 'Got it'].includes(b.textContent.trim())) b.click(); const H = window.__HITL; if (H.state.pendingDecision) H.dispatch({ type: 'resolveDecision', choice: 0 }); })()` })), ...CAMLOG(36)],
    screenshots: [12, 24],
    out: [{ path: 'moments/standup.mp4', size: '1280x720', from: 10, seconds: 24, loop: 'none' }],
    publish: true,
  },

  // docs/features/people.md, Incident rush: on the floor mock, a major incident that takes nothing down
  // sends the nearest few running to the servers, then a caught one sends one or two.
  {
    id: 'moment-incident-rush', title: 'Staged moment: the incident rush', query: 'mock=floor&time=day&speed=1', seconds: 28, warmup: 1,
    setup: `(async () => { ${CLEAN}; })()`,
    actions: [...OPEN(), ...FOLLOW('() => window.__hitlRender.office.current?.dyn.racks[0]?.position ?? null', 3, 0, 28), ...[[2, false], [16, true]].map(([at, caught]) => ({ at, js: `(() => { const s = window.__HITL.state; window.__HITL.emit([{ type: 'incident', kind: 'credential_stuffing', productId: s.products[0].id, caught: ${caught}, severity: 3 }]); })()` })), ...[6, 19].map((at) => MUST(at, CAST_IN('respond'), 'nobody ran to the servers')), ...CAMLOG(28)],
    screenshots: [6, 18],
    out: [{ path: 'moments/incident-rush.mp4', size: '1280x720', from: 1, seconds: 26, loop: 'none' }],
    publish: true,
  },

  // docs/features/moments.md, Closed deal: on the floor mock a notable deal is raised for one seller,
  // again each second until the game takes it (a seller walking or mid-scene passes it up).
  {
    id: 'moment-deal', title: 'Staged moment: a closed deal', query: 'mock=floor&time=day&speed=1', seconds: 16, warmup: 3,
    setup: `(async () => { ${CLEAN}; const s = window.__HITL.state; window.__seller = (s.staff.find((p) => p.role === 'sales' && !p.remote && p.mood === 'ok') ?? s.staff.find((p) => !p.remote && p.mood === 'ok')).id; addEventListener('hitl:dealBell', () => { window.__rang = window.__capture.now; }); })()`,
    actions: [...OPEN(), ...FOLLOW(`() => { let at = null; window.__hitlRender.scene.traverse((o) => { if (o.userData.staffId === window.__seller) at = o.parent.getWorldPosition(new o.position.constructor()); }); return at; }`, 4.5, 0, 16),
      ...[2, 3, 4, 5, 6].map((at) => ({ at, js: `(() => { const s = window.__HITL.state; if (!window.__rang) window.__HITL.emit([{ type: 'deal', notable: true, sellerId: window.__seller, productId: s.products[0].id, customer: 'Initrode', week: s.week }]); })()` })),
      { at: 8, js: `(() => { if (!window.__rang) console.error('capture: no deal bell rang'); })()` }, ...CAMLOG(16)],
    screenshots: [7],
    out: [{ path: 'moments/deal.mp4', size: '1280x720', from: 1, seconds: 10, loop: 'none' }],
    publish: true,
  },

  // docs/features/people.md, Desk bubbles: status news over the person it is about, one after another.
  {
    id: 'moment-desk-bubbles', title: 'Staged moment: desk bubbles', query: 'mock=floor&time=day&speed=1', seconds: 16, warmup: 3,
    setup: `(async () => { ${CLEAN}; })()`,
    // Held on the middle of the three people the bubbles go to.
    actions: [...OPEN(), ...FOLLOW(`() => { const ids = window.__HITL.state.staff.filter((q) => !q.remote && q.mood === 'ok').filter((q, i) => i === 1 || i === 3 || i === 5).map((q) => q.id); const ps = []; window.__hitlRender.scene.traverse((o) => { if (ids.includes(o.userData.staffId)) ps.push(o.parent.getWorldPosition(new o.position.constructor())); }); if (!ps.length) return null; return { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: 0, z: ps.reduce((a, p) => a + p.z, 0) / ps.length }; }`, 2.8, 0, 16),
      ...[['Back! Full of ideas', 'sabbatical', 'good'], ['Running on empty', 'warn', 'warn'], ['Shipped it', 'check', 'good']].map(([text, icon, tone], i) => ({ at: 2 + i * 3, js: `(() => { const s = window.__HITL.state; const p = s.staff.filter((q) => !q.remote && q.mood === 'ok')[${i} * 2 + 1]; window.dispatchEvent(new CustomEvent('hitl:ambient', { cancelable: true, detail: { topic: 'capture-${i}', subjectId: p.id, subjectKind: 'staff', text: ${JSON.stringify(text)}, icon: ${JSON.stringify(icon)}, tone: ${JSON.stringify(tone)} } })); })()` })),
      ...['Back! Full of ideas', 'Running on empty', 'Shipped it'].map((text, i) => MUST(3 + i * 3, SAYS(text), `the ${text.split('!')[0]} bubble is not up`))],
    screenshots: [4, 10],
    out: [{ path: 'moments/desk-bubbles.mp4', size: '1280x720', from: 1, seconds: 10, loop: 'none' }],
    publish: true,
  },

  // docs/features/office.md, Office fridge: an ordinary visit and a missing lunch, staged by the render
  // checks' own fixture on the floor mock. The camera holds on the fridge and the visitor walks to it.
  ...[['fridge', '{}'], ['fridge-lunch', '{ gone: true }']].map(([name, opts]) => ({
    id: `moment-${name}`, title: `Staged moment: ${name}`, query: 'mock=floor&time=day&speed=1', seconds: 28, warmup: 0, audio: true,
    setup: `(async () => {
      const R = window.__hitlRender, S = window.__HITL.state;
      window.__advance = (n = 1) => { for (let i = 0; i < n; i++) window.__capture.frame(); };
      const { setupFridge } = await import('/src/render/checks.js');
      window.__advance(120);
      const set = await setupFridge(R, S, ${opts});
      if (!set) throw new Error('capture: nobody was sent to the fridge');
      const v = R.office.placed.get(set.id).target;
      window.__at = { x: v.x, z: v.z };
      ${CLEAN};
      // The office's floating stat chips would read as part of the joke.
      document.getElementById('clean-shot').textContent += ' .hitl-stat:not(.hitl-banner) { display: none !important; }';
    })()`,
    camera: [{ at: 0, target: { js: '(() => window.__at)()' }, zoom: 6 }],
    screenshots: [6, 12, 18],
    out: [{ path: `moments/${name}.mp4`, size: '1280x720', from: 0, seconds: 22, loop: 'none' }],
    publish: true,
  })),

  // The two bystander reactions of docs/features/moments.md, staged by the render checks' own fixtures on
  // the floor mock: a clicked person turns to the camera and barks; colleagues watch someone being fired.
  ...[
    ['click', "setupClick(R, S, { count: 1, voice: true })"],
    ['fired', 'setupFired(R, S)'],
  ].map(([name, call]) => ({
    id: `moment-${name}`, title: `Staged moment: ${name}`, query: 'mock=floor&time=day&speed=1', seconds: 6, warmup: 0,
    setup: `(async () => {
      const R = window.__hitlRender, S = window.__HITL.state;
      // The fixtures wait for people to settle at their spots, a frame at a time: the capture clock's frames.
      window.__advance = (n = 1) => { for (let i = 0; i < n; i++) window.__capture.frame(); };
      const { setupClick, setupFired } = await import('/src/render/checks.js');
      const ids = ${call};
      window.__subject = Array.isArray(ids) ? ids[0] : ids;
      if (window.__subject == null) throw new Error('the fixture found nobody to stage');
      // Where the subject stands as the reaction starts: the camera holds there while the bystanders turn.
      let o = null; R.scene.traverse((x) => { if (!o && x.userData.staffId === window.__subject) o = x.parent; });
      const v = o.getWorldPosition(new o.position.constructor());
      window.__at = { x: v.x, z: v.z };
      ${CLEAN};
    })()`,
    camera: [{ at: 0, target: { js: '(() => window.__at)()' }, zoom: 3.4 }],
    // The fixture throws when it finds nobody; this checks the reaction itself is on at the still.
    // The reaction is over by the still, so it is asked for early; a firing also needs the person leaving.
    actions: [MUST(1, CAST_IN(name), `no ${name} reaction on screen`), ...(name === 'fired' ? [MUST(3, 'window.__hitlRender.stats.leavers > 0', 'nobody is leaving')] : [])],
    screenshots: [3],
    // The clicked person is a single seated figure: recorded at 4K and cropped round the middle of the frame.
    ...(name === 'click' ? { record: '3840x2160' } : {}),
    out: [{ path: `moments/${name}.mp4`, size: '1280x720', from: 0, seconds: 5, loop: 'none', ...(name === 'click' ? { crop: { x: 0.32, y: 0.28, w: 0.36, h: 0.4 } } : {}) }],
    publish: true,
  })),

  // The period chat apps of docs/features/yak.md and interface.md: a company founded in that era (played in
  // the page by the sim and the balanced bot, then loaded through the game's own save) with the large Yak panel.
  ...[['desknet', 'preinternet', 30, null], ['awayim', 'dotcom', 60, null], ['hipcheck', 'dotcom', 240, "s.era.id === 'web2'"]].map(([app, start, weeks, until]) => ({
    id: `iface-${app}`, title: `Interface: ${app}`, query: 'seed=1&eras&speed=0', still: true, warmup: 1,
    setup: `(async () => {
      const { createGame } = await import('/src/sim/state.js');
      const { tick } = await import('/src/sim/tick.js');
      const b = await import('/src/sim/bots.js');
      const { saveGame } = await import('/src/save/save.js');
      const s = createGame({ seed: 1, startEra: '${start}' });
      for (let i = 0; i < ${weeks} && !s.gameOver; i++) { if (${until ?? 'false'}) break; b.botDecide('balanced', s); b.botTurn('balanced', s); tick(s); }
      b.botDecide('balanced', s);
      if (!saveGame(s, localStorage)) throw new Error('could not save the era game');
      const r = window.__HITL.controls.continueGame();
      if (!r.ok) throw new Error('the game refused the era save: ' + (r.reason ?? ''));
      ${YAK_ONLY};
      window.__HITL.setSpeed?.(0);
      window.__HITL.emit((window.__HITL.state.chatLog ?? []).slice(-15));
    })()`,
    actions: [...CLEAR_EARLY, { at: 3.2, js: OPEN_YAK },
      { at: 4.4, js: "(() => { if (!document.querySelector('.chat.yak')?.getClientRects().length) console.error('capture: the full Yak panel is not open'); })()" }],
    screenshots: [4.6], record: '3840x2160',
    // The chat panel sits in the bottom left corner; the 4K recording is cropped round it.
    out: [{ path: `iface/${app}.webp`, size: '342x400', from: 4.6, crop: { x: 0, y: 0.815, w: 0.089, h: 0.185 } }],
    publish: true,
  })),

  // docs/features/eras.md and interface.md: the screens of one feature each. A company is founded in the entry's
  // era, played in the page by the sim and the balanced bot until the screen has something to show, then loaded
  // through the game's own save. `open` are the taps that bring the screen up; `check` is true once it is there.
  ...[
    // Outside letters are rare, so two are delivered by the sim's own sender once the company has people and a product.
    { name: 'mail', start: 'classic', until: "s.week > 60 && s.staff.some((p) => !p.founder && p.seniority !== 'junior') && s.products.some((p) => !p.retired)", open: [KEY('i', 'KeyI')], check: "document.body.textContent.includes('Chain of Value') || window.__HITL.state.mail.length >= 2",
      tweak: "const { sendTemplate } = await import('/src/sim/mail.js'); const { createRng } = await import('/src/sim/rng.js'); const ctx = { state: s, rng: createRng(3), emit: () => {} }; const who = s.staff.find((p) => !p.founder && p.seniority !== 'junior').id; const product = s.products.find((p) => !p.retired).id; for (const [id, mc] of [['partnership_offer', { productId: product, staffId: null }], ['recruiter_poach', { productId: null, staffId: who }]]) if (!sendTemplate(ctx, id, { kind: id, model: null, ...mc })) throw new Error('capture: ' + id + ' would not send');" },
    { name: 'gold-master-policy', start: 'preinternet', until: 's.products.some((p) => p.boxed)', open: [KEY('p', 'KeyP')], check: "document.body.textContent.includes('gold master')" },
    { name: 'sold-out', start: 'preinternet', until: "(await import('/src/sim/boxed.js')).outOfStock(s).length", open: [], check: "/sold out/i.test(document.body.textContent)" },
    { name: 'ie6-build', start: 'web2', until: 's.projects.some((j) => j.compatibility)', open: [KEY('b', 'KeyB'), CLICK_STARTS('Projects')], check: "/browser/i.test(document.body.textContent)" },
    { name: 'web2-decision', start: 'web2', weeks: 8, event: 'web2_activex', check: "window.__HITL.state.pendingDecision?.eventId === 'web2_activex'" },
    { name: 'dotcom-goals', start: 'dotcom', weeks: 500, until: 's.flags.dotcom?.webLaunched', open: [KEY('r', 'KeyR'), CLICK_STARTS('Goals')], check: "document.body.textContent.includes('Still answering the phone')" },
    { name: 'period-hire', start: 'preinternet', weeks: 12, tweak: "s.candidates.slice(0, 2).forEach((c, i) => { c.traits = [['job_hopper', 'caffeinated'][i]]; });", open: [KEY('t', 'KeyT'), CLICK_STARTS('Hire')], check: "/fax machine/i.test(document.body.textContent)" },
    { name: 'era-record', start: 'chatgbt', weeks: 20, open: [KEY('r', 'KeyR')], check: "/era/i.test(document.body.textContent)" },
    { name: 'incident-card', start: 'classic', until: 's.outage', weeks: 600, open: [], check: "/SEV/.test(document.body.textContent)" },
  ].map(({ name, start, weeks = 300, until = 'false', event = null, tweak = '', open = [], check }) => ({
    // Where the screen sits in the 1920x1080 frame, as x, y, width, height; a name without one keeps the whole frame.
    box: {
      mail: [1350, 155, 555, 485], 'gold-master-policy': [1350, 170, 555, 815], 'sold-out': [15, 20, 990, 345],
      'web2-decision': [1405, 470, 500, 600], 'dotcom-goals': [1350, 170, 560, 905], 'era-record': [1350, 170, 560, 905],
      'period-hire': [1347, 95, 560, 540], 'incident-card': [1245, 160, 360, 275],
    }[name],
    name, start, weeks, until, event, tweak, open, check,
  })).map(({ box, name, start, weeks, until, event, tweak, open, check }) => ({
    id: `still-${name}`, title: `Feature screen: ${name}`, query: 'seed=1&eras&speed=0', still: true, warmup: 1, seconds: 10,
    setup: `(async () => {
      const { createGame } = await import('/src/sim/state.js');
      const { tick } = await import('/src/sim/tick.js');
      const b = await import('/src/sim/bots.js');
      const { saveGame } = await import('/src/save/save.js');
      const s = createGame({ seed: 1, startEra: '${start}' });
      const met = async () => (${until});
      for (let i = 0; i < ${weeks} && !s.gameOver; i++) { b.botDecide('balanced', s); b.botTurn('balanced', s); tick(s); if (await met()) break; }
      if ('${until.replace(/'/g, '')}' !== 'false' && !(await met())) throw new Error('capture: ${name} never came up in this career');
      s.cash = Math.max(s.cash, 50000);
      s.asks = []; s.pendingDecision = null; ${tweak}
      ${event ? `s.scheduled.push({ id: 'sch_shot', week: s.week + 1, kind: 'event', payload: { eventId: '${event}', subjectId: null } });` : ''}
      if (!saveGame(s, localStorage)) throw new Error('could not save the game');
      const r = window.__HITL.controls.continueGame();
      if (!r.ok) throw new Error('the game refused the save: ' + (r.reason ?? ''));
      window.__HITL.setSpeed?.(0);
    })()`,
    // A decision is raised by the game's own tick: the cards from loading are closed, then the clock runs.
    actions: [...(event ? [...[0, 0.3, 0.6, 1].map((at) => ({ at, js: CLEAR_CARDS })), { at: 1.2, js: 'window.__HITL.setSpeed(4)' }] : CLEAR_EARLY), ...open.map((js, i) => ({ at: 3.4 + i * 0.6, js })),
      { at: 9, js: `if (!(${check})) console.error('capture: the ${name} screen is not showing')` }],
    screenshots: [9.2],
    out: [{ path: `features/${name}.webp`, publishAs: `still-${name}`,
      ...(box ? { size: `${box[2]}x${box[3]}`, crop: { x: box[0] / 1920, y: box[1] / 1080, w: box[2] / 1920, h: box[3] / 1080 } } : { size: '1600x900' }) }],
    publish: true,
  })),

  // docs/features/eras.md: the year timeline, reached from the title with no company loaded.
  {
    id: 'still-year-timeline', title: 'Feature screen: year-timeline', query: 'speed=0', still: true, warmup: 2, seconds: 6,
    actions: [{ at: 1, js: CLICK_STARTS('Pick a year') }, { at: 5, js: "if (!document.body.textContent.includes('Best first game')) console.error('capture: the year-timeline screen is not showing')" }],
    screenshots: [5.2], out: [{ path: 'features/year-timeline.webp', size: '1600x900', publishAs: 'still-year-timeline' }], publish: true,
  },

  // docs/features/interface.md: the What's new card over the title. A dev server's build carries no card and a
  // capture has no network, so the game's own card component is fed example items with README pictures.
  {
    id: 'still-whats-new', title: 'Feature screen: whats-new', query: 'speed=0', still: true, warmup: 2, seconds: 8,
    actions: [{ at: 1, js: `(async () => {
      const items = [
        { title: 'Outages play out as scenes you can watch', line: 'A product outage now plays out in the office.', image: 'lockdown' },
        { title: 'The Waffle Party', line: 'A big enough year ends with waffles for everyone.', image: 'waffle' },
      ];
      const { createWhatsNew } = await import('/src/ui/whatsNew.js');
      const card = createWhatsNew({ layer: document.querySelector('.hitl'), version: 'v0.472.0', fetcher: async () => ({ ok: true, json: async () => ({ version: 'v0.472.0', id: 'capture', items }) }) });
      await card.loaded; card.open();
      document.querySelectorAll('.wn-pic').forEach((img, n) => { img.src = '/docs/readme/' + items[n].image + '.webp'; });
    })()` }, { at: 6, js: "if (![...document.querySelectorAll('.wn-pic')].every((i) => i.naturalWidth)) console.error('capture: the whats-new card is not showing')" }],
    screenshots: [6.5], out: [{ path: 'features/whats-new.webp', size: '1600x900', publishAs: 'still-whats-new' }], publish: true,
  },

  // docs/features/yak.md: a small reply prompt on a phone, played in the page until the team posts one.
  {
    id: 'still-phone-question', title: 'Feature screen: a small question on a phone', query: 'seed=1&speed=0', still: true, warmup: 1, seconds: 8, record: '390x844',
    setup: `(async () => {
      const { createGame } = await import('/src/sim/state.js');
      const { tick } = await import('/src/sim/tick.js');
      const b = await import('/src/sim/bots.js');
      const { saveGame } = await import('/src/save/save.js');
      const s = createGame({ seed: 1 });
      const asked = () => (s.chatPrompts ?? []).some((p) => p.size === 'small' && !p.resolved);
      for (let i = 0; i < 60; i++) { b.botDecide('balanced', s); b.botTurn('balanced', s); tick(s); }
      s.asks = []; s.pendingDecision = null;
      // The question is one the game sizes as small: its tick queues it, and presenting it asks it in Yak.
      const { dispatch } = await import('/src/sim/actions.js');
      const queued = () => (s.asks ?? []).find((a) => a.ref?.eventId === 'tabs_or_spaces');
      for (let i = 0; i < 6 && !queued(); i++) { s.scheduled.push({ id: 'sch_shot' + i, week: s.week + 1, kind: 'event', payload: { eventId: 'tabs_or_spaces', subjectId: null } }); tick(s); }
      if (queued()) dispatch(s, { type: 'presentAsk', askId: queued().id });
      if (!asked()) throw new Error('capture: the small question never came up');
      s.asks = []; s.pendingDecision = null;
      if (!saveGame(s, localStorage)) throw new Error('could not save the game');
      const r = window.__HITL.controls.continueGame();
      if (!r.ok) throw new Error('the game refused the save: ' + (r.reason ?? ''));
      window.__HITL.setSpeed?.(0);
    })()`,
    actions: [...CLEAR_EARLY, { at: 6.5, js: `if (!(window.__HITL.state.chatPrompts ?? []).some((p) => p.size === 'small')) console.error('capture: the small question is gone')` }],
    screenshots: [7], out: [{ path: 'features/phone-question.webp', size: '390x844', publishAs: 'still-phone-question' }], publish: true,
  },

  // docs/features/interface.md: Spot the AI.An Agents-era company with the AI Video Interviews policy on: the
  // Hire tab, Watch the interview, the feed and the transcript line by line, then the one follow-up question.
  {
    id: 'iface-spot-the-ai', title: 'Interface: Spot the AI', query: 'seed=1&speed=0', warmup: 1,
    setup: `(async () => {
      const { createGame } = await import('/src/sim/state.js');
      const { tick, dispatch } = await import('/src/sim/index.js');
      const b = await import('/src/sim/bots.js');
      const { saveGame } = await import('/src/save/save.js');
      const s = createGame({ seed: 1, startEra: 'agents' });
      for (let i = 0; i < 6 && !s.gameOver; i++) { b.botDecide('balanced', s); b.botTurn('balanced', s); tick(s); }
      if (!dispatch(s, { type: 'setPolicy', id: 'ai_interviews', on: true }).ok) throw new Error('the AI Video Interviews policy would not switch on');
      if (!saveGame(s, localStorage)) throw new Error('could not save the agents game');
      const r = window.__HITL.controls.continueGame();
      if (!r.ok) throw new Error('the game refused the agents save: ' + (r.reason ?? ''));
      window.__HITL.setSpeed?.(0);
    })()`,
    actions: [
      ...[0, 0.3, 0.6].map((at) => ({ at, js: CLEAR_CARDS })),
      { at: 0.8, js: KEY('t', 'KeyT') }, { at: 1.4, js: CLICK_STARTS('Hire') },
      { at: 3.0, js: CLICK_SEL('.iv-watch') },
      { at: 4.5, js: `if (!document.querySelector('.iv')) console.error('capture: the Spot the AI card never opened')` },
      { at: 11.5, js: CLICK_SEL('.iv-ask') },
      { at: 14, js: `if (document.querySelectorAll('.iv-line').length < 4) console.error('capture: the interview transcript did not play')` },
    ],
    screenshots: [5, 14],
    out: [{ path: 'iface/spot-the-ai.mp4', size: '1280x720', from: 1.4, seconds: 14.6, loop: 'none' }], seconds: 16,
    publish: true,
  },

  // docs/features/moments.md: the AI interview. An Agents-era company with the policy on and a meeting
  // table hires its first candidate, which the sim always stages; the camera eases in on the hire.
  {
    id: 'moment-ai-interview', title: 'Staged moment: AI interview', query: 'seed=1&speed=0', warmup: 4,
    setup: `(async () => {
      const { createGame } = await import('/src/sim/state.js');
      const { tick, dispatch } = await import('/src/sim/index.js');
      const { suggestPlacement } = await import('/src/sim/office.js');
      const b = await import('/src/sim/bots.js');
      const { saveGame } = await import('/src/save/save.js');
      const s = createGame({ seed: 1, startEra: 'agents' });
      for (let i = 0; i < 6 && !s.gameOver; i++) { b.botDecide('balanced', s); b.botTurn('balanced', s); tick(s); }
      if (!dispatch(s, { type: 'setPolicy', id: 'ai_interviews', on: true }).ok) throw new Error('the AI Video Interviews policy would not switch on');
      s.cash = 1e6;
      const spot = suggestPlacement(s, 'meeting_table');
      if (!spot || !dispatch(s, { type: 'placeItem', itemId: 'meeting_table', x: spot.x, y: spot.y, rot: spot.rot }).ok) throw new Error('no free spot for a meeting table');
      if (!saveGame(s, localStorage)) throw new Error('could not save the agents game');
      const r = window.__HITL.controls.continueGame();
      if (!r.ok) throw new Error('the game refused the agents save: ' + (r.reason ?? ''));
      ${CLEAN};
      window.__HITL.setSpeed(1);
    })()`,
    actions: [
      ...[0, 0.3, 0.6].map((at) => ({ at, js: CLEAR_CARDS })),
      { at: 1, js: `(() => { const H = window.__HITL, c = H.state.candidates[0]; if (!H.dispatch({ type: 'hire', candidateId: c.id }).ok) throw new Error('capture: the hire was refused'); window.__hire = c.id; })()` },
      ...FOLLOW(`() => { let o = null; window.__hitlRender.scene.traverse((x) => { if (!o && x.userData.staffId === window.__hire) o = x.parent; }); return o ? o.getWorldPosition(new o.position.constructor()) : null; }`, 3, 1.2, 9),
      { at: 4, js: `(() => { if (window.__hitlRender.walkOf(window.__hire)?.temp?.moment !== 'ai_interview') console.error('capture: the interview is not playing'); })()` },
      ...CAMLOG(12),
    ],
    screenshots: [3, 5, 7],
    out: [{ path: 'moments/ai-interview.mp4', size: '1280x720', from: 0.8, seconds: 11, loop: 'none' }], seconds: 12,
    publish: true,
  },

  // docs/features/interface.md: Reports > Inventory of a pre-internet company with a boxed release and a batch on order.
  {
    id: 'iface-inventory', title: 'Interface: Reports > Inventory', query: 'seed=1&eras&speed=0', still: true, warmup: 1,
    setup: `(async () => {
      const { createGame } = await import('/src/sim/state.js');
      const { tick } = await import('/src/sim/tick.js');
      const { dispatch } = await import('/src/sim/index.js');
      const b = await import('/src/sim/bots.js');
      const { saveGame } = await import('/src/save/save.js');
      const s = createGame({ seed: 1, startEra: 'preinternet' });
      const boxed = () => s.products.find((p) => p.boxed);
      for (let i = 0; i < 160 && !s.gameOver && !(boxed() && boxed().boxed.installed > 0); i++) { b.botDecide('balanced', s); b.botTurn('balanced', s); tick(s); }
      b.botDecide('balanced', s);
      const p = boxed();
      if (!p) throw new Error('no boxed release in this career');
      s.cash = Math.max(s.cash, 50000);
      dispatch(s, { type: 'orderBatch', productId: p.id, units: 500 });
      // A card still waiting in the ask queue opens on load and keeps the Reports panel shut.
      s.asks = [];
      if (!saveGame(s, localStorage)) throw new Error('could not save the era game');
      const r = window.__HITL.controls.continueGame();
      if (!r.ok) throw new Error('the game refused the era save: ' + (r.reason ?? ''));
      window.__HITL.setSpeed?.(0);
      ${CLEAN};
    })()`,
    actions: [...CLEAR_EARLY, { at: 0.6, js: KEY('r', 'KeyR') }, { at: 1.4, js: CLICK_STARTS('Inventory') },
      // The order buttons and their delivery line sit below the drawer's first screen.
      { at: 2.0, js: "[...document.querySelectorAll('.modal-back.generic *')].find((e) => !e.children.length && e.textContent.includes('copies due'))?.scrollIntoView({ block: 'end' })" },
      // A refused order would leave the order buttons live with no delivery line.
      { at: 2.6, js: "(() => { const t = document.body.textContent; if (!t.includes('A batch is already on its way') || !t.includes('500 copies due')) console.error('capture: the Inventory tab does not show the 500 copies on order'); })()" }],
    screenshots: [3],
    // The Company drawer down the right edge.
    out: [{ path: 'iface/inventory.webp', size: '568x886',from: 3, crop: { x: 0.701, y: 0.11, w: 0.296, h: 0.82 } }],
    publish: true,
  },

  // docs/features/interface.md: the NOC mode card of the Ops panel, with a Network Operations Center placed.
  {
    id: 'iface-noc', title: 'Interface: the NOC mode card', query: 'mock=hq&time=day&speed=0', still: true, warmup: 1,
    setup: `(async () => {
      const H = window.__HITL, s = H.state; s.cash = 1e9;
      const { suggestPlacement } = await import('/src/sim/office.js');
      const spot = suggestPlacement(s, 'noc');
      if (!spot) throw new Error('no free spot for the NOC');
      const r = H.dispatch({ type: 'placeItem', itemId: 'noc', x: spot.x, y: spot.y, rot: spot.rot });
      if (!r.ok) throw new Error('placeItem refused: ' + (r.reason ?? ''));
      // The mock's incident counters would sit over an empty log; the stage shows a company with no incidents.
      Object.assign(s.stats ??= {}, { incidents: 0, caught: 0, breaches: 0 });
      ${CLEAN};
    })()`,
    actions: [...CLEAR_EARLY, { at: 0.6, js: KEY('o', 'KeyO') },
      { at: 2.0, js: "document.querySelector('.nocside')?.scrollIntoView({ block: 'center' })" },
      { at: 2.2, js: "(() => { if (!document.querySelector('.nocside')?.getClientRects().length) console.error('capture: the NOC card is not showing'); })()" }],
    screenshots: [3],
    // The top of the Products drawer: the Ops tab and the NOC card.
    out: [{ path: 'iface/noc.webp', size: '568x392',from: 3, crop: { x: 0.701, y: 0.118, w: 0.296, h: 0.362 } }],
    publish: true,
  },

  // docs/features/moments.md: the minor incentive rewards, awarded on camera in a real game.
  ...['finger_traps', 'balloons', 'caricature', 'melon_bar'].map((reward) => {
    const prop = AWARD_PROPS[reward], seconds = prop ? 22 : 20;
    return {
      id: `moment-incentive-${reward}`, title: `Staged moment: the ${reward} reward`, query: 'seed=1&speed=1', seconds, warmup: 0.5, record: '3840x2160',
      setup: `(async () => { await ${RUNG(reward)}; ${CLEAN}; })()`,
      actions: [...CLEAR_EARLY, ...WAFFLE_ACTIONS(seconds),
        ...(prop ? WINNER_THEN_PROP(prop) : FOLLOW(WINNER, 3.4, 0, 20)),
        // The award moves the ladder one rung; a run that missed it would publish an ordinary office.
        { at: 17, js: `(() => { const s = window.__HITL.state; if (s.flags.incentiveCount !== window.__rung + 1 || !window.__winner) console.error('capture: the ${reward} award did not happen on camera'); })()` },
        ...CAMLOG(seconds)], screenshots: prop ? [11, 14, 20] : [6, 10, 14],
      // With a prop to show, the clip opens as the camera catches up with the winner.
      out: [{ path: `moments/incentive-${reward}.mp4`, size: '1280x720', ...(prop ? { from: 10, seconds: 11.5 } : { from: 6, seconds: 11 }), loop: 'none', crop: { x: 0.25, y: 0.2, w: 0.5, h: 0.56 } }],
      publish: true,
    };
  }),

  // docs/features/sound.md: the four music night genres. The live week raises the genre decision, the item
  // answers it, and the game's own spotlight camera follows the dance break.
  ...['corporate_synthwave', 'motivational_polka', 'aggressive_bossa_nova', 'sad_lofi'].map((genre, i) => ({
    id: `moment-music-${genre}`, title: `Staged moment: music night, ${genre}`, query: 'seed=1&speed=1', seconds: 40, warmup: 0.5, record: '3840x2160', audio: true,
    setup: `(async () => { await ${PLAY({ weeks: 176, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE} sim.stageIncentive(s, 'music_night');` })}; await ${PRE_DECISION('music_night_genre', 16)}; ${CLEAN}; })()`,
    actions: [{ at: 0, js: NO_SAY }, ...CLEAR_EARLY, ...CHOOSE_WHEN('music_night_genre', i, 1, 20, 3), ...Array.from({ length: 36 }, (_, k) => ({ at: k + 4.5, js: CLICK('Onward') })),
      // The genre card answered and the dance break raised: the winner is cleared and the ladder has moved.
      { at: 30, js: `(() => { const s = window.__HITL.state; if (s.pendingDecision?.eventId === 'music_night_genre' || s.flags.musicNightWinner) console.error('capture: the ${genre} genre was never picked'); })()` },
      ...CAMLOG(40)],
    screenshots: [14, 18, 22, 26],
    out: [{ path: `moments/music-${genre}.mp4`, size: '1280x720', from: 13, seconds: 14, loop: 'none', crop: { x: 0.2, y: 0.3, w: 0.5, h: 0.5 } }],
    publish: true,
  })),

  // docs/features/nods.md: the oat milk pallets. No bot reaches the decision, so a real game is played into the
  // Agents era and the event is scheduled for the next week; the game's tick raises it and stages the pallets.
  {
    id: 'decision-oat_milk', title: 'Decision prop: the oat milk pallets', query: 'seed=1&speed=1', seconds: 14, warmup: 1,
    setup: `(async () => { await ${PLAY({ weeks: 500, until: 's.week >= s.eraSchedule.agents + 2', after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE} s.scheduled.push({ id: 'sch_oat', week: s.week + 1, kind: 'event', payload: { eventId: 'oat_milk', subjectId: null } });` })}; await ${PRE_DECISION('oat_milk', 16)}; ${CLEAN}; ${NO_CARD}; ${NO_SAY}; })()`,
    actions: [...OPEN(['oat_milk']), ...FOLLOW(['oat_milk'], 6, 0, 14, 0, true),
      { at: 11, js: `(() => { if (window.__HITL.state.pendingDecision?.eventId !== 'oat_milk') console.error('capture: the oat milk decision is not open'); })()` }],
    screenshots: [11],
    out: [{ path: 'decisions/oat_milk.webp', size: '1280x720', from: 11 }],
    publish: true,
  },

  // docs/features/decisions.md: the demo day smoothie. The decision is scheduled into a real game in its first
  // months (the bot never meets it), and the game's tick raises it and stages the smoothie on a desk.
  {
    id: 'decision-investor_demo_day', title: 'Decision prop: the demo day smoothie', query: 'seed=1&speed=1', seconds: 14, warmup: 1,
    setup: `(async () => { await ${PLAY({ weeks: 30, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE} s.scheduled.push({ id: 'sch_demo', week: s.week + 1, kind: 'event', payload: { eventId: 'investor_demo_day', subjectId: null } });` })}; await ${PRE_DECISION('investor_demo_day', 4)}; ${CLEAN}; ${NO_CARD}; ${NO_SAY}; })()`,
    actions: [...OPEN(['smoothie']), ...FOLLOW(['smoothie'], 6, 0, 14, 0, true),
      { at: 11, js: `(() => { if (window.__HITL.state.pendingDecision?.eventId !== 'investor_demo_day') console.error('capture: the demo day decision is not open'); })()` }],
    screenshots: [11],
    out: [{ path: 'decisions/investor_demo_day.webp', size: '1280x720', from: 11 }],
    publish: true,
  },

  // docs/features/moments.md: the growth celebration. The engineer with the most open floor around them takes
  // the real choosePath action; the game's own celebrate and promotion beat follow.
  {
    id: 'moment-growth', title: 'Staged moment: a career path celebration', query: 'seed=1&speed=1', seconds: 20, warmup: 0.5, record: '3840x2160',
    setup: `(async () => { await ${PLAY({ weeks: 176, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE} (s.unlocks ??= {}).paths ??= s.week;` })}; ${CLEAN}; ${NO_SAY}; })()`,
    actions: [...CLEAR_EARLY,
      { at: 0.2, js: `(() => { const R = window.__hitlRender, s = window.__HITL.state; const at = new Map(); R.scene.traverse((o) => { if (o.userData.staffId) at.set(o.userData.staffId, o.parent.getWorldPosition(new o.position.constructor())); });
        const eng = s.staff.filter((p) => p.role === 'engineer' && !p.path && !p.remote && p.mood !== 'away' && at.has(p.id));
        const gap = (p) => Math.min(...[...at].filter(([id]) => id !== p.id).map(([, q]) => q.distanceTo(at.get(p.id))));
        const who = eng.reduce((a, b) => (gap(b) > gap(a) ? b : a), eng[0]); if (!who) { console.error('capture: no engineer to promote'); return; }
        who.pathPending = true; window.__winner = who.id; })()` },
      // The pick as the interface makes it: the action, then the events the scene listens for (stopWatch.js).
      // The game's own camera frames the scene, so nothing is followed.
      { at: 2, js: `(() => { const r = window.__HITL.dispatch({ type: 'choosePath', staffId: window.__winner, pathId: 'architect' }); if (r && r.ok === false) console.error('capture: choosePath refused: ' + r.reason);
        dispatchEvent(new CustomEvent('hitl:pathPicked', { detail: { staffId: window.__winner, pathId: 'architect' } })); dispatchEvent(new CustomEvent('hitl:stopOver', { detail: {} })); })()` },
      { at: 3, js: `(() => { const a = window.__hitlRender.growthScenes?.asked; if (!a?.played || a.size !== 'full') console.error('capture: not the full path scene: ' + JSON.stringify(a)); })()` },
      ...CAMLOG(20)], screenshots: [3, 5, 7, 9],
    out: [{ path: 'moments/growth.mp4', size: '1280x720', from: 1, seconds: 8, loop: 'none' }],
    publish: true,
  },

  // docs/features/moments.md: back from training. The engineer with the most to gain takes a real course;
  // the wave, the return, the card's numbers and the thrown cap are all the game's own.
  {
    id: 'moment-training', title: 'Staged moment: back from training', query: 'seed=1&speed=1', seconds: 46, warmup: 2, audio: true,
    setup: TRAINEES(400, 's.office.stage === 1 && s.staff.length >= 8'),
    actions: [...CLEAR_EARLY, ...SEND_ON_COURSE,
      // Following turns the game's moment camera off; the scene's own shot needs it back before the return.
      { at: 12.5, js: `dispatchEvent(new CustomEvent('hitl:cameraSettings', { detail: { momentCamera: true, swoops: true } }))` },
      // A decision that comes while they are away gets its first answer, well before they are back.
      ...CHOOSE_WHEN(null, 0, 3, 18, 1),
      // The clip is of the full scene: report the small one, and what turned the full one down.
      { at: 30, js: `(() => { const a = window.__hitlRender.training?.asked; if (a?.size !== 'full' || !a.spot) console.error('capture: not the full scene: ' + JSON.stringify(a)); })()` },
      ...CAMLOG(46)], screenshots: [8, 28, 32, 36],
    out: [{ path: 'moments/training.mp4', size: '1280x720', from: 4, seconds: 31, loop: 'none' }],
    publish: true,
  },
  {
    // At HQ: the bag down on the floor, the wave, and off to the course.
    id: 'moment-training-goodbye', title: 'Staged moment: the goodbye before a course', query: 'seed=4&speed=1&time=day', seconds: 18, warmup: 2, audio: true,
    setup: TRAINEES(900, 's.office.stage === 2'),
    actions: [...CLEAR_EARLY, ...SEND_ON_COURSE, ...CHOOSE_WHEN(null, 0, 3, 18, 1), ...CAMLOG(18)],
    screenshots: [3, 5],
    out: [{ path: 'moments/training-goodbye.mp4', size: '1280x720', from: 1.6, seconds: 8, loop: 'none', crop: MIDDLE }],
    publish: true,
  },

  // The company party: a company-wide celebrate with its cause, in a real game. The banner is a DOM label
  // (.hitl-banner) that lives a few seconds, so the guard looks for it while it is up.
  {
    id: 'moment-company-party', title: 'Staged moment: the company party', query: 'seed=1&speed=1', seconds: 14, warmup: 0.5,
    setup: `(async () => { await ${PLAY({ weeks: 176, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE}` })}; ${CLEAN}; ${NO_SAY}; })()`,
    actions: [...CLEAR_EARLY,
      ...FOLLOW(`() => { const R = window.__hitlRender; const ps = []; R.scene.traverse((o) => { if (o.userData.staffId) ps.push(o.parent.getWorldPosition(new o.position.constructor())); }); if (!ps.length) return null; return { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: 0, z: ps.reduce((a, p) => a + p.z, 0) / ps.length }; }`, 2.4, 0, 14),
      { at: 1, js: `window.__HITL.emit([{ type: 'celebrate', cause: 'Notemind launched' }])` },
      { at: 2.5, js: `(() => { if (!document.querySelector('.hitl-banner')) console.error('capture: the party banner is not showing'); })()` },
      ...CAMLOG(14)], screenshots: [2, 3, 5, 8],
    out: [{ path: 'moments/company-party.mp4', size: '1280x720', from: 0.8, seconds: 7, loop: 'none', crop: { x: 0.1, y: 0.08, w: 0.8, h: 0.8 } }],
    publish: true,
  },

  // The same celebrate on a phone-width page, with a longer cause so the banner wraps. The banner is a DOM label
  // sized in CSS pixels, so the party clip records at 1920x1080 (not 4K) to keep it legible at 1280x720.
  {
    id: 'moment-company-party-phone', title: 'Staged moment: the company party banner on a phone', query: 'seed=1&speed=1', seconds: 8, warmup: 0.5, record: '390x844',
    setup: `(async () => { await ${PLAY({ weeks: 176, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE}` })}; ${CLEAN}; ${NO_SAY}; })()`,
    actions: [...CLEAR_EARLY,
      ...FOLLOW(`() => { const R = window.__hitlRender; const ps = []; R.scene.traverse((o) => { if (o.userData.staffId) ps.push(o.parent.getWorldPosition(new o.position.constructor())); }); if (!ps.length) return null; return { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: 0, z: ps.reduce((a, p) => a + p.z, 0) / ps.length }; }`, 2.4, 0, 8),
      { at: 1, js: `window.__HITL.emit([{ type: 'celebrate', cause: 'Product of the Year: Notemind, with a very long name for the banner to wrap' }])` },
      { at: 3, js: `(() => { if (!document.querySelector('.hitl-banner')) console.error('capture: the party banner is not showing'); })()` }],
    screenshots: [3],
    out: [{ path: 'moments/company-party-phone.webp', size: '390x844', from: 3 }],
    publish: true,
  },

  // docs/features/decisions.md: what each decision stages in the office while its card is up. The pre-tick
  // snapshot is opened, the game's tick raises the card, the card is hidden and the camera holds on the prop.
  ...DECISION_PROPS.map(([id, query, prop, zoom = 5.5, center = false]) => {
    const quiet = QUIET_GAGS.has(id);
    return {
      id: `decision-${id}`, title: `Decision prop: ${id}`, query: 'seed=1&speed=1', moment: ANY_CHOICE(query), pre: true, still: true, warmup: 8,
      // A quiet gag opens the index's pre-tick save with the quiet-events switch back on, as a player's game has it.
      // The water cooler review's indexed game is in lockdown, whose call panel would sit over the still.
      // A question already met is what lets an event stay quiet; an unrelated card may still arrive.
      setup: quiet ? `(async () => { ${QUIET_ON}; (window.__HITL.state.firstAsksSeen ??= []).push('${id}'); ${CLEAN}; ${NO_CARD}; ${NO_LAUNCH_CARD}; ${NO_SAY}; })()` : `(() => { ${id === 'coffee_wanted_corner' ? STAGE_ONLY : CLEAN}; ${NO_CARD}; ${NO_LAUNCH_CARD}; ${NO_SAY}; })()`,
      // A prop a choice leaves behind exists only after the card is answered (by key, as a player would).
      // The held props are turned to their clearest view and framed at the office-scaled zoom.
      actions: [...OPEN(SMALL_PROP_DECISIONS.has(id) ? [prop] : undefined),
        ...(LEFT_BEHIND.has(id) && !quiet ? CHOOSE_WHEN(id, LEFT_BEHIND.get(id), 1, 8, 1.5) : []),
        ...(quiet ? [{ at: 8.5, js:`(() => { const R = window.__hitlRender; if (window.__HITL.state.pendingDecision?.eventId === '${id}') console.error('capture: ${id} opened a card, expected a quiet event'); else if (!R.props.current().some((p) => p.prop === '${prop}')) console.error('capture: the ${id} prop is not up'); })()` }] : []),
        ...FOLLOW([prop], zoom, 0, LEFT_BEHIND.has(id) && !quiet ? 20 : 14, 0, center, SMALL_PROP_DECISIONS.has(id)),
        ...(quiet ? [] : [{ at: LEFT_BEHIND.has(id) ? 13.8 : 4.8, js: `(() => { if (!window.__hitlRender.props.current().some((p) => p.prop === '${prop}')) console.error('capture: the ${id} prop is not up at the still'); })()` }])],
      screenshots: [quiet ? 9 : LEFT_BEHIND.has(id) ? 14 : 5],
      out: [{ path: `decisions/${id}.webp`, size: '1280x720', from: quiet ? 9 : LEFT_BEHIND.has(id) ? 14 : 5 }],
      publish: true,
    };
  }),

  // docs/features/decisions.md: props a particular answer leaves behind, where the plain decision still
  // shows the card's own prop. The expo's first ask still raises a card.
  ...[['swag-booth', 'conference_expo', 1, 'swag_box'], ['curtain', 'moonshot_pitch', 0, 'curtain']].map(([name, eventId, choice, prop]) => ({
    id: `decision-${name}`, title: `Decision prop left behind: ${name}`, query: 'seed=1&speed=1', moment: eventId, pre: true, still: true, warmup: 8,
    setup: `(() => { ${CLEAN}; ${NO_CARD}; ${NO_LAUNCH_CARD}; ${NO_SAY}; })()`,
    actions: [...OPEN(), ...CHOOSE_WHEN(eventId, choice, 1, 8, 1.5), ...FOLLOW([prop], 5.5, 0, 20, 0, true),
      { at: 13.5, js: `(() => { if (!window.__hitlRender.props.current().some((p) => p.prop === '${prop}')) console.error('capture: the ${prop} is not up'); })()` }],
    screenshots: [14],
    out: [{ path: `decisions/${name}.webp`, size: '1280x720', from: 14 }],
    publish: true,
  })),

  // docs/features/nods.md, Earned theme packs, and the sabbatical sign of company.md: one pinned HQ whose
  // rival is stalled, shut down here, with a trophy case and a server rack placed and all three packs on.
  // [name, camera zoom, the object to follow, the crop's top left corner in a half-size window]
  ...[
    // Halfway between the framed skull and the cot, in a wider crop that holds both.
    ['incident-room', 4.2, `() => { const all = window.__hitlRender.props.current(), at = (prop) => { const o = all.find((x) => x.prop === prop)?.obj; return o ? o.getWorldPosition(new o.position.constructor()) : null; }; const a = at('war_skull'), b = at('war_corner'); return a && b ? a.lerp(b, 0.5) : null; }`, [0.09, 0.045], 0.82],
    ['rival-trophies', 4.6, `() => { let o; window.__hitlRender.scene.traverse((x) => { if (x.userData.movesOver && x.userData.span) o = x; }); return o ? o.getWorldPosition(new o.position.constructor()) : null; }`, [0.25, 0.1]],
    ['pack-medallions', 5, `() => { let o; window.__hitlRender.scene.traverse((x) => { if (x.userData.itemId === 'trophy_case') o = x; }); return o ? o.getWorldPosition(new o.position.constructor()) : null; }`, [0.25, 0.14]],
    ['throwback', 2.6, `() => { let n = 0, x = 0, z = 0; window.__hitlRender.scene.traverse((o) => { if (o.userData.staffId !== undefined) { const v = o.parent.getWorldPosition(new o.parent.position.constructor()); x += v.x; z += v.z; n++; } }); return window.__people ??= (n ? { x: x / n, z: z / n } : null); }`, [0.25, 0.22]],
    ['sabbatical-sign', 5.5, `() => { let o; window.__hitlRender.scene.traverse((x) => { if (x.userData.sign && x.visible) o = x; }); return o ? o.getWorldPosition(new o.position.constructor()) : null; }`, [0.25, 0.22]],
  ].map(([name, zoom, find, [x, y], size = 0.5]) => ({
    id: `still-${name}`, title: `Feature media: ${name}`, query: `seed=1&speed=1${name === 'sabbatical-sign' ? '' : '&packs=incident_room,rival_trophies,throwback'}`, still: true, warmup: 0.5, seconds: 15,
    setup: `(async () => { await ${PIN_LOAD('nods')}; ${CLEAN}; ${NO_CARD}; ${NO_SAY};
      // Staff growth cards come up over the office on their own.
      const st = document.createElement('style'); st.textContent = '#ui .trc-card, #ui .trc-tail { display: none !important; }'; document.head.append(st);
      const H = window.__HITL, s = H.state;
      const { suggestPlacement } = await import('/src/sim/office.js');
      ${name === 'sabbatical-sign'
        ? "const p = s.staff.find((q) => !q.founder && !q.remote && q.mood !== 'away' && q.assignment?.type !== 'sabbatical'); p.assignment = { type: 'sabbatical', targetId: null };"
        : `s.rival.status = 'dead';
      for (const itemId of ['trophy_case', 'server_rack']) {
        const spot = suggestPlacement(s, itemId);
        if (!spot || !H.dispatch({ type: 'placeItem', itemId, x: spot.x, y: spot.y, rot: spot.rot }).ok) throw new Error('capture: no spot for ' + itemId);
      }`} })()`,
    actions: [...Array.from({ length: 15 }, (_, i) => ({ at: i + 0.2, js: CLEAR_CARDS })), ...CHOOSE_WHEN(null, 0, 1, 14, 3), ...FOLLOW(find, zoom, 2, 15), MUST(13.9, PACK_SHOWS[name] ?? `(${find})()`, `the ${name} subject is not in the scene`)],
    screenshots: [14],
    out: [{ path: `packs/${name}.webp`, size: '1280x720', from: 14, crop: { x, y, w: size, h: size }, publishAs: `still-${name}` }],
    publish: true,
  })),

  // docs/features/decisions.md, The cloud bill has feelings: the hot rack while the card is up.
  {
    id: 'decision-agent_runaway_spend', title: 'Decision prop: agent_runaway_spend', query: 'seed=6&speed=1', still: true, warmup: 8,
    setup: `(async () => { await ${PIN_LOAD('cloud', { eventId: 'agent_runaway_spend', subjectId: null })}; ${CLEAN}; ${NO_CARD}; ${NO_SAY}; })()`,
    actions: [...OPEN(), ...FOLLOW(['rack_hot'], 4, 0, 14, 0, true),
      { at: 8, js: `(() => { if (!window.__hitlRender.props.current().some((p) => p.prop === 'rack_hot')) console.error('capture: the rack_hot is not up'); })()` }],
    screenshots: [8],
    out: [{ path: 'decisions/agent_runaway_spend.webp', size: '1280x720', from: 8 }],
    publish: true,
  },

  // docs/features/decisions.md, The agent version of the invoices: a quiet event. The pinned game
  // raises its own runaway-spend card first, which would hold the week, so any card is answered and
  // the camera finds the poster once the event puts it up.
  {
    id: 'decision-agent_invoice', title: 'Decision prop: agent_invoice', query: 'seed=6&speed=1', still: true, warmup: 0.5,
    setup: `(async () => { await ${PIN_LOAD('cloud', { eventId: 'agent_invoice', subjectId: null })}; ${STAGE_ONLY}; ${NO_SAY}; })()`,
    actions: [...OPEN(), ...FOLLOW(['invoice'], 5.5, 0, 30, 0, true),
      ...Array.from({ length: 28 }, (_, i) => ({ at: i + 1.2, js: `(() => { const H = window.__HITL; if (H.state.pendingDecision) H.dispatch({ type: 'resolveDecision', choice: 0 }); })()` })),
      { at: 22, js: `(() => { if (!window.__hitlRender.props.current().some((p) => p.prop === 'invoice')) console.error('capture: the invoice is not up'); })()` }],
    screenshots: [22],
    out: [{ path: 'decisions/agent_invoice.webp', size: '1280x720', from: 22 }],
    publish: true,
  },

  // docs/features/yak.md: the reply prompts. The pre-tick save of the week that raises each one is opened,
  // the game's tick posts it, and the large Yak (which keeps the game running) is scrolled to the prompt.
  ...YAK_PROMPTS.map((kind) => ({
    id: `yak-${kind}`, title: `Yak reply prompt: ${kind}`, query: 'seed=1&speed=1', ...(PINNED_PROMPTS[kind] ? {} : { moment: kind, pre: true }), still: true, warmup: 0.5,
    setup: PINNED_PROMPTS[kind] ? `(async () => { await ${PINNED_PROMPTS[kind]}; ${YAK_ONLY}; })()` : `(() => { ${YAK_ONLY}; })()`,
    actions: [
      ...[0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16, 18].map((at) => ({ at, js: CLEAR_CARDS })),
      ...CHOOSE_WHEN(null, 0, 1, 24, 1.5),
      // Yak holds the lines about a scene while it plays, so a scene is skipped.
      ...[4, 8, 12].map((at) => ({ at, js: "document.querySelector('#ui .mcap-skip')?.click()" })),
      { at: 0.4, js: OPEN_YAK },
      { at: 0.7, js: CLICK_SEL('.chat.yak .ysz[aria-label="large size"]') },
      ...Array.from({ length: 40 }, (_, i) => ({ at: 2 + i * 0.5, js: `(() => {
        const p = window.__HITL.state.chatPrompts.find((q) => q.kind === ${JSON.stringify(kind)});
        if (!p) return;
        const find = () => document.querySelector('.chat.yak .yprompt[data-prompt="' + CSS.escape(p.id) + '"]');
        if (!find()) [...document.querySelectorAll('.chat.yak button')].find((b) => b.getClientRects().length && b.textContent.trim().startsWith('#' + p.channel))?.click();
        const el = find();
        if (!el) return;
        el.scrollIntoView({ block: 'center' });
        (window.__captureMarks ??= []).push({ t: ${2 + i * 0.5}, label: 'yak-prompt', kind: ${JSON.stringify(kind)}, id: p.id, text: el.textContent.slice(0, 60), inPanel: (() => { const r = el.getBoundingClientRect(), q = document.querySelector('.chat.yak').getBoundingClientRect(); return r.top >= q.top && r.bottom <= q.bottom; })() });
      })()` })),
      // The still is only right when the prompt is open and fully in view just before it is taken.
      { at: 21.8, js: `(() => {
        const p = window.__HITL.state.chatPrompts.find((q) => q.kind === ${JSON.stringify(kind)});
        const el = p && document.querySelector('.chat.yak .yprompt[data-prompt="' + CSS.escape(p.id) + '"]');
        // console.error fails this item only; a throw would end the whole capture run.
        if (!el) return console.error('capture: the ${kind} prompt is not in the Yak panel');
        const r = el.getBoundingClientRect(), q = document.querySelector('.chat.yak').getBoundingClientRect();
        if (!r.width || r.top < q.top || r.bottom > q.bottom) console.error('capture: the ${kind} prompt is outside the Yak panel');
      })()` },
    ],
    screenshots: [22],
    out: [{ path: `yak/${kind}.webp`, size: '640x747', from: 22, crop: { x: 0, y: 0.418, w: 0.28, h: 0.582 }, publishAs: `yak-${kind}` }],
    publish: true,
  })),

  // docs/features/office.md: Throughput. The debug switch starts a session for someone whose screen
  // the camera sees, and the camera stays on them.
  {
    id: 'office-game', title: 'Throughput: someone plays a factory game on their monitor', ...OFFICE(400, 's.office.stage === 1 && s.staff.length >= 12'), query: 'seed=1&speed=1&time=day&game=1', seconds: 14,
    actions: [{ at: 0, js: 'window.__hitlRender.setTiltShift(false)' }, ...CLEAR_EARLY, { at: 0.8, js: CRAWL }, ...FOLLOW(GAME_DESK, 5, 1, 14, 0, true), ...CAMLOG(14)],
    screenshots: [8],
    record: '3840x2160',
    // The middle of the 4K recording: the monitor is the centre of the frame.
    out: [{ path: 'office/game.mp4', size: '1280x720', from: 2, seconds: 11, loop: 'none', crop: { x: 0.375, y: 0.375, w: 0.25, h: 0.25 } }],
    publish: true,
  },
  // The burnt-out version: the same screen, the line backing up and the count draining.
  {
    id: 'office-game-stall', title: 'Throughput: a burnt-out player stares at a jammed line', ...OFFICE(400, 's.office.stage === 1 && s.staff.length >= 12'), query: 'seed=1&speed=1&time=day&game=stall', seconds: 16,
    actions: [{ at: 0, js: 'window.__hitlRender.setTiltShift(false)' }, ...CLEAR_EARLY, { at: 0.8, js: CRAWL }, ...FOLLOW(GAME_DESK, 5, 1, 16, 0, true), ...CAMLOG(16)],
    screenshots: [14],
    record: '3840x2160',
    out: [{ path: 'office/game-stall.mp4', size: '1280x720', from: 2, seconds: 13, loop: 'none', crop: { x: 0.375, y: 0.375, w: 0.25, h: 0.25 } }],
    publish: true,
  },

  // docs/features/decisions.md and people.md: the BigCo recruiter, raised by the game's own tick for a
  // seated senior among colleagues (the index's subjects stand alone), then "Wish them well", and the
  // people nearest turning to watch them go.
  {
    id: 'decision-poached_by_bigco', title: 'The BigCo recruiter: the card, then the farewell', query: 'seed=1&speed=1&time=day', seconds: 26, warmup: 6,
    setup: `(async () => { await ${PLAY({ weeks: 400, until: "s.office.stage === 1 && s.staff.length >= 12 && s.staff.filter((p) => p.seniority === 'senior' && !p.founder).length >= 2", after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE}` })}; ${CLEAN}; document.getElementById('clean-shot').textContent += ' #labels .hitl-stat, #labels .hitl-banner { display: none !important; }'; ${NO_SAY}; })()`,
    actions: [...CLEAR_EARLY, ...Array.from({ length: 12 }, (_, i) => ({ at: 0.3 + i * 0.5, js: RECRUITER_NEXT })),
      { at: 7, js: `(() => { if (!window.__subj) console.error('capture: no senior for the recruiter'); })()` },
      ...FOLLOW(SUBJECT_HELD, 3.2, 0.5, 26), ...ANSWER_OTHERS('poached_by_bigco', 0.5, 12), ...CHOOSE_WHEN('poached_by_bigco', 1, 1, 26, 6),
      // The clock ran at 4x to reach the week; the farewell plays at normal speed.
      ...Array.from({ length: 50 }, (_, i) => ({ at: 1 + i * 0.5, js: `(() => { const H = window.__HITL; if (H.state.pendingDecision?.eventId === 'poached_by_bigco') window.__sawCard = true; else if (window.__sawCard && !window.__slowed) { window.__slowed = true; H.setSpeed?.(1); } })()` })),
      ...CAMLOG(26)],
    screenshots: [11],
    out: [
      { path: 'decisions/poached_by_bigco.webp', size: '1280x720', from: 11, publishAs: 'decision-poached_by_bigco' },
      { path: 'moments/farewell.mp4', size: '1280x720', from: 12, seconds: 11, loop: 'none', publishAs: 'moment-farewell' },
    ],
    publish: true,
  },

  // docs/features/company.md: the first decision of a new company. The garage's two founders start the
  // starter product from New Product, the game raises the card, and the first answer is picked.
  {
    id: 'moment-founding-funding', title: 'Staged moment: who is paying for this', query: 'seed=1&speed=1', seconds: 16, warmup: 1, audio: true,
    // The URL's own game is already funded, so the title screen's founding options start a new one.
    setup: `(async () => { window.__HITL.controls.newGame({ seed: 1, funding: 'ask', clock: 'firstProduct' }); ${CLEAN}; })()`,
    actions: [...CLEAR_EARLY, { at: 2, js: KEY('b', 'KeyB') },
      { at: 4.5, js: `[...document.querySelectorAll('button')].find((b) => b.getClientRects().length && b.textContent.includes('Start building'))?.click()` },
      ...CHOOSE_WHEN('founding_funding', 0, 5, 16, 7),
      { at: 7, js: `if (window.__HITL.state.pendingDecision?.eventId !== 'founding_funding') console.error('capture: the funding card did not open')` }],
    screenshots: [8, 14],
    out: [{ path: 'moments/founding-funding.mp4', size: '1280x720', from: 1.5, seconds: 13, loop: 'none' }],
    publish: true,
  },
  // docs/features/company.md: who a product is for. A company with products opens New Product, picks a kind
  // of app and each of the three audiences in turn; the drawer is the shot.
  {
    id: 'iface-who-for', title: 'Interface: Who a product is for', query: 'seed=1&speed=0', warmup: 1, seconds: 15,
    setup: `(async () => { await ${PLAY({ weeks: 90, after: `${IN_OFFICE}${DROP_UNSTAFFED}${STAFF_IDLE} s.cash = Math.max(s.cash, 400000);` })}; ${CLEAN}; })()`,
    actions: [...CLEAR_EARLY, { at: 0.6, js: KEY('b', 'KeyB') }, { at: 1.4, js: CLICK('New product') },
      { at: 2.2, js: CLICK_SEL('button.hud-tile[aria-label^="Notes"]') },
      { at: 3.0, js: CLICK_SEL('button[aria-label^="Who is it for"]') },
      // A click on a tile that is not there does nothing, so each pick is checked against the tile being on.
      ...['Everybody', 'Fans', 'Companies'].flatMap((who, i) => [
        { at: 5 + i * 2.5, js: CLICK_SEL(`button.hud-tile[aria-label^="${who}"]`) },
        { at: 5.5 + i * 2.5, js: `if (!document.querySelector('button.hud-tile[aria-label^="${who}"][aria-pressed="true"]')) console.error('capture: ${who} was not picked')` },
      ]),
    ],
    screenshots: [4, 8, 13],
    out: [{ path: 'iface/who-for.mp4', size: '566x910', from: 2.2, seconds: 12, loop: 'none', crop: { x: 1340 / 1920, y: 118 / 1080, w: 566 / 1920, h: 910 / 1080 } }],
    publish: true,
  },
];

export const ITEMS = ALL_ITEMS.map(forPage);
