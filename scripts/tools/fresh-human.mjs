// The human-time player (scripts/tools/fresh-player.mjs, kinds with `human`): how long a person
// takes, what on screen is new to them, what went by unread, and the pacing report of a game
// played that way. The game's page clock stands still except while it is run for one of these times.

// Every figure a person's time is made of.
export const HUMAN = {
  wordsPerMinute: 200,
  // Words read once before are glanced at, not read again.
  rereadShare: 0.25,
  // Past this, a person is skimming.
  maxReadS: 60,
  decideS: 1.5,
  // Getting the pointer or finger to a button.
  reachS: 0.8,
  // What the screen does after a press, before it is looked at.
  settleS: 0.7,
  // The clock is run in steps this long, and the screen read after each.
  stepS: 0.5,
  maxWaitS: 120,
  // Noticing that something short-lived is there, before reading it.
  noticeS: 0.5,
};

export const WHY = {
  told: 'the game told me to',
  wrong: 'something looked wrong',
  wanted: 'I wanted to',
  looking: 'nothing to do, looking around',
};

export const wordCount = (text) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const plain = (line) => line.replace(/\d[\d.,]*/g, '#').replace(/\s+/g, ' ').trim();

// What a person has to read. `screen(lines)` is each new picture's text; the answer is the words in
// it that were not in the picture before, with words read at some earlier time counted as a glance.
export function reader() {
  let before = new Map();
  const ever = new Set();
  return {
    screen(lines) {
      // A line is the same line while only its numbers change; its words are counted as written.
      const now = new Map(lines.map((l) => [plain(l), wordCount(l)]).filter(([l]) => l));
      let words = 0;
      for (const [l, n] of now) if (!before.has(l)) words += n * (ever.has(l) ? HUMAN.rereadShare : 1);
      for (const l of now.keys()) ever.add(l);
      before = now;
      return Math.round(words);
    },
  };
}

export const readSeconds = (words) => Math.min(HUMAN.maxReadS, (words * 60) / HUMAN.wordsPerMinute);
export const actSeconds = (words) => readSeconds(words) + HUMAN.decideS + HUMAN.reachS;

// Toasts and speech bubbles from appearing to going. `seen(items, t, pictured)` takes what is on
// screen at play time `t`; `pictured` says the player is being shown this very screen. It returns
// those that have gone, each `missed` when the player was never shown it or it did not stay long
// enough to be read.
export function transients() {
  const live = new Map();
  return {
    seen(items, t, pictured = false) {
      const here = new Set();
      for (const { kind, text } of items) {
        const key = `${kind}|${text}`;
        here.add(key);
        const it = live.get(key) ?? { kind, text, from: t, to: t, pictured: false };
        it.to = t;
        it.pictured ||= pictured;
        live.set(key, it);
      }
      const gone = [];
      for (const [key, it] of live) {
        if (here.has(key)) continue;
        live.delete(key);
        const stayed = t - it.from;
        const readable = stayed >= HUMAN.noticeS + readSeconds(wordCount(it.text));
        gone.push({ kind: it.kind, text: it.text, at: it.from, stayed: Math.round(stayed * 10) / 10, pictured: it.pictured, missed: !it.pictured || !readable });
      }
      return gone;
    },
  };
}

// human.jsonl's line for a toast or bubble that went: its own `kind` moves to `what`.
export const goneLine = ({ kind, ...g }, sitting) => ({ kind: 'gone', what: kind, sitting, ...g });
// Logs also hold these lines under the toast's or bubble's own kind.
const isGone = (e) => e.kind === 'gone' || (typeof e.missed === 'boolean' && (e.kind === 'toast' || e.kind === 'bubble'));

// Words still to be read after watching the screen for `seconds`.
export const stillUnread = (words, seconds) => Math.max(0, words - Math.round((seconds * HUMAN.wordsPerMinute) / 60));

// Read in the page, so it stands alone: the text a person could read now, the toasts and bubbles up,
// whether a menu or card is open, and what says customers are being lost.
export function scanPage() {
  const shown = (el) => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return false;
    // Scrolled out of its box.
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === 'visible') continue;
      const b = p.getBoundingClientRect();
      if (r.bottom <= b.top || r.top >= b.bottom || r.right <= b.left || r.left >= b.right) return false;
    }
    return true;
  };
  const lines = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const text = n.textContent.trim();
    const el = n.parentElement;
    if (text && el && !el.closest('script, style') && shown(el)) lines.push(text);
  }
  const items = [];
  for (const [kind, selector] of [['toast', '.toast, .dtoast'], ['bubble', '.hitl-lbl.hitl-say']]) {
    for (const el of document.querySelectorAll(selector)) {
      const text = el.textContent.replace(/\s+/g, ' ').trim();
      if (text && shown(el)) items.push({ kind, text });
    }
  }
  const menu = [...document.querySelectorAll('.hitl .modal, .hitl .panel')].some(shown);
  const losing = lines.filter((l) => /customers are leaving|losing [\d.,]+[kM]? (a week|customers|users)/i.test(l));
  return { lines, items, menu, losing };
}

const WHYS = Object.keys(WHY);
const mins = (s) => Math.round((s / 60) * 10) / 10;

// The figures of one stretch of play: a ten-minute slice or an era.
function figures(samples, acts, gone) {
  const total = samples.reduce((n, s) => n + s.dt, 0);
  const sum = (test) => samples.reduce((n, s) => n + (test(s) ? s.dt : 0), 0);
  let quiet = 0, longest = 0, losingShown = 0, was = false;
  for (const s of samples) {
    quiet = s.acted ? 0 : quiet + s.dt;
    longest = Math.max(longest, quiet);
    const is = s.losing > 0;
    if (is && !was) losingShown++;
    was = is;
  }
  // A press that was beaten to it was never made, though the time went into it.
  const made = acts.filter((a) => !a.beaten);
  return {
    minutes: mins(total),
    actions: made.length,
    why: Object.fromEntries(WHYS.map((w) => [w, made.filter((a) => a.why === w).length])),
    menus: mins(sum((s) => s.menu)),
    reading: mins(acts.reduce((n, a) => n + (a.read ?? 0), 0)),
    watching: mins(sum((s) => s.watching)),
    longestQuietS: Math.round(longest),
    missed: gone.filter((g) => g.missed).length,
    shortLived: gone.length,
    losingShown,
    losing: total ? Math.round((100 * sum((s) => s.losing > 0)) / total) : 0,
    speed: Object.fromEntries([0, 1, 2, 4].map((k) => [k, total ? Math.round((100 * sum((s) => s.speed === k)) / total) : 0])),
  };
}

// `log` is human.jsonl: `{kind:'step', t, dt, era, speed, going, menu, watching, acted, losing}` for
// each step of the clock, `{kind:'act', t, era, why, read, beaten}` and `{kind:'gone', at, missed}`.
export function pacing(log) {
  const steps = log.filter((e) => e.kind === 'step');
  const acts = log.filter((e) => e.kind === 'act');
  const eraAt = (t) => steps.findLast((s) => s.t <= t)?.era ?? null;
  const gone = log.filter(isGone).map((g) => ({ ...g, t: g.at, era: eraAt(g.at) }));
  const by = (key) => {
    const names = [...new Set(steps.map(key))];
    return names.map((name) => [name, figures(steps.filter((s) => key(s) === name), acts.filter((a) => key(a) === name), gone.filter((g) => key(g) === name))]);
  };
  const slice = (e) => Math.floor(Math.max(0, e.t - 0.001) / 600);
  return {
    all: figures(steps, acts, gone),
    running: mins(steps.reduce((n, s) => n + (s.going ? s.dt : 0), 0)),
    slices: by(slice).map(([i, f]) => [`${i * 10}-${i * 10 + 10} min`, f]),
    eras: by((e) => e.era ?? 'no company'),
  };
}

export function pacingReport(name, log) {
  const p = pacing(log);
  const head = '| stretch | min | actions | told/wrong/wanted/looking | menus min | reading min | watching min | longest quiet s | missed | losing shown (% of time) | speed 0/1/2/4 % |';
  const row = (label, f) => `| ${label} | ${f.minutes} | ${f.actions} | ${WHYS.map((w) => f.why[w]).join('/')} | ${f.menus} | ${f.reading} | ${f.watching} | ${f.longestQuietS} | ${f.missed} of ${f.shortLived} | ${f.losingShown} (${f.losing}%) | ${[0, 1, 2, 4].map((k) => f.speed[k]).join('/')} |`;
  const table = (rows) => [head, `|${' --- |'.repeat(11)}`, ...rows.map(([l, f]) => row(l, f))].join('\n');
  return [
    `# Pacing: ${name}`,
    `${p.all.minutes} minutes of play, the clock running for ${p.running} of them.`,
    `## Per ten minutes of play\n\n${table([...p.slices, ['all', p.all]])}`,
    `## Per era\n\n${table(p.eras)}`,
    `A person's time is taken as ${HUMAN.wordsPerMinute} words a minute for what is new on screen (words read before at ${HUMAN.rereadShare * 100}%, ${HUMAN.maxReadS} s at most), ${HUMAN.decideS} s to decide and ${HUMAN.reachS} s to reach the button. "Missed" counts toasts and speech bubbles the player was never shown, or that went before they could be read.`,
  ].join('\n\n') + '\n';
}
