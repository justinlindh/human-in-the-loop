// The render lane's spotlight policy. Durations are presentation estimates for the pacing tool;
// a live scene ends from its actors, and may supply a more precise expectedSeconds.
import { B } from '../sim/balance.js';
import { SCENE } from './incident-scene.js';

export const MOMENT_KINDS = {
  // Lined up at the clock, 7.4 s from midnight to the invoice (Y2K in swoop.js).
  y2k_rollover: { spotlight: true, seconds: B.y2k.gatherSeconds + B.y2k.countdownSeconds + 7.4 + B.y2k.invoiceSeconds, zoom: 1.8 },
  printer_jam: { spotlight: true, seconds: 22, zoom: 1.8 },
  first_user_test: { spotlight: true, seconds: 12, zoom: 2 },
  efficiency_consultants: { spotlight: true, seconds: 12, zoom: 2 },
  open_plan_office: { spotlight: true, seconds: 9.5, zoom: 2 },
  waffle_party: { spotlight: true, seconds: 16, zoom: 1.6 },
  music_night: { spotlight: true, seconds: 90, zoom: 1.6 },
  letter: { spotlight: true, seconds: 7, zoom: 2, caption: 'An envelope, a deep breath, and some unwelcome news.' },
  fumes: { spotlight: true, seconds: 6, zoom: 2, caption: 'Something is smoking. Someone has volunteered to fan it.' },
  carrier: { spotlight: true, seconds: 7, zoom: 2, caption: 'There is someone new in the carrier.' },
  // The move to a new office, while a swoop films it (swoops.js); without one it plays on unheld.
  office_move: { spotlight: true, seconds: 5 },
  // Someone back from a course or a conference (training.js). It keeps other staged moments away for
  // only a minute of play (window), so it never costs the player a rarer one.
  training: { spotlight: true, seconds: 8.6, window: 60 },
  // A career path just picked, or a new legend (growth-scene.js), right after something else stopped the
  // clock. It keeps other staged moments away no longer than a return from training does.
  growth_scene: { spotlight: true, seconds: 8.6, window: 60 },
  // The first $1M month: two people hold up a giant check (million.js). Once a game, with the clock
  // stopped for all of it.
  million: { spotlight: true, holds: true, seconds: 5, zoom: 2.2 },
  // The last step of what the company is for: the piece in the office does what it was built for
  // (ambition-scene.js), and the clock stands still until the player has answered its ending.
  ambition: { spotlight: true, holds: true, seconds: 8.5, zoom: 2.2 },
  // The company's first launch, while a swoop films it (launch.js).
  launch: { spotlight: true, seconds: 5.5 },
  // A later one's short scene: it keeps no other staged moment away.
  launch_again: { spotlight: true, seconds: 3, window: 0 },
  // The first person to leave after years at the company, while a swoop films it (goodbye.js); its last
  // second is spent on what they left on their desk.
  goodbye: { spotlight: true, seconds: 6 },
  // The first incident of the worst kind, while a swoop films it (first-alarm.js). The incident's own
  // scene follows it.
  first_alarm: { spotlight: true, holds: true, seconds: 4 },
  // A product goes down and people work on it (incident-scene.js, which says how often). The clock waits
  // for all of it (holds), whatever else was staged lately.
  outage: { spotlight: true, holds: true, seconds: SCENE.run + SCENE.work.full + SCENE.stuck, zoom: 2.6 },
  // Routine life and ambient celebrations play on without holding the clock: only scenes that
  // follow from a decision (and the staged moments above) spotlight.
  pizza: { spotlight: false },
  screen: { spotlight: false },
  company_party: { spotlight: false },
  promotion: { spotlight: false, seconds: 6 },
  legend: { spotlight: false, seconds: 6 },
  top_level: { spotlight: false, seconds: 6 },
  standup: { spotlight: false },
  respond: { spotlight: false },
  // A notable deal: the seller's hand up at the desk while the week plays on.
  deal: { spotlight: false, seconds: 3 },
  // A hire under AI Video Interviews: interviewed by a laptop in the meeting room, then off to the desk.
  ai_interview: { spotlight: false, seconds: 8.6 },
  // Someone fired: the nearest colleagues turn to watch them go, shocked.
  fired: { spotlight: false, seconds: 2 },
  // Someone leaves of their own accord or is found out: the nearest colleagues watch them go, sad,
  // side-eyed or shocked.
  farewell: { spotlight: false, seconds: 3 },
  // Someone plays the factory game at their desk, and snaps back to work when a founder walks by.
  game: { spotlight: false, seconds: 30 },
  // Someone the player clicks turns to the camera with a face for their mood.
  click: { spotlight: false, seconds: 2.5 },
  coffee: { spotlight: false },
  pair: { spotlight: false },
  // The office robot slapped back to life: a breakdown never holds the clock.
  robot: { spotlight: false, seconds: 5 },
};
