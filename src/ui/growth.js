// People's growth: the staff card's timeline comes from each person's saved history (p.growth),
// and this module also remembers what grew since you last opened their card, from this session's
// growth events (levelUp, promoted, traitEarned, skillTrained), plus a session log for a state that
// carries no history.
import { traitInfo } from './content.js';
import { PATHS } from '../data/paths.js';
import { TRAINING } from '../data/training.js';
import { BIG_TRAININGS } from '../data/big-trainings.js';
import { STAT } from './stats.js';

const KEEP = 12; // timeline entries per person
const RANK = { mid: 'Mid-level', senior: 'Senior' };

// A person's skill (Craft), not the product stat it drives (Polish).
export const skillName = (k) => STAT[k]?.skill ?? k;
export const seniorityName = (k) => RANK[k] ?? k;

export function createGrowth() {
  const log = new Map();   // staffId -> [{ week, kind, text }]
  const unseen = new Map(); // staffId -> { levels, gains: {skill: n}, promoted, traits: [] }

  const bucket = (id) => { if (!unseen.has(id)) unseen.set(id, { levels: 0, gains: {}, promoted: null, traits: [] }); return unseen.get(id); };
  const returned = new Map(); // staffId -> the week their training landed
  function note(id, entry) {
    const l = log.get(id) ?? [];
    l.push(entry);
    if (l.length > KEEP) l.shift();
    log.set(id, l);
  }

  // Records a batch of events; returns one summary per person for the batch, for toasts.
  // `carded` holds the ids whose training return is told by its card; `told`, those whose promotion the
  // growth card tells.
  function add(events, week, carded = new Set(), told = new Set()) {
    const people = new Map();
    const of = (id) => { if (!people.has(id)) people.set(id, { staffId: id, level: null, gains: {}, promoted: null, traits: [], trained: [] }); return people.get(id); };
    // Where a card tells a training return, its level, promotion, trait and skill events raise nothing else.
    for (const e of events) {
      if (!e?.staffId) continue;
      if (e.type === 'trainingLanded') { returned.set(e.staffId, week); note(e.staffId, { week, kind: 'trained', text: trainedText(e) }); }
      if (e.type === 'trainingLanded' || carded.has(e.staffId)) continue;
      const u = bucket(e.staffId);
      const b = of(e.staffId);
      if (e.type === 'levelUp') {
        u.levels++; b.level = e.level;
        for (const [k, n] of Object.entries(e.gains ?? {})) { u.gains[k] = (u.gains[k] ?? 0) + n; b.gains[k] = (b.gains[k] ?? 0) + n; }
        note(e.staffId, { week, kind: 'level', text: `Level ${e.level}` });
      } else if (e.type === 'promoted') {
        u.promoted = e.seniority;
        if (!told.has(e.staffId)) b.promoted = e.seniority;
        note(e.staffId, { week, kind: 'promoted', text: `Promoted to ${seniorityName(e.seniority)}` });
      } else if (e.type === 'traitEarned') {
        const name = traitInfo(e.traitId).name;
        u.traits.push(name); b.traits.push(name);
        note(e.staffId, { week, kind: 'trait', text: `Earned ${name}` });
      } else if (e.type === 'skillTrained') {
        u.gains[e.skill] = (u.gains[e.skill] ?? 0) + (e.gain ?? 0);
        b.trained.push(`${skillName(e.skill)} +${e.gain}`);
        // The return's own line already says what was trained.
        if (returned.get(e.staffId) !== week) note(e.staffId, { week, kind: 'trained', text: `Trained ${skillName(e.skill)} +${e.gain}` });
      }
    }
    return [...people.values()];
  }

  return {
    add,
    timeline: (id) => [...(log.get(id) ?? [])].reverse(),
    unseen: (id) => unseen.get(id) ?? null,
    hasUnseen: (id) => { const u = unseen.get(id); return !!u && (u.levels > 0 || u.promoted || u.traits.length > 0 || Object.keys(u.gains).length > 0); },
    markSeen: (id) => unseen.delete(id),
    reset: () => { log.clear(); unseen.clear(); returned.clear(); },
  };
}

// The sim's notices about a career path or a new legend, for someone the growth card tells of.
export function growthToastCarded(state, told, text) {
  if (!/ is (ready to choose a career path|a Legend)\b/.test(text)) return false;
  return state.staff.some((p) => told.has(p.id) && text.startsWith(`${p.name} is `));
}

// What a training return gave ({ program, stats }), as one line.
function trainedText(d) {
  const prog = TRAINING[d.program]?.name;
  const label = (k) => (k === 'meaning' ? 'Meaning' : skillName(k));
  // A saved history can name a stat that people no longer have.
  const gains = (d.stats ?? []).filter((s) => s.key !== 'knowledge').map((s) => [label(s.key), Math.round(s.to) - Math.round(s.from)]).filter(([, n]) => n > 0);
  const text = gains.map(([k, n]) => `${k} +${n}`).join(', ');
  // Nobody leaves the office for a workshop.
  const big = BIG_TRAININGS[d.program]?.name;
  const what = big ? `Back from the ${big.toLowerCase()}` : prog ? `${d.program === 'workshop' ? 'Finished' : 'Back from'} a ${prog.toLowerCase()}` : 'Finished training';
  return `${what}${text ? `: ${text}` : ''}`;
}

const listed = (all) => (all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);

// The one message for a group back from a big training, from its trainingLanded events. `nameOf` gives a name.
export function groupToast(landed, nameOf) {
  const first = (e) => nameOf(e.staffId).split(' ')[0];
  const gains = landed.map((e) => {
    const rose = (e.stats ?? []).map((s) => [s.key, Math.round(s.to) - Math.round(s.from)]).filter(([, n]) => n > 0)
      .map(([k, n]) => `${k === 'meaning' ? 'Meaning' : skillName(k)} +${n}`);
    return `${first(e)} ${rose.join(', ') || 'no change'}`;
  });
  const promoted = landed.filter((e) => e.promoted).map((e) => `${first(e)} is now ${e.promoted === 'mid' ? 'Mid-level' : 'Senior'}.`);
  const broke = landed.filter((e) => e.breakthrough).map(first);
  const program = BIG_TRAININGS[landed[0].program]?.name.toLowerCase() ?? 'training';
  return [`${listed(landed.map(first))} ${landed.length > 1 ? 'are' : 'is'} back from the ${program}: ${gains.join('; ')}.`,
    ...promoted, broke.length ? `${listed(broke)} had a breakthrough.` : null,
    landed.some((e) => e.idea) ? 'They brought back a product idea.' : null].filter(Boolean).join(' ');
}

// One saved history entry (p.growth) as a timeline line.
function historyText(e) {
  const d = e.detail ?? {};
  switch (e.kind) {
    case 'level': return `Level ${d.level}`;
    case 'promoted': return `Promoted to ${seniorityName(d.seniority)}`;
    case 'trait': return `Earned ${traitInfo(d.traitId).name}`;
    case 'trained': {
      const prog = TRAINING[d.program]?.name;
      if (d.stats) return trainedText(d);
      if (d.skill) return `Trained ${skillName(d.skill)} +${Math.round(d.gain ?? 0)}${prog ? ` (${prog})` : ''}`;
      return prog ? `Finished a ${prog.toLowerCase()}` : 'Finished training';
    }
    case 'path': return `Took the ${PATHS[d.pathId]?.name ?? d.pathId} path`;
    case 'legend': return 'Became a legend';
    default: return null;
  }
}

// A person's timeline, newest first: their saved history when the state has one, else the
// session log (fallback).
export function timelineFrom(p, fallback = []) {
  if (!Array.isArray(p?.growth)) return fallback;
  const out = [];
  for (let i = p.growth.length - 1; i >= 0; i--) {
    const e = p.growth[i];
    const text = historyText(e);
    if (text) out.push({ week: e.week, kind: e.kind, text });
  }
  return out;
}

// The toast line for one person's batch, or null when it's only level-ups (those stay quiet).
//   promoted:     "Priya is now a Senior Engineer. Polish +3, earned Night Owl."
//   levelled up:  "Priya levelled up. Earned Night Owl."
//   trained:      "Priya finished training: Reliability +5."
//   a trait:      "Priya earned Night Owl."
export function growthToast(name, b, role = '') {
  if (!b.promoted && !b.traits.length && !b.trained.length) return null;
  const cap = (t) => t.replace(/^./, (c) => c.toUpperCase());
  const gains = Object.entries(b.gains).filter(([, n]) => n > 0).map(([k, n]) => `${skillName(k)} +${Math.round(n)}`);
  const earned = b.traits.map((t) => `earned ${t}`);
  if (b.promoted) {
    const bits = [...gains, ...earned];
    return `${name} is now a ${b.promoted === 'mid' ? 'Mid' : 'Senior'}${role ? ` ${role}` : ''}.${bits.length ? ` ${cap(bits.join(', '))}.` : ''}`;
  }
  if (b.level) return `${name} levelled up. ${cap([...b.trained, ...earned].join(', '))}.`;
  if (b.trained.length) return `${name} finished training: ${[...b.trained, ...earned].join(', ')}.`;
  return `${name} earned ${b.traits.join(' and ')}.`;
}
