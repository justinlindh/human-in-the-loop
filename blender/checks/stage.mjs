// Staging checks (#350): does each character moment read on screen? Every scenario plays a moment
// in the mock office, samples the staging probe (src/render/probe.js) for its actors on every frame,
// splits the samples by beat, and holds each beat to its readability spec. It runs from the default
// camera and from a turned view, prints a per-beat table (report.mjs), and exits 1 on any failure.
//
//   node blender/checks/stage.mjs [--only=letter,fumes] [--out shots/stage/report.json] [--jobs=N] [--browser] [--rows]
//
// Each scenario and view plays on the studio engine in its own Node process (scripts/studio/stage-host.mjs):
// no Vite, browser or render slot. --browser plays them in harness pages instead, the reference the engine
// is compared against (scripts/studio/parity.mjs --preset stage). --rows also prints one STAGEROW line per
// row, named by check, view, beat and metric with the value as JSON, for that comparison.
//
// A spec is a list of rules for a beat: { metric, want, test(beatSamples) -> value, pass(value) }.
// A rule with known: <issue> fails as KNOWN (not failing the run) until that issue is fixed: closed by
// a merged PR or commit that changed game code. Then the rule fails again. Issue states come from gh,
// once per run; if gh can't be reached, markers count as open and the run says so. knownView: '<view>'
// limits a rule's marker to that view.
// Most rules are shares: the fraction of the beat's frames that meet a condition.
import { spotReasons } from '../../src/render/spots.js';
import { startHarness } from './harness.mjs';
import { createReport, pageErrorDetail } from './report.mjs';
import { graphBase, graphPassedAt, recordGraphPass, requestedFiles } from './cache.mjs';
import { execFileSync, fork } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { touchedSpecs } from './stage-touched.js';
import { retryCrash } from '../../scripts/studio/crash-retry.mjs';

const args = process.argv.slice(2);
const BROWSER = args.includes('--browser');
const known = ['--browser', '--rows', '--touched', '--out', '--scenarios'];
const unknown = args.filter((a, i) => a.startsWith('--') && !known.includes(a) && !/^--(only|touched|jobs)=/.test(a) && args[i - 1] !== '--out');
if (unknown.length) { console.error(`stage: unknown option ${unknown.join(' ')} (want --only=a,b --touched[=base] --jobs=N --out <file> --browser --rows)`); process.exit(2); }
let ONLY = args.find((a) => a.startsWith('--only='))?.slice(7).split(',');
// --touched[=<base>]: only the specs this checkout adds or changes against <base> (default origin/main), and
// the specs of any scenario whose setup changed. --only alone cannot skip a spec it does not name, so a new
// spec is not left unrun by listing the old ones.
const touchedArg = args.find((a) => a === '--touched' || a.startsWith('--touched='));
if (touchedArg) {
  const base = touchedArg.split('=')[1] || 'origin/main';
  let baseText;
  try { baseText = execFileSync('git', ['show', `${base}:blender/checks/stage.mjs`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }); } catch { console.error(`stage: cannot read blender/checks/stage.mjs at "${base}" (git show failed)`); process.exit(2); }
  const touched = touchedSpecs(baseText, readFileSync(fileURLToPath(import.meta.url), 'utf8'));
  if (!touched.size) { console.log(`stage: no spec added or changed against ${base}`); process.exit(0); }
  for (const [k, why] of touched) console.log(`stage: touched ${k} (${why})`);
  ONLY = [...new Set([...(ONLY ?? []), ...touched.keys()])];
}
const OUT = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'shots/stage/report.json';
const FPS = 30;

// Rule helpers over one beat's samples (each sample: the probe's measure plus t).
const share = (metric, want, cond, min) => ({ metric, want: `>= ${min} of frames (${want})`, test: (xs) => xs.filter(cond).length / Math.max(1, xs.length), pass: (v) => v >= min });
const mean = (metric, want, f, pass) => ({ metric, want, test: (xs) => xs.reduce((a, x) => a + f(x), 0) / Math.max(1, xs.length), pass });
const visibleRule = share('visible', 'body >= 70% unblocked', (x) => x.visible >= 0.7, 0.9);
const noFade = share('noFade', 'no faded column over them', (x) => x.fadeOver === 0, 1);
const tenseRule = share('tense', 'an outage face: panicked, then gritted', (x) => x.face === 'panicked' || x.face === 'gritted', 0.9);

// Hand motion over the beat: dominant frequency and half-amplitude along the hand's busiest axis,
// for the busier hand (fanning is fast and small; a wave is slow and wide).
function motion(xs) {
  let best = { hz: 0, amp: 0, var: -1 };
  const dur = xs.length / FPS;
  for (const h of [0, 1]) for (const axis of [0, 1, 2]) {
    const v = xs.map((x) => x.handsRel[h][axis]);
    const m = v.reduce((a, b) => a + b, 0) / v.length;
    const d = v.map((y) => y - m);
    const vari = d.reduce((a, b) => a + b * b, 0) / d.length;
    if (vari <= best.var) continue;
    let cross = 0;
    for (let i = 1; i < d.length; i++) if (Math.sign(d[i]) !== Math.sign(d[i - 1]) && Math.abs(d[i] - d[i - 1]) > 1e-4) cross++;
    const sorted = [...v].sort((a, b) => a - b);
    const amp = (sorted[Math.floor(sorted.length * 0.95)] - sorted[Math.floor(sorted.length * 0.05)]) / 2;
    best = { hz: cross / 2 / Math.max(dur, 1e-3), amp, var: vari };
  }
  return best;
}

const Y2K_RULES = [
  share('watching', 'watchers face their equipment within 70 degrees', (x) => x.targetAngle <= 70, 0.8),
  visibleRule, noFade,
];

// The same, lined up at the clock on the wall, with the close camera on them for the last seconds.
const y2kClock = (beat, rules) => ({ moment: 'y2k', scenario: 'y2k_clock', beat, role: 'watcher', rules: [
  share('watching', 'they face the clock within 45 degrees, or are down with their heads covered', (x) => x.targetAngle <= 45 || x.anim === 'cower', 0.8), ...rules, noFade,
] });

const FUMES_RULES = [
  { metric: 'handHz', want: '>= 3 Hz', test: (xs) => motion(xs).hz, pass: (v) => v >= 3 },
  { metric: 'handAmp', want: '<= 0.15 m', test: (xs) => motion(xs).amp, pass: (v) => v > 0.005 && v <= 0.15 },
  mean('leanAway', 'head behind the feet, away from the fumes (m)', (x) => x.lean ?? 0, (v) => v < -0.01),
  share('headAway', 'face >= 50 deg off the fumes', (x) => x.targetAngle >= 50, 0.8),
  share('smokeBetween', 'smoke on the line from eyes to the fumes', (x) => (x.between ?? 0) > 0, 0.5),
  mean('besideSource', 'feet within 2 m of the centre of the item the fumes come from', (x) => x.targetDist ?? 99, (v) => v <= 2),
  visibleRule, noFade,
];

// A boxed sale has no seller in the sim: whoever the render picks (the product's owner, else its
// project crew) raises the retail box the way a seller rings the bell, and the box clears the head
// the way the bell does.
const farewellSpec = (scenario, faces, want) => ({ moment: 'farewell', scenario, beat: 'watch', role: 'bystander', rules: [
  share('face', want, (x) => faces.includes(x.face), 0.9),
  share('watching', 'face within 75 deg of the person leaving', (x) => x.targetAngle <= 75, 0.6),
  share('reads', 'face within 80 deg of the camera, or an emote over the head', (x) => x.faceCam <= 80 || !!x.emote, 0.9),
  share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.8),
] });
const boxSeller = (scenario) => ({ moment: 'deal', scenario, beat: 'ring', role: 'seller', rules: [
  share('handUp', 'the holder raises the box throughout the beat', (x) => x.anim === 'dealsit', 0.9),
  share('boxUp', 'the box sits at least 0.08 m above the eyes', (x) => (x.held?.up ?? -1) >= 0.08, 0.7),
  share('boxFront', 'the box is not behind the head', (x) => (x.held?.cam ?? -1) >= 0, 0.7),
  share('fistClear', 'the raised fist sits beside the head on screen, not over the chest or behind the head', (x) => { const h = x.handsRel[0][1] >= x.handsRel[1][1] ? 0 : 1; return x.handsSide[h] >= 0.33 && x.handsCam[h] >= -0.08; }, 0.7),
  share('facingCamera', 'the holder faces within 55 deg of the camera', (x) => x.faceCam <= 55, 0.8),
  share('smug', 'a notable sale: the holder looks pleased with themselves', (x) => x.face === 'smug', 0.7),
  share('visible', 'body >= 50% unblocked (seated behind a desk)', (x) => x.visible >= 0.5, 0.9),
] });
const boxCheer = (scenario) => ({ moment: 'deal', scenario, beat: 'cheer', role: 'coworker', rules: [
  share('clapping', 'neighbours clap once their delay is over', (x) => x.anim === 'growthclapsit', 0.7),
  share('turned', 'neighbours face within 75 deg of the holder', (x) => x.targetAngle <= 75, 0.7),
] });

// How someone reads through the camera a scene brings in close (probe.js film()).
const filmed = share('filmed', 'the close camera is on them', (x) => !!x.film, 0.95);
const FILMED = [
  filmed,
  share('filmVisible', 'body >= 80% unblocked from the close camera', (x) => (x.film?.visible ?? 0) >= 0.8, 0.9),
];

// A launch: the press over a shoulder, then the face. The camera flies in and out inside each beat, so
// the face is asked for over the part of the cheer it holds still for.
const launchPress = (scenario) => ({ moment: 'launch', scenario, beat: 'press', role: 'founder', rules: [
  filmed,
  share('pressing', 'they type, then press the button', (x) => x.anim === 'typing' || x.anim === 'pushsit', 0.95),
  share('atScreen', 'they watch the screen they are launching from', (x) => x.gaze?.hit !== 'nothing', 0.8),
] });
const launchCheer = (scenario, min) => ({ moment: 'launch', scenario, beat: 'cheer', role: 'founder', rules: [
  filmed,
  share('armsUp', 'both arms go up', (x) => x.anim === 'growthpumpsit', 0.9),
  share('delighted', 'a delighted face', (x) => x.face === 'delighted', 0.8),
  share('filmFace', 'face within 35 deg of the close camera and >= 60% unblocked (seated behind a desk)', (x) => (x.film?.faceCam ?? 180) <= 35 && x.film.visible >= 0.6, min),
] });

// Someone leaves after years at the company: they stop on the way out and look back across their desk,
// where the camera is. They turn round during the first part of the look.
const goodbyeLook = (scenario, face) => ({ moment: 'goodbye', scenario, beat: 'look', role: 'leaver', rules: [
  filmed,
  share('box', 'they hold their box, standing still', (x) => x.anim === 'carryhold', 0.95),
  share('look', `the face for why they go: ${face}`, (x) => x.face === face, 0.8),
  share('filmFace', 'face within 48 deg of the close camera and >= 60% unblocked', (x) => (x.film?.faceCam ?? 180) <= 48 && x.film.visible >= 0.6, 0.6),
  share('framed', 'most of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.6, 0.9),
] });

// The first of the worst incidents: whoever sees it first. The shock is from beside them, with their red
// screen in the picture; then the camera comes in on their face, and leaves during the same beat.
const alarmFace = (scenario, beat, face, deg, min) => ({ moment: 'first_alarm', scenario, beat, role: 'watcher', rules: [
  filmed,
  share('recoil', 'they start back from the screen', (x) => x.anim === 'recoil' || x.anim === 'recoilhold', 0.95),
  share('look', `a ${face} face`, (x) => x.face === face, 0.8),
  share('filmFace', `face within ${deg} deg of the close camera and >= 60% unblocked (seated behind a desk)`, (x) => (x.film?.faceCam ?? 180) <= deg && x.film.visible >= 0.6, min),
] });

// The end of a run, while the camera is beside a founder's desk.
const endingFace = (scenario, face) => ({ moment: 'ending', scenario, beat: 'face', role: 'star', rules: [
  filmed,
  share('look', `a ${face} face`, (x) => x.face === face, 0.9),
  share('filmFace', 'face within 35 deg of the close camera and >= 60% unblocked (seated behind a desk)', (x) => (x.film?.faceCam ?? 180) <= 35 && x.film.visible >= 0.6, 0.8),
  share('framed', 'nearly all of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.8, 0.8),
] });

const SPECS = {
  'ending.won': endingFace('ending_won', 'beaming'),
  'ending.lost': endingFace('ending_lost', 'worried'),
  'ending.collapse': endingFace('ending_collapse', 'worried'),
  'training.leave': { moment: 'training', scenario: 'training_leave', beat: 'leave', role: 'goer', rules: [
    share('waving', 'they wave', (x) => x.anim === 'wave', 0.45),
    share('busy', 'they wave or bend to the bag, never just stand', (x) => x.anim === 'wave' || x.anim === 'reachbag', 0.9),
    share('facingCamera', 'face within 55 deg of the camera', (x) => x.faceCam <= 55, 0.8),
    visibleRule, noFade,
  ] },
  'training.small': { moment: 'training', beat: 'small', role: 'graduate', rules: [
    share('facingCamera', 'face within 55 deg of the camera', (x) => x.faceCam <= 55, 0.8),
    share('cheerful', 'a delighted face', (x) => x.face === 'delighted', 0.8),
    visibleRule, noFade,
  ] },
  'training.workshop': { moment: 'training', scenario: 'training_workshop', beat: 'small', role: 'student', rules: [
    share('facingCamera', 'face within 55 deg of the camera', (x) => x.faceCam <= 55, 0.8),
    share('cheering', 'they cheer on their feet', (x) => x.anim === 'growthpump', 0.6),
    share('cheerful', 'a delighted face', (x) => x.face === 'delighted', 0.8),
    visibleRule, noFade,
  ] },
  'training.reveal': { moment: 'training', scenario: 'training_full', beat: 'reveal', role: 'graduate', rules: [
    ...FILMED,
    share('filmFace', 'face within 35 deg of the close camera', (x) => (x.film?.faceCam ?? 180) <= 35, 0.8),
    share('framed', 'nearly all of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.9, 0.8),
  ] },
  'training.cheer': { moment: 'training', scenario: 'training_full', beat: 'cheer', role: 'graduate', rules: [
    ...FILMED,
    share('celebrating', 'they celebrate the last number', (x) => x.anim === 'celebrate', 0.9),
    share('delighted', 'a delighted face', (x) => x.face === 'delighted', 0.8),
  ] },
  'training.colleague': { moment: 'training', scenario: 'training_full', beat: 'cheer', role: 'colleague', rules: [
    ...FILMED,
    share('clapping', 'the colleagues clap', (x) => x.anim === 'growthclap', 0.9),
    share('watching', 'face within 75 deg of the person back', (x) => x.targetAngle <= 75, 0.8),
    share('filmFace', 'face within 70 deg of the close camera', (x) => (x.film?.faceCam ?? 180) <= 70, 0.8),
  ] },
  // Four people off to a big training together, and back from it in one scene.
  'training.group_leave': { moment: 'training', scenario: 'big_training_leave', beat: 'leave', role: 'goer', rules: [
    share('waving', 'they wave', (x) => x.anim === 'wave', 0.45),
    share('facingCamera', 'face within 55 deg of the camera', (x) => x.faceCam <= 55, 0.8),
    visibleRule, noFade,
  ] },
  'training.group': { moment: 'training', scenario: 'big_training', beat: 'reveal', role: 'returner', rules: [
    // The camera takes its first second to come down.
    share('filmVisible', 'body >= 70% unblocked from the close camera', (x) => (x.film?.visible ?? 0) >= 0.7, 0.85),
    share('filmFace', 'face within 45 deg of the close camera', (x) => (x.film?.faceCam ?? 180) <= 45, 0.8),
    share('framed', 'nearly all of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.9, 0.85),
    share('holding', 'they hold what they brought back, or hold it up', (x) => x.anim === 'prizehold' || x.anim === 'prizeup', 0.85),
    share('raised', 'each has a turn to hold it up', (x) => x.anim === 'prizeup', 0.08),
  ] },
  'training.group_cheer': { moment: 'training', scenario: 'big_training', beat: 'cheer', role: 'returner', rules: [
    ...FILMED,
    share('cheering', 'they all cheer', (x) => x.anim === 'prizecheer', 0.9),
    share('delighted', 'a delighted face', (x) => x.face === 'delighted', 0.8),
    share('filmFace', 'face within 35 deg of the close camera', (x) => (x.film?.faceCam ?? 180) <= 35, 0.8),
  ] },
  'training.group_above': { moment: 'training', scenario: 'big_training_above', beat: 'small', role: 'returner', rules: [
    share('facingCamera', 'face within 55 deg of the camera', (x) => x.faceCam <= 55, 0.8),
    share('cheering', 'they cheer, all at once', (x) => x.anim === 'prizecheer', 0.3),
    share('cheerful', 'a delighted face', (x) => x.face === 'delighted', 0.8),
    visibleRule, noFade,
  ] },
  'launch.press': launchPress('launch'),
  'launch.cheer': launchCheer('launch', 0.35),
  'launch.coworker': { moment: 'launch', scenario: 'launch', beat: 'cheer', role: 'coworker', rules: [
    share('cheering', 'they clap or cheer once their delay is over', (x) => x.anim === 'growthclapsit' || x.anim === 'celebrate', 0.8),
    share('delighted', 'a delighted face', (x) => x.face === 'delighted', 0.8),
  ] },
  'launch.press_again': launchPress('launch_again'),
  'launch.cheer_again': launchCheer('launch_again', 0.35),
  // A career path picked, at their own desk: the plate held out, then the cheer on the last number.
  'growth_scene.hold': { moment: 'growth_scene', scenario: 'growth_path', beat: 'stand', role: 'senior', rules: [
    filmed,
    share('holding', 'they hold the nameplate out', (x) => x.anim === 'showplate', 0.8),
    share('delighted', 'a delighted face', (x) => x.face === 'delighted', 0.6),
    share('filmFace', 'face within 35 deg of the close camera and >= 80% unblocked', (x) => (x.film?.faceCam ?? 180) <= 35 && x.film.visible >= 0.8, 0.5),
  ] },
  'growth_scene.cheer': { moment: 'growth_scene', scenario: 'growth_path', beat: 'cheer', role: 'senior', rules: [
    filmed,
    share('filmFace', 'face within 35 deg of the close camera and >= 60% unblocked (standing behind a desk)', (x) => (x.film?.faceCam ?? 180) <= 35 && x.film.visible >= 0.6, 0.9),
    share('celebrating', 'they celebrate the last number', (x) => x.anim === 'celebrate', 0.9),
    share('delighted', 'a delighted face', (x) => x.face === 'delighted', 0.8),
    share('framed', 'nearly all of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.85, 0.8),
  ] },
  'growth_scene.colleague': { moment: 'growth_scene', scenario: 'growth_path', beat: 'cheer', role: 'colleague', rules: [
    share('clapping', 'the colleagues clap', (x) => x.anim === 'growthclap', 0.9),
    share('watching', 'face within 75 deg of the new senior', (x) => x.targetAngle <= 75, 0.8),
    share('filmFace', 'face within 75 deg of the close camera and >= 40% unblocked', (x) => (x.film?.faceCam ?? 180) <= 75 && x.film.visible >= 0.4, 0.8),
  ] },
  // A new legend: the room turns and holds its breath, then the halo, then everyone cheers.
  'growth_scene.hush': { moment: 'growth_scene', scenario: 'growth_legend', beat: 'hush', role: 'coworker', rules: [
    share('watching', 'face within 75 deg of the legend, as far as the chair turns', (x) => x.targetAngle <= 75, 0.7),
    share('still', 'nobody works or claps', (x) => x.anim === 'sit' || x.anim === 'idle', 0.95),
    share('awed', 'an awed face', (x) => x.face === 'awed', 0.8),
  ] },
  'growth_scene.halo': { moment: 'growth_scene', scenario: 'growth_legend', beat: 'halo', role: 'legend', rules: [
    ...FILMED,
    share('awed', 'an awed face', (x) => x.face === 'awed', 0.8),
    share('filmFace', 'face within 35 deg of the close camera', (x) => (x.film?.faceCam ?? 180) <= 35, 0.9),
    share('framed', 'nearly all of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.9, 0.9),
  ] },
  'growth_scene.legend': { moment: 'growth_scene', scenario: 'growth_legend', beat: 'cheer', role: 'legend', rules: [
    ...FILMED,
    share('armsUp', 'they celebrate, then pump their fists', (x) => x.anim === 'celebrate' || x.anim === 'growthpump', 0.95),
    share('happy', 'a delighted or proud face', (x) => x.face === 'delighted' || x.face === 'proud', 0.9),
  ] },
  'growth_scene.room': { moment: 'growth_scene', scenario: 'growth_legend', beat: 'cheer', role: 'coworker', rules: [
    share('cheering', 'everyone claps or cheers', (x) => x.anim === 'growthclapsit' || x.anim === 'celebrate', 0.9),
    share('watching', 'face within 75 deg of the legend, as far as the chair turns', (x) => x.targetAngle <= 75, 0.7),
  ] },
  'growth_scene.small': { moment: 'growth_scene', scenario: 'growth_small', beat: 'small', role: 'senior', rules: [
    share('cheering', 'they cheer in the chair', (x) => x.anim === 'growthpumpsit', 0.6),
    share('delighted', 'a delighted face', (x) => x.face === 'delighted', 0.8),
    share('reads', 'face within 80 deg of the camera, or an emote over the head', (x) => x.faceCam <= 80 || !!x.emote, 0.8),
    share('visible', 'body >= 50% unblocked (seated behind a desk)', (x) => x.visible >= 0.5, 0.8),
  ] },
  // The first $1M month: one walks up with the giant check, the other takes an end, and they bounce it.
  ...Object.fromEntries(['carrier', 'partner'].flatMap((role) => [['million', ''], ['million_hq', '_hq']].map(([scenario, tag]) => [`million.${role}${tag}`, { moment: 'million', scenario, beat: 'cheer', role, rules: [
    share('bouncing', 'they bounce the check between them', (x) => x.anim === 'bouncecheck', 0.95),
    share('facingCamera', 'face within 55 deg of the camera', (x) => x.faceCam <= 55, 0.95),
    share('delighted', 'a delighted face', (x) => x.face === 'delighted', 0.9),
    share('clearOfHead', 'the check is in front of their head, not in it', (x) => x.heldHeadDepth <= 1e-6, 1),
    share('clearOfBody', 'the check is in front of their body, not in it', (x) => x.heldTorsoDepth <= 1e-6, 1),
    // The check covers them from the chest down.
    share('visible', 'body >= 30% unblocked, over the check', (x) => x.visible >= 0.3, 0.9),
    noFade,
  ] }]))),
  // The rocket the company was for: one presses the button an agent holds out, and the others watch it lift.
  ...Object.fromEntries([['ambition', ''], ['ambition_hq', '_hq']].flatMap(([scenario, tag]) => [
    [`ambition.press${tag}`, { moment: 'ambition', scenario, beat: 'press', role: 'star', rules: [
      ...FILMED,
      share('atAgent', 'face within 45 deg of the agent that holds the button out', (x) => x.targetAngle <= 45, 0.9),
      share('framed', 'most of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.6, 0.8),
    ] }],
    [`ambition.lift${tag}`, { moment: 'ambition', scenario, beat: 'lift', role: 'watcher', rules: [
      share('watching', 'face within 60 deg of the rocket', (x) => x.targetAngle <= 60, 0.8),
      share('struck', 'they look shocked, then awed', (x) => ['shocked', 'panicked', 'awed'].includes(x.face), 0.9),
    ] }],
  ])),
  // The heart with one pixel missing: the star can't get high enough with it, a colleague lifts them, nobody
  // says a word as it goes in, and then the heart lights up.
  ...Object.fromEntries([['ambition_heart', '_heart'], ['ambition_heart_hq', '_heart_hq']].flatMap(([scenario, tag]) => [
    [`ambition.near${tag}`, { moment: 'ambition', scenario, beat: 'near', role: 'star', rules: [
      filmed,
      share('filmVisible', 'body >= 60% unblocked from the close camera, past the heart', (x) => (x.film?.visible ?? 0) >= 0.6, 0.9),
      share('framed', 'most of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.6, 0.8),
    ] }],
    [`ambition.boost${tag}`, { moment: 'ambition', scenario, beat: 'lift', role: 'partner', rules: [
      filmed,
      share('lifting', 'they lift', (x) => x.anim === 'boost', 0.95),
      share('atStar', 'face within 60 deg of whom they lift', (x) => x.targetAngle <= 60, 0.8),
      share('filmVisible', 'body >= 40% unblocked from the close camera, past whom they lift', (x) => (x.film?.visible ?? 0) >= 0.4, 0.8),
    ] }],
    [`ambition.lifted${tag}`, { moment: 'ambition', scenario, beat: 'lift', role: 'star', rules: [
      ...FILMED,
      share('reaching', 'one arm up with the pixel', (x) => ['hoistl', 'hoistr'].includes(x.anim), 0.95),
      share('framed', 'most of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.6, 0.8),
    ] }],
    [`ambition.lights${tag}`, { moment: 'ambition', scenario, beat: 'lights', role: 'watcher', rules: [
      share('watching', 'face within 60 deg of the heart', (x) => x.targetAngle <= 60, 0.8),
      share('awed', 'an awed face', (x) => x.face === 'awed', 0.9),
    ] }],
  ])),
  // The lighthouse: the star looks out into the dark office with the note on the back of their head, the others
  // find it, and in the last picture it is in the star's hands.
  ...Object.fromEntries([['ambition_light', '_light'], ['ambition_light_hq', '_light_hq']].flatMap(([scenario, tag]) => [
    [`ambition.dark${tag}`, { moment: 'ambition', scenario, beat: 'dark', role: 'star', rules: [
      filmed,
      share('filmVisible', 'body >= 60% unblocked from the close camera: a desk may hide the legs', (x) => (x.film?.visible ?? 0) >= 0.6, 0.9),
      share('looking', 'a hand over the eyes, once both claps are done', (x) => ['lookoutl', 'lookoutr'].includes(x.anim), 0.7),
      share('away', 'the back of their head to the close camera, where the note is', (x) => (x.film?.faceCam ?? 0) >= 90, 0.7),
      share('framed', 'most of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.6, 0.8),
    ] }],
    [`ambition.found${tag}`, { moment: 'ambition', scenario, beat: 'note', role: 'watcher', rules: [
      share('atNote', 'face within 60 deg of the star', (x) => x.targetAngle <= 60, 0.7),
      share('delighted', 'a delighted face', (x) => x.face === 'delighted', 0.9),
    ] }],
    [`ambition.cheer${tag}`, { moment: 'ambition', scenario, beat: 'cheer', role: 'star', rules: [
      filmed,
      share('filmVisible', 'body >= 40% unblocked from the close camera, over the note', (x) => (x.film?.visible ?? 0) >= 0.4, 0.9),
      share('holding', 'the note in both hands', (x) => x.anim === 'holdcheck', 0.95),
      share('beaming', 'a beaming face', (x) => x.face === 'beaming', 0.95),
      share('filmFace', 'face within 40 deg of the close camera', (x) => (x.film?.faceCam ?? 180) <= 40, 0.9),
      share('framed', 'all of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.95, 0.85),
    ] }],
  ])),
  'ambition.calm_light': { moment: 'ambition', scenario: 'ambition_light_calm', beat: 'cheer', role: 'star', rules: [
    share('holding', 'the note in both hands', (x) => x.anim === 'holdcheck', 0.95),
    share('facingCamera', 'face within 40 deg of the camera', (x) => x.faceCam <= 40, 0.9),
    share('visible', 'body >= 40% unblocked, over the note', (x) => x.visible >= 0.4, 0.9),
    noFade,
  ] },
  // The last picture of each, the one the ending opens over.
  ...Object.fromEntries([['ambition', ''], ['ambition_hq', '_hq'], ['ambition_heart', '_heart'], ['ambition_heart_hq', '_heart_hq']].flatMap(([scenario, tag]) => [
    [`ambition.cheer${tag}`, { moment: 'ambition', scenario, beat: 'cheer', role: 'star', rules: [
      ...FILMED,
      share('celebrating', 'both arms up', (x) => x.anim === 'celebrate', 0.95),
      share('beaming', 'a beaming face', (x) => x.face === 'beaming', 0.95),
      share('filmFace', 'face within 40 deg of the close camera', (x) => (x.film?.faceCam ?? 180) <= 40, 0.9),
      share('framed', 'all of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.95, 0.85),
    ] }],
  ])),
  ...Object.fromEntries([['ambition', ''], ['ambition_hq', '_hq'], ['ambition_heart', '_heart'], ['ambition_heart_hq', '_heart_hq'], ['ambition_light', '_light'], ['ambition_light_hq', '_light_hq']].flatMap(([scenario, tag]) => [
    [`ambition.crowd${tag}`, { moment: 'ambition', scenario, beat: 'cheer', role: 'watcher', rules: [
      filmed,
      share('celebrating', 'both arms up', (x) => x.anim === 'celebrate', 0.95),
      share('filmVisible', 'body >= 50% unblocked from the close camera, past the others', (x) => (x.film?.visible ?? 0) >= 0.5, 0.8),
      share('filmFace', 'face within 75 deg of the close camera', (x) => (x.film?.faceCam ?? 180) <= 75, 0.8),
    ] }],
  ])),
  // The treehouse: the founder looks up at it from beside the windows, and whoever watches cheers at the end.
  // The heads in it are measured in src/render/ambition-tree.test.js.
  'ambition.tree_look': { moment: 'ambition', scenario: 'ambition_tree', beat: 'heads', role: 'star', rules: [
    filmed,
    share('atTree', 'face within 45 deg of the tree', (x) => x.targetAngle <= 45, 0.9),
    share('framed', 'some of them in the picture', (x) => (x.film?.framed ?? 0) >= 0.2, 0.8),
  ] },
  'ambition.tree_crowd': { moment: 'ambition', scenario: 'ambition_tree', beat: 'cheer', role: 'watcher', rules: [
    filmed,
    share('celebrating', 'both arms up', (x) => x.anim === 'celebrate', 0.95),
    share('beaming', 'a beaming face', (x) => x.face === 'beaming', 0.95),
    share('filmFace', 'face within 75 deg of the close camera', (x) => (x.film?.faceCam ?? 180) <= 75, 0.8),
    share('filmVisible', 'body >= 50% unblocked from the close camera, past the others', (x) => (x.film?.visible ?? 0) >= 0.5, 0.6),
  ] },
  // The same without the close camera: turned to the player's own view.
  ...Object.fromEntries([['ambition_calm', ''], ['ambition_heart_calm', '_heart']].flatMap(([scenario, tag]) => [
    [`ambition.calm${tag}`, { moment: 'ambition', scenario, beat: 'cheer', role: 'star', rules: [
      share('celebrating', 'both arms up', (x) => x.anim === 'celebrate', 0.95),
      share('facingCamera', 'face within 40 deg of the camera', (x) => x.faceCam <= 40, 0.9),
      share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.9),
      noFade,
    ] }],
  ])),
  ...Object.fromEntries([['ambition_calm', ''], ['ambition_heart_calm', '_heart'], ['ambition_light_calm', '_light']].flatMap(([scenario, tag]) => [
    [`ambition.calm_crowd${tag}`, { moment: 'ambition', scenario, beat: 'cheer', role: 'watcher', rules: [
      share('celebrating', 'both arms up', (x) => x.anim === 'celebrate', 0.95),
      share('visible', 'body >= 40% unblocked, past the piece and the others', (x) => x.visible >= 0.4, 0.6),
    ] }],
  ])),
  'goodbye.look':goodbyeLook('goodbye', 'ok'),
  'goodbye.look_burnout': goodbyeLook('goodbye_burnout', 'sad'),
  'goodbye.go': { moment: 'goodbye', scenario: 'goodbye', beat: 'go', role: 'leaver', rules: [
    share('carrying', 'they walk on with the box', (x) => x.anim === 'carry', 0.9),
  ] },
  ...Object.fromEntries(['garage', 'floor', 'hq'].flatMap((mock) => [
    [`first_alarm.shock_${mock}`, alarmFace(`first_alarm_${mock}`, 'shock', 'shocked', 90, 0.9)],
    [`first_alarm.dread_${mock}`, alarmFace(`first_alarm_${mock}`, 'dread', 'panicked', 60, 0.4)],
  ])),
  'y2k.countdown': { moment: 'y2k', beat: 'countdown', role: 'watcher', rules: Y2K_RULES },
  'y2k.nothing': { moment: 'y2k', beat: 'nothing', role: 'watcher', rules: Y2K_RULES },
  'y2k.invoice': { moment: 'y2k', beat: 'invoice', role: 'watcher', rules: Y2K_RULES },
  'y2k.clock_countdown': y2kClock('countdown', [
    share('face', 'a tense face', (x) => ['worried', 'shocked', 'gritted', 'panicked', 'questioning'].includes(x.face), 0.8),
    share('filmFace', 'face within 60 deg of the close camera and >= 50% unblocked, as it passes', (x) => (x.film?.faceCam ?? 180) <= 60 && x.film.visible >= 0.5, 0.2),
  ]),
  'y2k.clock_nothing': y2kClock('nothing', [
    share('ducks', 'they are down for a good part of it', (x) => x.anim === 'cower', 0.4),
    share('scared', 'anybody who is down looks scared', (x) => x.anim !== 'cower' || x.face === 'panicked' || x.face === 'worried', 0.95),
  ]),
  'y2k.clock_invoice': y2kClock('invoice', []),
  'growth.honoree': { moment: 'growth', beat: 'cheer', role: 'honoree', rules: [
    share('celebrating', 'honoree celebrates throughout the beat', (x) => x.anim === 'celebrate', 0.9),
    share('facingCamera', 'honoree faces within 70 deg of the camera', (x) => x.faceCam <= 70, 0.9),
    visibleRule, noFade,
  ] },
  'growth.coworker': { moment: 'growth', beat: 'cheer', role: 'coworker', rules: [
    share('celebrating', 'nearby coworkers celebrate throughout the beat', (x) => x.anim === 'celebrate', 0.9),
  ] },
  'deal.seller': { moment: 'deal', beat: 'ring', role: 'seller', rules: [
    share('handUp', 'seller rings the deal bell throughout the beat', (x) => x.anim === 'dealsit', 0.9),
    share('fistUp', 'a hand within 0.15 m below the eyes (typing hands sit 0.34 m below)', (x) => Math.max(x.handsRel[0][1], x.handsRel[1][1]) >= -0.15, 0.7),
    // Seen from above, a fist over the chest reads as typing: the raised fist has to stand out beside
    // the head (0.33 m across the view from the eyes) and not drop behind it.
    // A chibi fist can't rise above the head, so the bell does: above the eyes and in front of the
    // head, where it breaks the head's outline from above.
    share('bellUp', 'the bell sits at least 0.08 m above the eyes', (x) => (x.held?.up ?? -1) >= 0.08, 0.7),
    share('bellFront', 'the bell is not behind the head', (x) => (x.held?.cam ?? -1) >= 0, 0.7),
    share('fistClear', 'the raised fist sits beside the head on screen, not over the chest or behind the head', (x) => { const h = x.handsRel[0][1] >= x.handsRel[1][1] ? 0 : 1; return x.handsSide[h] >= 0.33 && x.handsCam[h] >= -0.08; }, 0.7),
    share('facingCamera', 'seller faces within 55 deg of the camera', (x) => x.faceCam <= 55, 0.8),
    share('smug', 'a notable deal: the seller looks pleased with themselves', (x) => x.face === 'smug', 0.7),
    // No noFade: the seller stays at the desk the sim names, so a column faded over it is the
    // office's own cutaway, not something this moment stages.
    share('visible', 'body >= 50% unblocked (seated behind a desk)', (x) => x.visible >= 0.5, 0.9),
  ] },
  'deal.coworker': { moment: 'deal', beat: 'cheer', role: 'coworker', rules: [
    share('clapping', 'neighbours clap once their delay is over', (x) => x.anim === 'growthclapsit', 0.7),
    share('turned', 'neighbours face within 75 deg of the seller', (x) => x.targetAngle <= 75, 0.7),
  ] },
  // The company's first deal: the same beat, and the seller's face lights up (face.js 'delighted').
  'dealFirst.seller': { moment: 'deal', scenario: 'dealFirst', beat: 'ring', role: 'seller', rules: [
    share('delighted', 'the seller looks delighted for most of the beat', (x) => x.face === 'delighted', 0.7),
    share('facingCamera', 'seller faces within 55 deg of the camera', (x) => x.faceCam <= 55, 0.8),
  ] },
  'dealFirst.coworker': { moment: 'deal', scenario: 'dealFirst', beat: 'cheer', role: 'coworker', rules: [
    share('clapping', 'neighbours clap once their delay is over', (x) => x.anim === 'growthclapsit', 0.7),
  ] },
  'dealBoxed.seller': boxSeller('dealBoxed'),
  'dealBoxed.coworker': boxCheer('dealBoxed'),
  'dealBoxedCrew.seller': boxSeller('dealBoxedCrew'),
  'dealBoxedCrew.coworker': boxCheer('dealBoxedCrew'),
  // Someone is fired: the nearest colleagues turn to watch them go, shocked, eyes on them.
  'fired.bystander': { moment: 'fired', beat: 'react', role: 'bystander', rules: [
    share('shocked', 'bystanders look shocked through the beat', (x) => x.face === 'shocked', 0.9),
    share('watching', 'face within 75 deg of the person leaving', (x) => x.targetAngle <= 75, 0.6),
    share('reads', 'face within 80 deg of the camera, or a "!" over the head', (x) => x.faceCam <= 80 || x.emote === 'exclamation', 0.9),
    share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.8),
  ] },
  // Someone leaves of their own accord, or an AI hire is found out: the nearest colleagues turn to
  // watch them go, wearing the reason's face, eyes on them.
  'farewell.bystander': farewellSpec('farewell', ['sad'], 'moved on: bystanders look sad'),
  'farewell_poached.bystander': farewellSpec('farewell_poached', ['sideeye'], 'poached: bystanders side-eye them'),
  'farewell_exposed.bystander': farewellSpec('farewell_exposed', ['shocked', 'sideeye'], 'an AI found out: shocked, then side-eye'),
  'farewell_burnout.bystander': farewellSpec('farewell_burnout', ['worried', 'sad'], 'burnt out: worried, then sad'),
  // Someone plays the factory game at their desk, then snaps back to work as a founder walks by.
  'game.play': { moment: 'game', scenario: 'game', beat: 'play', role: 'player', rules: [
    share('playing', 'leaning in over the desk in the game pose', (x) => x.anim === 'gamesit', 0.9),
    share('screenSeen', 'their monitor (the game is the joke) >= 50% unblocked, or with its back to the camera (no seat in the office shows its screen) their face toward it', (x) => x.targetVisible >= 0.5 || x.faceCam <= 90, 0.8),
    share('visible', 'body >= 50% unblocked (seated behind a desk)', (x) => x.visible >= 0.5, 0.8),
  ] },
  // Burnt out in front of it instead: sat still, staring, the screen in view.
  'game.stare': { moment: 'game', scenario: 'game_stare', beat: 'stare', role: 'player', rules: [
    share('staring', 'sat still in the stare pose', (x) => x.anim === 'gamestare', 0.9),
    share('burntOut', 'the burnout stare on their face', (x) => x.face === 'burnout', 0.8),
    share('screenSeen', 'their monitor (the jammed line is the joke) >= 50% unblocked, or with its back to the camera their face toward it', (x) => x.targetVisible >= 0.5 || x.faceCam <= 90, 0.8),
    share('visible', 'body >= 50% unblocked (seated behind a desk)', (x) => x.visible >= 0.5, 0.8),
  ] },
  'game.snap': { moment: 'game', scenario: 'game', beat: 'snap', role: 'player', rules: [
    share('backToWork', 'typing again', (x) => x.anim === 'typing', 0.9),
    share('sheepish', 'caught: a sheepish face', (x) => x.face === 'sheepish', 0.8),
    share('reads', 'face within 80 deg of the camera, or the startled mark or sweat drop over the head', (x) => x.faceCam <= 80 || x.emote === 'exclamation' || x.emote === 'sweat', 0.9),
    share('visible', 'body >= 50% unblocked (seated behind a desk)', (x) => x.visible >= 0.5, 0.8),
  ] },
  // A hire interviewed by a laptop at the meeting table: seated facing it, then tapping its screen.
  'ai_interview.ask': { moment: 'ai_interview', beat: 'ask', role: 'candidate', rules: [
    share('seated', 'seated at the table for the question, forearms on it', (x) => x.anim === 'tablesit', 0.9),
    share('handsOnTable', 'both hands at or above the tabletop', (x) => Math.min(x.hands[0][1], x.hands[1][1]) >= 0.66, 0.9),
    share('facingLaptop', 'face within 50 deg of the laptop', (x) => x.targetAngle <= 50, 0.8),
    share('laptopSeen', 'the laptop >= 70% unblocked (its screen is the joke)', (x) => x.targetVisible >= 0.7, 0.9),
    share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.9),
  ] },
  'ai_interview.tap': { moment: 'ai_interview', beat: 'tap', role: 'candidate', rules: [
    share('tapping', 'taps the screen while seated', (x) => x.anim === 'tapsit' || x.anim === 'tapsitl', 0.9),
    share('handLifted', 'the tapping hand 6 cm above the resting one', (x) => Math.abs(x.hands[0][1] - x.hands[1][1]) >= 0.06, 0.8),
    share('handAtScreen', 'the tapping hand at screen height (0.75 to 0.93 m, above the 0.69 m tabletop)', (x) => { const y = Math.max(x.hands[0][1], x.hands[1][1]); return y >= 0.75 && y <= 0.93; }, 0.8),
    share('facingLaptop', 'face within 50 deg of the laptop', (x) => x.targetAngle <= 50, 0.8),
    share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.9),
  ] },
  'ai_interview.wonder': { moment: 'ai_interview', beat: 'wonder', role: 'candidate', rules: [
    share('seated', 'still seated while wondering', (x) => x.anim === 'tablesit', 0.9),
    share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.9),
  ] },
  // Someone clicked turns to the camera (seated, as far as the chair swivels) with a mood face.
  'click.clicked': { moment: 'click', beat: 'look', role: 'clicked', rules: [
    share('moodFace', 'a click face: delighted, side-eye or sad', (x) => ['delighted', 'sideeye', 'sad'].includes(x.face), 0.9),
    share('facingCamera', 'face within 60 deg of the camera', (x) => x.faceCam <= 60, 0.75),
    share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.8),
  ] },
  // Clicked people bark (hitl:voice, one emotion each): the bark's face replaces the click face
  // (tired and questioning come only from a bark) and the mouth follows the loudness envelope.
  'click_voice.clicked': { moment: 'click', scenario: 'click_voice', beat: 'look', role: 'clicked', rules: [
    share('barkFace', 'a bark-only face (tired, questioning) on two of the four', (x) => ['tired', 'questioning'].includes(x.face), 0.35),
    share('mouthMoves', 'the mouth open past 0.2 with the voice', (x) => x.talk >= 0.2, 0.3),
  ] },
  // Music night: the winner dances in front, facing the camera, body in view; the backup dancers
  // face the camera too; the onlookers stand on an arc open toward the camera, watching the winner,
  // never with their backs to it. `music_standup` starts it over a standup still in its ring.
  ...Object.fromEntries(['music', 'music_standup'].flatMap((scenario) => [
    [`${scenario}.dancer`, { moment: 'music', scenario, beat: 'dance', role: 'dancer', rules: [
      share('visible', 'the dancer\'s body >= 75% unblocked', (x) => x.visible >= 0.75, 0.9),
      share('facingCamera', 'face within 60 deg of the camera', (x) => x.faceCam <= 60, 0.9),
      noFade,
    ] }],
    [`${scenario}.backup`, { moment: 'music', scenario, beat: 'dance', role: 'backup', rules: [
      share('facingCamera', 'face within 60 deg of the camera', (x) => x.faceCam <= 60, 0.9),
      share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.8),
    ] }],
    [`${scenario}.onlooker`, { moment: 'music', scenario, beat: 'watch', role: 'onlooker', rules: [
      share('watching', 'face within 45 deg of the dancer', (x) => x.targetAngle <= 45, 0.8),
      share('faceShows', 'face within 90 deg of the camera (turned out toward it)', (x) => x.faceCam <= 90, 0.9),
    ] }],
  ])),
  // A company party: everyone cheers with both arms up. Whoever sat at a desk stands up behind the
  // chair to do it, facing the camera, so the cheer isn't hidden behind the chair back.
  'company_party.seated': { moment: 'company_party', beat: 'cheer', role: 'seated', rules: [
    share('celebrating', 'cheers throughout the beat', (x) => x.anim === 'celebrate', 0.9),
    share('armsUp', 'both hands up level with the eyes, within 0.12 m (typing hands sit 0.34 m below)', (x) => Math.min(x.handsRel[0][1], x.handsRel[1][1]) > -0.12, 0.8),
    share('facingCamera', 'face within 60 deg of the camera', (x) => x.faceCam <= 60, 0.8),
    share('visible', 'body >= 60% unblocked', (x) => x.visible >= 0.6, 0.8),
  ] },
  'company_party.standing': { moment: 'company_party', beat: 'cheer', role: 'standing', rules: [
    share('celebrating', 'cheers throughout the beat', (x) => x.anim === 'celebrate', 0.9),
    share('armsUp', 'both hands up level with the eyes, within 0.12 m (typing hands sit 0.34 m below)', (x) => Math.min(x.handsRel[0][1], x.handsRel[1][1]) > -0.12, 0.8),
  ] },
  // A step of what the company is for: whoever is near looks at the piece as it grows, then cheers with
  // their face and both arms toward the player, from beside their chair or where they stopped.
  ...Object.fromEntries(['ambition_step', 'ambition_step_hq'].flatMap((scenario) => ['seated', 'standing'].flatMap((role) => {
    const who = { moment: 'ambition_step', scenario, role };
    return [[`${scenario}.${role}_look`, { ...who, beat: 'look', rules: [
      share('atThePiece', 'face within 45 deg of the piece before the look ends', (x) => x.targetAngle <= 45, 0.4),
      share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.8),
    ] }], [`${scenario}.${role}`, { ...who, beat: 'cheer', rules: [
      share('celebrating', 'cheers throughout the beat', (x) => x.anim === 'celebrate', 0.9),
      share('armsUp', 'both hands up level with the eyes, within 0.12 m (typing hands sit 0.34 m below)', (x) => Math.min(x.handsRel[0][1], x.handsRel[1][1]) > -0.12, 0.8),
      share('facingCamera', 'face within 60 deg of the camera', (x) => x.faceCam <= 60, 0.8),
      share('visible', 'body >= 50% unblocked', (x) => x.visible >= 0.5, 0.8),
    ] }]];
  }))),
  'pet.turn': { moment: 'pet', beat: 'turn', role: 'dog', rules: [
    share('upright', 'stand upright before reaching', x => x.anim === 'idle', 1),
    share('petVisible', 'pet >= 60% unblocked', x => x.petVisible >= 0.6, 0.9), noFade,
  ] },
  'petcat.turn': { moment: 'pet', scenario: 'petcat', beat: 'turn', role: 'cat', rules: [
    share('upright', 'stand upright before reaching', x => x.anim === 'idle', 1),
    share('petVisible', 'pet >= 60% unblocked', x => x.petVisible >= 0.6, 0.9), noFade,
  ] },
  'pet.approach': { moment: 'pet', beat: 'approach', role: 'dog', rules: [
    share('upright', 'wait upright while the pet approaches', x => x.anim === 'idle', 1),
    share('petVisible', 'pet >= 60% unblocked', x => x.petVisible >= 0.6, 0.9), noFade,
  ] },
  'petcat.approach': { moment: 'pet', scenario: 'petcat', beat: 'approach', role: 'cat', rules: [
    share('upright', 'wait upright while the pet approaches', x => x.anim === 'idle', 1),
    share('petVisible', 'pet >= 60% unblocked', x => x.petVisible >= 0.6, 0.9), noFade,
  ] },
  'pet.stroke': { moment: 'pet', beat: 'stroke', role: 'dog', rules: [
    share('atPet', 'right hand within 0.12 m of the crown', x => x.petContact <= 0.12, 0.8),
    share('headVisible', 'head >= 80% unblocked', x => x.petHeadVisible >= 0.8, 0.9),
    share('petVisible', 'pet >= 60% unblocked', x => x.petVisible >= 0.6, 0.9), noFade,
  ] },
  'petcat.stroke': { moment: 'pet', scenario: 'petcat', beat: 'stroke', role: 'cat', rules: [
    share('atPet', 'right hand within 0.12 m of the crown', x => x.petContact <= 0.12, 0.8),
    share('headVisible', 'head >= 80% unblocked', x => x.petHeadVisible >= 0.8, 0.9),
    share('petVisible', 'pet >= 60% unblocked', x => x.petVisible >= 0.6, 0.9), noFade,
  ] },
  // The office robot slapped back to life: the fixer faces it, winds up where both of them show, and
  // the right hand lands on its head.
  'robot.windup': { moment: 'robot', beat: 'windup', role: 'fixer', rules: [
    share('facingRobot', 'face within 35 deg of the robot head', (x) => x.targetAngle <= 35, 0.8),
    share('robotVisible', 'robot >= 60% unblocked', (x) => x.robotVisible >= 0.6, 0.9),
    visibleRule, noFade,
  ] },
  'robot.slap': { moment: 'robot', beat: 'slap', role: 'fixer', rules: [
    { metric: 'robotContact', want: 'right hand within 0.06 m of the robot head during the slap', test: (xs) => Math.min(...xs.map((x) => x.robotContact)), pass: (v) => v <= 0.06 },
    share('robotVisible', 'robot >= 60% unblocked', (x) => x.robotVisible >= 0.6, 0.9),
    visibleRule, noFade,
  ] },
  // The waffle, the syrup bottle and the butter in a waffle party's crowd: in view, faces toward the camera.
  'waffle_guests.stay': { moment: 'waffle', scenario: 'waffle_guests', beat: 'stay', role: 'guest', rules: [
    share('visible', 'the guest >= 60% unblocked', (x) => x.visible >= 0.6, 0.9),
    share('facingCamera', 'turned within 75 deg of the camera', (x) => x.faceCam <= 75, 0.9),
  ] },
  // At a waffle party the robot serves by the cart, turned toward the winner as far as keeps its
  // face in view; at a music night it plays DJ behind the speaker cart, facing the floor. Either
  // way it shows.
  'robot_party.serve': { moment: 'robot', scenario: 'robot_party', beat: 'serve', role: 'robot', rules: [
    share('robotVisible', 'robot >= 60% unblocked', (x) => x.robotVisible >= 0.6, 0.9),
    share('faceShows', 'faces within 105 deg of the camera', (x) => x.robotFaceCam <= 105, 0.9),
    share('towardWinner', 'turned within 90 deg of the winner', (x) => x.robotFaceTarget <= 90, 0.9),
  ] },
  'robot_dj.dj': { moment: 'robot', scenario: 'robot_dj', beat: 'dj', role: 'robot', rules: [
    share('robotVisible', 'robot >= 60% unblocked', (x) => x.robotVisible >= 0.6, 0.9),
    share('faceCam', 'faces within 60 deg of the camera', (x) => x.robotFaceCam <= 60, 0.9),
  ] },
  'letter.read': { moment: 'letter', beat: 'read', rules: [
    share('gazeOnLetter', 'line of sight meets the letter', (x) => x.gaze.hit === 'held', 0.8),
    share('letterNear', 'letter <= 0.25 m from the eyes, within 30 deg of the face', (x) => x.held && x.held.dist <= 0.25 && x.held.ahead <= 30, 0.8),
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    visibleRule, noFade,
  ] },
  'letter.slump': { moment: 'letter', beat: 'slump', rules: [
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    { metric: 'headDrop', want: '>= 0.03 m below the reading head height', test: (xs, all) => {
      const read = all.filter((x) => x.beat === 'read');
      if (!read.length || !xs.length) return 0;
      const h = (a) => a.reduce((s, x) => s + x.headY, 0) / a.length;
      return h(read) - h(xs);
    }, pass: (v) => v >= 0.03 },
    visibleRule, noFade,
  ] },
  'fumes.fan': { moment: 'fumes', beat: 'fan', rules: FUMES_RULES },
  'fumes_coffee.fan': { moment: 'fumes', scenario: 'fumes_coffee', beat: 'fan', rules: FUMES_RULES },
  // The hearing summons: the reader holds the red envelope itself up to read it, and it has to read,
  // unblocked and big on screen next to them (targetScale: its screen size over theirs, whatever
  // the zoom). A flat envelope on a crowded desk shrinks to the free space and hides behind the
  // monitor, so the held one carries it.
  'summons.read': { moment: 'letter', scenario: 'summons', beat: 'read', rules: [
    share('gazeOnLetter', 'line of sight meets the envelope', (x) => x.gaze.hit === 'held', 0.8),
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    share('envelopeVisible', 'envelope >= 70% unblocked', (x) => x.targetVisible >= 0.7, 0.9),
    mean('envelopeSize', 'mean envelope size >= 0.3 of the reader\'s screen height', (x) => x.targetScale ?? 0, (v) => v >= 0.3),
    visibleRule,
  ] },
  // The printer carried out back: both carriers hold it low in both hands, its middle well under
  // their heads, and stay in view; the one with the bat faces it while swinging, bat in hand.
  // The carry crosses the office, so it passes behind a pillar or a desk now and then: its
  // visibility is held to most of the walk rather than all of it.
  'printer.carry': { moment: 'printer', beat: 'carry', role: 'carrier', rules: [
    share('inHands', 'printer centre within 0.5 m of a hand', (x) => x.held && x.heldHand <= 0.5, 1),
    share('heldLow', 'printer centre >= 0.3 m below the head centre', (x) => x.held && x.heldDrop >= 0.3, 1),
    share('visible', 'body >= 70% unblocked', (x) => x.visible >= 0.7, 0.75),
    share('noFade', 'no faded column over them', (x) => x.fadeOver === 0, 0.6),
  ] },
  // Watching the smash while others walk past: a column behind them may fade for a few frames as
  // someone passes behind it too.
  'printer.watch': { moment: 'printer', beat: 'watch', role: 'carrier', rules: [
    visibleRule, share('noFade', 'no faded column over them', (x) => x.fadeOver === 0, 0.95),
  ] },
  'printer.smash': { moment: 'printer', beat: 'smash', role: 'bat', rules: [
    share('batInHand', 'bat centre within 0.6 m of a hand', (x) => x.held && x.heldHand <= 0.6, 1),
    share('facesPrinter', 'face within 45 deg of the printer', (x) => x.targetAngle <= 45, 0.8),
    visibleRule, noFade,
  ] },
  // The first user test: the founders crouch out of the visitor's sight, faces to the camera, watching
  // the visitor; on "Explain everything" one leans in beside the visitor, at their screen.
  'visitor.hide': { moment: 'visitor', beat: 'hide', role: 'founder', rules: [
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    share('watching', 'face within 60 deg of the visitor', (x) => x.targetAngle <= 60, 0.8),
    visibleRule, noFade,
  ] },
  // The visitor at the desk trying the product: at the screen, and in view. A laptop screen sits a
  // hand's width in front of the eyes and well below them, so looking at it reads about 30 to 40 deg
  // off the face's line; looking away from it is 60 and more.
  'visitor.test': { moment: 'visitor', beat: 'test', role: 'visitor', rules: [
    share('atScreen', 'face within 45 deg of the screen', (x) => x.targetAngle <= 45, 0.8),
    share('visible', 'body >= 60% unblocked (seated behind a desk)', (x) => x.visible >= 0.6, 0.9),
  ] },
  'visitor.explain': { moment: 'visitor', beat: 'explain', role: 'founder', rules: [
    share('atScreen', 'face within 45 deg of the screen in front of the visitor', (x) => x.targetAngle <= 45, 0.8),
    visibleRule, noFade,
  ] },
  // The first user test with a real problem in it: the stranger is stuck at the screen, their screen shown
  // large over the desk, and it covers neither them nor the founders at any point. After "Watch in
  // silence" the founders flinch, then come out with their faces to us; after "Explain everything" one
  // points at the screen while the stranger nods.
  'usertest.hide': { moment: 'visitor', scenario: 'usertest_watch', beat: 'hide', role: 'founder', rules: [
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    share('watching', 'face within 60 deg of the stranger', (x) => x.targetAngle <= 60, 0.8),
    visibleRule, noFade,
  ] },
  'usertest.stuck': { moment: 'visitor', scenario: 'usertest_watch', beat: 'test', role: 'visitor', rules: [
    share('atScreen', 'face within 45 deg of the screen', (x) => x.targetAngle <= 45, 0.8),
    share('visible', 'body >= 60% unblocked (seated behind a desk)', (x) => x.visible >= 0.6, 0.9),
  ] },
  'usertest.flinch': { moment: 'visitor', scenario: 'usertest_watch', beat: 'flinch', role: 'founder', rules: [visibleRule, noFade] },
  'usertest.out': { moment: 'visitor', scenario: 'usertest_watch', beat: 'out', role: 'founder', rules: [
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    visibleRule, noFade,
  ] },
  'usertest.explain': { moment: 'visitor', scenario: 'usertest_explain', beat: 'explain', role: 'founder', rules: [
    share('atScreen', 'face within 45 deg of the screen in front of the stranger', (x) => x.targetAngle <= 45, 0.8),
    visibleRule, noFade,
  ] },
  'usertest.nod': { moment: 'visitor', scenario: 'usertest_explain', beat: 'show', role: 'visitor', rules: [
    share('nodding', 'nodding along in the chair', (x) => x.anim === 'nodsit', 0.9),
    share('visible', 'body >= 50% unblocked (seated behind a desk)', (x) => x.visible >= 0.5, 0.9),
  ] },
  // The efficiency consultants: the seated one and the nervous colleague face each other across the
  // view, both turned three-quarters to the camera; the one with the clipboard stands behind, in view.
  // (Their own scenario: the moment is the visitor one.)
  'consultants.consultant': { moment: 'visitor', scenario: 'consultants', beat: 'interview', role: 'consultant', rules: [
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    share('atInterviewee', 'face within 60 deg of the interviewee', (x) => x.targetAngle <= 60, 0.8),
    visibleRule,
  ] },
  'consultants.clipboard': { moment: 'visitor', scenario: 'consultants', beat: 'interview', role: 'clipboard', rules: [
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    visibleRule,
  ] },
  'consultants.interviewee': { moment: 'visitor', scenario: 'consultants', beat: 'interview', role: 'interviewee', rules: [
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    share('atConsultant', 'face within 60 deg of the consultant', (x) => x.targetAngle <= 60, 0.8),
    visibleRule,
  ] },
  // At the fridge: a long look at the shelves, then a drink; or a colleague's note where lunch was, and a
  // slow look round the room. The player picks where it stands, so a faded column may be over them.
  'fridge.stare': { moment: 'fridge', scenario: 'fridge', beat: 'stare', rules: [
    share('atShelves', 'face within 75 deg of the food', (x) => x.targetAngle <= 75, 0.9),
    share('staring', 'arms down, looking in', (x) => x.anim === 'fridgestare', 0.95),
    visibleRule,
  ] },
  'fridge.drink': { moment: 'fridge', scenario: 'fridge', beat: 'drink', rules: [
    share('cartonUp', 'the carton is within 0.4 m of the eyes while they sip', (x) => (x.held?.dist ?? 9) <= 0.4, 0.3),
    share('relieved', 'a relieved face', (x) => x.face === 'relieved', 0.9),
    share('facingCamera', 'face within 80 deg of the camera', (x) => x.faceCam <= 80, 0.8),
    visibleRule,
  ] },
  'fridge.missing': { moment: 'fridge', scenario: 'fridge_gone', beat: 'missing', rules: [
    share('shocked', 'a shocked face', (x) => x.face === 'shocked', 0.8),
    share('atShelves', 'face within 75 deg of where lunch was', (x) => x.targetAngle <= 75, 0.9),
    visibleRule,
  ] },
  'fridge.suspect': { moment: 'fridge', scenario: 'fridge_gone', beat: 'suspect', rules: [
    share('sideeye', 'eyes to the side, at everybody', (x) => x.face === 'sideeye', 0.8),
    share('facingCamera', 'face within 80 deg of the camera once they have turned round', (x) => x.faceCam <= 80, 0.7),
    visibleRule,
  ] },
  // Pizza on a desk: the people who come over face the boxes and stay in view while they eat.
  'pizza.eat': { moment: 'pizza', beat: 'eat', rules: [
    share('facesPizza', 'face within 60 deg of the boxes', (x) => x.targetAngle <= 60, 0.8),
    share('facingCamera', 'face within 80 deg of the camera', (x) => x.faceCam <= 80, 0.6),
    visibleRule,
  ] },
  // Screens taken over: seated people recoil from their monitors; the camera sees them do it.
  'screen.recoil': { moment: 'screen', beat: 'recoil', rules: [
    share('visible', 'body >= 50% unblocked (seated behind a desk)', (x) => x.visible >= 0.5, 0.8),
  ] },
  // A pet carrier by the door: whoever comes over peers at its door, face in view.
  'carrier.peer': { moment: 'carrier', beat: 'peer', rules: [
    share('atCarrier', 'face within 45 deg of the carrier', (x) => x.targetAngle <= 45, 0.8),
    share('facingCamera', 'face within 80 deg of the camera', (x) => x.faceCam <= 80, 0.6),
    visibleRule,
  ] },
  // An outage: the named responders work the rack until the all-clear, facing it and in view. With
  // no rack, or one whose front the camera can't see, they crowd round one of them seated at a desk,
  // watching that screen while the lead types.
  'respond.rack': { moment: 'respond', beat: 'fix', role: 'responder', rules: [
    share('facesWork', 'face within 60 deg of the rack (or, with it turned away, the lead\'s screen)', (x) => x.targetAngle <= 60, 0.9),
    visibleRule, noFade, tenseRule,
  ] },
  'respond_desk.responder': { moment: 'respond', scenario: 'respond_desk', beat: 'fix', role: 'responder', rules: [
    share('facesScreen', 'face within 60 deg of the lead\'s screen', (x) => x.targetAngle <= 60, 0.9),
    visibleRule, noFade, tenseRule,
  ] },
  'respond_desk.lead': { moment: 'respond', scenario: 'respond_desk', beat: 'fix', role: 'lead', rules: [
    share('typing', 'the lead types at their own desk', (x) => x.anim === 'typing', 1),
    tenseRule,
    share('visible', 'body >= 50% unblocked (seated behind a desk)', (x) => x.visible >= 0.5, 0.9),
  ] },
  // How it ends shows on the faces of those standing: turned to the camera for the failed fix, the shaking
  // of heads when nobody can fix it, the cheer, and the relief after anything smaller.
  ...Object.fromEntries([
    // A hand over the face wears 'burnout' under it.
    ['respond_fixed', 'groan', 'frustrated', 'burnout'], ['respond_fixed', 'cheer', 'delighted', 'relieved'],
    ['respond_stuck', 'stuck', 'sad'], ['respond_through', 'relief', 'relieved'], ['respond_caught', 'relief', 'proud'],
  ].map(([scenario, beat, ...faces]) => [`${scenario}.${beat}`, { moment: 'respond', scenario, beat, role: 'responder', rules: [
    share('facingCamera', 'face within 70 deg of the camera', (x) => x.faceCam <= 70, 0.8),
    share('expression', faces.join(' or '), (x) => faces.includes(x.face), 0.8),
    // The first part of it is the turn, out from behind what they were bent over.
    share('visible', 'body >= 70% unblocked', (x) => x.visible >= 0.7, 0.85),
    noFade,
  ] }])),
  // The worst outages have somebody pacing beside the others, worried and in view.
  'respond_stuck.pacer': { moment: 'respond', scenario: 'respond_stuck', beat: 'fix', role: 'pacer', rules: [
    share('worried', 'a worried face', (x) => x.face === 'worried', 0.9),
    visibleRule,
    // Neither end is behind a column; the way between them may pass one.
    share('noFade', 'no faded column over them', (x) => x.fadeOver === 0, 0.85),
  ] },
  // The office stares at the droning screen, deadpan, and is shocked when it shatters.
  'hammer.stare': { moment: 'hammer', beat: 'stare', role: 'watcher', rules: [
    share('deadpan', 'flat face', (x) => x.face === 'flat', 0.9),
    share('atScreen', 'face within 75 deg of the screen', (x) => x.targetAngle <= 75, 0.6),
  ] },
  'hammer.shock': { moment: 'hammer', beat: 'shock', role: 'watcher', rules: [
    share('shocked', 'shocked face', (x) => x.face === 'shocked', 0.8),
  ] },
  // Just let go: arms after it, square to the screen, in view.
  'hammer.throw': { moment: 'hammer', beat: 'throw', role: 'thrower', rules: [
    share('atScreen', 'face within 45 deg of the screen (it is high on the wall)', (x) => x.targetAngle <= 45, 0.8),
    visibleRule,
  ] },
  // The spin turns the body between the camera and the hammer for part of each turn.
  'hammer.spin': { moment: 'hammer', beat: 'spin', role: 'thrower', rules: [
    ...[['heldHeadDepth', 1e-6], ['heldTorsoDepth', 1e-6], ['heldPalmGap', 0.02], ['heldSupportGap', 0.02]].map(([metric, limit]) =>
      share(metric, `${metric} <= ${limit} m`, (x) => Number.isFinite(x[metric]) && x[metric] <= limit, 1)),
    share('headVisible', 'at least half the head visible', (x) => x.heldHeadVisible >= 0.5, 0.6),
    share('shaftSilhouette', 'shaft projects at least 60% of its length', (x) => x.heldShaftProjection >= 0.6, 0.6),
  ] },
  'hammer.fetch': { moment: 'hammer', beat: 'fetch', role: 'thrower', rules: [visibleRule] },
  'hammer_keep.throw': { moment: 'hammer', scenario: 'hammer_keep', beat: 'throw', role: 'thrower', rules: [visibleRule] },
  // Carried across the room it rests one-handed on the shoulder, out of the desks' way: clear of the
  // head and the body. Behind the back, its head is out of sight while they walk toward the camera,
  // so it only has to show for most of the walk; hold and swing keep the strict visibility rules.
  'hammer.carry': { moment: 'hammer', beat: 'carry', role: 'thrower', rules: [
    ...[['heldHeadDepth', 1e-6], ['heldTorsoDepth', 1e-6]].map(([metric, limit]) =>
      share(metric, `${metric} <= ${limit} m`, (x) => Number.isFinite(x[metric]) && x[metric] <= limit, 1)),
    share('headVisible', 'at least half the head visible', (x) => x.heldHeadVisible >= 0.5, 0.55),
  ] },
  ...Object.fromEntries([['hammer', 'hold'], ['hammer', 'swing']].map(([scenario, beat]) => [`${scenario}.${beat}`, { moment: 'hammer', scenario, beat, role: 'thrower', rules: [
    ...[['heldHeadDepth', 1e-6], ['heldTorsoDepth', 1e-6], ['heldPalmGap', 0.02], ['heldSupportGap', 0.02], ['heldHeadDistance', 0.6], ['heldHeadJoint', 0.08], ['heldScreenDistance', 0.6]].map(([metric, limit]) =>
      share(metric, `${metric} <= ${limit} m`, (x) => Number.isFinite(x[metric]) && x[metric] <= limit, 1)),
    share('headReach', 'head at least 0.35 m along the shaft from the palm', (x) => x.heldHeadDistance >= 0.35, 1),
    share('shaftVisible', 'at least half the shaft visible', (x) => x.heldHandleVisible >= 0.5, { hold: 0.97, swing: 0.95 }[beat]),
    share('headVisible', 'at least half the head visible', (x) => x.heldHeadVisible >= 0.5, { hold: 0.97, swing: 0.95 }[beat]),
    share('shaftSilhouette', 'shaft projects at least 60% of its length', (x) => x.heldShaftProjection >= 0.6, 0.95),
    share('headSilhouette', 'head crosses shaft by at least 25% of shaft length', (x) => x.heldHeadCross >= 0.25, 0.95),
  ] }]))
};

// How each moment is set up in the mock floor, and how long to watch it.
const OUTAGE = "S.outage = { productId: S.products[0].id, kind: 'db_wipe', severity: 3, weeks: 0, unrecoverable: false, responderIds: ['s1', 's2', 's3'], etaWeeks: 2, cost: { cash: 0, brand: 0, customers: 0 }, cause: '' }; R.sync(S); R.handleEvents([{ type: 'incident', kind: 'db_wipe', productId: S.products[0].id, caught: false, severity: 3 }], S);";
// The worst kind, that nobody can fix.
const HOPELESS = OUTAGE.replaceAll('severity: 3', 'severity: 5').replace('unrecoverable: false', 'unrecoverable: true');
const smaller = (caught) => `R.handleEvents([{ type: 'incident', kind: 'db_wipe', productId: S.products[0]?.id, caught: ${caught}, severity: 2 }], S);`;
// The first user test with a problem in it, in the garage, answered 9 s in (the card opens at 8).
const userTest = (problem, choice) => ({ moment: 'visitor', query: 'mock=garage', seconds: 9 + 12,
  patch: { projects: [{ id: 'usertest', kind: 'new', name: 'Clippy Returns', progress: 5, pointsNeeded: 10, userTest: { problem, fixed: null } }],
    pendingDecision: { eventId: 'first_user_test', subjectId: 's1', stage: { prop: 'visitor_chair', anchor: 'subjectDesk', x: 2, y: 2 } } },
  steps: [{ at: 270, js: `S.projects[0].userTest.fixed = ${choice === 0}; S.pendingDecision = null; R.handleEvents([{ type: 'decisionResolved', eventId: 'first_user_test', choice: ${choice}, subjectId: 's1' }], S);` }] });
const SCENARIOS = {
  // Off to a course: they stop on open floor and wave before they go.
  training_leave: { moment: 'training', query: 'mock=floor', patch: {}, seconds: 8, steps: [{ at: 0,
    js: "(await import('/src/render/checks.js')).sendTraining(R, S, S.staff.find((p) => !p.founder && R.isSeated(p.id)).id)" }] },
  // Back from it: small, beside them, and in full, with the camera in close.
  training: { query: 'mock=floor', patch: {}, seconds: 24, setup: "(await import('/src/render/checks.js')).setupTraining(R, S)" },
  // The end of a workshop: up from the desk and a cheer.
  training_workshop: { moment: 'training', query: 'mock=floor', patch: {}, seconds: 14, setup: "(await import('/src/render/checks.js')).setupWorkshop(R, S)" },
  training_full: { moment: 'training', query: 'mock=floor', patch: {}, seconds: 30, setup: "(await import('/src/render/checks.js')).setupTraining(R, S, { full: true })" },
  // Four people off to a big training, and back from it: with the camera in close, and from above.
  big_training_leave: { moment: 'training', query: 'mock=floor', patch: {}, seconds: 14, steps: [{ at: 0,
    js: "(await import('/src/render/checks.js')).sendGroup(R, S, S.staff.filter((p) => !p.founder && R.isSeated(p.id)).slice(0, 4).map((p) => p.id), 'reliability_camp')" }] },
  big_training: { moment: 'training', query: 'mock=floor', patch: {}, seconds: 24, setup: "(await import('/src/render/checks.js')).setupGroup(R, S)" },
  big_training_above: { moment: 'training', query: 'mock=floor', patch: {}, seconds: 18, setup: "(await import('/src/render/checks.js')).setupGroup(R, S, { full: false })" },
  // A new product goes out, with the camera in close: the company's first, and a later one's short scene.
  launch: { query: 'mock=floor', patch: {}, seconds: 7, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupLaunch(R, S, { first: true })" },
  launch_again: { moment: 'launch', query: 'mock=floor', patch: {}, seconds: 4, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupLaunch(R, S)" },
  // The giant check for the first $1M month (million.js): they walk to their place first.
  million: { query: 'mock=floor', patch: {}, seconds: 22, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupMillion(R, S)" },
  million_hq: { moment: 'million', query: 'mock=hq', patch: {}, seconds: 22, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupMillion(R, S)" },
  // One of the earlier steps of what the company is for (ambition-step.js): the nearest few cheer beside the piece, with no scene.
  ...Object.fromEntries([['ambition_step', 'floor'], ['ambition_step_hq', 'hq']].map(([id, mock]) => [id, { moment: 'ambition_step', query: `mock=${mock}`, patch: {}, seconds: 8, setup: "window.__advance(120); await (await import('/src/render/checks.js')).setupAmbitionStep(R, S, { passer: true })" }])),
  // The closing scenes of what the company is for (ambition-scene.js), filmed close and from above.
  ...Object.fromEntries([['ambition', 'growth'], ['ambition_heart', 'craft'], ['ambition_light', 'trust']].flatMap(([name, what]) => [['', 'floor', true], ['_hq', 'hq', true], ['_calm', 'hq', false]].map(([tag, mock, close]) => [`${name}${tag}`, { moment: 'ambition', query: `mock=${mock}`, patch: {}, seconds: 30, setup: `window.__advance(120); await (await import('/src/render/checks.js')).setupAmbition(R, S, { id: '${what}', close: ${close} })` }]))),
  ambition_tree: { moment: 'ambition', query: 'mock=hq', patch: {}, seconds: 30, setup: "window.__advance(120); await (await import('/src/render/checks.js')).setupAmbition(R, S, { id: 'people' })" },
  // Promotions, career paths and legends at their own desk (growth-scene.js).
  growth_path: { moment: 'growth_scene', query: 'mock=floor', patch: {}, seconds: 9, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupGrowthScene(R, S)" },
  growth_legend: { moment: 'growth_scene', query: 'mock=floor', patch: {}, seconds: 10, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupGrowthScene(R, S, { kind: 'legend', nth: 1 })" },
  growth_small: { moment: 'growth_scene', query: 'mock=floor', patch: {}, seconds: 5, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupGrowthScene(R, S, { small: true })" },
  // Someone leaves after nine years, filmed from their empty desk.
  // Somebody goes to the fridge for a drink, or finds their lunch gone. They walk over first.
  fridge: { query: 'mock=floor', patch: {}, seconds: 26, setup: "window.__advance(120); await (await import('/src/render/checks.js')).setupFridge(R, S)" },
  fridge_gone: { moment: 'fridge', query: 'mock=floor', patch: {}, seconds: 26, setup: "window.__advance(120); await (await import('/src/render/checks.js')).setupFridge(R, S, { gone: true })" },
  goodbye: { query: 'mock=hq', patch: {}, seconds: 5, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupGoodbye(R, S)" },
  ...Object.fromEntries(['garage', 'floor', 'hq'].map((mock) => [`first_alarm_${mock}`, { moment: 'first_alarm', query: `mock=${mock}`, patch: {}, seconds: 4.3, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupFirstAlarm(R, S)" }])),
  goodbye_burnout: { moment: 'goodbye', query: 'mock=floor', patch: {}, seconds: 5, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupGoodbye(R, S, { reason: 'burnout' })" },
  ending_won: { moment: 'ending', query: 'mock=floor', patch: {}, seconds: 4, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupEnding(R, S)" },
  ending_lost: { moment: 'ending', query: 'mock=floor', patch: {}, seconds: 4, setup: "window.__advance(120); (await import('/src/render/checks.js')).setupEnding(R, S, { won: false })" },
  ending_collapse: { moment: 'ending', query: 'mock=floor', patch: {}, seconds: 4, setup: "window.__advance(120); { const C = await import('/src/render/checks.js'); C.setupCollapse(R, S, () => { window.__advance(1); R.sync(S); }); C.endCollapse(R, S); }" },
  growth: { query: 'mock=floor', patch: {}, steps: [{ at: 0, js: "{ const p = S.staff.find((q) => q.id === 's6'); p.path = null; R.sync(S); p.path = 'tech_lead'; R.sync(S); }" }], seconds: 12 },
  // A notable deal for a seated seller with seated neighbours.
  deal: { query: 'mock=floor', patch: {}, seconds: 4,
    setup: "(await import('/src/render/checks.js')).setupDeal(R, S)" },
  dealFirst: { query: 'mock=floor', patch: {}, seconds: 4,
    setup: "(await import('/src/render/checks.js')).setupDeal(R, S, { first: true })" },
  // A notable boxed-software sale: the product's owner raises the retail box.
  dealBoxed: { query: 'mock=floor', patch: {}, seconds: 4,
    setup: "(await import('/src/render/checks.js')).setupDeal(R, S, { boxed: true })" },
  // The same sale of a product nobody owns: someone on a project for it raises the box.
  dealBoxedCrew: { query: 'mock=floor', patch: {}, seconds: 4,
    setup: "(await import('/src/render/checks.js')).setupDeal(R, S, { boxed: true, via: 'project' })" },
  fired: { query: 'mock=floor', patch: {}, seconds: 3,
    setup: "(await import('/src/render/checks.js')).setupFired(R, S)" },
  game: { query: 'mock=floor', patch: {}, seconds: 9,
    setup: "(await import('/src/render/checks.js')).setupGame(R, S, { walkAfter: 30 })" },
  game_stare: { moment: 'game', query: 'mock=floor', patch: {}, seconds: 6,
    setup: "(await import('/src/render/checks.js')).setupGame(R, S, { stall: true, walker: false })" },
  farewell: { query: 'mock=floor', patch: {}, seconds: 3.5,
    setup: "(await import('/src/render/checks.js')).setupFired(R, S, { reason: 'moved_on' })" },
  farewell_poached: { moment: 'farewell', query: 'mock=floor', patch: {}, seconds: 3.5,
    setup: "(await import('/src/render/checks.js')).setupFired(R, S, { reason: 'poached' })" },
  farewell_exposed: { moment: 'farewell', query: 'mock=floor', patch: {}, seconds: 3.5,
    setup: "(await import('/src/render/checks.js')).setupFired(R, S, { reason: 'exposed' })" },
  farewell_burnout: { moment: 'farewell', query: 'mock=floor', patch: {}, seconds: 3.5,
    setup: "(await import('/src/render/checks.js')).setupFired(R, S, { reason: 'burnout' })" },
  ai_interview: { query: 'mock=floor', patch: {}, seconds: 9,
    setup: "(await import('/src/render/checks.js')).setupAiInterview(R, S)" },
  click: { query: 'mock=floor', patch: {}, seconds: 2,
    setup: "(await import('/src/render/checks.js')).setupClick(R, S)" },
  click_voice: { moment: 'click', query: 'mock=floor', patch: {}, seconds: 2,
    setup: "(await import('/src/render/checks.js')).setupClick(R, S, { voice: true })" },
  company_party: { query: 'mock=floor', patch: {}, steps: [{ at: 0, js: "R.handleEvents([{ type: 'celebrate', staffId: null, cause: 'Product 5 launched' }], S);" }], seconds: 9 },
  pet: { query: 'mock=floor', patch: {}, seconds: 6,
    setup: "(await import('/src/render/checks.js')).setupPetPasser(R, S, 'dog', 2.104, 1.0)" },
  robot: { query: 'mock=floor', patch: {}, seconds: 14,
    setup: "(await import('/src/render/checks.js')).setupRobotFix(R, S)" },
  waffle_guests: { moment: 'waffle', query: 'mock=floor', patch: {}, seconds: 26,
    setup: "await (await import('/src/render/models.js')).loadModels(['mascots']); R.incentives.reset(); R.incentives.bringGuests(true); R.handleEvents([{ type: 'incentive', staffId: S.staff[0].id, reward: 'waffle_party' }], S); R.incentives.bringGuests(null);" },
  // The robot itself is the actor here (robot: true samples it).
  robot_party: { moment: 'robot', robot: true, query: 'mock=floor', patch: {}, seconds: 14,
    setup: "(await import('/src/render/checks.js')).setupRobotParty(R, S, 'waffle_party')" },
  robot_dj: { moment: 'robot', robot: true, query: 'mock=floor', patch: {}, seconds: 14,
    setup: "(await import('/src/render/checks.js')).setupRobotParty(R, S, 'music_night')" },
  music: { query: 'mock=floor', patch: {}, seconds: 14,
    setup: "(await import('/src/render/checks.js')).setupMusic(R, S)" },
  music_standup: { moment: 'music', query: 'mock=floor', patch: {}, seconds: 14,
    setup: "(await import('/src/render/checks.js')).setupMusic(R, S, { standup: true })" },
  petcat: { moment: 'pet', query: 'mock=floor', patch: {}, seconds: 6,
    setup: "(await import('/src/render/checks.js')).setupPetPasser(R, S, 'cat', 2.104, 1.0)" },
  y2k_clock: { moment: 'y2k', query: 'mock=floor', era: 'dotcom', patch: {}, seconds: 24,
    setup: "(await import('/src/render/checks.js')).setupY2kClock(R, S)" },
  y2k: { query: 'mock=garage', patch: {}, seconds: 20,
    steps: [{ at: 0, js: "S.flags.y2k = { stage: 'rollover', rolloverWeek: S.week, printerId: 'y2k-printer' }; S.office.props = [{ id: 'y2k-printer', prop: 'printer', x: 4, y: 0, since: S.week }];" }] },
  letter: { query: 'mock=floor', patch: { pendingDecision: { eventId: 'resignation_letter', subjectId: 's6', stage: { prop: 'envelope', anchor: 'subjectDesk', x: 12, y: 2 } } }, seconds: 16 },
  summons: { query: 'mock=floor', patch: { pendingDecision: { eventId: 'hearing_summons', subjectId: 's6', stage: { prop: 'envelope_thick', anchor: 'subjectDesk', x: 12, y: 2 } } }, seconds: 16 },
  fumes: { query: 'mock=floor', patch: { pendingDecision: { eventId: 'agent_runaway_spend', subjectId: null, stage: { prop: 'rack_hot', anchor: 'wall', x: 7, y: 0 } } }, seconds: 16 },
  // The sim anchors the dead coffee machine's smoke to a kitchen tile that is often bare floor;
  // the smoke and the fanner belong at the espresso machine itself.
  fumes_coffee: { moment: 'fumes', query: 'mock=floor', patch: { pendingDecision: { eventId: 'coffee_machine_broke', subjectId: null, stage: { prop: 'smoke_puff', anchor: 'kitchen', x: 1, y: 0 } } }, seconds: 16 },
  // Staged by the kitchen, then taken out back 1 s in, the wreck staged where it will lie.
  printer: { query: 'mock=floor', patch: { pendingDecision: { eventId: 'printer_jam', subjectId: 's1', stage: { prop: 'printer_jammed', anchor: 'kitchen', x: 1, y: 1 } } }, seconds: 32,
    steps: [{ at: 30, js: "S.pendingDecision = null; S.office.props = [...(S.office.props ?? []), { id: 'stage_wreck', prop: 'printer_wrecked', x: 1, y: 1, since: S.week, until: { weeks: 4 } }]; R.handleEvents([{ type: 'decisionResolved', eventId: 'printer_jam', choice: 0, subjectId: 's1' }], S);" }] },
  // The first user test in the garage, both founders there; "Explain everything" 8 s in.
  visitor: { query: 'mock=garage', patch: { pendingDecision: { eventId: 'first_user_test', subjectId: 's1', stage: { prop: 'visitor_chair', anchor: 'subjectDesk', x: 2, y: 2 } } }, seconds: 16,
    steps: [{ at: 240, js: "S.pendingDecision = null; R.handleEvents([{ type: 'decisionResolved', eventId: 'first_user_test', choice: 1, subjectId: 's1' }], S);" }] },
  usertest_watch: userTest('long_form', 0),
  usertest_explain: userTest('ok_cancel', 1),
  pizza: { query: 'mock=floor', patch: { pendingDecision: { eventId: 'hackathon', subjectId: 's1', stage: { prop: 'pizza_boxes', anchor: 'subjectDesk' } } }, seconds: 16 },
  screen: { query: 'mock=floor', patch: { pendingDecision: { eventId: 'bridge_loan', subjectId: null, stage: { prop: 'screens_red', anchor: 'screens' } } }, seconds: 12 },
  carrier: { query: 'mock=floor', patch: { pendingDecision: { eventId: 'cat_request', subjectId: 's3', stage: { prop: 'pet_carrier', anchor: 'door' } } }, seconds: 16 },
  hammer: { query: 'mock=floor', patch: { pendingDecision: { eventId: 'open_plan_office', subjectId: 's1', stage: { prop: 'sledgehammer', anchor: 'wall', x: 4, y: 0 } } }, seconds: 38,
    steps: [{ at: 720, js: "R.handleEvents([{type:'decisionResolved',eventId:'open_plan_office',choice:0}], S); S.pendingDecision=null;" }] },
  // "Keep the walls": the screen still goes, then the hammer goes back where it came from.
  hammer_keep: { moment: 'hammer', query: 'mock=floor', patch: { pendingDecision: { eventId: 'open_plan_office', subjectId: 's1', stage: { prop: 'sledgehammer', anchor: 'wall', x: 4, y: 0 } } }, seconds: 40,
    steps: [{ at: 720, js: "R.handleEvents([{type:'decisionResolved',eventId:'open_plan_office',choice:1}], S); S.pendingDecision=null;" }] },
  // An outage with three named responders, at the floor's rack and, with the rack taken out, at a desk.
  respond: { query: 'mock=floor', patch: {}, seconds: 12, steps: [{ at: 0, js: OUTAGE }] },
  respond_desk: { moment: 'respond', query: 'mock=floor', patch: {}, seconds: 12,
    steps: [{ at: 0, js: `S.office.placed = S.office.placed.filter((p) => p.itemId !== 'server_rack'); R.sync(S); ${OUTAGE}` }] },
  // The whole scene to each of its ends: fixed, hopeless, and the two kinds that took nothing down.
  respond_fixed: { moment: 'respond', query: 'mock=floor', patch: {}, seconds: 26,
    steps: [{ at: 0, js: OUTAGE }, { at: 600, js: 'S.outage = null;' }] },
  respond_stuck: { moment: 'respond', query: 'mock=floor', patch: {}, seconds: 26, steps: [{ at: 0, js: HOPELESS }] },
  respond_through: { moment: 'respond', query: 'mock=hq', patch: {}, seconds: 18, steps: [{ at: 0, js: smaller(false) }] },
  respond_caught: { moment: 'respond', query: 'mock=floor', patch: {}, seconds: 16, steps: [{ at: 0, js: smaller(true) }] },
  // The consultants at the HQ door, where the sim stages their chair. Who walks in to be
  // interviewed (the nearest idle staffer, seeded) decides how long the walk takes, so the interview
  // beat is scored for a fixed window starting once they arrive, not over the whole run.
  consultants: { query: 'mock=hq', patch: {}, arriveSeconds: 20, beatSeconds: 6,
    arrive: { role: 'interviewee', beat: 'interview' },
    steps: [{ at: 0, js: "const d = R.office.current.L.door; S.pendingDecision = { eventId: 'efficiency_consultants', subjectId: null, stage: { prop: 'visitor_chair', anchor: 'door', x: d.x, y: d.y } };" }] },
};
// The celebrations again in each founded era's office (its desks, clothes and street): the same rules,
// each scenario played with that era's art on.
for (const era of ['preinternet', 'dotcom', 'web2', 'agents']) {
  for (const base of ['growth', 'company_party']) SCENARIOS[`${base}_${era}`] = { ...SCENARIOS[base], era };
  for (const key of ['growth.honoree', 'growth.coworker', 'company_party.seated', 'company_party.standing']) {
    const [base, role] = key.split('.');
    SPECS[`${base}_${era}.${role}`] = { ...SPECS[key], scenario: `${base}_${era}` };
  }
}

// --scenarios prints every scenario with the decision event and prop it stages, as JSON (gates.sh).
if (args.includes('--scenarios')) {
  const staged = (s, key) => new RegExp(`${key}(?:":"|: ?')([a-z_0-9]+)`).exec(JSON.stringify(s))?.[1];
  console.log(JSON.stringify(Object.entries(SCENARIOS).map(([name, s]) => ({ name, event: staged(s, 'eventId') ?? null, prop: staged(s, 'prop') ?? null }))));
  process.exit(0);
}

const views = [{ name: 'default', turns: 0 }, { name: 'turned', turns: 1 }];
// The issues known rules point at, and which of them are fixed: closed by a merged PR (or a commit)
// that changed game code (src/ or public/: a staging fix may be in render, sim or data). A fixed issue
// no longer excuses its rules. An issue closed any other way (by hand, or by a PR that only mentions
// it) still excuses them, with a note to reopen it, so closing an issue early never turns every PR red.
const gh = (...a) => execFileSync('gh', a, { timeout: 15000, encoding: 'utf8' }).trim();
const GAME = /^(src|public)\//;
const closedIssues = new Set();
for (const n of new Set(Object.values(SPECS).flatMap((sp) => sp.rules.map((r) => r.known)).filter(Boolean))) {
  try {
    // gh fills {owner} and {repo} from this checkout's repository.
    const q = 'query($owner:String!,$repo:String!,$n:Int!){repository(owner:$owner,name:$repo){issue(number:$n){state timelineItems(itemTypes:[CLOSED_EVENT],last:1){nodes{... on ClosedEvent{closer{__typename ... on PullRequest{number merged} ... on Commit{oid}}}}}}}}';
    const issue = JSON.parse(gh('api', 'graphql', '-f', `query=${q}`, '-F', 'owner={owner}', '-F', 'repo={repo}', '-F', `n=${n}`)).data.repository.issue;
    if (issue.state !== 'CLOSED') continue;
    const closer = issue.timelineItems.nodes[0]?.closer ?? null;
    let files = [], by = 'hand';
    if (closer?.__typename === 'PullRequest' && closer.merged) {
      by = `#${closer.number}`;
      // Paged, so a fix with hundreds of files is read whole.
      files = gh('api', '--paginate', `repos/{owner}/{repo}/pulls/${closer.number}/files`, '--jq', '.[].filename').split('\n');
    } else if (closer?.__typename === 'Commit') {
      by = closer.oid.slice(0, 7);
      files = gh('api', '--paginate', `repos/{owner}/{repo}/commits/${closer.oid}`, '--jq', '.files[].filename').split('\n');
    } else if (closer?.__typename === 'PullRequest') by = `#${closer.number} (not merged)`;
    if (files.some((f) => GAME.test(f))) closedIssues.add(n);
    else console.log(`stage: issue #${n} was closed by ${by}, which changed no game code; its known rules still excuse. Reopen #${n} until its fix merges.`);
  } catch {
    console.log(`stage: could not read issue #${n} (gh unavailable?); its known rules count as open`);
  }
}
// An --only name picks a spec, the specs under it, or the specs of the scenario of that name.
const picks = (o, k, s) => k === o || k.startsWith(`${o}.`) || (s.scenario ?? s.moment) === o;
// A name that matches no spec would run nothing and read as a pass.
for (const o of ONLY ?? []) {
  if (!Object.entries(SPECS).some(([k, s]) => picks(o, k, s))) { console.error(`stage: --only "${o}" matches no spec (specs: ${Object.keys(SPECS).join(', ')})`); process.exit(2); }
}
const rep = createReport('stage');
// A full pass is recorded with the files it loaded (cache.mjs); the run is skipped while none changed.
// Which marker issues are closed changes what fails, so it is part of the inputs a cached pass covers.
const hash = ONLY || args.includes('--rows') ? null : graphBase('stage', `closed:${[...closedIssues].sort((x, y) => x - y).join(',')}\n${BROWSER ? 'browser' : 'engine'}`);
const before = graphPassedAt('stage', hash);
if (before) { console.log(`stage: inputs unchanged since ${before}, skipped`); process.exit(0); }
// Each engine process reports the files it loads (scripts/studio/load-log.mjs) with its result.
const TRACK_LOADS = !!hash && !BROWSER;
const loadedByHosts = new Set();
const LOAD_LOG_HOOK = new URL('../../scripts/studio/load-log.mjs', import.meta.url).href;
// Browsers default to 6; engine processes to half the cores this run may use, eight at most.
const JOBS = Math.max(1, Number(args.find((a) => a.startsWith('--jobs='))?.slice(7)) || (BROWSER ? 6 : Math.min(8, availableParallelism() >> 1)));
const H = BROWSER ? await startHarness({ browsers: JOBS }) : null;
const wanted = Object.entries(SPECS).filter(([k]) => !ONLY || ONLY.some((o) => picks(o, k, SPECS[k])));
const byMoment = new Map();
// Grouped by scenario: a spec runs in its moment's scenario unless it names its own.
for (const [k, s] of wanted) { const key = s.scenario ?? s.moment; byMoment.set(key, [...(byMoment.get(key) ?? []), [k, s]]); }

// Each moment in each view is its own page, run a few at a time on separate browsers.
const tasks = [];
for (const [scenario, specs] of byMoment) for (const view of views) tasks.push({ moment: specs[0][1].moment, scenario, specs, view });
const results = new Map();
const stageArgs = ({ moment, scenario, view }) => {
  const sc = SCENARIOS[scenario];
  return { moment, patch: sc.patch, steps: sc.steps, setup: sc.setup, seconds: sc.seconds, turns: view.turns, arrive: sc.arrive ?? null, arriveSeconds: sc.arriveSeconds ?? sc.seconds, beatSeconds: sc.beatSeconds ?? 0, robotActor: !!sc.robot };
};
// One engine process per scenario and view; a crash or a thrown error is a page error of that task.
const hosts = new Set();
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { for (const p of hosts) p.kill('SIGTERM'); process.exit(143); });
const runHost = (task) => new Promise((resolve) => {
  const p = fork(fileURLToPath(new URL('../../scripts/studio/stage-host.mjs', import.meta.url)), [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], ...(TRACK_LOADS ? { execArgv: [...process.execArgv, '--import', LOAD_LOG_HOOK], env: { ...process.env, HITL_LOAD_TRACK: '1' } } : {}) });
  hosts.add(p);
  let got = null, err = '';
  p.stderr.on('data', (d) => { err += d; });
  p.on('message', (m) => { got = m; for (const f of m.loaded ?? []) loadedByHosts.add(f); });
  p.on('close', (code, signal) => {
    hosts.delete(p);
    const error = got?.error ?? `stage host exited ${code ?? signal}: ${err.trim().split('\n').slice(-3).join(' | ')}`;
    const result = got?.ok ? { res: got.res, errors: got.errors } : { res: { actors: [], samples: [], spots: {} }, errors: [error] };
    resolve({ replied: !!got, signal, error, stderr: err, result });
  });
  p.send({ query: SCENARIOS[task.scenario].query, era: SCENARIOS[task.scenario].era ?? null, args: stageArgs(task) });
});
const onEngine = (task) => retryCrash(() => runHost(task), `stage: ${task.scenario}`);
let next = 0;
await Promise.all(Array.from({ length: Math.min(JOBS, tasks.length) }, async (_, slot) => {
  while (next < tasks.length) {
    const task = tasks[next++];
    if (!BROWSER) { results.set(task, await onEngine(task)); continue; }
    const sc = SCENARIOS[task.scenario];
    const { page, errors } = await H.openScene(`quality=medium&${sc.query}${sc.era ? `&eras&eraArt=${sc.era}` : ''}`, { width: 960, height: 600, slot });
    const res = await page.evaluate(async (o) => (await import('/blender/checks/stage-page.js')).playStage(o), stageArgs(task));
    await page.close();
    results.set(task, { res, errors });
  }
}));

// Rows in a fixed order: by moment, then view.
for (const task of tasks) {
  const { specs, view } = task;
  const moment = task.moment;
  {
    const { res, errors } = results.get(task);
    if (res.skip) { for (const [k] of specs) if (view.turns === 0) rep.skip(k, res.skip); continue; }
    const sc = SCENARIOS[task.scenario];
    const firstRow = rep.rows.length;
    if (errors.length) rep.row({ check: task.scenario, view: view.name, beat: '-', metric: 'pageErrors', value: errors.length, want: '0', pass: false, detail: pageErrorDetail(errors) });
    if (res.arriveTimedOut) {
      rep.row({ check: task.scenario, view: view.name, beat: '-', metric: 'arrived', value: 0, want: `${sc.arrive.role} reaches the beat within ${sc.arriveSeconds}s`, pass: false });
      continue;
    }
    // Every role the moment stages needs a spec: an actor nobody wrote a rule for can stare at a
    // wall and still pass. Walking and waiting are between beats and need none.
    if (view.turns === 0) {
      const roles = new Set(res.samples.filter((x) => x.beat && !['walk', 'wait'].includes(x.beat)).map((x) => x.role ?? null));
      for (const role of roles) {
        const covered = Object.values(SPECS).some((sp) => sp.moment === moment && (!sp.role || sp.role === role));
        if (!covered) rep.row({ check: `${moment}.lint`, view: view.name, beat: '-', metric: 'roleWithoutSpec', value: role ?? '(no role)', want: 'a spec rule for every staged role', pass: false });
      }
    }
    for (const [k, spec] of specs) {
      const xs = res.samples.filter((x) => x.beat === spec.beat && (!spec.role || x.role === spec.role));
      if (!xs.length) { rep.row({ check: k, view: view.name, beat: spec.beat, metric: 'beatSeen', value: 0, want: 'the beat happens', pass: false }); continue; }
      for (const rule of spec.rules) {
        const value = rule.test(xs, res.samples);
        const k2 = (!rule.knownView || rule.knownView === view.name) ? rule.known ?? null : null;
        rep.row({ check: k, view: view.name, beat: `${spec.beat} (${(xs.length / FPS).toFixed(1)}s)`, metric: rule.metric, value, want: rule.want, pass: rule.pass(value), known: k2 && !closedIssues.has(k2) ? k2 : null, closed: k2 && closedIssues.has(k2) ? k2 : null });
      }
    }
    if (rep.rows.slice(firstRow).some((row) => !row.pass)) {
      for (const line of spotReasons(res.spots)) console.log(`spots (${moment}/${view.name}): ${line}`);
    }
  }
}
// What the run loaded: the engine processes' lists, or every file the pages requested.
let loaded = [];
if (hash) {
  loaded = BROWSER ? requestedFiles(H.requested()) : [...loadedByHosts];
}
await H?.close();
const code = rep.finish({ out: OUT });
// The rows for parity.mjs: the beat's length goes with the value, so a beat that runs longer differs.
if (args.includes('--rows')) {
  for (const r of rep.rows) {
    const [, beat, secs] = /^(.*?)(?: \(([\d.]+)s\))?$/.exec(String(r.beat));
    console.log(`STAGEROW ${r.pass ? 'ok' : 'FAIL'} ${r.check} ${r.view} ${beat} ${r.metric} ${JSON.stringify({ value: typeof r.value === 'number' && !Number.isFinite(r.value) ? String(r.value) : r.value, seconds: secs ? Number(secs) : null })}`);
  }
}
if (!code) recordGraphPass('stage', hash, loaded);
// Exit once stdout drains: a reader slower than the rows (parity.mjs under load) would lose the tail.
process.stdout.write('', () => process.exit(code));
