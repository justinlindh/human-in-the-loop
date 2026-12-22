// Pure helpers for the sweep's scoped and replayed runs (sweep.mjs); loaded in Node and in the page.

// How each sweep mode plays a seeded game: the windows (`every` weeks apart, `seconds` long, `step` between
// samples) a window's state depends on. dump.mjs --sweep-row replays a report's seed with its mode's values.
export const SEED_PLAY = {
  fast: { weeks: 1040, every: 104, seconds: 2, stagedSeconds: 16, maxStaged: 3, step: 1 },
  full: { weeks: 1040, every: 13, seconds: 8, stagedSeconds: 24, maxStaged: 40, step: 0.5 },
};

// How each sweep mode plays its mocks: which get the staged-prop, footprint and moments passes, and for how
// long the office window runs. dump.mjs --sweep-row replays a report's mock with its mode's values.
export const MOCK_PLAY = {
  fast: { propMocks: ['floor', 'hq'], propDesks: 3, gridMocks: ['floor'], momentMocks: ['floor'], moments: { open: 10, after: 5, choices: 1 }, mockSeconds: 6 },
  full: { propMocks: ['garage', 'floor', 'hq'], propDesks: 8, gridMocks: ['floor'], momentMocks: ['floor', 'hq'], moments: { open: 20, after: 10, choices: 2 }, mockSeconds: 30 },
};

// What sampleMock gets for the mock `name` in a mode (null for a mode this does not know).
export function mockPlay(mode, name) {
  const p = MOCK_PLAY[mode];
  if (!p) return null;
  return { seconds: p.mockSeconds, every: SEED_PLAY[mode].step, propDesks: p.propMocks.includes(name) ? p.propDesks : 0, moments: p.momentMocks.includes(name) ? p.moments : null, grid: p.gridMocks.includes(name) };
}

// Whether a violation involves the item: its id as a whole token in either thing or the detail
// (`noc` matches `noc/pal_plastic_charcoal` and `noc#3[frame]`, not `snocone` or `noc_l2`; `desk`
// does not match `standing_desk`).
export function mentions(item, ...texts) {
  const re = new RegExp(`(^|[^a-z0-9_])${String(item).replace(/[^a-z0-9_]/gi, '')}(?![a-z0-9_])`, 'i');
  return texts.some((t) => t != null && re.test(String(t)));
}

// What a person is doing, as the person check's keys name it.
export const doing = (p) => (p.walking ? 'walking' : p.moment ? `moment ${p.moment}` : p.anim ?? 'still');

// The same between two people, where the walk into a moment or a standup is told apart from an
// ordinary one.
export const meeting = (p) => {
  if (p.standup) return p.walking ? 'walking, standup' : 'standup';
  if (p.walking && p.moment) return `walking, moment ${p.moment}`;
  return doing(p);
};

// The two sides of a person-against-person row, one per situation, so an accepted overlap between
// one pair of situations does not cover another.
export const personSides = (a, b) => [`person(${meeting(a)})`, `person(${meeting(b)})`];

// A violation of an accepted key that got clearly worse than its accepted depth counts as new.
export const isWorse = (value, worst) => worst !== undefined && value > worst * 1.25 + 0.005;

// Indexed moments come from seeded games too, so they count as seed findings.
export const seedOnly = (v) => v.states.every((s) => s.startsWith('seed:') || s.startsWith('event:'));

// A run's violations against the accepted ones (`ref`, {key, worst}): `fresh` are the new or clearly worse
// ones that fail it. Unless `strict`, one seen only in seeded games is `advisory` instead.
export function judge(violations, ref, strict) {
  const worst = new Map(ref.map((b) => [b.key, b.worst]));
  const fresh = [], advisory = [];
  for (const v of violations) {
    if (!worst.has(v.key) || isWorse(v.value, worst.get(v.key))) (strict || !seedOnly(v) ? fresh : advisory).push(v);
  }
  return { fresh, advisory };
}

// report.json's rows: the run's violations without their crops, each with its status (`new`, `advisory`
// or `baseline`). Every check measures render output, so art owns what it finds.
export function reportRows(violations, { fresh, advisory }) {
  return violations.map((v) => {
    const { crop, ...row } = v;
    return { ...row, status: fresh.includes(v) ? 'new' : advisory.includes(v) ? 'advisory' : 'baseline', owner: 'art' };
  });
}

// The page parameters that dress a browser scene in a run's `--packs` from its first frame. `eras` loads the era
// models with the rest, so a scene stepped without waiting for them is built.
export const packsQuery = (packs) => (packs ? `&packs=${packs.join(',')}&eras` : '');

// The `--mocks` names that name no scene: not `<scenario>` or `<scenario>@<era>` out of these lists.
export function unknownMocks(names, scenarios, eras) {
  return names.filter((name) => {
    const [mock, era, ...rest] = name.split('@');
    return rest.length > 0 || !scenarios.includes(mock) || (era !== undefined && !eras.includes(era));
  });
}

// What a previous report's violations need to be checked again: the weeks of each seeded game, the
// mocks, and the indexed moments (their queries are recorded on the report's windows).
// `only` narrows it to the named states.
export function planReplay(report, only = null) {
  const seeds = {}, mocks = new Set(), events = new Set(), skipped = new Set();
  const queryOf = new Map((report.windows ?? []).filter((w) => w.query).map((w) => [w.state, w.query]));
  for (const v of report.violations ?? []) {
    for (const state of v.states ?? [v.state]) {
      if (only && !only.includes(state)) continue;
      let m;
      if ((m = /^seed:(\d+):w(\d+)$/.exec(state))) (seeds[m[1]] ??= new Set()).add(Number(m[2]));
      else if (/^mock:/.test(state)) mocks.add(state.slice(5));
      else if (state.startsWith('event:') && queryOf.has(state)) events.add(queryOf.get(state));
      else if (state.startsWith('moment:')) mocks.add('floor');
      else skipped.add(state);
    }
  }
  return { seeds: Object.fromEntries(Object.entries(seeds).map(([s, w]) => [s, [...w].sort((a, b) => a - b)])), mocks: [...mocks], events: [...events], skipped: [...skipped] };
}
