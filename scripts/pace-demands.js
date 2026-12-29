#!/usr/bin/env node
// Tables from the raw logs of `pace.js --browser --demands`: what came to the player, each kind on its own
// line, by company size. Reads only; the logs stay as they are.
//   node scripts/pace-demands.js <log.jsonl>... [--top 40] [--timeline <log.jsonl>]
import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// A surface gone for less than this and back is the same occurrence (a menu covered it, or it was redrawn).
const REDRAW_SECONDS = 20;
const AFTER_WEEKS = 8;

export const HOW = {
  decision: 'stops', card: 'stops', tutorial: 'stops', panel: 'stops',
  need: 'list', 'office-prompt': 'list', mail: 'list', 'yak-prompt': 'list', 'advisor-prompt': 'list',
  toast: 'passes', confirmation: 'passes', yak: 'passes', unread: 'passes', 'new-mark': 'passes', mark: 'office', sign: 'office', bubble: 'office',
  moment: 'stops', 'product-sign': 'product list', 'unlock-note': 'list', 'launch-note': 'list',
};
// Rows that gather several people or things under one count are one row growing, whoever is on it.
const SHARED = ['strain', 'burnout', 'coasting', 'deskless', 'idle', 'proj', 'upkeep', 'upkeep short'];
// A mark over a head comes again every few seconds while the mood lasts: one person in one mood is counted once.
const POPS_SECONDS = 60;
// The fewest presses the interface needs to answer one, where it asks for an answer.
const PRESSES = { decision: '1 (2 on a company card)', card: '1', tutorial: '1', 'yak-prompt': '1', mail: '4 (inbox, letter, choice, close)' };
export const PEOPLE_BANDS = [[5, '1-5'], [10, '6-10'], [20, '11-20'], [40, '21-40'], [Infinity, '41+']];
export const PRODUCT_BANDS = [[0, '0'], [1, '1'], [3, '2-3'], [6, '4-6'], [Infinity, '7+']];
const band = (bands, n) => bands.find(([max]) => n <= max)[1];

// Words that differ between two of the same kind of line: the company's names and any figures.
export function template(text, names) {
  // A news line carries its own heading and button in its text.
  let out = String(text).replace(/^News|Show me$|Got it$/g, '');
  // A deal names a customer who is nobody on the company's list.
  if (/ closed .+ on .+: \+/.test(out)) return 'X closed a deal';
  if (/ launched!Launch day/.test(out)) return 'launch';
  for (const n of names) out = out.split(n).join('X');
  return out.replace(/\$?\d[\d,.]*[KMB%]?/g, 'N').replace(/\s+/g, ' ').trim().slice(0, 70);
}

export function readLog(file) {
  const rows = readFileSync(file, 'utf8').split('\n');
  // A run that was stopped can leave its last line half written; a bad line anywhere else is an error.
  const last = rows.pop(), out = rows.filter(Boolean).map((l) => JSON.parse(l));
  if (last) try { out.push(JSON.parse(last)); } catch { /* cut off */ }
  return out;
}

// One run's occurrences: what showed, when, for how long, what it was about and the company around it.
export function occurrences(lines) {
  const weeks = lines.filter((l) => l.type === 'week');
  const names = [...new Set(weeks.flatMap((w) => Object.values(w.names ?? {})))]
    .flatMap((n) => [n, String(n).split(' ')[0]]).filter((n) => n && n.length > 2).sort((a, b) => b.length - a.length);
  const out = [], last = new Map(), lineOf = new Map();
  // A line written from a game event carries no company figures: the latest week's stand for it.
  let company;
  for (const l of lines) {
    if (l.type === 'week') company = l.company;
    if (l.type !== 'seen') continue;
    // A chat or news line is redrawn as a new element, so its words are its identity.
    const key = l.kind === 'yak' || l.kind === 'toast' ? `${l.kind}:${l.text}`
      : l.kind === 'mark' ? `mark:${l.who}:${l.group}`
      : l.kind === 'need' && SHARED.includes(l.group) ? `need:${l.group}` : `${l.kind}:${l.id}`;
    const prev = last.get(key);
    // A redrawn or renamed row can be written as shown before the old one is hidden, so it is gone only
    // when none of its sequences is up.
    if (l.transition === 'hidden') {
      if (prev && prev.up.delete(l.sequence) && !prev.up.size) { prev.goneAt = l.at; prev.goneRun = l.run; }
      continue;
    }
    if (l.transition !== 'shown') continue;
    // The gap is in running play: time behind a card is not time the thing was gone.
    if (prev && (prev.goneAt === null || l.run - prev.goneRun < (l.kind === 'mark' ? POPS_SECONDS : REDRAW_SECONDS))) { prev.goneAt = null; prev.up.add(l.sequence); prev.pops++; lineOf.set(l.sequence, prev.line); continue; }
    // A panel the player opened is not something that came to them; a notice answering their own press is kept apart.
    if (l.kind === 'panel' && l.origin === 'player') continue;
    const kind = l.kind === 'toast' && l.origin === 'player' ? 'confirmation' : l.kind;
    const byWords = ['toast', 'panel', 'card', 'tutorial'].includes(l.kind);
    const words = byWords ? template(l.text, names) : (l.group ?? '').replace(/^hitl-(stat )?/, '');
    // The incident card's words name the product and the cause, and it is one thing however it reads.
    const group = l.kind === 'panel' && /is down/i.test(words) ? 'incident card' : words;
    const o = { kind, group, line: group ? `${kind}: ${group}` : kind, how: HOW[kind] ?? 'passes', who: l.who ?? null,
      t: l.at, week: l.week, goneAt: null, up: new Set([l.sequence]), pops: 0, company: l.company ?? company, text: l.text };
    out.push(o);
    last.set(key, o);
    lineOf.set(l.sequence, o.line);
  }
  // A whole game's log is longer than a call's argument list can be.
  const end = lines.reduce((a, l) => Math.max(a, l.at ?? l.t ?? 0), 0);
  return { out, weeks, end, settled: settled(lines), returns: returns(lines, lineOf) };
}

// The same demand for the same person or product: each time it took them up again, and how long it had been
// gone, in running minutes and game weeks. Followed person by person, so a shared row changing its count is
// not an answer, and somebody joining it is counted.
export function returns(lines, lineOf) {
  const lineRows = new Map(), gone = new Map(), here = new Set(), by = new Map();
  for (const l of lines) {
    if (l.type !== 'seen' || (l.transition !== 'shown' && l.transition !== 'hidden')) continue;
    const line = lineOf.get(l.sequence);
    if (!line) continue;
    const rows = lineRows.get(line) ?? new Map();
    lineRows.set(line, rows);
    if (l.transition === 'hidden') {
      const were = rows.get(l.sequence) ?? [];
      rows.delete(l.sequence);
      const still = new Set([...rows.values()].flat());
      for (const id of were) if (!still.has(id) && here.delete(`${line}\t${id}`)) gone.set(`${line}\t${id}`, { run: l.run, week: l.week });
      continue;
    }
    const who = ids(l.who);
    rows.set(l.sequence, who);
    for (const id of who) {
      const key = `${line}\t${id}`;
      if (here.has(key)) continue;
      here.add(key);
      const R = by.get(line) ?? { times: 0, again: 0, minutes: [], weeks: [], each: new Map() };
      by.set(line, R);
      const before = gone.get(key);
      const redrawn = before && l.run - before.run < (l.kind === 'mark' ? POPS_SECONDS : REDRAW_SECONDS);
      if (redrawn) continue;
      R.times++;
      R.each.set(id, (R.each.get(id) ?? 0) + 1);
      if (before) { R.again++; R.minutes.push((l.run - before.run) / 60); R.weeks.push(l.week - before.week); }
    }
  }
  return by;
}

// The people and products something is about; a bare number is a row's count, not anyone.
const ids = (who) => String(who ?? '').split(',').filter((id) => /[a-z]/i.test(id));

// Counted beside what happened by itself, to say how much of the time away the player gave.
const GIVEN = 'time off the player gave';

// What happened with nobody asked: questions the office answered or let go, and what people did by themselves.
export function settled(lines) {
  const counts = new Map(), add = (k) => counts.set(k, (counts.get(k) ?? 0) + 1);
  const asks = new Map(), moods = new Map();
  // A question the game put forward or let go by name, wherever in the log that was written. A call for one
  // that raises no such event left it unshown.
  const left = new Set(lines.flatMap((l) => (l.type === 'event' && ['askExpired', 'askPresented'].includes(l.event.type) ? [l.event.askId] : [])));
  for (const l of lines) {
    if (l.type === 'action' && l.action?.type === 'timeOff' && l.ok !== false) add(GIVEN);
    const e = l.type === 'event' ? l.event : null;
    if (e?.type === 'quietEvent') add(`office answered: ${e.eventId}`);
    if (e?.type === 'askExpired') add(`question ran out or was let go: ${e.kind}`);
    if (e?.type === 'resign') add(e.fired ? 'let go' : 'resigned');
    if (e?.type === 'toast' && / postponed because of /.test(e.text)) add('vacation postponed');
    if (e?.type === 'toast' && / signed off sick /.test(e.text)) add('signed off sick');
    if (l.type === 'asked' && l.key.startsWith('ask:')) asks.set(l.key, l.ask);
    // A waiting question that leaves the queue with no event naming it was dropped without a word.
    if (l.type === 'closed' && asks.has(l.key) && !left.has(asks.get(l.key).id)) {
      const ask = asks.get(l.key);
      add(`dropped with no event: ${ask.ref?.eventId ?? ask.kind}`);
    }
    if (l.type !== 'week') continue;
    for (const p of l.staff ?? []) {
      const before = moods.get(p.id);
      if (before !== 'away' && p.mood === 'away' && before !== undefined) add('went away (vacation, sick leave or sabbatical)');
      if (before === 'away' && p.mood !== 'away') add('came back');
      moods.set(p.id, p.mood);
    }
  }
  return counts;
}

const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const r1 = (n) => (n === null || n === undefined ? '-' : Math.round(n * 10) / 10);
const pct = (n, of) => (of ? `${Math.round(n / of * 100)}%` : '-');

export function analyse(runs) {
  const lines = new Map(), seconds = { people: {}, products: {} }, bandCounts = { people: {}, products: {} };
  let total = 0, weeksPlayed = 0;
  for (const run of runs) {
    const { out, weeks, end } = run;
    total += end;
    weeksPlayed += weeks.length;
    weeks.forEach((w, i) => {
      const dt = (weeks[i + 1]?.t ?? end) - w.t;
      for (const [dim, bands, n] of [['people', PEOPLE_BANDS, w.company.people], ['products', PRODUCT_BANDS, w.company.products]]) {
        const b = band(bands, n);
        seconds[dim][b] = (seconds[dim][b] ?? 0) + dt;
      }
    });
    const prevOfLine = new Map(), streak = {};
    for (const o of out) {
      const L = lines.get(o.line) ?? { line: o.line, kind: o.kind, how: o.how, n: 0, since: [], soon: 0, again: 0, named: 0, same: 0, run: 0, on: [], back: [], stayed: 0, people: {}, products: {}, delta: { cash: [], people: [], strain: [], meaning: [], customers: [] } };
      lines.set(o.line, L);
      L.n++;
      const prev = prevOfLine.get(o.line);
      if (prev) {
        L.since.push(o.t - prev.t);
        L.again++;
        if (o.t - prev.t <= 600) L.soon++;
        const before = ids(prev.who), now = ids(o.who);
        if (before.length && now.length) { L.named++; if (now.some((id) => before.includes(id))) L.same++; }
        if (prev.goneAt !== null) L.back.push(Math.max(0, o.t - prev.goneAt));
      }
      prevOfLine.set(o.line, o);
      // In a row: nothing else that reaches the player the same way came between.
      streak[o.how] = streak[o.how]?.line === o.line ? { line: o.line, n: streak[o.how].n + 1 } : { line: o.line, n: 1 };
      L.run = Math.max(L.run, streak[o.how].n);
      if (o.goneAt === null) L.stayed++; else L.on.push(o.goneAt - o.t);
      if (o.company) {
        for (const [dim, bands] of [['people', PEOPLE_BANDS], ['products', PRODUCT_BANDS]]) {
          const b = band(bands, o.company[dim]);
          L[dim][b] = (L[dim][b] ?? 0) + 1;
          bandCounts[dim][b] ??= {};
          bandCounts[dim][b][o.how] = (bandCounts[dim][b][o.how] ?? 0) + 1;
        }
        const later = weeks.find((w) => w.week >= o.week + AFTER_WEEKS);
        if (later) for (const k of Object.keys(L.delta)) L.delta[k].push(later.company[k] - o.company[k]);
      }
    }
  }
  return { lines: [...lines.values()].sort((a, b) => b.n - a.n), seconds, bandCounts, total, weeksPlayed };
}

export function report(runs, { top = 40 } = {}) {
  const A = analyse(runs);
  const hours = A.total / 3600, years = A.weeksPlayed / 52;
  const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
  const asks = (L) => L.how === 'stops' || L.how === 'list';
  const shown = [...A.lines.filter(asks).slice(0, top), ...A.lines.filter((L) => !asks(L)).slice(0, top)];
  const often = (rows) => table(['kind', 'seen', 'per hour', 'per game year', 'shows', 'presses', 's it lasts', 'min since last', 'back within 10 min', 'longest run', 'same one again'],
    rows.map((L) => [L.line.replace(/\|/g, '/'), L.n, r1(L.n / hours), r1(L.n / years), L.how, PRESSES[L.kind] ?? '-', r1(median(L.on)),
      r1(median(L.since) === null ? null : median(L.since) / 60), pct(L.soon, L.again), L.run, pct(L.same, L.named)]));
  const kinds = new Map();
  for (const L of A.lines) kinds.set(L.kind, { how: L.how, n: (kinds.get(L.kind)?.n ?? 0) + L.n });
  const byKind = table(['kind', 'shows', 'seen', 'per hour', 'per game year'],
    [...kinds].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => [k, v.how, v.n, r1(v.n / hours), r1(v.n / years)]));
  const after = table(['kind', 'left on screen at the end', 'min gone before back', 'cash', 'people', 'strain', 'meaning', 'customers'],
    shown.filter(asks).map((L) => [L.line.replace(/\|/g, '/'), L.stayed, r1(median(L.back) === null ? null : median(L.back) / 60),
      ...['cash', 'people', 'strain', 'meaning', 'customers'].map((k) => (median(L.delta[k]) === null ? '-' : Math.round(median(L.delta[k]) * 100) / 100))]));
  const TOTALS = { stops: 'stop the game', list: 'sit in a list', passes: 'pass by', office: 'show in the office' };
  const growth = (dim, bands, G = A) => {
    const names = bands.map(([, n]) => n).filter((b) => G.seconds[dim][b]);
    const per = (n, b) => r1((n ?? 0) / (G.seconds[dim][b] / 3600));
    const of = new Map(G.lines.map((L) => [L.line, L]));
    return table([dim, ...names], [
      ['hours measured', ...names.map((b) => r1(G.seconds[dim][b] / 3600))],
      ...Object.entries(TOTALS).map(([how, what]) => [`all that ${what}, per hour`, ...names.map((b) => per(G.bandCounts[dim][b]?.[how], b))]),
      ...shown.map((L) => [L.line.replace(/\|/g, '/'), ...names.map((b) => per(of.get(L.line)?.[dim][b], b))]),
    ]);
  };
  // A run's folder is named <player>-<era>-s<seed>; the slower player is set apart, since its hours sit in
  // the small company sizes.
  const player = (run) => /^([a-z]+)-([a-z]+)-s\d+$/.exec(run.name ?? '');
  const cells = new Map();
  for (const run of runs) if (player(run)) {
    const cell = `${player(run)[1]}, ${player(run)[2]}`;
    cells.set(cell, [...(cells.get(cell) ?? []), run]);
  }
  const columns = [...cells.keys()].sort(), per = columns.map((c) => analyse(cells.get(c)));
  const byPlayer = !columns.length ? [] : ['## By player and start (per hour of play)', '', table(['per hour', ...columns], [
    ['hours measured', ...per.map((P) => r1(P.total / 3600))],
    ...Object.entries(TOTALS).map(([how, what]) => [`all that ${what}`, ...per.map((P) => r1(P.lines.filter((L) => L.how === how).reduce((n, L) => n + L.n, 0) / (P.total / 3600)))]),
    ...shown.filter(asks).map((L) => [L.line.replace(/\|/g, '/'), ...per.map((P) => r1((P.lines.find((x) => x.line === L.line)?.n ?? 0) / (P.total / 3600)))]),
  ]), ''];
  const groups = [['careful and thorough', runs.filter((r) => ['careful', 'thorough'].includes(player(r)?.[1]))], ['slower', runs.filter((r) => player(r)?.[1] === 'slower')]];
  const growthByPlayer = groups.filter(([, g]) => g.length).flatMap(([who, g]) => [`## By employees, ${who} (per hour of play)`, '', growth('people', PEOPLE_BANDS, analyse(g)), '']);
  const stops = [...kinds].filter(([, v]) => v.how === 'stops').sort((a, b) => b[1].n - a[1].n).map(([k, v]) => `${v.n} ${k}`).join(', ');
  // One run's people are not another's, so each run's repeats are added up.
  const comeBack = new Map();
  for (const run of runs) for (const [line, R] of run.returns) {
    const T = comeBack.get(line) ?? { times: 0, again: 0, minutes: [], weeks: [], most: 0 };
    comeBack.set(line, T);
    T.times += R.times; T.again += R.again; T.minutes.push(...R.minutes); T.weeks.push(...R.weeks);
    T.most = Math.max(T.most, ...R.each.values());
  }
  const repeats = table(['kind', 'times it took somebody or something up', 'of those, the same one again', 'min of play the last answer lasted', 'weeks it lasted', 'most for one in a game'],
    [...comeBack].filter(([line]) => shown.some((L) => L.line === line && asks(L))).sort((a, b) => b[1].again - a[1].again)
      .map(([line, T]) => [line.replace(/\|/g, '/'), T.times, `${T.again} (${pct(T.again, T.times)})`, r1(median(T.minutes)), r1(median(T.weeks)), T.most]));
  const unasked = new Map();
  for (const run of runs) for (const [k, n] of run.settled) unasked.set(k, (unasked.get(k) ?? 0) + n);
  const given = unasked.get(GIVEN) ?? 0;
  unasked.delete(GIVEN);
  const office = table(['what happened with nobody asked', 'times', 'per hour', 'per game year'],
    [...unasked].sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, n, r1(n / hours), r1(n / years)]))
    + `\n\nNot all of the time away came unasked: the players gave time off ${given} times.`;
  return [`${runs.length} games, ${r1(hours)} hours of play, ${r1(years)} game years, ${A.lines.length} kinds seen.`, '',
    '## Settled or done without the player', '', office, '',
    '## By kind', '', byKind, '', '## What asks something of you (stops the game or sits in a list)', '', often(shown.filter(asks)), '',
    `What stops the game: ${stops}. One trouble can show as several of these and a needs row too (an outage is a staged moment, a panel, a row and a question), so the totals count signs, not separate troubles.`, '',
    ...byPlayer,
    '## Coming back for the same person or product', '', repeats, '',
    '## What passes by or only shows', '', often(shown.filter((L) => !asks(L))), '', '## By employees (per hour of play)', '', growth('people', PEOPLE_BANDS), '',
    ...growthByPlayer,
    '## By products (per hour of play)', '', growth('products', PRODUCT_BANDS), '',
    `## Afterwards (median change ${AFTER_WEEKS} weeks after it showed: what happened next, not what it caused)`, '', after, '',
    'Simulated players. "Nothing to do" often lasts only seconds because the player manages right after a launch, by its rules: it is not the time a person takes. A product sign\'s time is how long the state lasts, with the list open or not.'].join('\n');
}

// Everything that asked for the player, minute by minute.
export function timeline(run) {
  const by = new Map();
  for (const o of run.out) if (o.how === 'stops' || o.how === 'list') {
    const m = Math.floor(o.t / 60);
    by.set(m, [...(by.get(m) ?? []), o.line]);
  }
  return [...by].sort((a, b) => a[0] - b[0]).map(([m, xs]) => `${m}: ${xs.join(' · ')}`).join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2), files = [];
  let top = 40, line = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--top') top = Number(args[++i]);
    else if (args[i] === '--timeline') line = args[++i];
    else files.push(args[i]);
  }
  if (!files.length && !line) { console.error('usage: pace-demands.js <log.jsonl>... [--top 40] [--timeline <log.jsonl>]'); process.exit(2); }
  console.log(line ? timeline(occurrences(readLog(line)))
    : report(files.map((f) => ({ ...occurrences(readLog(f)), name: basename(dirname(resolve(f))) })), { top }));
}
