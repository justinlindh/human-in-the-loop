// Audio data: buses, ducks, cues, which sim events and UI actions make which cues, music per era,
// voice banks, and the voice rules. Everything tunable lives here; the director reads it and never
// hardcodes a sound. File ids are asset ids (see assets.js); a missing asset falls back to a
// synthesized placeholder with the same id.

export const BUSES = {
  music: { gain: 0.55, limit: 1 },
  ambience: { gain: 0.35, limit: 3 },
  sfx: { gain: 0.8, limit: 6 },
  ui: { gain: 0.6, limit: 4 },
  voice: { gain: 0.85, limit: 6 },
};
export const BUS_IDS = Object.keys(BUSES);

// Target multiplier on the music bus while a duck is held; attack and release in seconds.
export const DUCK = {
  dance: { music: 0.12, attack: 0.6, release: 2 },
  voice: { music: 0.7, attack: 0.08, release: 0.6 },
  cheer: { music: 0.6, attack: 0.05, release: 1.5 },
  decision: { music: 0.45, attack: 0.3, release: 1.2 },
  stinger: { music: 0.25, attack: 0.3, release: 1 },
  // The hush before a training result.
  trainPause: { music: 0.1, attack: 0.5, release: 0.8 },
};

// priority 1..10 (higher steals lower on a full bus); cooldown in s per cue; files: variants picked by rng.
export const CUES = {
  'ui.click': { bus: 'ui', files: ['ui/click'], cooldown: 0.03, priority: 2 },
  'ui.open': { bus: 'ui', files: ['ui/open'], cooldown: 0.05, priority: 2 },
  'ui.close': { bus: 'ui', files: ['ui/close'], cooldown: 0.05, priority: 2 },
  'ui.confirm': { bus: 'ui', files: ['ui/confirm'], cooldown: 0.05, priority: 3 },
  'ui.error': { bus: 'ui', files: ['ui/error'], cooldown: 0.2, priority: 3 },
  'ui.coin': { bus: 'ui', files: ['ui/coin'], cooldown: 0.08, priority: 3 },
  // Presses of the moulded buttons: ordinary, and the main (yellow or green) one.
  'ui.press': { bus: 'ui', files: ['ui/press'], cooldown: 0.05, priority: 2, delivered: true },
  'ui.press_main': { bus: 'ui', files: ['ui/press_main'], cooldown: 0.05, priority: 3, delivered: true },
  // A meter's beads knocking home. They sit on the sound-effects bus so that slider turns them off. The
  // director keeps them silent at top speed and on a phone on Low. Timing is BEADS.
  'sfx.bead': { bus: 'sfx', files: ['ui/bead_1', 'ui/bead_2', 'ui/bead_3', 'ui/bead_4', 'ui/bead_5'], priority: 1, gain: 0.6, delivered: true },
  'sfx.beadDrop': { bus: 'sfx', files: ['ui/bead_drop'], priority: 1, gain: 0.6, delivered: true },
  // The training scenes (hitl:training, see TRAINING). Each cue's files are takes of one sound.
  ...Object.fromEntries([
    ['train.stat1', 'stat1', 3], ['train.stat2', 'stat2', 3], ['train.stat3', 'stat3', 3], ['train.biggest', 'biggest', 3],
    ['train.zero', 'zero', 3], ['train.greeting', 'greeting', 3], ['train.held', 'held', 2, 'trainPause'], ['train.chord', 'chord', 3, null, 7],
    ['train.breakthrough', 'breakthrough', 1, 'stinger', 8], ['train.idea', 'idea', 1, null, 7],
  ].map(([id, name, takes, duck, priority = 6]) => [id, {
    // The sounds that close or crown a scene outrank its knocks, so a full bus never drops them.
    bus: 'sfx', cooldown: 0.05, priority, delivered: true, ...(duck && { duck }),
    files: takes > 1 ? Array.from({ length: takes }, (_, i) => `sfx/train_${name}_${i + 1}`) : [`sfx/train_${name}`],
  }])),
  'ui.blip': { bus: 'ui', files: ['ui/blip'], cooldown: 0.25, priority: 1 },
  // A Yak reply prompt opened: a soft ping, spaced out so it never nags.
  'ui.prompt': { bus: 'ui', files: ['ui/blip'], cooldown: 4, priority: 3, gain: 0.7 },
  'ui.decision': { bus: 'ui', files: ['ui/decision'], cooldown: 1, priority: 6, duck: 'decision' },
  'ui.unlock': { bus: 'ui', files: ['ui/unlock'], cooldown: 1, priority: 5 },
  'ui.goal': { bus: 'ui', files: ['ui/goal'], cooldown: 1, priority: 5 },
  'sfx.hire': { bus: 'sfx', files: ['sfx/hire'], cooldown: 1.5, priority: 5 },
  'sfx.resign': { bus: 'sfx', files: ['sfx/resign'], cooldown: 2, priority: 5 },
  'sfx.farewell': { bus: 'sfx', files: ['sfx/farewell'], cooldown: 2, priority: 5 },
  'sfx.incident': { bus: 'sfx', files: ['sfx/alarm'], cooldown: 4, priority: 8 },
  'sfx.caught': { bus: 'sfx', files: ['sfx/save'], cooldown: 2, priority: 6 },
  'sfx.award': { bus: 'sfx', files: ['sfx/award'], cooldown: 0.6, priority: 6, duck: 'stinger' },
  'sfx.reward': { bus: 'sfx', files: ['sfx/reward'], cooldown: 1, priority: 5 },
  'sfx.bad': { bus: 'sfx', files: ['sfx/bad'], cooldown: 0.8, priority: 4 },
  'sfx.warn': { bus: 'sfx', files: ['ui/blip'], cooldown: 0.8, priority: 2 },
  'sfx.outage': { bus: 'sfx', files: ['sfx/outage'], cooldown: 10, priority: 8 },
  'sfx.fixed': { bus: 'sfx', files: ['sfx/fixed'], cooldown: 5, priority: 6 },
  'sfx.door': { bus: 'sfx', files: ['sfx/door'], cooldown: 3, priority: 3, gain: 0.7 },
  'sfx.move': { bus: 'sfx', files: ['sfx/move'], cooldown: 0.2, priority: 3 },
  // The Office Space nods (#468). `delivered` cues play only once their file ships; until then
  // they stay silent rather than use a synthesized stand-in.
  'sfx.printerSmash': { bus: 'sfx', files: ['sfx/printer_smash'], cooldown: 0.3, priority: 8, delivered: true },
  'sfx.stapler': { bus: 'sfx', files: ['sfx/stapler'], cooldown: 0.5, priority: 3, gain: 0.8, delivered: true },
  'sfx.letter': { bus: 'ui', files: ['sfx/letter_ping'], cooldown: 1, priority: 3, gain: 0.8, delivered: true },
  'sfx.memo': { bus: 'ui', files: ['sfx/memo'], cooldown: 1, priority: 3, gain: 0.8, delivered: true },
  'sfx.banner': { bus: 'sfx', files: ['sfx/banner'], cooldown: 2, priority: 3, gain: 0.8, delivered: true },
  'sfx.fridgeOpen': { bus: 'sfx', files: ['sfx/fridge_open'], cooldown: 0.4, priority: 2, gain: 0.35, delivered: true },
  'sfx.fridgeClose': { bus: 'sfx', files: ['sfx/fridge_close'], cooldown: 0.4, priority: 2, gain: 0.35, delivered: true },
  'sfx.agentDesk': { bus: 'sfx', files: ['sfx/agent_desk'], cooldown: 0.1, priority: 2, gain: 0.35, delivered: true },
  'sfx.agentIn': { bus: 'sfx', files: ['sfx/agent_in'], cooldown: 0.1, priority: 2, gain: 0.35, delivered: true },
  'sfx.agentOut': { bus: 'sfx', files: ['sfx/agent_out'], cooldown: 0.1, priority: 2, gain: 0.35, delivered: true },
  // Growth (#549). A level-up is common, so it is soft and spaced out (more so at speed, and not at
  // all on Low or at top speed, where priority 1 drops); a promotion is rarer and brighter.
  'sfx.levelUp': { bus: 'sfx', files: ['sfx/level_up'], cooldown: 2.5, scaleWithSpeed: true, priority: 1, gain: 0.5, delivered: true },
  'sfx.promotion': { bus: 'sfx', files: ['sfx/promotion'], cooldown: 3, priority: 6, delivered: true },
  'sfx.trait': { bus: 'sfx', files: ['sfx/trait'], cooldown: 1.5, priority: 3, gain: 0.7, delivered: true },
  'sfx.foosball': { bus: 'sfx', files: ['sfx/foosball'], cooldown: 25, priority: 2, gain: 0.6 },
  'sfx.arcade': { bus: 'sfx', files: ['sfx/arcade'], cooldown: 25, priority: 2, gain: 0.6 },
  'sfx.pingpong': { bus: 'sfx', files: ['sfx/pingpong'], cooldown: 25, priority: 2, gain: 0.6 },
  'sfx.coffee': { bus: 'sfx', files: ['sfx/coffee'], cooldown: 60, priority: 2, gain: 0.6 },
  'sfx.cooler': { bus: 'sfx', files: ['sfx/cooler_glug'], cooldown: 60, priority: 2, gain: 0.35, delivered: true },
  'sfx.dog': { bus: 'sfx', files: ['sfx/dog'], cooldown: 60, priority: 2, gain: 0.6 },
  'sfx.cat': { bus: 'sfx', files: ['sfx/cat'], cooldown: 60, priority: 2, gain: 0.6 },
  'sfx.bubble': { bus: 'sfx', files: ['sfx/pop'], cooldown: 0.25, priority: 1, scaleWithSpeed: true, jitter: { gain: 0.1 } },
  // The full fanfare belongs to the company's filmed first launch; every other launch gets the short one.
  'stinger.launch': { bus: 'sfx', files: ['stingers/launch'], cooldown: 2, priority: 9, duck: 'stinger', delivered: true },
  'stinger.launch_short': { bus: 'sfx', files: ['stingers/launch_short'], cooldown: 2, priority: 9, duck: 'stinger', delivered: true },
  'stinger.era': { bus: 'sfx', files: ['stingers/era'], cooldown: 5, priority: 10, duck: 'stinger' },
  // Played twice to cover the party, the second pass `again` seconds in: sixteen beats at the tune's 111
  // a minute, which the party's dancing keeps to.
  'stinger.waffle': { bus: 'sfx', files: ['stingers/waffle'], cooldown: 5, priority: 9, duck: 'stinger', again: 8.65 },
  'stinger.office': { bus: 'sfx', files: ['stingers/office'], cooldown: 5, priority: 9, duck: 'stinger' },
  'stinger.win': { bus: 'sfx', files: ['stingers/win'], cooldown: 5, priority: 10, duck: 'stinger' },
  'stinger.gameover': { bus: 'sfx', files: ['stingers/gameover'], cooldown: 5, priority: 10, duck: 'stinger' },
  // Era-mode arrivals and the period chat apps' new-message pings. The pings share one cooldown
  // (they are never in the same game together) and drop first under load, like the growth sounds.
  'stinger.era_preinternet': { bus: 'sfx', files: ['stingers/era_preinternet'], cooldown: 5, priority: 10, duck: 'stinger', delivered: true },
  'stinger.era_dotcom': { bus: 'sfx', files: ['stingers/era_dotcom'], cooldown: 5, priority: 10, duck: 'stinger', delivered: true },
  'stinger.era_web2': { bus: 'sfx', files: ['stingers/era_web2'], cooldown: 5, priority: 10, duck: 'stinger', delivered: true },
  'ui.desknet_ping': { bus: 'ui', files: ['ui/desknet_ping'], cooldown: 4, priority: 1, scaleWithSpeed: true, gain: 0.7, delivered: true },
  'ui.awayim_ping': { bus: 'ui', files: ['ui/awayim_ping'], cooldown: 4, priority: 1, scaleWithSpeed: true, gain: 0.7, delivered: true },
  'ui.hipcheck_ping': { bus: 'ui', files: ['ui/hipcheck_ping'], cooldown: 4, priority: 1, scaleWithSpeed: true, gain: 0.7, delivered: true },
  // A feat unlocks a theme pack for later companies (see AFTER_STINGERS).
  'stinger.feat': { bus: 'sfx', files: ['stingers/feat'], cooldown: 5, priority: 8, gain: 0.8, duck: 'stinger', delivered: true },
  // Sparse period context cues: long cooldowns, soft, and dropped first under load.
  'stinger.dotcom_bust': { bus: 'sfx', files: ['stingers/dotcom_bust'], cooldown: 30, priority: 8, duck: 'stinger', delivered: true },
  'sfx.disk_seek': { bus: 'sfx', files: ['sfx/disk_seek'], cooldown: 30, priority: 1, scaleWithSpeed: true, gain: 0.7, delivered: true },
  'sfx.cd_tray': { bus: 'sfx', files: ['sfx/cd_tray'], cooldown: 30, priority: 1, scaleWithSpeed: true, gain: 0.7, delivered: true },
  'sfx.retail_box': { bus: 'sfx', files: ['sfx/retail_box'], cooldown: 30, priority: 1, scaleWithSpeed: true, gain: 0.7, delivered: true },
  'sfx.dotcom_bell': { bus: 'sfx', files: ['sfx/dotcom_bell'], cooldown: 30, priority: 3, gain: 0.8, delivered: true },
  // The seller's two-shake handbell on a notable closed deal (hitl:dealBell from the renderer): the
  // Classic bell, and the fallback for any era without its own (see DEAL_CUES).
  'sfx.deal_handbell': { bus: 'sfx', files: ['sfx/deal_handbell'], cooldown: 30, priority: 3, gain: 0.8, delivered: true },
  'sfx.deal_bell_preinternet': { bus: 'sfx', files: ['sfx/deal_bell_preinternet'], cooldown: 30, priority: 3, gain: 0.8, delivered: true },
  'sfx.deal_bell_dotcom': { bus: 'sfx', files: ['sfx/deal_bell_dotcom'], cooldown: 30, priority: 3, gain: 0.8, delivered: true },
  'sfx.deal_bell_web2': { bus: 'sfx', files: ['sfx/deal_bell_web2'], cooldown: 30, priority: 3, gain: 0.8, delivered: true },
  'sfx.deal_bell_agents': { bus: 'sfx', files: ['sfx/deal_bell_agents'], cooldown: 30, priority: 3, gain: 0.8, delivered: true },
  'sfx.deal_box': { bus: 'sfx', files: ['sfx/deal_box'], cooldown: 30, priority: 3, gain: 0.8, delivered: true },
  // The red button of a filmed launch.
  'sfx.launch_press': { bus: 'sfx', files: ['sfx/launch_press'], cooldown: 1, priority: 8, delivered: true },
  // The closing scenes (see SCENE_CUES). A scene's mix is one stereo file, its cheer apart on the voice volume.
  'sfx.scene_treehouse': { bus: 'sfx', files: ['sfx/scene_treehouse'], gain: 1.25, priority: 8, delivered: true },
  'sfx.scene_treehouse_cheer': { bus: 'voice', files: ['sfx/cheer_whoo'], gain: 0.84, priority: 8, delivered: true },
  'sfx.scene_heart': { bus: 'sfx', files: ['sfx/scene_heart'], gain: 1.25, priority: 8, delivered: true },
  'sfx.scene_heart_cheer': { bus: 'voice', files: ['sfx/cheer_whoo'], gain: 0.74, priority: 8, delivered: true },
  'sfx.scene_lighthouse': { bus: 'sfx', files: ['sfx/scene_lighthouse'], gain: 1.25, priority: 8, delivered: true },
  'sfx.scene_lighthouse_cheer': { bus: 'voice', files: ['sfx/scene_lighthouse_cheer'], gain: 1.18, priority: 8, delivered: true },
  // The rocket's, one cue a sound.
  'sfx.rocket_press': { bus: 'sfx', files: ['sfx/launch_press'], gain: 0.69, priority: 8, delivered: true },
  'sfx.rocket_beep': { bus: 'sfx', files: ['sfx/rocket_beep'], priority: 8, delivered: true },
  'sfx.rocket_launch': { bus: 'sfx', files: ['sfx/rocket_launch'], priority: 8, delivered: true },
  'sfx.rocket_cable': { bus: 'sfx', files: ['sfx/rocket_cable'], priority: 8, delivered: true },
  'sfx.rocket_powerdown': { bus: 'sfx', files: ['sfx/rocket_powerdown'], priority: 8, delivered: true },
  'sfx.rocket_thud': { bus: 'sfx', files: ['sfx/rocket_thud'], priority: 8, delivered: true },
  'sfx.rocket_popper': { bus: 'sfx', files: ['sfx/rocket_popper'], priority: 8, delivered: true },
  'sfx.rocket_cheer': { bus: 'voice', files: ['sfx/cheer_whoo'], gain: 0.45, priority: 8, delivered: true },
  // A step toward what the company is for (hitl:ambitionStep, hitl:ambitionCheer): the piece's pop, and one
  // voice for each person who cheers (see STEP_CHEER).
  'sfx.step_pop': { bus: 'sfx', files: ['sfx/step_pop'], gain: 1.06, priority: 8, delivered: true },
  'sfx.step_cheer_fem_1': { bus: 'voice', files: ['sfx/step_cheer_fem_1'], gain: 0.2, priority: 8, delivered: true },
  'sfx.step_cheer_fem_2': { bus: 'voice', files: ['sfx/step_cheer_fem_2'], gain: 0.2, priority: 8, delivered: true },
  'sfx.step_cheer_masc_1': { bus: 'voice', files: ['sfx/step_cheer_masc_1'], gain: 0.35, priority: 8, delivered: true },
  'sfx.step_cheer_masc_2': { bus: 'voice', files: ['sfx/step_cheer_masc_2'], gain: 0.2, priority: 8, delivered: true },
  // The boombox: a button click when the radio goes on or off, a knob turn when the station changes.
  'sfx.radio_click': { bus: 'sfx', files: ['sfx/radio_click'], cooldown: 0.5, priority: 2, gain: 0.8, delivered: true },
  'sfx.radio_tune': { bus: 'sfx', files: ['sfx/radio_tune'], cooldown: 0.5, priority: 2, gain: 0.8, delivered: true },
  // The sledgehammer moment's 1984 parody: a rising sting under the run-in and the screen's smash.
  'moment.sledge_run': { bus: 'sfx', files: ['sfx/sledge_run'], cooldown: 1, priority: 6, gain: 0.8, delivered: true },
  'moment.sledge_shatter': { bus: 'sfx', files: ['sfx/sledge_shatter'], cooldown: 1, priority: 9, gain: 0.9, delivered: true },
};
// Bead knocks, in seconds from the start of the slide, matching the kit's bead motion. A run is one knock per
// bead, `gap` apart (closer when that would pass `longest`), each `semitone` higher and a little louder
// (`ramp`: first and last gain). `rest` is the least silence between one change's sound and the next.
// `agree` is the motion when a tried choice is agreed to: the beads are halfway already, so they get home
// sooner and closer together, and never fall as one.
export const BEADS = { slide: 0.25, drop: 0.35, gap: 0.09, longest: 0.7, rest: 0.4, semitone: 1, ramp: [0.85, 1], most: 10, agree: { slide: 0.16, gap: 0.04 } };

// The training scenes send a window event `hitl:training` with detail { sound, step?, kind?, on?, full? }:
//   greeting      they walk back in
//   held          the hush before the first number; the music all but stops
//   stat          a stat moves; `step` 1, 2 or 3 for the first, second, third, each higher
//   biggest       the last and biggest stat: lowest and fullest
//   zero          a stat that did not move
//   chord         the line saying what it means; a skipped scene goes straight here
//   breakthrough  the breakthrough, with two colleagues' surprise
//   idea          they bring back a product idea
//   loop          `kind` 'course' | 'workshop' | 'conference', `on` true to start and false to stop
// At top speed only a sound marked `full` (a scene that holds the clock) is heard.
// A group back together also throws its caps up: see GROUP_CHEER.
export const TRAINING = {
  sounds: ['greeting', 'held', 'stat', 'biggest', 'zero', 'chord', 'breakthrough', 'idea'],
  steps: 3,
  loops: { course: 'sfx/train_loop_course', workshop: 'sfx/train_loop_workshop', conference: 'sfx/train_loop_conference' },
  fade: 0.4,
};

// The caps going up when two or more come back together, heard from the card (hitl:trainingCard): `means`
// in the filmed scene, `person` with `all` in the small one. A popper, then one voice each (see STEP_CHEER),
// `at` seconds after it, in the order the group stands.
export const GROUP_CHEER = { popper: 'sfx.rocket_popper', popperGain: 1.4, at: [0.05, 0.12, 0.2, 0.16] };

// A notable deal's beat: a boxed sale (the seller raises a retail box) has its own sound; otherwise the era
// picks the bell, and an era not listed in DEAL_CUES (Classic, the ChatGBT moment) rings the handbell. All of
// them share one clock: at most one deal sound per DEAL_GAP_S seconds, whichever cue it is.
export const DEAL_BOX = 'sfx.deal_box';
// The longest a new office takes from its sim event to landing (a camera swoop on its way there holds it
// back). A sting that waits for the others (AFTER_STINGERS) allows for it.
export const OFFICE_LANDING_MAX_S = 3;
// The closing scenes (hitl:ambitionScene), by ambition id: each sound, the beat of the scene it lands on and
// the seconds it leads or trails that beat.
export const SCENE_CUES = {
  growth: [
    ['press', 0, 'sfx.rocket_press'],
    ['three', 0, 'sfx.rocket_beep'],
    ['two', 0, 'sfx.rocket_beep'],
    ['one', 0, 'sfx.rocket_beep'],
    ['fire', 0, 'sfx.rocket_launch'],
    ['tight', -0.05, 'sfx.rocket_cable'],
    ['out', -0.03, 'sfx.rocket_powerdown'],
    ['land', 0, 'sfx.rocket_thud'],
    ['cheer', 0, 'sfx.rocket_popper'],
    ['cheer', 0.05, 'sfx.rocket_cheer'],
  ],
  people: [
    // The mix starts with the first face, which pops out just ahead of the `first` beat.
    ['first', -0.1, 'sfx.scene_treehouse'],
    ['cheer', 0.05, 'sfx.scene_treehouse_cheer'],
  ],
  craft: [
    // The mix starts just ahead of the walk up.
    ['step', -0.05, 'sfx.scene_heart'],
    ['cheer', 0.05, 'sfx.scene_heart_cheer'],
  ],
  trust: [
    ['clap', 0, 'sfx.scene_lighthouse'],
    ['cheer', 0, 'sfx.scene_lighthouse_cheer'],
  ],
};
// A step's cheers. A person takes the recording of their voice set that their variant picks, or the set's other
// one when that has been used for this step; with both used they cheer in silence, so no recording is heard
// twice in one cheer. `unseen`: the gain of a step played out of the picture, and of its cheers.
export const STEP_CHEER = { unseen: 0.4, ids: { fem: ['sfx.step_cheer_fem_1', 'sfx.step_cheer_fem_2'], masc: ['sfx.step_cheer_masc_1', 'sfx.step_cheer_masc_2'] } };
// How much before its announced length a filmed launch can end and still count as having run through.
export const LAUNCH_END_SLACK_S = 0.25;
// The launch sting answers the button press this long after it, so the press is heard on its own.
export const LAUNCH_STING_AFTER_S = 0.12;
export const DEAL_GAP_S = 30;
export const DEAL_CUES = {
  preinternet: 'sfx.deal_bell_preinternet',
  dotcom: 'sfx.deal_bell_dotcom',
  web2: 'sfx.deal_bell_web2',
  agents: 'sfx.deal_bell_agents',
  consolidation: 'sfx.deal_bell_agents',
  plateau: 'sfx.deal_bell_agents',
};
// Event cues that wait until every stinger already sounding has finished: a feat is earned by a launch,
// an era arrival or another moment with its own stinger, and the two are heard in turn.
export const AFTER_STINGERS = new Set(['stinger.feat']);
// A period cue that follows an event's main sound, after `delay` seconds so a stinger is not masked.
// Boxed (on-prem) software in the early eras sounds like a retail box; otherwise a launch is a
// floppy copy (pre-internet) or a pressed CD (dot-com).
export const ERA_EXTRAS = {
  launch: (e, s) => {
    const era = s?.era?.id;
    if (era !== 'preinternet' && era !== 'dotcom') return null;
    const boxed = s.products?.find((p) => p.id === e.productId)?.angle === 'onprem';
    if (boxed) return { cue: 'sfx.retail_box', delay: 1 };
    return { cue: era === 'preinternet' ? 'sfx.disk_seek' : 'sfx.cd_tray', delay: 3.5 };
  },
  // The dot-com float ("The bell rings.") rings the bell.
  decisionResolved: (e) => (e.eventId === 'dotcom_ipo_frenzy' && e.choice === 1 ? { cue: 'sfx.dotcom_bell', delay: 0.3 } : null),
};
// Period sound per early era: its arrival stinger and its chat app's ping.
export const ERA_SOUNDS = {
  preinternet: { stinger: 'stinger.era_preinternet', ping: 'ui.desknet_ping' },
  dotcom: { stinger: 'stinger.era_dotcom', ping: 'ui.awayim_ping' },
  web2: { stinger: 'stinger.era_web2', ping: 'ui.hipcheck_ping' },
};

// Sim events -> cue ids. Every event type in the contract is listed; null means deliberately silent.
export const ON_EVENT = {
  toast: (e) => ({ bad: 'sfx.bad', warn: 'sfx.warn' })[e.tone] ?? null,
  // Only the period chat apps ping; Yak stays silent (its reply prompt has its own cue).
  chat: (e, s) => ERA_SOUNDS[s?.era?.id]?.ping ?? null,
  say: null,
  bubble: 'sfx.bubble',
  standup: null,
  celebrate: null,
  // A new product gets a launch fanfare; a version update gets a small chime.
  launch: (e, s) => (isFirstLaunch(e, s) ? 'stinger.launch_short' : 'ui.goal'),
  incident: (e) => (e.caught ? 'sfx.caught' : 'sfx.incident'),
  hire: 'sfx.hire',
  resign: (e) => (e.fired ? null : isWarmExit(e) ? 'sfx.farewell' : 'sfx.resign'),
  decision: 'ui.decision',
  // The player's pick already clicked in the UI; the resolution itself makes no sound.
  decisionResolved: null,
  // A Yak reply prompt opened; answering it already clicked in the UI, and an expiry is silent.
  chatPrompt: 'ui.prompt',
  chatPromptResolved: null,
  // Silent here: the Quiet advice setting lives in ui's settings store, so any sound belongs with ui's tray card.
  advice: null,
  // The inbox: silent until the arrival ping is picked for it (ui asks for a soft, rare one).
  mail: null,
  mailResolved: null,
  // The AI interview: silent until its sounds are picked.
  aiInterview: null,
  interviewReveal: null,
  aiHireExposed: null,
  // The ask queue: silent until its sounds are picked.
  askQueued: null,
  askExpired: null,
  // Only a letter pings; a prompt or a decision brings its own sound.
  askPresented: (e) => (e.mailId ? 'sfx.letter' : null),
  quietEvent: null,
  // The boombox: the station itself is read from state.radio by the director, so these are silent here.
  radio: null,
  radioTaste: null,
  // Silent here: the bell rings from the renderer's hitl:dealBell, so a deal whose beat is skipped stays quiet.
  deal: null,
  // The founder's quick post: a small cheer when it lands, a wince when it backfires, nothing when flat.
  posted: (e) => ({ landed: 'sfx.reward', backfired: 'sfx.bad' })[e.outcome] ?? null,
  // Growth (#549). A promotion's level-up in the same batch plays only the promotion (see director).
  // Silent here: the training scene sends its own sounds (hitl:training), and that person's level-up,
  // promotion and trait sounds in the same batch are skipped (see director).
  trainingLanded: null,
  levelUp: 'sfx.levelUp',
  promoted: 'sfx.promotion',
  traitEarned: 'sfx.trait',
  skillTrained: 'sfx.trait',
  award: 'sfx.award',
  // Silent here: the office stinger sounds as the new office lands (hitl:officeLanded from the renderer).
  officeUpgrade: null,
  gameOver: (e, s) => (s?.gameOver?.won ? 'stinger.win' : 'stinger.gameover'),
  era: (e) => ERA_SOUNDS[e.eraId ?? e.era]?.stinger ?? 'stinger.era',
  unlock: 'ui.unlock',
  goal: 'ui.goal',
  // A music night plays its genre's track (in the director); the other rewards get their sting.
  incentive: (e) => (e.reward === 'waffle_party' ? 'stinger.waffle' : e.reward === 'music_night' ? null : 'sfx.reward'),
};

// UI 'hitl:sfx' names -> cue ids.
export const UI_CUES = {
  move: 'sfx.move', click: 'ui.click', open: 'ui.open', close: 'ui.close', confirm: 'ui.confirm', error: 'ui.error', coin: 'ui.coin',
  press: 'ui.press', pressMain: 'ui.press_main',
  blip: 'ui.blip', decision: 'ui.decision', fanfare: 'stinger.win', gameover: 'stinger.gameover', award: 'sfx.award',
  // The interface plays this when a feat newly unlocks a theme pack (not for every feat the sim reports).
  packUnlocked: 'stinger.feat',
};

// One bed per era. bpm sets the bar length for quantized crossfades; the key picks the placeholder chords.
export const MUSIC = {
  title: { bpm: 104, key: 'F', mode: 'major', beds: ['title/a'] },
  classic: { bpm: 96, key: 'F', mode: 'major', beds: ['classic/a'] },
  chatgbt: { bpm: 102, key: 'Bb', mode: 'major', beds: ['chatgbt/a'] },
  agents: { bpm: 108, key: 'D', mode: 'minor', beds: ['agents/a'] },
  consolidation: { bpm: 90, key: 'A', mode: 'minor', beds: ['consolidation/a'] },
  plateau: { bpm: 84, key: 'Eb', mode: 'major', beds: ['plateau/a'] },
  preinternet: { bpm: 100, key: 'C', mode: 'major', beds: ['preinternet/a', 'preinternet/b'] },
  dotcom: { bpm: 125, key: 'E', mode: 'minor', beds: ['dotcom/a', 'dotcom/b'] },
  dotcom_bust: { bpm: 85, key: 'E', mode: 'minor', beds: ['dotcom_bust/a', 'dotcom_bust/b'] },
  web2: { bpm: 110, key: 'G', mode: 'major', beds: ['web2/a', 'web2/b'] },
};
// Period beds: each arrival takes the next bed in turn rather than a random one, so a return
// to the same era plays the other piece.
export const ROTATE_BEDS = new Set(['preinternet', 'dotcom', 'dotcom_bust', 'web2']);
// The music key for a game state: the era, except the dot-com bust phase has its own beds.
export function musicKey(state) {
  const id = state?.era?.id ?? 'classic';
  return id === 'dotcom' && state.flags?.dotcom?.phase === 'bust' ? 'dotcom_bust' : id;
}
// Office boombox stations: each is a music key `radio_<id>` with its own beds (assets.json music.radio_<id>).
// The picked station is state.radio = { on, station }; a station with no delivered beds is never chosen.
export const RADIO_STATIONS = {
  lofi: { bpm: 78, key: 'Eb', mode: 'major' },
  synth88: { bpm: 116, key: 'A', mode: 'minor' },
  polka: { bpm: 126, key: 'F', mode: 'major' },
  bossa: { bpm: 124, key: 'D', mode: 'minor' },
  elevator: { bpm: 92, key: 'C', mode: 'major' },
  funk: { bpm: 104, key: 'E', mode: 'minor' },
};
for (const [id, m] of Object.entries(RADIO_STATIONS)) MUSIC[`radio_${id}`] = { ...m, beds: [`radio_${id}/a`] };
export const isRadioKey = (k) => typeof k === 'string' && k.startsWith('radio_');
export function radioKey(state) {
  const r = state?.radio;
  return r?.on && RADIO_STATIONS[r.station] ? `radio_${r.station}` : null;
}
// Music night: each genre's dance track (assets.json musicNight.<genre>); the placeholder is a
// short piece in the genre's tempo and key. The era bed ducks under it; a small cheer ends it.
export const MUSIC_NIGHT = {
  corporate_synthwave: { bpm: 110, key: 'E', mode: 'minor' },
  motivational_polka: { bpm: 126, key: 'Bb', mode: 'major' },
  aggressive_bossa_nova: { bpm: 142, key: 'D', mode: 'minor' },
  sad_lofi: { bpm: 72, key: 'Eb', mode: 'major' },
};
export const MUSIC_NIGHT_SECONDS = 16;
// A pending decision that picks a music night genre: it names the reward or offers the genres.
export function isMusicNightDecision(d) {
  if (!d) return false;
  const text = JSON.stringify(d);
  return text.includes('music_night') || Object.keys(MUSIC_NIGHT).some((g) => text.includes(g));
}   // placeholder length, and the fallback when assets.json gives none
export const MUSIC_BARS = 8;          // placeholder bed length in bars
export const PLAYLIST_MIN_S = 120;    // an era with several beds switches after this much unpaused listening
export const PLAYLIST_LOOKAHEAD_S = 0.5; // how early the switch is scheduled before its bar line
// Staged moments (hitl:moment from the renderer) with a cue timed to the staging: the file that plays
// from its start event, and what says it may be coming, so the file is loaded by then: the decision
// that can lead to it, or a test of the state.
// Impacts on a staged moment's hits (hitl:moment phase 'hit', fired on the frame each lands).
export const MOMENT_HITS = { printer_jam: 'sfx.printerSmash' };
// While a moment or spotlight plays, unrelated one-shot sounds hold off; the player's own clicks stay.
export const FOCUS_KEEP = new Set(['ui.click', 'ui.open', 'ui.close', 'ui.confirm', 'ui.error', 'ui.coin', 'ui.press', 'ui.press_main']);
// A spotlight keeps its own sounds: per kind (the same string as its hitl:moment key), the cues it
// plays and whether its crowd may cheer. Staged moments (the printer and the rest) keep only their hits.
// A kind not listed keeps cheers and stingers, so a new celebration is never silenced by default.
export const SPOTLIGHT_KEEP = {
  waffle_party: { cues: ['stinger.waffle', 'sfx.reward'], cheers: true },
  music_night: { cues: ['music.night', 'sfx.reward'], cheers: true },
  promotion: { cues: ['sfx.promotion', 'sfx.levelUp', 'sfx.trait'], cheers: true },
  legend: { cues: ['sfx.promotion', 'stinger.win'], cheers: true },
  first_alarm: { cues: ['sfx.incident', 'sfx.outage'], cheers: false },
};
// How long the outage alarm covers the incident that opened it.
export const OUTAGE_ALARM_S = 1.5;
export const SPOTLIGHT_DEFAULT = { cues: [], cheers: true, stingers: true };
export const MOMENT_CUES = {
  printer_jam: { eventId: 'printer_jam', file: 'moments/printer_smash', gain: 0.9 },
  // The ticking up to midnight, the silence, and the tick that says nothing happened.
  y2k_rollover: { due: (s) => !!s?.flags?.y2k && s.flags.y2k.stage !== 'after', file: 'moments/y2k_clock', gain: 1,
    // Spans of scene time (s), quiet in the file and longer than the longest frame step, where the
    // sound is lined up with the scene again.
    sync: [[1.2, 1.52], [9.55, 9.82]] },
};
// Moments whose own sound has the room to itself: the music and the typing stop until they end.
export const SILENT_MOMENTS = new Set(['y2k_rollover']);
// A moment staged as a scene with named beats (hitl:moment phases 'beat' and 'hit'): a looping bed from the beat
// named by loop.startBeat (a beat only the scene's own staging emits) until a hit in stopLoopOn or the end, a cue
// per beat, and a cue per hit. A moment that never emits the start beat plays nothing.
export const MOMENT_SCENES = {
  open_plan_office: {
    loop: { id: 'sfx/sledge_leader', bus: 'sfx', gain: 0.6, fade: 0.3, startBeat: 'screen' },
    beats: { run: 'moment.sledge_run' },
    hits: { screen: 'moment.sledge_shatter' },
    stopLoopOn: ['screen'],
  },
};
// Office Space nods, from the props the sim stages (state.office.props): a prop arriving or leaving
// plays its cue. The jammed printer also beeps on a loop while it sits in the kitchen (it leaves props
// when its decision closes), quiet while paused or while any moment plays.
export const OFFICE_PROP_CUES = {
  stapler: { on: 'sfx.stapler', off: 'sfx.stapler' },
  cover_sheets: { on: 'sfx.memo' },
  banner_company: { on: 'sfx.banner' },
  // The wreck is staged at the choice; on Medium and High the smash moment's cue carries the hits,
  // so the crash is for Low, where there is no moment and the wreck just appears.
  printer_wrecked: { on: 'sfx.printerSmash', lowOnly: true },
};
export const OFFICE_PROP_LOOPS = { printer_jammed: { id: 'sfx/printer_beep', bus: 'sfx', gain: 0.5 } };
// The office fridge's motor, heard while its door stands open (hitl:fridge) and not while paused.
export const FRIDGE_HUM = { id: 'sfx/fridge_hum', bus: 'sfx', gain: 0.3 };
// The agents (hitl:agents): a sound for each that arrives or leaves, at most `burst` of them in any
// `window` seconds, and one typing loop while any are at work, from `min` with one to `max` with `full`.
export const AGENTS = {
  cues: { desk: 'sfx.agentDesk', in: 'sfx.agentIn', out: 'sfx.agentOut' }, burst: 3, window: 2,
  typing: { id: 'sfx/agent_typing', bus: 'sfx', min: 0.3, max: 0.5, full: 12 },
};
export const PLAYLIST_PRELOAD_S = 30;   // how long before a projected switch the next bed starts decoding
export const CROSSFADE_BARS = 2;
export const PAUSE_LOWPASS = 900;     // Hz while a menu, card or decision holds time
export const LOCKDOWN_LOWPASS = 1800;
export const PAUSE_GAIN = 0.5;        // about -6 dB

// Voice banks: `${set}_${VOICE_VARIANTS[set][variant % n]}`.
export const VOICE_VARIANTS = {
  fem: ['alto40', 'mezzo30', 'bright25', 'warm35', 'soft30', 'crisp25', 'husky40', 'light20'],
  masc: ['bari45', 'tenor35', 'warm40', 'gruff50', 'soft35', 'bright30', 'deep55', 'easy40'],
};

// Why someone left: 'fired'|'burnout'|'moved_on'|'poached'|'retired'. A missing reason with fired
// false is a burnout (older saves). Moving on, retiring and being poached get a warm send-off.
export const resignReason = (e) => e.reason ?? (e.fired ? 'fired' : 'burnout');
export const isWarmExit = (e) => ['moved_on', 'retired', 'poached'].includes(resignReason(e));

// A launch event is a new product's first launch when that product is at version 1.
export function isFirstLaunch(e, s) {
  const p = s?.products?.find((x) => x.id === e.productId);
  return !p || (p.version ?? 1) <= 1;
}

// Rare world sounds: a pet or the coffee machine now and then, and the typing bed while people work.
export const WORLD = {
  petMinGap: 90, petSpread: 90,         // s between pet sounds
  coffeeMinGap: 120, coffeeSpread: 120, // s between coffee sounds
  coolerMinGap: 100, coolerSpread: 120, // s between water cooler glugs
  typingMax: 0.5,                       // typing loop gain with everyone at their desk
};
// A placed perk item -> its in-use sound.
export const PROP_CUES = { foosball: 'sfx.foosball', arcade: 'sfx.arcade', ping_pong_table: 'sfx.pingpong' };

export const VOICE = {
  cheerCooldown: 180,   // real s between group cheers (multiplied by game speed)
  pokeCooldown: 1.5,    // s per person for clicks
  globalGap: 2,         // s between separate voice moments
  ambientMinGap: 30,    // s since the last bark of any kind
  ambientSpread: 30,    // extra random wait, s
  maxSingle: 2,         // single barks sounding at once
};

// Group cheers: up to `voices` people present, staggered far enough apart to land as separate
// people, emotions dealt without repeats until the list runs out, alternating takes, staggered onsets, per-voice gain spread, a crowd bed,
// and the cheer duck. gainDb is the group level relative to a single bark.
// groupGain 0.7 is about 3 dB under a single bark; crowdBed is the crowd loop's gain (0 = none).
// A kind with a `file` is one recorded crowd cheer of `seconds` instead, at `gain`.
const WHOO = { duck: 'cheer', file: 'sfx/cheer_whoo', seconds: 2.2 };
export const GROUP_CUES = {
  launch: { ...WHOO, gain: 0.7 },
  waffleParty: { ...WHOO, gain: 0.7 },
  musicNight: { ...WHOO, gain: 0.6 },
  era: { duck: 'cheer', groupGain: 0.6, maxVoices: 3, lowMaxVoices: 1, stagger: [0.2, 0.5], gainSpreadDb: [-3, 0], crowdBed: 0, emotions: ['questioning', 'excited'] },
};

// Crunch: the share of present staff under 40 Energy (100 - strain) while on a project.
export function crunch(s) {
  const here = (s?.staff ?? []).filter((p) => p.mood !== 'away' && !p.remote);
  if (!here.length) return 0;
  return here.filter((p) => (p.strain ?? 0) > 60 &&p.assignment?.type === 'project').length / here.length;
}

// Cash below zero: the same music with its top and bottom cut away. In the last losing weeks a
// tick-tock joins on the playing bed's beat grid.
export const RED = {
  mix: { level: 0.85, lowpass: 1600, highpass: 220 },
  fadeIn: 2.5,      // s to darken
  fadeOut: 0.25,    // s to open up again
  endFade: 4,       // s to fade out under the score screen's cue when a run ends in the red
  rejoin: 8,        // s back in the black before the music darkens again, so cash hovering at zero does not flicker
  files: ['sfx/red_tick', 'sfx/red_tock'],
  // weeks left -> [beats between hits, gain]
  pulse: { 4: [2, 0.16], 3: [1, 0.22], 2: [1, 0.32], 1: [0.5, 0.4] },
  lookahead: 0.5,   // s of hits scheduled ahead
};

// State -> music layers and filter; the first match wins.
export const MOOD = [
  { when: (s) => !!s.lockdown, music: { level: 0.8, lowpass: LOCKDOWN_LOWPASS } },
  { when: (s) => !!s.outage, music: { level: 1, lowpass: null, tension: true } },
  { when: (s) => crunch(s) > 0.6, music: { level: 1.1, lowpass: null } },
  { when: () => true, music: { level: 1, lowpass: null } },
];
